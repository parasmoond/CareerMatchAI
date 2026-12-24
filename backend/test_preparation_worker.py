"""Offline smoke tests. Only an in-memory SQLite fixture and simulated model calls."""
from datetime import datetime, timedelta
import hashlib
from threading import Event
import unittest
from unittest.mock import patch

from sqlalchemy import create_engine, event, insert, select, text, update

from backend import job_search
from backend import preparation_worker as worker
from backend.eligibility import ParsedJob
from backend.models import Job, JobEmbedding, JobSearchInterest


class CoverageTests(unittest.TestCase):
    def setUp(self):
        db = create_engine("sqlite://")
        self.addCleanup(db.dispose)
        self.db = db
        self.stop = Event()
        self.clock = datetime(2026, 1, 1, 9)
        self.swap(worker, "now_utc", lambda: self.clock)
        self.swap(worker, "engine", db)
        self.swap(job_search, "engine", db)
        self.swap(job_search, "embed", return_value=[0.01] * 768)
        self.extract = self.swap(worker, "extract", return_value=ParsedJob(
            complete=True, roles=["software"], level="entry", gates=[], criteria=[]))

        # Emulate PostgreSQL-only functions. This tests selection and accounting, not real locking.
        @event.listens_for(db, "connect")
        def register(conn, _):
            conn.create_function("pg_try_advisory_xact_lock", 1, lambda key: 1)
            conn.create_function("md5", 1, lambda value: hashlib.md5(value.encode()).hexdigest())

        @event.listens_for(db, "before_cursor_execute", retval=True)
        def adapt(conn, cursor, sql, params, context, many):
            return sql.replace("left(jobs.description, ", "substr(jobs.description, 1, "), params

        with db.begin() as conn:
            for ddl in (
                "jobs(id TEXT PRIMARY KEY, title TEXT, description TEXT, company TEXT, "
                "location TEXT, active BOOLEAN, is_sample BOOLEAN, apply_url TEXT, "
                "evidence_criteria TEXT, last_seen DATETIME)",
                "job_embeddings(job_id TEXT PRIMARY KEY, content_hash TEXT, model TEXT, embedding TEXT)",
                "candidate_profiles(target_role TEXT, matching_preferences TEXT)",
                "job_search_interest(user_id INTEGER, job_ids TEXT, searched_at DATETIME)",
                "preparation_attempts(id INTEGER PRIMARY KEY, job_id TEXT, state TEXT, "
                "started_at DATETIME, fingerprint TEXT)",
            ):
                conn.execute(text("CREATE TABLE " + ddl))
            for key in "abcd":
                conn.execute(insert(Job).values(
                    id=key, title="Role " + key, description="Build tools", company="Demo",
                    location="India", active=key != "c", is_sample=key == "d",
                    apply_url="https://example.org/" + key, evidence_criteria={},
                ))

    def swap(self, obj, attr, *args, **kwargs):
        replacement = patch.object(obj, attr, *args, **kwargs)
        self.addCleanup(replacement.stop)
        return replacement.start()

    def batch(self, embed=False, count=10, cap=10, preview=False):
        return worker.batch(embed, count, cap, self.stop, preview=preview)

    def test_untargeted_backlog_and_changed_description(self):
        self.assertEqual(worker.coverage()["active"], 2)
        self.assertEqual(self.batch(), {"saved": 2})
        self.assertEqual(self.batch(True), {"embed:saved": 2})
        self.assertEqual(worker.coverage()["both"], 2)
        self.assertFalse(self.batch())
        self.assertFalse(self.batch(True))
        with self.db.begin() as conn:
            conn.execute(update(Job).where(Job.id == "a").values(description="New requirements"))
        self.assertEqual(worker.coverage()["both"], 1)
        self.assertEqual(self.batch(), {"saved": 1})
        self.assertEqual(self.batch(True), {"embed:saved": 1})

    def test_exhausted_budget_pauses_lane_until_tomorrow(self):
        self.extract.side_effect = worker.UsageLimit(429, "Daily budget reached")
        self.assertEqual(self.batch(), {"budget": 1})
        self.assertFalse(self.batch())
        self.extract.assert_called_once()
        self.clock += timedelta(days=1)
        self.extract.side_effect = None
        self.assertEqual(self.batch(), {"saved": 2})

    def test_recent_search_first_then_ready_first(self):
        with self.db.begin() as conn:
            conn.execute(insert(JobSearchInterest).values(
                user_id=1, searched_at=self.clock, job_ids=["b"]))
        self.batch(count=1)
        self.extract.assert_called_once_with("Role b", "Build tools")
        self.batch(True, count=1)
        with self.db.connect() as conn:
            self.assertEqual(conn.scalar(select(JobEmbedding.job_id)), "b")

    def test_shared_daily_caps_and_independent_embeddings(self):
        self.assertEqual(self.batch(cap=1), {"saved": 1})
        self.assertFalse(self.batch(cap=1))
        self.assertEqual(self.batch(True, cap=2), {"embed:saved": 2})
        self.assertEqual(worker.coverage()["both"], 1)
        self.clock += timedelta(days=1)
        self.assertEqual(self.batch(cap=1), {"saved": 1})

    def test_incomplete_cooldown_and_preview(self):
        self.batch(preview=True)
        self.batch(True, preview=True)
        self.extract.assert_not_called()
        job_search.embed.assert_not_called()
        with self.db.connect() as conn:
            self.assertEqual(conn.scalar(text("SELECT count(*) FROM preparation_attempts")), 0)
        self.extract.return_value.complete = False
        self.assertEqual(self.batch(), {"incomplete": 2})
        self.assertEqual(worker.coverage()["ready"], 0)
        self.assertFalse(self.batch())
        self.clock += timedelta(days=8)
        self.assertEqual(self.batch(), {"incomplete": 2})

    def test_provider_cooldown_across_midnight_and_invalid_quote(self):
        self.clock = self.clock.replace(hour=23, minute=50)
        self.extract.side_effect = TimeoutError()
        self.assertEqual(self.batch(), {"provider_error": 1})
        self.clock += timedelta(minutes=15)
        self.assertFalse(self.batch())
        self.clock += timedelta(hours=1)
        self.extract.side_effect = ValueError("Bad quotation")
        self.assertEqual(self.batch(), {"failed": 2})
        self.assertFalse(self.batch())
        self.assertEqual(worker.coverage()["ready"], 0)

    def test_unavailable_embedding_does_not_disable_rules(self):
        job_search.embed.side_effect = job_search.EmbeddingUnavailable("offline")
        self.assertEqual(self.batch(True), {"embed:error": 1})
        self.assertFalse(self.batch(True))
        self.assertEqual(self.batch(), {"saved": 2})
        self.assertEqual(worker.coverage()["both"], 0)

    def test_reservations_and_zero_limits(self):
        self.assertFalse(self.batch(cap=0))
        self.assertFalse(self.batch(True, cap=0))
        claim = worker.reserve("a", False, 10)
        self.assertIsNotNone(claim)
        self.assertIsNone(worker.reserve("b", False, 10))
        self.assertEqual(worker.process(claim, False), "saved")
        self.assertIsNone(worker.reserve("a", False, 10))

    def test_job_changed_during_extraction(self):
        def change(title, description):
            with self.db.begin() as conn:
                conn.execute(update(Job).where(Job.title == title).values(description="Changed"))
            return self.extract.return_value
        self.extract.side_effect = change
        self.assertEqual(self.batch(count=1), {"stale": 1})
        self.assertEqual(worker.coverage()["ready"], 0)


if __name__ == "__main__":
    unittest.main()
