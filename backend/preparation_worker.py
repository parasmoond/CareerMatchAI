"""CareerMatchAI catalogue coverage. Run with --help for reporting and manual batches."""
import argparse
from collections import Counter
from datetime import datetime, timedelta, timezone
import logging
import os
import re
from threading import Event
from urllib.error import HTTPError

from sqlalchemy import insert, select, text, update

from backend.database import engine
from backend.eligibility import contains, fingerprint, preparation_status, role_key
from backend.job_search import EmbeddingUnavailable, active_filters, current_embedding, index_jobs
from backend.models import CandidateProfile, Job, JobEmbedding, JobSearchInterest, PreparationAttempt as Attempt
from backend.prepare_job_rules import extract, save_rules


log = logging.getLogger("uvicorn.error")
LEVEL_HINTS = {
    "intern": r"\bintern(?:ship)?\b|working student",
    "entry": r"\b(junior|entry|graduate|trainee)\b",
    "mid": r"\bmid\b",
    "senior": r"\b(senior|sr)\b",
    "lead": r"\b(lead|principal|staff|director|head)\b",
}


def now_utc():
    return datetime.now(timezone.utc)


def interests(conn):
    targets = set()
    for row in conn.execute(select(CandidateProfile.target_role, CandidateProfile.matching_preferences)):
        prefs = row.matching_preferences or {}
        for role in prefs.get("roles") or [row.target_role]:
            if role and role.strip():
                targets.add((role_key(role), tuple(prefs.get("levels") or [])))
    pages = conn.scalars(select(JobSearchInterest.job_ids).where(
        JobSearchInterest.searched_at >= now_utc() - timedelta(hours=24)
    ))
    return targets, {job_id for page in pages for job_id in page}


def priority(row, targets, searched):
    title = role_key(row.title)
    score = 0
    for role, levels in targets:
        if contains(title, role):
            level_hit = any(re.search(LEVEL_HINTS[k], title) for k in levels if k in LEVEL_HINTS)
            score = max(score, 2 if not levels or level_hit else 1)
            if score == 2:
                break
    return score + (3 if row.id in searched else 0)


def listings():
    return (
        select(Job.id, Job.title, Job.description, Job.evidence_criteria,
               Job.apply_url, current_embedding().label("embedded"))
        .outerjoin(JobEmbedding, JobEmbedding.job_id == Job.id)
        .where(*active_filters())
    )


def status(row):
    cache = row.evidence_criteria
    return preparation_status(row.title, row.description, cache if isinstance(cache, dict) else {})


def coverage():
    counts = Counter()
    with engine.connect() as conn:
        for row in conn.execute(listings().execution_options(yield_per=100)):
            counts["active"] += 1
            counts["embedded"] += int(bool(row.embedded))
            if row.apply_url is None:
                counts["no_url"] += 1
                continue
            state = status(row)
            counts[state] += 1
            counts["both"] += int(state == "ready" and bool(row.embedded))
    return counts


def report():
    c = coverage()
    total = c["active"]
    eligible = total - c["no_url"]
    print(f"Active real jobs:              {total}")
    print(f"Current embeddings:            {c['embedded']} / {total}")
    print(f"Missing or stale embeddings:   {total - c['embedded']}")
    print(f"No application URL:            {c['no_url']}")
    print(f"Complete current rules:        {c['ready']} / {eligible}")
    print(f"Missing or stale rules:        {c['awaiting']}")
    print(f"Incomplete rules:              {c['incomplete']}")
    print(f"Ready for both:                {c['both']} / {eligible}")
    print(f"Ready but need embeddings:     {c['ready'] - c['both']}")


def allowance(conn, embedding, limit, now):
    """Check shared UTC limits and provider cooldowns. Called again under lock."""
    if limit <= 0:
        return 0, "disabled"
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    prefix = "embed:" if embedding else ""
    is_embed = Attempt.state.like("embed:%")
    rows = conn.execute(select(Attempt.started_at, Attempt.state).where(
        is_embed if embedding else ~is_embed,
        Attempt.started_at >= min(midnight, now - timedelta(hours=1))
    )).all()
    left = limit - sum(row.started_at >= midnight for row in rows)
    if left <= 0:
        return 0, "daily attempt limit reached"
    for row in rows:
        age = now - row.started_at
        if row.state == prefix + "running" and age < timedelta(minutes=15):
            return 0, "another attempt is running"
        if row.state in ("provider_error", "embed:error") and age < timedelta(hours=1):
            return 0, "provider cooldown (up to 1 hour)"
    return left, ""


def deferred(conn, embedding, now):
    # Failure cooldowns apply only to the same version of a posting.
    is_embed = Attempt.state.like("embed:%")
    rows = conn.execute(select(Attempt.job_id, Attempt.fingerprint, Attempt.state, Attempt.started_at)
                        .where(is_embed if embedding else ~is_embed,
                               Attempt.started_at >= now - timedelta(days=7)))
    delays = {"failed": 24, "incomplete": 168, "provider_error": 1, "embed:error": 1}
    return {(r.job_id, r.fingerprint) for r in rows
            if r.state in delays and now - r.started_at < timedelta(hours=delays[r.state])}


def plan(conn, embedding, count):
    """Scan once per lane, retaining only priority, ID and title. No provider calls."""
    targets, searched = interests(conn)
    blocked = deferred(conn, embedding, now_utc())
    query = listings().order_by(Job.last_seen.desc().nulls_last(), Job.id)
    if embedding:
        query = query.where(current_embedding().is_not(True))
    else:
        query = query.where(Job.apply_url.is_not(None))
    candidates = []
    for row in conn.execute(query.execution_options(yield_per=100)):
        state = status(row)
        if not embedding and state == "ready":
            continue
        if blocked and (row.id, fingerprint(row.title, row.description)) in blocked:
            continue
        interest = priority(row, targets, searched)
        if embedding:
            rank = (row.apply_url is not None and state == "ready", interest)
        else:
            rank = (interest, state == "awaiting", bool(row.embedded))
        candidates.append((rank, row.id, row.title))
    # Stable sorting retains last_seen and ID order within each priority.
    candidates.sort(key=lambda candidate: candidate[0], reverse=True)
    return candidates[:count]


def reserve(job_id, embedding, limit):
    """Serialize claims only. Never keep a DB transaction open while calling Gemini."""
    with engine.begin() as conn:
        lock = 736192805 if embedding else 736192804
        if not conn.scalar(text("SELECT pg_try_advisory_xact_lock(:key)"), {"key": lock}):
            return None
        now = now_utc()
        left, _ = allowance(conn, embedding, limit, now)
        if not left:
            return None
        row = conn.execute(listings().where(Job.id == job_id)).one_or_none()
        if row is None:
            return None
        if embedding and row.embedded:
            return None
        if not embedding and (row.apply_url is None or status(row) == "ready"):
            return None
        digest = fingerprint(row.title, row.description)
        if (job_id, digest) in deferred(conn, embedding, now):
            return None
        attempt = conn.scalar(insert(Attempt).values(
            job_id=job_id, fingerprint=digest, started_at=now,
            state="embed:running" if embedding else "running"
        ).returning(Attempt.id))
        return attempt, row, digest


def finish(conn, attempt, state):
    conn.execute(update(Attempt).where(Attempt.id == attempt).values(state=state))


def process(claim, embedding):
    attempt, row, digest = claim
    try:
        if embedding:
            saved = index_jobs(1, "", row.id)
            state = "embed:saved" if saved else "embed:stale"
        else:
            parsed = extract(row.title, row.description)
            with engine.begin() as conn:
                saved = save_rules(conn, row, digest, parsed)
                state = ("saved" if parsed.complete else "incomplete") if saved else "stale"
                finish(conn, attempt, state)
            return state
    except (EmbeddingUnavailable, OSError, HTTPError) as exc:
        state = "embed:error" if embedding else "provider_error"
        cause = exc.__cause__ or exc
        log.warning("Provider issue for %s (%s, HTTP %s)", row.id, type(cause).__name__,
                    getattr(cause, "code", "unknown"))
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        state = "embed:error" if embedding else "failed"
        log.warning("Invalid response for %s (%s)", row.id, type(exc).__name__)
    with engine.begin() as conn:
        finish(conn, attempt, state)
    return state


def batch(embedding, requested, limit, stop, preview=False, manual=False):
    name = "Embeddings" if embedding else "Rules"
    if requested <= 0 or stop.is_set():
        return Counter()
    with engine.connect() as conn:
        left, reason = allowance(conn, embedding, limit, now_utc())
        if manual:
            print(f"{name}: {reason or f'{left} attempts available today'}")
        if not left:
            return Counter()
        jobs = plan(conn, embedding, min(requested, left))
    results = Counter()
    if manual:
        print(f"{name}: {len(jobs)} selected")
    for _, job_id, title in jobs:
        if stop.is_set():
            break
        if preview:
            print(f"  {title} | {job_id}")
            continue
        claim = reserve(job_id, embedding, limit)
        if claim is None:
            continue
        state = process(claim, embedding)
        results[state] += 1
        if manual:
            print(f"  {state}: {title}", flush=True)
        else:
            log.info("Job preparation %s: %s", state, title)
        if state in ("provider_error", "embed:error"):
            break
    return results


def run(stop: Event, daily_limit: int, embedding_limit: int):
    """Called by the existing FastAPI lifespan in backend.main."""
    while not stop.is_set():
        if os.getenv("GEMINI_API_KEY"):
            for embedding, size, limit in ((False, 3, daily_limit), (True, 6, embedding_limit)):
                try:
                    batch(embedding, size, limit, stop)
                except Exception:
                    log.exception("Catalogue worker cycle failed (embedding=%s)", embedding)
        stop.wait(300)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--report", action="store_true", help="Count current coverage (default)")
    mode.add_argument("--preview", action="store_true", help="Show selections without writes or API calls")
    mode.add_argument("--run", action="store_true", help="Process a bounded batch with Gemini")
    parser.add_argument("--rules", type=int, default=3)
    parser.add_argument("--embeddings", type=int, default=6)
    args = parser.parse_args()
    if min(args.rules, args.embeddings) < 0:
        parser.error("Use non-negative batch sizes. Zero skips that stage.")
    if not (args.preview or args.run):
        report()
        return 0
    if args.run and not os.getenv("GEMINI_API_KEY"):
        parser.error("GEMINI_API_KEY is missing.")
    rule_limit = int(os.getenv("JOB_PREP_DAILY_LIMIT", "10"))
    embed_limit = int(os.getenv("JOB_EMBED_DAILY_LIMIT", str(rule_limit)))
    stop = Event()
    results = batch(False, args.rules, rule_limit, stop, args.preview, True)
    # Re-plan after extraction so newly completed jobs can immediately get vectors.
    results.update(batch(True, args.embeddings, embed_limit, stop, args.preview, True))
    if args.run:
        print("Attempts:", dict(results))
        report()
    return int(any(results[key] for key in ("failed", "provider_error", "embed:error")))


if __name__ == "__main__":
    raise SystemExit(main())
