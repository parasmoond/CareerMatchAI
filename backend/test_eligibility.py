"""Run with python -m unittest backend.test_eligibility."""
import unittest

from backend.eligibility import Condition, Criterion, Gate, ParsedJob, Preferences, evaluate, evidence_for


class EligibilityTests(unittest.TestCase):
    def setUp(self):
        self.job = ParsedJob(complete=True, roles=["backend"], level="entry", gates=[],
                             criteria=[Criterion(group="work", quote="Build REST APIs", concepts=["REST API", "REST APIs"])])
        self.prefs = Preferences(roles=["backend"], levels=["entry"], experience_months={"any": 12},
                                 completed_degrees={"engineering": "bachelor"})
        self.resume = {"projects": ["Built REST APIs with FastAPI"]}

    def verdict(self):
        return evaluate("job", "Backend Developer", self.job, self.prefs, self.resume)

    def gate(self, *alternatives):
        self.job.gates = [Gate(quote="Employer requirement", alternatives=[
            Condition(kind=k, subject=s, value=v) for k, s, v in alternatives])]

    def test_positive_and_out_of_scope(self):
        self.assertFalse(self.verdict()["pending"])
        self.job.level = "senior"
        self.assertIsNone(self.verdict())

    def test_minimum_experience(self):
        self.gate(("experience_months", "product management", "72"))
        self.assertIsNone(self.verdict())

    def test_specialized_role_variants(self):
        self.prefs.roles = ["Back-end Engineer"]
        self.assertIsNotNone(self.verdict())
        self.prefs.roles = ["Frontend Developer"]
        self.assertIsNone(self.verdict())

    def test_degree_and_alternative(self):
        self.gate(("degree_completed", "engineering", "master"), ("degree_completed", "engineering", "doctorate"))
        self.assertIsNone(self.verdict())
        self.job.gates[0].alternatives.append(Condition(kind="experience_months", subject="any", value="12"))
        self.assertFalse(self.verdict()["pending"])

    def test_language_confirmation(self):
        self.gate(("language", "French", "fluent"))
        first = self.verdict()
        self.assertTrue(first["pending"])
        self.assertIsNone(first["match_score"])
        self.prefs.confirmations[first["checks"][0]["key"]] = False
        self.assertIsNone(self.verdict())
        self.prefs.languages["French"] = "fluent"
        self.assertFalse(self.verdict()["pending"])

    def test_unknown_extraction_and_zero_evidence(self):
        self.job.complete = False
        self.assertIsNone(self.verdict())
        self.job.complete = True
        self.resume["projects"] = ["Completed an unrelated project"]
        self.assertIsNone(self.verdict())

    def test_unrelated_and_negative_evidence(self):
        for concept, entry in [
            ("ROS 2", "Completed 2 projects"), ("GPU programming", "Dynamic programming"),
            ("infrastructure management", "AgriCrop management"),
            ("engineering degree", "Prompt engineering course"),
            ("warehouse accounting", "Warehouse project; accounting class"),
            ("GPU programming", "No GPU programming experience"),
        ]:
            with self.subTest(concept=concept, entry=entry):
                criterion = Criterion(group="capability", quote=concept, concepts=[concept])
                self.assertIsNone(evidence_for(criterion, {"projects": [entry]})[1])
