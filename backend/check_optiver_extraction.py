"""Read-only regression check against the reviewed Optiver posting's cached extraction."""
from sqlalchemy import select
import argparse

from backend.database import engine
from backend.eligibility import ParsedJob, fingerprint, normalized
from backend.models import Job
from backend.source_policy import publication_filters


URL = "https://www.arbeitnow.co.uk/jobs/companies/optiverus/software-engineer-internship-2027-start-london-161208"

# Conditions must appear together in the evidence for a gate. These anchors are
# specific to the reviewed fixture, never used by the production matcher.
EXPECTED = {
    "student standing and field": ("penultimate-year", "computer science", "or equivalent"),
    "full-time availability upon graduation in 2028": ("full time", "graduation", "2028"),
    "UK work rights for the whole internship": ("right to work", "uk", "full duration"),
    "conditional eight-month reapplication restriction": (
        "assessment", "or interviewed", "technology graduate or internship", "any optiver location",
        "past 8 months", "not yet eligible to reapply",
    ),
}


def main(job_id=None):
    query = select(Job.id, Job.title, Job.description, Job.evidence_criteria).where(
        Job.apply_url == URL, Job.active.is_(True), Job.is_sample.is_(False), *publication_filters()
    ).order_by(Job.id).limit(1)
    if job_id:
        query = query.where(Job.id == job_id)
    with engine.connect() as connection:
        row = connection.execute(query).first()
    if row is None:
        raise SystemExit(f"No matching active Optiver listing for {job_id or URL}.")
    print(f"Checking {row.id}")
    cache = row.evidence_criteria
    expected = fingerprint(row.title, row.description)
    if cache.get("fingerprint") != expected:
        raise SystemExit(f"Rules are stale or missing. Saved fingerprint: {cache.get('fingerprint')}; expected: {expected}")
    parsed = ParsedJob.model_validate(cache["rules"])
    excerpts = [normalized(gate.quote) for gate in parsed.gates]
    failures = []
    print(row.title)
    print(f"Extraction marked complete: {parsed.complete}")
    for label, anchors in EXPECTED.items():
        if not all(anchor in normalized(row.description) for anchor in anchors):
            raise SystemExit(f"Source changed or incomplete; review the fixture: {label}")
        matched = any(all(anchor in quote for anchor in anchors) for quote in excerpts)
        print(f"{'FOUND' if matched else 'REVIEW'}: {label}")
        if not matched:
            failures.append(label)
    if failures:
        print("Saved gate quotations for comparison:")
        for gate in parsed.gates:
            print(f"  {gate.quote}")
    return int(bool(failures) or not parsed.complete)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--job-id", help="Verify the exact ID printed by the refresh")
    raise SystemExit(main(parser.parse_args().job_id))
