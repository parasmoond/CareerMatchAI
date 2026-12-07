"""Bounded background preparation for profiles with saved target roles."""
from datetime import datetime, timedelta, timezone
import logging
import os
import re
from threading import Event
from urllib.error import HTTPError

from backend.models import JobSearchInterest

from sqlalchemy import func, insert, select, text, update

from backend.database import engine
from backend.eligibility import contains, fingerprint, role_key
from backend.models import CandidateProfile, Job, PreparationAttempt as Attempt
from backend.prepare_job_rules import extract, save_rules


log = logging.getLogger("uvicorn.error")
LEVEL_HINTS = {
    "intern": r"\bintern(?:ship)?\b|working student",
    "entry": r"\b(junior|entry|graduate|trainee)\b",
    "mid": r"\bmid\b",
    "senior": r"\b(senior|sr)\b",
    "lead": r"\b(lead|principal|staff|director|head)\b",
}


def reserve(daily_limit):
    now = datetime.now(timezone.utc)
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    with engine.begin() as conn:
        # Serialize check-and-reserve across Uvicorn instances.
        if not conn.scalar(text("SELECT pg_try_advisory_xact_lock(736192804)")):
            return None
        used = conn.scalar(select(func.count()).select_from(Attempt).where(Attempt.started_at >= midnight))
        if used >= daily_limit:
            return None
        recent = conn.execute(select(Attempt.job_id, Attempt.fingerprint, Attempt.state, Attempt.started_at)
                              .where(Attempt.started_at >= now - timedelta(days=1))).all()
        if any(a.state == "running" and a.started_at > now - timedelta(minutes=10) for a in recent):
            return None
        if any(a.state == "provider_error" and a.started_at > now - timedelta(hours=1) for a in recent):
            return None
        blocked = {(a.job_id, a.fingerprint) for a in recent if a.state != "saved"}
        targets = []
        for row in conn.execute(select(CandidateProfile.target_role, CandidateProfile.matching_preferences)):
            prefs = row.matching_preferences or {}
            for role in prefs.get("roles", []) or [row.target_role]:
                if role and role.strip():
                    targets.append((role_key(role), set(prefs.get("levels", []))))
        recent_pages = conn.scalars(
            select(JobSearchInterest.job_ids).where(
                JobSearchInterest.searched_at >= now - timedelta(hours=24)
            )
        )
        searched_ids = {
            job_id
            for page in recent_pages
            for job_id in page
        }

        if not targets and not searched_ids:
            return None
        query = select(Job.id, Job.title, Job.description,
                       Job.evidence_criteria["fingerprint"].as_string().label("cached")).where(
            Job.active.is_(True), Job.is_sample.is_(False), Job.apply_url.is_not(None)
        ).order_by(Job.last_seen.desc().nulls_last(), Job.id)
        best = None
        best_priority = 0
        rows = conn.execute(query.execution_options(yield_per=100))
        for row in rows:
            title = role_key(row.title)
            priority = 0
            for role, levels in targets:
                if not contains(title, role):
                    continue
                level_hit = any(re.search(LEVEL_HINTS[level], title) for level in levels if level in LEVEL_HINTS)
                priority = max(priority, 2 if level_hit or not levels else 1)
            if row.id in searched_ids:
                priority += 3
            if priority <= best_priority:
                continue
            digest = fingerprint(row.title, row.description)
            if row.cached == digest or (row.id, digest) in blocked:
                continue
            best, best_priority = (row, digest), priority
            highest_possible = 5 if searched_ids and targets else (
                3 if searched_ids else 2
            )
            if priority == highest_possible:
                break
        rows.close()
        if best is None:
            return None
        row, digest = best
        attempt = conn.scalar(insert(Attempt).values(job_id=row.id, fingerprint=digest,
                              started_at=now, state="running").returning(Attempt.id))
        return attempt, row, digest


def run(stop: Event, daily_limit: int):
    while not stop.is_set():
        try:
            for _ in range(2):
                if stop.is_set() or not os.getenv("GEMINI_API_KEY"):
                    break
                reservation = reserve(daily_limit)
                if not reservation:
                    break
                attempt, row, digest = reservation
                try:
                    parsed = extract(row.title, row.description)
                except Exception as exc:
                    state = "provider_error" if isinstance(exc, (HTTPError, OSError)) else "failed"
                    with engine.begin() as conn:
                        conn.execute(update(Attempt).where(Attempt.id == attempt).values(state=state))
                    log.warning("Job preparation skipped %s (%s)", row.id, type(exc).__name__)
                    break
                with engine.begin() as conn:
                    saved = save_rules(conn, row, digest, parsed)
                    conn.execute(update(Attempt).where(Attempt.id == attempt).values(state="saved" if saved else "stale"))
                log.info("Job preparation %s: %s", "saved" if saved else "superseded", row.title)
        except Exception:
            log.exception("Job preparation cycle failed")
        stop.wait(300)
