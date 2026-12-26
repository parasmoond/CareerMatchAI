"""Authenticated Vercel Cron entrypoints for bounded catalogue batches."""
import logging
import os
import secrets
import time
from functools import partial
from typing import Literal

from fastapi import APIRouter, Header, HTTPException, Response

from backend import import_employers, import_india, import_lever, preparation_worker as worker
from backend.source_policy import approved_sources
from backend.config import ai_permitted, limit, production
from backend.usage import actor, worker_deadline
from backend.operations import cleanup, record_run, router as operations_router

router = APIRouter()
router.include_router(operations_router)
log = logging.getLogger("uvicorn.error")


def collect_jobs(response):
    # Restrict hosts and board identifiers to the existing connectors.
    allowed = approved_sources() or set()
    feeds = {
        import_india.board_source(board): partial(import_india.refresh, board, company)
        for board, company in (import_india.BOARDS | import_india.GREENHOUSE).items()
    }
    for source in sorted(allowed):
        if source.startswith("lever:"):
            board = source.split(":")[1]
            feeds[source] = partial(import_lever.refresh, board, "Zoox" if board == "zoox" else board)
    for region, host in import_employers.FEEDS.items():
        feeds[f"arbeitnow:{region}"] = partial(import_employers.refresh, region, host)

    deadline = time.monotonic() + 250
    refreshed = {}
    failed = {source: "Unconfigured board" for source in allowed - feeds.keys()}
    for source, refresh in feeds.items():
        if source not in allowed:
            continue
        try:
            refreshed[source] = refresh(deadline=deadline)
        except Exception as exc:
            failed[source] = type(exc).__name__
            log.warning("Import failed for %s (%s, HTTP %s)", source, type(exc).__name__,
                        getattr(exc, "code", "unknown"))
    if failed:
        response.status_code = 503
    log.info("Catalogue refresh: %d feeds saved, %d failed", len(refreshed), len(failed))
    return {"stage": "collect", "refreshed": refreshed, "failed": failed}


class TimeLimit:
    def __init__(self, deadline):
        self.deadline = deadline

    def is_set(self):
        return time.monotonic() >= self.deadline


@router.get("/cron/{stage}", include_in_schema=False)
def scheduled_batch(stage: Literal["collect", "rules", "embeddings", "cleanup"], response: Response,
                    authorization: str = Header(default="")):
    secret = os.getenv("CRON_SECRET")
    if not secret or not secrets.compare_digest(authorization.encode(), f"Bearer {secret}".encode()):
        raise HTTPException(401, "Unauthorized")
    if not production(os.environ):
        raise HTTPException(503, "Worker unavailable")
    response.headers["Cache-Control"] = "no-store"
    try:
        result = run_batch(stage, response)
    except Exception:
        record_run(stage, False)
        raise
    record_run(stage, (response.status_code or 200) < 400)
    return result


def run_batch(stage, response):
    if stage == "cleanup":
        return cleanup()
    if stage == "collect":
        return collect_jobs(response)
    if not ai_permitted() or not os.getenv("GEMINI_API_KEY"):
        raise HTTPException(503, "Worker unavailable")
    if not limit("AI_DAILY_CENTS") or not limit("AI_WORKER_DAILY_CENTS"):
        raise HTTPException(503, "Worker budget disabled")

    embedding = stage == "embeddings"
    cap = int(os.getenv("JOB_EMBED_DAILY_LIMIT" if embedding else "JOB_PREP_DAILY_LIMIT", "0"))
    if cap <= 0:
        raise HTTPException(503, "Worker disabled")
    # A cron call enters through the API, but must use the worker budget.
    deadline = time.monotonic() + 245
    identity = actor.set(None)
    window = worker_deadline.set(deadline)
    try:
        stop = TimeLimit(deadline - (25 if embedding else 100))
        results = worker.batch(embedding, cap, cap, stop)
    finally:
        worker_deadline.reset(window)
        actor.reset(identity)
    if (any(results.get(key) for key in ("provider_error", "embed:error", "budget", "embed:budget"))
            or (results.get("failed") and results["failed"] == sum(results.values()))):
        response.status_code = 503
    return {"stage": stage, "attempts": sum(results.values()), "results": dict(results)}
