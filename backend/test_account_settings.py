"""Offline checks for account isolation and thumbnail handling."""
import base64
from datetime import datetime, timezone
from io import BytesIO
import unittest
from unittest.mock import patch

from fastapi import HTTPException, Response
from PIL import Image
from pydantic import ValidationError
from sqlalchemy import create_engine

from backend import account_settings as accounts
from backend.auth import RegisteredUser
from backend.models import AccountSettings


def sample(size=(480, 480), fmt="JPEG"):
    stream = BytesIO()
    Image.new("RGB", size, "navy").save(stream, fmt, comment=b"private")
    return base64.b64encode(stream.getvalue()).decode()


class AccountSettingsTests(unittest.TestCase):
    def setUp(self):
        db = create_engine("sqlite://")
        AccountSettings.__table__.create(db)
        self.addCleanup(db.dispose)
        self.enterContext(patch.object(accounts, "engine", db))
        self.users = [RegisteredUser(id=i, email=f"demo{i}@example.org",
                                     created_at=datetime.now(timezone.utc)) for i in (1, 2)]

    def test_private_photo_lifecycle(self):
        one, two = self.users
        response = Response()
        accounts.edit_account(accounts.Changes(photo=sample()), response, one)
        self.assertEqual(response.headers["cache-control"], "private, no-store")
        self.assertIsNone(accounts.read_account(Response(), two).photo)
        changed = accounts.edit_account(accounts.Changes(display_name=" Avery "), Response(), one)
        photo = base64.b64decode(changed.photo)
        self.assertNotIn(b"private", photo)
        self.assertEqual(Image.open(BytesIO(photo)).size, (384, 384))
        removed = accounts.edit_account(accounts.Changes(photo=None), Response(), one)
        self.assertIsNone(removed.photo)
        self.assertEqual(removed.display_name, "Avery")

    def test_invalid_crops(self):
        for raw in ("broken", sample((513, 513)), sample((40, 40)), sample((200, 201)), sample(fmt="PNG")):
            with self.assertRaises(HTTPException):
                accounts.clean_photo(raw)
        for body in ({"user_id": 2}, {"display_name": " "}, {"photo": "a"*512001}):
            with self.assertRaises(ValidationError):
                accounts.Changes(**body)
