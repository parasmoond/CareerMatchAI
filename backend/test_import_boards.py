"""Offline checks for board imports. No live credentials or requests needed."""
from contextlib import redirect_stderr, redirect_stdout
from datetime import datetime, timedelta, timezone
from io import StringIO
import unittest
from unittest.mock import Mock, patch

from sqlalchemy import create_engine, text

from backend import import_boards as boards, import_india


LINKEDIN = dict(site="linkedin", title="Engineering Intern", company="Example",
                job_url="https://in.linkedin.com/jobs/view/engineering-intern-123?trk=abc",
                location="Pune, India", description="<p>Build <b>software</b>.</p>",
                job_type=float("nan"))
NAUKRI = dict(LINKEDIN, site="naukri", job_type="fulltime", title="Engineer",
              job_url="https://www.naukri.com/job-listings-engineer-example-pune-00123",
              work_from_home_type="Hybrid")


class ImportTests(unittest.TestCase):
    def test_normalization(self):
        li = boards.normalize("linkedin", LINKEDIN)
        self.assertEqual(li["id"], "linkedin:123")
        self.assertEqual(li["apply_url"], "https://www.linkedin.com/jobs/view/123")
        self.assertEqual(li["description"], "Build software.")
        self.assertEqual(li["employment_type"], "Internship")
        nk = boards.normalize("naukri", NAUKRI)
        self.assertEqual(nk["id"], "naukri:00123")
        self.assertEqual(nk["employment_type"], "Full Time")
        self.assertEqual(nk["work_mode"], "Hybrid")

    def test_reject_invalid_listings(self):
        for changes in [dict(site="naukri"), dict(description=float("nan")),
                        dict(location="Indiana, US"), dict(company=""),
                        dict(job_url="https://linkedin.com.example.org/jobs/view/1"),
                        dict(job_url="https://linkedin.com/redirect/123")]:
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                boards.normalize("linkedin", dict(LINKEDIN, **changes))

    def test_preview_deduplicates_and_never_saves(self):
        output = StringIO()
        with patch("sys.argv", ["import_india", "--query", "engineer", "--preview"]), \
             patch.object(boards, "fetch", side_effect=[[LINKEDIN, LINKEDIN], [NAUKRI]]), \
             patch.object(boards, "save") as save, redirect_stdout(output):
            self.assertEqual(import_india.main(), 0)
        save.assert_not_called()
        self.assertEqual(output.getvalue().count("linkedin.com/jobs/view/123"), 1)
        self.assertIn(NAUKRI["job_url"], output.getvalue())

    def test_connector_passes_location_and_detects_errors(self):
        connector = Mock()
        frame = connector.scrape_jobs.return_value
        frame.attrs = {}
        frame.head.return_value.to_dict.return_value = [LINKEDIN]
        with patch.dict("sys.modules", {"jobspy": connector}):
            self.assertEqual(boards.fetch("linkedin", "engineer", "Pune, India", 2), [LINKEDIN])
            self.assertEqual(connector.scrape_jobs.call_args.kwargs["location"], "Pune, India")
            frame.attrs = {"errors": {"naukri": "unavailable"}}
            with self.assertRaises(RuntimeError):
                boards.fetch("naukri", "engineer", "Pune, India", 2)
            self.assertEqual(connector.scrape_jobs.call_args.kwargs["location"], "Pune")

    def test_one_board_can_fail_without_losing_the_other(self):
        with patch.object(boards, "fetch", side_effect=[TimeoutError(), [NAUKRI]]), \
             patch.object(boards, "save", return_value=1) as save, \
             redirect_stdout(StringIO()), redirect_stderr(StringIO()):
            self.assertEqual(boards.search_boards("engineer", "", "both", 5), 1)
        save.assert_called_once()
        self.assertEqual([job["id"] for job in save.call_args.args[0]], ["naukri:00123"])

    def test_update_preserves_unseen_and_prepared_jobs(self):
        db = create_engine("sqlite://")
        self.addCleanup(db.dispose)
        with db.begin() as conn:
            conn.execute(text("""CREATE TABLE jobs (
                id TEXT PRIMARY KEY, source TEXT, title TEXT, company TEXT, location TEXT,
                employment_type TEXT, work_mode TEXT, description TEXT, apply_url TEXT,
                active BOOLEAN, is_sample BOOLEAN, last_seen DATETIME, required_skills TEXT,
                preferred_skills TEXT, evidence_criteria TEXT DEFAULT '{}')"""))
        now = datetime.now(timezone.utc)
        job = boards.normalize("linkedin", LINKEDIN)
        with patch.object(boards, "engine", db):
            other = dict(job, id="linkedin:456")
            self.assertEqual(boards.save([job, other], now), 2)
            with db.begin() as conn:
                conn.execute(text("UPDATE jobs SET evidence_criteria = 'prepared'"))
            self.assertEqual(boards.save([dict(job, title="New")], now + timedelta(seconds=1)), 1)
            self.assertEqual(boards.save([job, other], now), 1)
            self.assertEqual(boards.save([job], now), 0)
        with db.connect() as conn:
            rows = conn.execute(text("SELECT title, evidence_criteria FROM jobs WHERE active ORDER BY id")).all()
        self.assertEqual(rows, [("New", "prepared"), (job["title"], "prepared")])
