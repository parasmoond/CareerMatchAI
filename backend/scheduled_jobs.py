"""Authenticated Vercel Cron entrypoints for bounded catalogue batches."""
import os
import secrets
import time
from typing import Literal

from fastapi import APIRouter, Header, HTTPException, Response

from backend import preparation_worker as worker
from backend.config import ai_permitted, limit, production
from backend.usage import actor, worker_deadline

router = APIRouter()


class TimeLimit:
    def __init__(self, deadline):
        self.deadline = deadline

    def is_set(self):
        return time.monotonic() >= self.deadline


@router.get("/cron/{stage}", include_in_schema=False)
def scheduled_batch(stage: Literal["rules", "embeddings"], response: Response,
                    authorization: str = Header(default="")):
    secret = os.getenv("CRON_SECRET")
    if not secret or not secrets.compare_digest(authorization.encode(), f"Bearer {secret}".encode()):
        raise HTTPException(401, "Unauthorized")
    if not production(os.environ) or not ai_permitted() or not os.getenv("GEMINI_API_KEY"):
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
    response.headers["Cache-Control"] = "no-store"
    if results.get("provider_error") or results.get("embed:error"):
        response.status_code = 503
    return {"stage": stage, "attempts": sum(results.values()), "results": dict(results)}
