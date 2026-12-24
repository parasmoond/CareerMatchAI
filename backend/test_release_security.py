"""Offline production boundary tests. No external service calls."""
import asyncio
import os
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from sqlalchemy import create_engine, select

from backend import import_boards, import_employers, import_india, import_lever, roadmap_storage
from backend.config import database_tls
from backend.http_security import ProductionHTTP, private_validation_error
from backend.job_search import active_filters
from backend.models import Job
from backend.source_policy import publication_filters, require_source


class PublicationTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {"APP_ENV": "production"}, clear=True))

    def test_no_network_or_database_for_disabled_imports(self):
        os.environ["APPROVED_JOB_SOURCES"] = "linkedin,naukri,*,ashby:in:other"
        for importer, function, args in [
            (import_boards, import_boards.search_boards, ("engineer", None, "linkedin", 10)),
            (import_boards, import_boards.fetch, ("naukri", "engineer", None, 10)),
            (import_india, import_india.refresh, ("sarvam", "Sarvam")),
            (import_india, import_india.refresh, ("capco", "Capco")),
            (import_lever, import_lever.refresh, ("zoox", "Zoox")),
            (import_employers, import_employers.refresh, ("uk", "www.arbeitnow.co.uk")),
        ]:
            with self.subTest(args=args), patch.object(importer, "engine") as db:
                with self.assertRaises(PermissionError):
                    function(*args)
                db.begin.assert_not_called()

    def test_existing_jobs_and_worker_filters(self):
        db = create_engine("sqlite://")
        self.addCleanup(db.dispose)
        with db.begin() as conn:
            conn.exec_driver_sql("CREATE TABLE jobs(id int, source text, apply_url text, active bool, is_sample bool)")
            conn.exec_driver_sql("""INSERT INTO jobs VALUES
                (1,'lever:example','https://example.org',1,0),
                (2,'linkedin','https://example.org',1,0),
                (3,NULL,'https://example.org',1,0),
                (4,'lever:example','javascript:void(0)',1,0),
                (5,'lever:example','https://example.org',1,1),
                (6,'lever:example2','https://example.org',1,0)""")
            def ids(filters):
                return conn.scalars(select(Job.id).where(*filters)).all()
            self.assertEqual(ids(active_filters()), [])
            os.environ["APPROVED_JOB_SOURCES"] = "lever:example,linkedin,*"
            require_source("lever:example")
            self.assertEqual(ids(active_filters()), [1])
            self.assertEqual(ids(publication_filters()), [1])
            os.environ["APPROVED_JOB_SOURCES"] = ""
            self.assertEqual(ids(publication_filters()), [])
            os.environ["APP_ENV"] = "development"
            self.assertEqual(publication_filters(), ())
            os.environ["RAILWAY_ENVIRONMENT_ID"] = "hosted"
            self.assertEqual(ids(active_filters()), [])
            os.environ["PGSSLMODE"] = "disable"
            self.assertEqual(database_tls(os.environ)["sslmode"], "verify-full")

    def test_another_account_cannot_edit_read_or_delete_a_plan(self):
        db = create_engine("sqlite://")
        self.addCleanup(db.dispose)
        with db.begin() as conn:
            conn.exec_driver_sql("""CREATE TABLE learning_roadmaps(id int, user_id int, status text,
                job_id text, title text, target_role text, description text, analysis_snapshot text,
                existing_skills text, missing_skills text, duration_weeks int, daily_minutes int,
                difficulty text, created_at text, updated_at text)""")
            conn.exec_driver_sql("INSERT INTO learning_roadmaps(id,user_id) VALUES (14,1)")
        stranger = SimpleNamespace(id=2)
        progress = roadmap_storage.TaskProgressRequest(completed=True)
        with patch.object(roadmap_storage, "engine", db):
            for fn, args in [(roadmap_storage.get_roadmap_details, (14,)),
                             (roadmap_storage.update_task_progress, (14, 1, progress)),
                             (roadmap_storage.delete_roadmap, (14,))]:
                with self.assertRaises(HTTPException) as denied:
                    fn(*args, stranger)
                self.assertEqual(denied.exception.status_code, 404)
            self.assertEqual(roadmap_storage.delete_roadmap(14, SimpleNamespace(id=1)).status_code, 204)


class ResponseTests(unittest.TestCase):
    def send(self, chunks, length=None):
        app = FastAPI(openapi_url=None)
        app.add_middleware(ProductionHTTP)
        app.add_exception_handler(RequestValidationError, private_validation_error)

        @app.post("/submit")
        def receive_body(payload: dict[str, int]):
            return payload

        headers = [(b"content-type", b"application/json")]
        if length:
            headers.append((b"content-length", length))
        scope = {"type":"http", "path":"/submit", "query_string":b"", "method":"POST", "headers":headers}
        messages = []

        async def capture(message):
            messages.append(message)

        async def receive():
            return {"type":"http.request", "body":chunks.pop(0), "more_body":bool(chunks)}

        asyncio.run(app(scope, receive, capture))
        self.assertEqual(dict(messages[0]["headers"])[b"cache-control"], b"no-store")
        return messages[0]["status"], messages[1]["body"]

    def test_no_echo(self):
        status, body = self.send([b'{"password":"fixture-secret"}'])
        self.assertEqual(status, 422)
        self.assertNotIn(b"fixture-secret", body)
        self.assertEqual(self.send([b'{"ok":1}'])[0], 200)

    def test_oversized_requests(self):
        self.assertEqual(self.send([], b"5000000")[0], 413)
        self.assertEqual(self.send([b"a"*600000, b"b"*600000])[0], 413)
