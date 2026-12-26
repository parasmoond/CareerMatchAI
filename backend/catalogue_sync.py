"""Bounded feed downloads and atomic, source-scoped catalogue refreshes."""
import json
import ssl
import time
from datetime import datetime, timezone
from urllib.request import HTTPRedirectHandler, HTTPSHandler, Request, build_opener

import certifi
from sqlalchemy import select, text, update
from sqlalchemy.dialects.postgresql import insert

from backend.models import Job
from backend.source_policy import require_source


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def fetch_json(url, deadline=None):
    timeout = 35
    if deadline is not None:
        timeout = min(timeout, deadline - time.monotonic())
        if timeout < 1:
            raise TimeoutError("Feed window ended.")
    request = Request(url, headers={"Accept": "application/json", "User-Agent": "CareerMatchAI/1.0"})
    tls = HTTPSHandler(context=ssl.create_default_context(cafile=certifi.where()))
    with build_opener(NoRedirect, tls).open(request, timeout=timeout) as response:
        if response.status != 200:
            raise ValueError("Incomplete response")
        return json.load(response)


def sync_feed(engine, source, download, *, full=True, deadline=None):
    require_source(source)
    started = datetime.now(timezone.utc)
    # Do not hold a database transaction during a network request.
    rows = list(download())
    if not rows or any(r["source"] != source or not r["title"].strip()
                       or not r["description"].strip() or not r["id"].startswith(source + ":")
                       for r in rows):
        raise ValueError("Empty or invalid feed. Previous listings preserved.")
    if deadline is not None and time.monotonic() >= deadline:
        raise TimeoutError("Feed window ended.")

    with engine.begin() as conn:
        if not conn.scalar(text("SELECT pg_try_advisory_xact_lock(hashtext(:source))"), {"source": source}):
            raise RuntimeError("Refresh in progress")
        if conn.scalar(select(Job.id).where(Job.source == source, Job.last_seen >= started).limit(1)):
            raise RuntimeError("Newer refresh already saved")
        for start in range(0, len(rows), 150):
            if deadline is not None and time.monotonic() >= deadline:
                raise TimeoutError("Feed window ended.")
            batch = [dict(r, last_seen=started, active=True, is_sample=False) for r in rows[start:start + 150]]
            stmt = insert(Job).values(batch)
            fields = {key: stmt.excluded[key] for key in batch[0]
                      if key not in {"id", "source", "required_skills", "preferred_skills", "evidence_criteria"}}
            conn.execute(stmt.on_conflict_do_update(index_elements=[Job.id], set_=fields,
                                                    where=Job.source == source))
        if full:
            conn.execute(update(Job).where(
                Job.source == source, Job.active.is_(True),
                Job.last_seen.is_(None) | (Job.last_seen < started),
            ).values(active=False))
    return len(rows)
