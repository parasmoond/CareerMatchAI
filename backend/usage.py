"""PostgreSQL-backed limits shared by the API, worker and manual AI commands."""
import hmac
import json
import logging
import os
import time
from contextvars import ContextVar
from secrets import randbelow
from urllib.request import urlopen

import jwt
from fastapi import HTTPException, Request
from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool

from backend.config import ai_permitted, limit, production
from backend.database import engine
from backend.models import UsageCounter as Counter, User

NOTICE_VERSION = "IN-2026-12-26"


class UsageLimit(HTTPException):
    """Also caught by the offline worker so a blocked call ends the batch."""


actor: ContextVar[str | None] = ContextVar("request_actor", default=None)
worker_deadline: ContextVar[float | None] = ContextVar("worker_deadline", default=None)


def enabled():
    return production(os.environ) or os.getenv("ENABLE_LIMITS") == "1"


def anonymous_key(value: str) -> str:
    return hmac.digest(os.environ["JWT_SECRET"].encode(), value.encode(), "sha256").hex()


def reserve(entries: list[tuple[str, int, int, int]]) -> int:
    """Commit all counters together, without holding locks during provider calls."""
    now = int(time.time())
    last_expiry = 0
    try:
        with engine.begin() as conn:
            for bucket, seconds, units, maximum in entries:
                end = (now // seconds + 1) * seconds
                last_expiry = max(end, last_expiry)
                if units <= maximum:
                    stmt = insert(Counter).values(bucket=bucket, expires_at=end, amount=units)
                    stmt = stmt.on_conflict_do_update(
                        index_elements=[Counter.expires_at, Counter.bucket],
                        set_={"amount": Counter.amount + units},
                        where=Counter.amount <= maximum - units,
                    )
                    if conn.scalar(stmt.returning(Counter.amount)) is not None:
                        continue
                message = ("Daily AI budget reached. Try again after midnight UTC."
                           if seconds == 86400 else "Too many requests. Please try again shortly.")
                raise UsageLimit(429, message, headers={"Retry-After": str(end - now)})
            if randbelow(100) == 0:
                conn.execute(delete(Counter).where(Counter.expires_at <= now))
    except SQLAlchemyError as exc:
        logging.error("Usage counter database operation failed")
        raise UsageLimit(503, "Usage checks are temporarily unavailable.") from exc
    return last_expiry


async def request_limits(request: Request):
    if request.url.path.startswith("/health/"):
        yield
        return
    identity = "peer:" + anonymous_key(request.client.host if request.client else "unknown")
    auth = request.url.path.startswith("/auth/") and request.method == "POST"
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if not auth and scheme.lower() == "bearer":
        try:
            claims = jwt.decode(token, os.environ["JWT_SECRET"], algorithms=["HS256"],
                                options={"require": ["sub", "iat", "exp"]})
            identity = "user:" + str(int(claims["sub"]))
        except (jwt.InvalidTokenError, TypeError, ValueError):
            pass  # Invalid tokens share the peer allowance. Auth still validates the session.
    group = "auth" if auth else "api"
    maximum = limit("AUTH_PER_MINUTE" if auth else "API_PER_MINUTE")
    if enabled():
        await run_in_threadpool(reserve, [(group + ":" + identity, 60, 1, maximum)])
    marker = actor.set(identity)
    try:
        yield
    finally:
        actor.reset(marker)


def limit_email(email: str):
    if enabled():
        reserve([("email:" + anonymous_key(email), 60, 1, limit("AUTH_EMAIL_PER_MINUTE"))])


# Standard text rates in nanodollars per token. Review when changing models.
# https://ai.google.dev/gemini-api/docs/pricing
RATES = {"gemini-3.5-flash-lite": (300, 2500), "gemini-embedding-2": (200, 0)}


def gemini_json(request, *, timeout: int, output_limit: int = 8192):
    deadline = worker_deadline.get()
    if deadline is not None:
        remaining = int(deadline - time.monotonic())
        if remaining < 5:
            raise UsageLimit(503, "Scheduled processing window ended.")
        timeout = min(timeout, remaining)
    if not ai_permitted():
        raise UsageLimit(503, "AI processing is disabled pending a data privacy review.")
    # Recheck for every outgoing call, including follow-ups in a tool loop.
    # Offline catalogue processing and authenticated cron batches have no actor.
    user = actor.get()
    if user is not None:
        allowed = False
        if user.startswith("user:"):
            with engine.connect() as conn:
                allowed = conn.scalar(select(User.ai_allowed).where(
                    User.id == int(user[5:]), User.ai_notice == NOTICE_VERSION))
        if not allowed:
            raise UsageLimit(403, "To use Gemini, enable AI in Account settings → Privacy and data.")
    if not enabled():
        with urlopen(request, timeout=timeout) as response:
            return json.load(response)

    model = request.full_url.rsplit("/", 1)[-1].split(":")[0]
    if model not in RATES:
        raise UsageLimit(503, "AI pricing is not configured for this model.")
    input_rate, output_rate = RATES[model]
    if output_rate:
        payload = json.loads(request.data)
        payload.setdefault("generationConfig", {})["maxOutputTokens"] = output_limit
        request.data = json.dumps(payload).encode()

    # Reserve conservatively before EACH attempt, including retries and tool turns.
    # Count serialized bytes plus overhead as estimated input tokens.
    estimate = (len(request.data) + 1024) * input_rate + output_limit * output_rate
    entries = [("budget:all", 86400, estimate, limit("AI_DAILY_CENTS") * 10_000_000)]
    if user is None:
        entries.append(("budget:worker", 86400, estimate, limit("AI_WORKER_DAILY_CENTS") * 10_000_000))
    else:
        entries.insert(0, ("ai:" + user, 60, 1, limit("AI_PER_USER_MINUTE")))
    end = reserve(entries)
    with urlopen(request, timeout=timeout) as response:
        data = json.load(response)

    # Missing usage or an interrupted response keeps the full reservation.
    usage = data.get("usageMetadata") if isinstance(data, dict) else None
    if not isinstance(usage, dict):
        return data
    prompt, total = usage.get("promptTokenCount"), usage.get("totalTokenCount")
    if isinstance(prompt, int) and isinstance(total, int) and 0 < prompt <= total:
        actual = prompt * input_rate + (total - prompt) * output_rate
        try:
            with engine.begin() as conn:
                for bucket, seconds, _, _ in entries:
                    if seconds == 86400:
                        conn.execute(update(Counter).where(
                            Counter.bucket == bucket, Counter.expires_at == end,
                        ).values(amount=Counter.amount + (actual - estimate)))
        except SQLAlchemyError:
            # The reservation was committed before dispatch. Don't repeat a paid call.
            logging.getLogger(__name__).warning("Could not settle Gemini usage. Retaining reservation.")
    return data
