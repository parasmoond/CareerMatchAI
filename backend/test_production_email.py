"""Offline production email checks with a temporary account database."""
import asyncio
from datetime import datetime, timezone
import json
import os
import re
import unittest
from unittest.mock import patch

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.pool import StaticPool

from backend import auth, verification_email as mail
from backend.config import frontend_origin, validate_production
from backend.models import SignupCode, UsageCounter, User


SETTINGS = {
    "APP_ENV": "production", "FRONTEND_ORIGIN": "https://careers.example.com/",
    "JWT_SECRET": "offline-test-only-" * 3, "GEMINI_API_KEY": "offline",
    "POSTGRES_HOST": "db.example.com", "POSTGRES_DB": "fixture",
    "POSTGRES_USER": "fixture", "POSTGRES_PASSWORD": "fixture",
    "EMAIL_PROVIDER": "resend", "EMAIL_FROM": "accounts@example.com",
    "RESEND_API_KEY": "offline",
}


class ProductionSettingsTests(unittest.TestCase):
    def test_no_provider_key_needed_until_ai_enabled(self):
        settings = {**SETTINGS, "GEMINI_API_KEY": ""}
        validate_production(settings)
        with self.assertRaisesRegex(RuntimeError, "GEMINI_API_KEY"):
            validate_production({**settings, "GEMINI_DATA_USE_APPROVED": "1"})

    def test_origin(self):
        validate_production(SETTINGS)
        self.assertEqual(frontend_origin(SETTINGS), "https://careers.example.com")
        self.assertEqual(frontend_origin({}), "http://127.0.0.1:5173")
        for bad in ("", "https://your-frontend.invalid", "http://careers.example.com",
                    "https://localhost", "https://127.0.0.1", "https://user@host.example.com",
                    "https://host.example.com/reset", "https://host.example.com?x=1"):
            with self.subTest(bad=bad), self.assertRaisesRegex(RuntimeError, "FRONTEND_ORIGIN"):
                validate_production({**SETTINGS, "FRONTEND_ORIGIN": bad})

    def test_missing_settings_do_not_expose_secrets(self):
        with self.assertRaises(RuntimeError) as error:
            validate_production({**SETTINGS, "JWT_SECRET": "short-secret", "RESEND_API_KEY": ""})
        self.assertIn("JWT_SECRET", str(error.exception))
        self.assertIn("RESEND_API_KEY", str(error.exception))
        self.assertNotIn("short-secret", str(error.exception))

    def test_smtp_tls_modes(self):
        smtp = {"SMTP_HOST": "mail.example.com", "SMTP_USERNAME": "fixture",
                "SMTP_PASSWORD": "fixture", "SMTP_FROM": "accounts@example.com"}
        validate_production({**SETTINGS, **smtp, "EMAIL_PROVIDER": "smtp"})
        self.enterContext(patch.dict(os.environ, smtp, clear=True))
        start = self.enterContext(patch.object(mail.smtplib, "SMTP"))
        implicit = self.enterContext(patch.object(mail.smtplib, "SMTP_SSL"))
        mail.send_signup_code("tester@example.com", "012345")
        start.return_value.__enter__.return_value.starttls.assert_called_once()
        os.environ["SMTP_PORT"] = "465"
        mail.send_signup_code("tester@example.com", "012345")
        client = implicit.return_value.__enter__.return_value
        client.starttls.assert_not_called()
        client.send_message.assert_called_once()


class EmailFlowTests(unittest.TestCase):
    def setUp(self):
        # The reset email runs in a separate thread. Share the in-memory database.
        self.db = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
        self.addCleanup(self.db.dispose)
        for table in (User.__table__, SignupCode.__table__, UsageCounter.__table__):
            table.create(self.db)
        self.enterContext(patch("backend.usage.engine", self.db))
        self.enterContext(patch.object(auth, "engine", self.db))
        self.enterContext(patch.dict(os.environ, SETTINGS, clear=True))
        self.connection = self.enterContext(patch.object(mail, "HTTPSConnection")).return_value
        self.connection.getresponse.return_value.status = 200
        self.email = auth.SignupEmail(email="tester@example.com")

    def latest_email(self):
        request = self.connection.request.call_args
        self.assertEqual(request.args, ("POST", "/emails"))
        self.assertEqual(request.kwargs["headers"]["Authorization"], "Bearer offline")
        message = json.loads(request.kwargs["body"])
        self.assertEqual(message["to"], [self.email.email])
        return message["text"]

    def test_reset_only_emails_registered_accounts_with_same_public_reply(self):
        with self.db.begin() as db:
            db.execute(User.__table__.insert().values(email=self.email.email, password_hash="fixture"))
        unknown = auth.SignupEmail(email="unregistered@example.com")
        pending = BackgroundTasks()
        reply = auth.forgot_password(unknown, pending)
        self.assertFalse(pending.tasks)
        self.connection.request.assert_not_called()
        with self.db.connect() as db:
            self.assertIsNone(db.scalar(select(User.reset_digest)))

        registered = BackgroundTasks()
        self.assertEqual(reply, auth.forgot_password(self.email, registered))
        asyncio.run(registered())
        self.connection.request.assert_called_once()
        self.assertIn("/reset-password#token=", self.latest_email())

    def test_signup_and_single_use_reset(self):
        auth.request_signup_code(self.email)
        code = re.search(r"\b[0-9]{6}\b", self.latest_email()).group()
        old_password = "old password for testing"
        # SQLite returns timestamps without timezones, unlike PostgreSQL.
        with patch.object(auth, "datetime") as clock:
            clock.now.return_value = datetime.now(timezone.utc).replace(tzinfo=None)
            auth.register_account(auth.RegisterRequest(email=self.email.email, password=old_password,
                                                       code=code, signup_notice=auth.NOTICE_VERSION))
        pending = BackgroundTasks()
        auth.forgot_password(self.email, pending)
        asyncio.run(pending())
        match = re.search(r"https://careers\.example\.com/reset-password#token=([\w-]{43})\b", self.latest_email())
        self.assertIsNotNone(match)
        request = auth.ResetPasswordRequest(token=match.group(1), password="new password for testing")
        auth.reset_password(request)
        with self.assertRaises(HTTPException) as reused:
            auth.reset_password(request)
        self.assertEqual(reused.exception.status_code, 400)
        with self.db.connect() as db:
            row = db.execute(select(User.__table__)).mappings().one()
        self.assertIsNone(row["reset_digest"])
        self.assertEqual(row["session_version"], 1)
        self.assertFalse(auth.password_hasher.verify(old_password, row["password_hash"]))
        self.assertTrue(auth.password_hasher.verify(request.password.get_secret_value(), row["password_hash"]))

    def test_provider_failure_allows_retry(self):
        self.connection.getresponse.return_value.status = 503
        with self.assertRaises(HTTPException) as failed:
            auth.request_signup_code(self.email)
        self.assertEqual(failed.exception.status_code, 503)
        with self.db.begin() as db:
            self.assertIsNone(db.scalar(select(SignupCode.email)))
            db.execute(User.__table__.insert().values(email=self.email.email, password_hash="fixture"))
        pending = BackgroundTasks()
        auth.forgot_password(self.email, pending)
        with self.assertLogs(auth.reset_log, "ERROR"):
            asyncio.run(pending())
        with self.db.connect() as db:
            self.assertIsNone(db.execute(select(User.reset_digest)).scalar_one())
