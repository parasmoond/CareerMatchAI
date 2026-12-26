"""Exercise the scheduled importer using synthetic feeds and an isolated database."""
import os
import unittest
from unittest.mock import patch

from fastapi import HTTPException, Response
from sqlalchemy import create_engine

from backend import import_india, scheduled_jobs


class CollectionTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.object(scheduled_jobs, "record_run"))
        self.enterContext(patch.dict(os.environ, {
            "APP_ENV": "production", "CRON_SECRET": "fixture",
            "APPROVED_JOB_SOURCES": "greenhouse:in:capco,linkedin,naukri,*",
        }, clear=True))
        self.db = create_engine("sqlite://")
        self.addCleanup(self.db.dispose)
        with self.db.begin() as conn:
            conn.connection.create_function("hashtext", 1, lambda key: 1)
            conn.connection.create_function("pg_try_advisory_xact_lock", 1, lambda key: 1)
            conn.exec_driver_sql("""CREATE TABLE jobs(id TEXT PRIMARY KEY, source TEXT,
                title TEXT, company TEXT, location TEXT, employment_type TEXT, work_mode TEXT,
                description TEXT, apply_url TEXT, active BOOLEAN, is_sample BOOLEAN,
                last_seen DATETIME, required_skills TEXT, preferred_skills TEXT,
                evidence_criteria TEXT)""")
        self.enterContext(patch.object(import_india, "engine", self.db))
        self.download = self.enterContext(patch.object(import_india, "fetch_json"))

    def run_collection(self, status=200):
        response = Response()
        result = scheduled_jobs.scheduled_batch("collect", response, "Bearer fixture")
        self.assertEqual(response.status_code, status)
        return result

    def feed(self, *ids):
        return {"jobs": [dict(id=i, title=f"Engineer {i}", location={"name": "Pune"},
                              absolute_url=f"https://example.com/{i}", content="Work") for i in ids]}

    def test_unapproved_or_unauthorized(self):
        with self.assertRaises(HTTPException) as denied:
            scheduled_jobs.scheduled_batch("collect", Response(), "Bearer wrong")
        self.assertEqual(denied.exception.status_code, 401)
        os.environ["APPROVED_JOB_SOURCES"] = "linkedin,naukri,*"
        self.assertEqual(self.run_collection()["refreshed"], {})
        self.download.assert_not_called()

    def test_repeated_import_and_partial_failure(self):
        self.download.return_value = self.feed(1, 2)
        self.assertEqual(self.run_collection()["refreshed"], {"greenhouse:in:capco": 2})
        self.download.assert_called_once()
        self.run_collection()
        os.environ["APPROVED_JOB_SOURCES"] += ",ashby:in:sarvam"
        self.download.side_effect = [TimeoutError(), self.feed(2, 3)]
        self.assertEqual(self.run_collection(503)["failed"], {"ashby:in:sarvam": "TimeoutError"})
        os.environ["APPROVED_JOB_SOURCES"] = "greenhouse:in:capco"
        self.download.side_effect = [self.feed(), {**self.feed(3), "meta": {"total": 10}}]
        self.run_collection(503)
        self.run_collection(503)
        with self.db.connect() as conn:
            self.assertEqual(conn.exec_driver_sql("SELECT title,active FROM jobs ORDER BY title").all(),
                             [("Engineer 1", 0), ("Engineer 2", 1), ("Engineer 3", 1)])

    def test_other_approved_providers(self):
        os.environ["APPROVED_JOB_SOURCES"] = "lever:zoox,arbeitnow:uk"
        with patch("backend.import_lever.refresh", return_value=3), \
             patch("backend.import_employers.refresh", return_value=8):
            self.assertEqual(self.run_collection()["refreshed"], {"lever:zoox": 3, "arbeitnow:uk": 8})
        self.download.assert_not_called()
