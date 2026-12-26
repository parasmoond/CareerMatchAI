"""Offline checks for shared quotas. No live requests or credentials."""
import asyncio
from io import BytesIO
import json
import os
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request

import jwt
from fastapi import Depends, FastAPI
from sqlalchemy import create_engine, select
from sqlalchemy.pool import StaticPool

from backend import usage
from backend.models import UsageCounter, User
from backend.prepare_job_rules import request_structured, CoverageReview


class UsageTests(unittest.TestCase):
    def setUp(self):
        self.db = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
        self.addCleanup(self.db.dispose)
        UsageCounter.__table__.create(self.db)
        self.enterContext(patch.object(usage, "engine", self.db))
        self.enterContext(patch.dict(os.environ, {
            "APP_ENV": "production", "GEMINI_API_KEY": "fake", "JWT_SECRET": "x"*40,
            "GEMINI_DATA_USE_APPROVED": "1",
            "AI_DAILY_CENTS": "100", "AI_WORKER_DAILY_CENTS": "25", "AUTH_PER_MINUTE": "1",
            "API_PER_MINUTE": "2", "AI_PER_USER_MINUTE": "1",
        }, clear=True))
        self.provider = self.enterContext(patch.object(usage, "urlopen"))
        self.request = Request("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", data=b"{}")

    def test_missing_data_approval_blocks_before_budget_or_network(self):
        del os.environ["GEMINI_DATA_USE_APPROVED"]
        with self.assertRaises(usage.UsageLimit) as denied:
            usage.gemini_json(self.request, timeout=1)
        self.assertEqual(denied.exception.status_code, 503)
        self.provider.assert_not_called()
        self.assertEqual(self.counts(), {})

    def counts(self):
        with self.db.connect() as conn:
            return dict(conn.execute(select(UsageCounter.bucket, UsageCounter.amount)).all())

    def test_reconcile_usage_and_reset_at_midnight(self):
        self.provider.return_value = BytesIO(b'{"usageMetadata":{"promptTokenCount":100,"totalTokenCount":130}}')
        with patch("backend.usage.time.time", return_value=86399):
            usage.gemini_json(self.request, timeout=2)
            self.assertEqual(json.loads(self.request.data)["generationConfig"]["maxOutputTokens"], 8192)
            self.assertEqual(self.counts(), {"budget:all": 105000, "budget:worker": 105000})
            with self.assertRaises(usage.UsageLimit) as blocked:
                usage.reserve([("budget:all", 86400, 1, 105000)])
            self.assertEqual(blocked.exception.headers["Retry-After"], "1")
        with patch("backend.usage.time.time", return_value=86400):
            usage.reserve([("budget:all", 86400, 1, 105000)])

    def test_denied_worker_rolls_back_total_and_blocks_provider(self):
        os.environ["AI_WORKER_DAILY_CENTS"] = "0"
        with self.assertRaises(usage.UsageLimit):
            usage.gemini_json(self.request, timeout=1)
        self.provider.assert_not_called()
        self.assertEqual(self.counts(), {})

    def test_retry_reserves_again_before_send(self):
        os.environ["AI_DAILY_CENTS"] = "6"  # Enough for one structured reservation.
        self.provider.side_effect = HTTPError("mock", 503, "mock", {}, None)
        with patch("backend.prepare_job_rules.time.sleep"), self.assertRaises(usage.UsageLimit):
            request_structured("instructions", "fixture", CoverageReview)
        self.provider.assert_called_once()
        self.assertGreater(self.counts()["budget:all"], 0)

    def test_unpriced_model_blocked(self):
        with self.assertRaises(usage.UsageLimit):
            usage.gemini_json(Request("https://example.com/models/other:generateContent", data=b"{}"), timeout=1)
        self.provider.assert_not_called()

    def test_api_context_isolated_per_account_and_auth_peer(self):
        User.__table__.create(self.db)
        with self.db.begin() as db:
            for i in (1, 2):
                db.execute(User.__table__.insert().values(id=i, email=f"test{i}@example.org",
                           password_hash="fixture", ai_allowed=True, ai_notice=usage.NOTICE_VERSION))
        app = FastAPI(dependencies=[Depends(usage.request_limits)])

        @app.get("/ai")
        def call():
            return usage.gemini_json(self.request, timeout=3)

        @app.post("/auth/login")
        def login():
            return {}

        @app.get("/health/live")
        def live():
            return {}

        async def send(path, user):
            token = jwt.encode({"sub":str(user), "iat":1, "exp":4000000000}, os.environ["JWT_SECRET"])
            scope = {"type":"http", "path":path, "query_string":b"", "client":("192.0.2.1", 80),
                     "method":"POST" if path.startswith("/auth") else "GET",
                     "headers":[(b"authorization", ("Bearer "+token).encode())]}
            messages = []
            async def capture(message):
                messages.append(message)
            await app(scope, None, capture)
            return messages[0]

        with patch("backend.usage.time.time", return_value=1000):
            self.provider.side_effect = [BytesIO(b"{}"), BytesIO(b"{}")]
            self.assertEqual(asyncio.run(send("/ai", 1))["status"], 200)
            self.assertEqual(asyncio.run(send("/ai", 1))["status"], 429)
            self.assertEqual(asyncio.run(send("/ai", 2))["status"], 200)
            self.assertNotIn("budget:worker", self.counts())
            self.assertEqual(asyncio.run(send("/auth/login", 1))["status"], 200)
            denied = asyncio.run(send("/auth/login", 2))
            self.assertEqual(denied["status"], 429)
            self.assertEqual(dict(denied["headers"])[b"retry-after"], b"20")
            self.assertEqual(asyncio.run(send("/health/live", 2))["status"], 200)
            self.assertEqual(self.provider.call_count, 2)
