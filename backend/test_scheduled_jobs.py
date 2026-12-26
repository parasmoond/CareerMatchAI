import os
import unittest
from unittest.mock import patch

from fastapi import HTTPException, Response
from backend import scheduled_jobs as jobs


class ScheduleTests(unittest.TestCase):
    def setUp(self):
        self.record = self.enterContext(patch.object(jobs, "record_run"))
        self.enterContext(patch.dict(os.environ, {
            "APP_ENV": "production", "CRON_SECRET": "fixture", "GEMINI_API_KEY": "fake",
            "GEMINI_DATA_USE_APPROVED": "1", "AI_DAILY_CENTS": "100",
            "AI_WORKER_DAILY_CENTS": "25", "JOB_PREP_DAILY_LIMIT": "10",
            "JOB_EMBED_DAILY_LIMIT": "30",
        }, clear=True))
        self.batch = self.enterContext(patch.object(jobs.worker, "batch"))

    def test_closed_by_default(self):
        for token in ("", "Bearer invalid"):
            with self.assertRaises(HTTPException) as err:
                jobs.scheduled_batch("rules", Response(), token)
            self.assertEqual(err.exception.status_code, 401)
        os.environ["AI_WORKER_DAILY_CENTS"] = "0"
        self.record.assert_not_called()
        with self.assertRaises(HTTPException):
            jobs.scheduled_batch("rules", Response(), "Bearer fixture")
        self.batch.assert_not_called()
        self.record.assert_called_once_with("rules", False)

    def test_runs_with_worker_limits_and_restores_request(self):
        def run(embedding, requested, cap, stop):
            self.assertEqual(cap, 30 if embedding else 10)
            self.assertEqual(requested, cap)
            self.assertFalse(stop.is_set())
            self.assertIsNone(jobs.actor.get())
            self.assertIsNotNone(jobs.worker_deadline.get())
            return {"embed:saved" if embedding else "saved": 1}

        self.batch.side_effect = run
        self.addCleanup(jobs.actor.reset, jobs.actor.set("peer:test"))
        for stage in ("rules", "embeddings"):
            result = jobs.scheduled_batch(stage, Response(), "Bearer fixture")
            self.assertEqual(result["attempts"], 1)
            self.assertEqual(jobs.actor.get(), "peer:test")
            self.assertIsNone(jobs.worker_deadline.get())
