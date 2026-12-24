"""One production publication boundary for importers, API and background tasks."""
import os
import re

from backend.config import production
from backend.models import Job


# Grant per feed or employer. The JobSpy connectors have no production integration.
FEED = re.compile(r"arbeitnow:(?:europe|uk)|(?:lever:|(?:ashby|greenhouse):in:)[a-z0-9-]{1,48}")


class SourceDisabled(PermissionError):
    """Skip a disabled board without suppressing unrelated I/O errors."""


def approved_sources() -> set[str] | None:
    if not production(os.environ):
        return None
    entries = os.getenv("APPROVED_JOB_SOURCES", "").split(",")
    return {entry.strip() for entry in entries if FEED.fullmatch(entry.strip())}


def require_source(source: str) -> None:
    allowed = approved_sources()
    if allowed is not None and source not in allowed:
        raise SourceDisabled(f"Job source disabled in production: {source}")


def publication_filters():
    """Also protect records collected before permission was revoked."""
    allowed = approved_sources()
    if allowed is None:
        return ()
    return (Job.source.in_(sorted(allowed)), Job.is_sample.is_(False),
            Job.apply_url.startswith("https://"))
