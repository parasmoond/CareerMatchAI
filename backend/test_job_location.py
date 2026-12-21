"""Local ranking tests with an in-memory catalogue and no external requests."""
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from sqlalchemy import create_engine, insert, text, true

from backend import jobs, job_search
from backend.eligibility import fingerprint
from backend.job_location import locality
from backend.models import CandidateProfile, ConfirmedResume, Job


class LocationTests(unittest.TestCase):
    def setUp(self):
        self.db = create_engine("sqlite://")
        self.addCleanup(self.db.dispose)
        replacement = patch.object(jobs, "engine", self.db)
        replacement.start()
        self.addCleanup(replacement.stop)
        self.user = SimpleNamespace(id=1)
        with self.db.begin() as conn:
            for table in (
                "jobs(id TEXT PRIMARY KEY, title TEXT, description TEXT, company TEXT, location TEXT,"
                " active BOOLEAN, is_sample BOOLEAN, apply_url TEXT, source TEXT, work_mode TEXT,"
                " employment_type TEXT, required_skills TEXT, preferred_skills TEXT,"
                " evidence_criteria TEXT, last_seen DATETIME)",
                "candidate_profiles(user_id INTEGER PRIMARY KEY, target_role TEXT,"
                " preferred_location TEXT, matching_preferences TEXT)",
                "confirmed_resumes(user_id INTEGER PRIMARY KEY, content TEXT)",
                "job_feedback(user_id INTEGER, job_id TEXT, vote INTEGER, roles TEXT)",
                "saved_jobs(user_id INTEGER, job_id TEXT, saved_at DATETIME)",
                "job_search_interest(user_id INTEGER PRIMARY KEY, job_ids TEXT, searched_at DATETIME)",
            ):
                conn.execute(text("CREATE TABLE " + table))
            conn.execute(insert(CandidateProfile).values(user_id=1, matching_preferences={
                "roles": ["backend"], "levels": ["entry"]}))
            conn.execute(insert(ConfirmedResume).values(user_id=1, content={"projects": ["Built REST APIs"]}))
            for key, location in enumerate(["London", "Indiana, USA", "Mumbai, India",
                                            "Bangalore", "Pune, India", "Pune, India"]):
                rule = dict(complete=True, roles=["backend"], level="senior" if key == 5 else "entry",
                            gates=[], criteria=[dict(group="work", concepts=["REST APIs"], quote="Build REST APIs")])
                conn.execute(insert(Job).values(
                    id=str(key), title="Backend", company="Example", description="Build REST APIs",
                    location=location, active=True, is_sample=False, employment_type="Full Time",
                    work_mode="Office", apply_url="https://example.org", required_skills=[], preferred_skills=[],
                    evidence_criteria={"fingerprint": fingerprint("Backend", "Build REST APIs"), "rules": rule}))
                conn.execute(text("INSERT INTO saved_jobs VALUES (1,:id,:time)"), dict(id=str(key), time=6-key))

    def test_time_zone_including_legacy_names(self):
        for name in ("Asia/Calcutta", "Asia/Kolkata"):
            self.assertEqual(locality("", name).label, "India")
        self.assertEqual(locality("", "Europe/London").country, "GB")
        self.assertEqual(locality("", "Asia/Tokyo").country, "JP")
        self.assertEqual(locality("", "Unknown/Invalid").label, "")

    def test_order_before_paging_and_no_false_indiana_match(self):
        def page(offset, zone):
            return [j.id for j in jobs.list_jobs(True, 3, offset, "", "", "", "", self.user, zone)]
        self.assertEqual(page(0, "Asia/Kolkata"), ["2", "3", "4"])
        self.assertEqual(page(3, "Asia/Kolkata"), ["5", "0", "1"])
        self.assertEqual(page(0, ""), ["0", "1", "2"])

    def test_saved_city_and_one_time_override(self):
        with self.db.begin() as conn:
            conn.execute(text("UPDATE candidate_profiles SET preferred_location = 'Bengaluru, India'"))
        def search(place):
            return jobs.search_jobs(jobs.CatalogueSearch(q="Backend", location=place), self.user, "Europe/London")
        self.assertEqual([j.id for j in search("")], ["3", "2", "4", "5", "0", "1"])
        self.assertEqual([j.id for j in search("London")], ["0"])
        self.assertEqual([j.id for j in search("India")], ["2", "3", "4", "5"])
        self.assertEqual([j.id for j in jobs.list_saved_jobs(self.user, "Europe/London")],
                         ["3", "2", "4", "5", "0", "1"])
        self.assertEqual(search("")[0].priority_location, "Bengaluru, India")

    def test_semantic_priority_before_the_shortlist_limit(self):
        with self.db.begin() as conn:
            conn.execute(text("CREATE TABLE job_embeddings(job_id TEXT PRIMARY KEY)"))
            conn.execute(text("INSERT INTO job_embeddings SELECT id FROM jobs"))
        # Simulate cosine order by ID. The two closest global jobs are abroad.
        with patch.object(job_search, "engine", self.db), \
             patch.object(job_search, "POOL_SIZE", 2), \
             patch.object(job_search, "query_embedding", return_value=[]), \
             patch.object(job_search, "current_embedding", return_value=true()), \
             patch.object(job_search.JobEmbedding.embedding.type.comparator_factory,
                          "cosine_distance", return_value=Job.id):
            self.assertEqual(job_search.ranked_ids("backend", "", "", "semantic"), ["0", "1"])
            self.assertEqual(job_search.ranked_ids("backend", "", "", "semantic",
                                                   nearby=locality("India")), ["2", "3"])

    @patch.object(jobs, "get_resume_vector", return_value=None)
    def test_local_first_keeps_eligibility_and_global_fallback(self, _):
        with self.db.begin() as conn:
            conn.execute(text("UPDATE candidate_profiles SET preferred_location = 'Pune'"))
        matches = jobs.match_candidates(self.user, 10, "both", zone="Europe/London")
        self.assertEqual([m.job.id for m in matches], ["4", "2", "3", "0", "1"])
        london = jobs.match_candidates(self.user, 1, "recommended", location="London")
        self.assertEqual(london[0].job.id, "0")
        self.assertEqual(london[0].match_score, matches[0].match_score)
