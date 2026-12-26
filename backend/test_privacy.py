"""Synthetic accounts only. No provider, production storage or email access."""
import asyncio
from datetime import datetime, timedelta, timezone
import json
import os
import unittest
from unittest.mock import patch

from fastapi import HTTPException, Response
from pydantic import ValidationError
from sqlalchemy import create_engine, insert, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles, deregister

from backend import models as m, operations, privacy, usage
from backend.auth import RegisteredUser, password_hasher
from backend.http_security import ProductionHTTP


class PrivacyTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {"APP_ENV": "test"}, clear=True))
        self.db = create_engine("sqlite://")
        self.addCleanup(self.db.dispose)
        for module in (privacy, usage, operations):
            self.enterContext(patch.object(module, "engine", self.db))
        self.now = datetime.now(timezone.utc)
        self.user = RegisteredUser(id=1, email="one@example.org", created_at=self.now)
        self.password = "synthetic test password"
        self.action = privacy.Removal(password=self.password, confirmation="DELETE")
        compiles(JSONB, "sqlite")(lambda *args, **kwargs: "JSON")
        self.addCleanup(deregister, JSONB)
        with self.db.begin() as db:
            db.exec_driver_sql("PRAGMA foreign_keys=ON")
            m.Base.metadata.create_all(db)
            hashed = password_hasher.hash(self.password)
            for uid, name in [(1, "one"), (2, "two")]:
                db.execute(insert(m.User).values(id=uid, email=name+"@example.org", password_hash=hashed,
                           reset_digest="secret"+name, reset_expires_at=self.now+timedelta(days=uid-2)))
                db.execute(insert(m.ConfirmedResume).values(user_id=uid, content={"skills": [name]}))
                db.execute(insert(m.ResumeEmbedding).values(user_id=uid, model="fixture",
                           content_hash="private", embedding=[0.1]*768))
                db.execute(insert(m.AccountSettings).values(user_id=uid, photo=b"jpeg"))
                db.execute(insert(m.LearningRoadmap).values(id=uid, user_id=uid, title=name,
                           target_role="test", description="", duration_weeks=1,
                           daily_minutes=60, difficulty="beginner"))
                db.execute(insert(m.RoadmapTask).values(roadmap_id=uid, week_number=1, task_order=1,
                           title=name, description="", skill=name, task_type="learning",
                           estimated_minutes=20, learning_outcome="example"))

    def test_export_and_delete_are_scoped(self):
        response = privacy.export_data(privacy.Verification(password=self.password), self.user)
        self.assertIn("no-store", response.headers["cache-control"])
        for forbidden in (b"secret", b"password", b"two", b"digest", b"content_hash"):
            self.assertNotIn(forbidden, response.body)
        data = json.loads(response.body)
        self.assertEqual(data["roadmap_tasks"][0]["title"], "one")
        self.assertEqual(len(data["resume_embeddings"][0]["embedding"]), 768)
        self.assertEqual(privacy.delete_account(self.action, self.user).status_code, 204)
        with self.db.connect() as db:
            for column in (m.User.id, m.RoadmapTask.roadmap_id, m.ResumeEmbedding.user_id,
                           m.AccountSettings.user_id, m.ConfirmedResume.user_id):
                self.assertEqual(db.scalars(select(column)).all(), [2])

    def test_reauthentication_and_confirmation(self):
        for payload in ({"user_id": 2, "confirmation": "DELETE"}, {"confirmation": "yes"}, {}):
            with self.assertRaises(ValidationError):
                privacy.Removal(password=self.password, **payload)
        for endpoint in (privacy.export_data, privacy.delete_account):
            with self.assertRaises(HTTPException) as err:
                endpoint(privacy.Removal(password="wrong", confirmation="DELETE"), self.user)
            self.assertEqual(err.exception.status_code, 403)

    def test_opt_in_and_withdrawal(self):
        self.addCleanup(usage.actor.reset, usage.actor.set("user:1"))
        provider = self.enterContext(patch.object(usage, "urlopen"))
        self.assertIsNone(privacy.get_choice(self.user)["allowed"])
        with self.assertRaises(usage.UsageLimit):
            usage.gemini_json(None, timeout=1)
        provider.assert_not_called()
        privacy.set_choice(privacy.Choice(allowed=True, notice=usage.NOTICE_VERSION), self.user)
        provider.return_value.__enter__.return_value.read.return_value = b"{}"
        self.assertEqual(usage.gemini_json(None, timeout=1), {})
        privacy.set_choice(privacy.Choice(allowed=False, notice=usage.NOTICE_VERSION), self.user)
        with self.assertRaises(usage.UsageLimit):
            usage.gemini_json(None, timeout=1)
        provider.assert_called_once()

    def test_cleanup_keeps_fresh_records_and_saved_work(self):
        with self.db.begin() as db:
            for uid, hours in ((1, 25), (2, 2)):
                sent = self.now-timedelta(hours=hours)
                db.execute(insert(m.JobSearchInterest).values(user_id=uid, job_ids=[], searched_at=sent))
                db.execute(insert(m.SignupCode).values(email=str(uid), code_digest="fixture",
                           sent_at=sent, expires_at=sent+timedelta(hours=24)))
                db.execute(insert(m.RoadmapPreview).values(id=str(uid), user_id=uid, payload={},
                           expires_at=sent+timedelta(hours=24)))
        operations.cleanup()
        with self.db.connect() as db:
            for column in (m.JobSearchInterest.user_id, m.RoadmapPreview.user_id):
                self.assertEqual(db.scalars(select(column)).all(), [2])
            self.assertEqual(db.scalars(select(m.SignupCode.email)).all(), ["2"])
            self.assertEqual(db.scalars(select(m.RoadmapTask.roadmap_id).order_by(m.RoadmapTask.id)).all(), [1,2])
            self.assertIsNone(db.scalar(select(m.User.reset_digest).where(m.User.id == 1)))

    def test_heartbeat_states(self):
        def state():
            return operations.worker_health(Response())["workers"]["rules"]
        self.assertEqual(state(), "unknown")
        operations.record_run("rules", False)
        self.assertEqual(state(), "failed")
        operations.record_run("rules", True)
        self.assertEqual(state(), "ok")
        with patch.object(operations.time, "time", return_value=self.now.timestamp()+operations.STALE+5):
            self.assertEqual(state(), "stale")

    def test_private_failure_log(self):
        async def broken(scope, receive, send):
            raise ValueError("private-email")
        messages = []
        async def send(message):
            messages.append(message)
        scope = {"type":"http", "path":"/private-email", "headers":[]}
        with self.assertLogs("uvicorn.error", level="ERROR") as logs:
            asyncio.run(ProductionHTTP(broken)(scope, None, send))
        self.assertEqual(messages[0]["status"], 500)
        self.assertNotIn("private-email", str(logs.output) + str(messages))
