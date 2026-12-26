"""Daily housekeeping and non-identifying worker health records."""
from datetime import datetime, timedelta, timezone
import time

from fastapi import APIRouter, Response
from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert

from backend.database import engine
from backend.models import JobSearchInterest, RoadmapPreview, SignupCode, UsageCounter, User

router = APIRouter()
HISTORY = 7 * 86400
STALE = 30 * 3600
STAGES = ("collect", "rules", "embeddings", "cleanup")


def record_run(stage: str, success: bool):
    # The counter's composite key gives us one sample per stage per second.
    # Normal counter expiry removes the sample after seven days.
    stmt = insert(UsageCounter).values(
        bucket="run:" + stage, expires_at=int(time.time()) + HISTORY, amount=int(success)
    )
    with engine.begin() as conn:
        conn.execute(stmt.on_conflict_do_update(
            index_elements=[UsageCounter.expires_at, UsageCounter.bucket],
            set_={"amount": stmt.excluded.amount},
        ))


@router.get("/health/workers", include_in_schema=False)
def worker_health(response: Response):
    response.headers["Cache-Control"] = "no-store"
    states = dict.fromkeys(STAGES, "unknown")
    now = int(time.time())
    with engine.connect() as conn:
        rows = conn.execute(select(UsageCounter.bucket, UsageCounter.expires_at, UsageCounter.amount)
                            .where(UsageCounter.bucket.in_(["run:" + s for s in STAGES]))
                            .order_by(UsageCounter.expires_at))
        for bucket, expiry, ok in rows:
            age = now - (expiry - HISTORY)
            states[bucket[4:]] = "stale" if age > STALE else ("ok" if ok else "failed")
    if set(states.values()) & {"failed", "stale"}:
        response.status_code = 503
    return {"workers": states}


def cleanup():
    now = datetime.now(timezone.utc)
    with engine.begin() as conn:
        conn.execute(delete(SignupCode).where(SignupCode.expires_at <= now))
        conn.execute(update(User).where(User.reset_expires_at <= now)
                     .values(reset_digest=None, reset_expires_at=None))
        conn.execute(delete(RoadmapPreview).where(
            RoadmapPreview.expires_at <= now, RoadmapPreview.saved_roadmap_id.is_(None)))
        conn.execute(delete(JobSearchInterest).where(
            JobSearchInterest.searched_at <= now - timedelta(hours=24)))
        conn.execute(delete(UsageCounter).where(UsageCounter.expires_at <= int(now.timestamp())))
    return {"stage": "cleanup", "status": "ok"}
