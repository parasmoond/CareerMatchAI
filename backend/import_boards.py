"""Bounded LinkedIn and Naukri searches for backend.import_india."""
import re
import sys
from collections import Counter
from datetime import datetime, timezone
from urllib.parse import urlsplit

from sqlalchemy.dialects.postgresql import insert

from backend.database import engine
from backend.description_text import clean_description
from backend.models import Job
from backend.source_policy import require_source


BOARDS = ("linkedin", "naukri")
JOB_TYPES = {"fulltime": "Full Time", "parttime": "Part Time", "internship": "Internship",
             "temporary": "Temporary", "contract": "Contract"}


def field(value):
    # JobSpy returns a DataFrame. Optional string fields can contain NaN.
    return value.replace("\x00", "").strip() if isinstance(value, str) else ""


def posting_link(board, url):
    """Use the board's listing, never an arbitrary external redirect."""
    if not url or "\\" in url or any(ord(c) < 32 for c in url):
        raise ValueError("invalid link")
    try:
        parts = urlsplit(url)
    except ValueError:
        raise ValueError("invalid link") from None
    domains = {
        "linkedin": {"linkedin.com", "www.linkedin.com", "in.linkedin.com"},
        "naukri": {"naukri.com", "www.naukri.com"},
    }
    if parts.scheme != "https" or parts.netloc.lower() not in domains[board]:
        raise ValueError("invalid link")
    path = parts.path.rstrip("/")
    if board == "linkedin":
        match = re.fullmatch(r"/jobs/view/(?:[^/]+-)?([0-9]+)", path)
    else:
        match = re.fullmatch(r"/job-listings-(?:[^/]+-)?([0-9]+)", path)
    if not match or len(match[1]) > 100 - len(board) - 1:
        raise ValueError("unrecognized posting URL")
    if board == "linkedin":
        path = "/jobs/view/" + match[1]
    return f"{board}:{match[1]}", f"https://www.{board}.com{path}"


def normalize(board, post):
    if field(post.get("site")).lower() != board:
        raise ValueError("unexpected board")
    key, link = posting_link(board, field(post.get("job_url")))
    title = field(post.get("title"))
    company = field(post.get("company"))
    description = clean_description(field(post.get("description"))).strip()
    if not title or not company:
        raise ValueError("missing title or employer")
    if not description:
        raise ValueError("missing description")

    location = field(post.get("location"))
    if not re.search(r"\bindia\b", location, re.I):
        raise ValueError("India location unconfirmed")
    if not re.search(r"\bindia\b", location[:160], re.I):
        location = location[:153] + ", India"
    types = [JOB_TYPES.get(t.strip().lower(), t.strip())
             for t in field(post.get("job_type")).split(",") if t.strip()]
    if not types and re.search(r"\bintern(ship)?\b", title, re.I):
        types = ["Internship"]
    mode = field(post.get("work_from_home_type"))
    if not mode and post.get("is_remote") is True:
        mode = "Remote"
    return dict(id=key, source=board, title=title[:160], company=company[:160],
                location=location[:160], employment_type=(", ".join(types) or "See listing")[:40],
                work_mode=(mode or "See listing")[:30], description=description, apply_url=link,
                active=True, is_sample=False, required_skills=[], preferred_skills=[])


def fetch(board, query, city, limit):
    require_source(board)
    from jobspy import scrape_jobs

    # Naukri searches India by default. LinkedIn needs an explicit country.
    city = re.sub(r"(?:^|,\s*)india$", "", city, flags=re.I).strip()
    location = (f"{city}, India" if city else "India") if board == "linkedin" else city or None
    frame = scrape_jobs(site_name=[board], search_term=query, location=location,
                        results_wanted=limit, country_indeed="india",
                        fetch_description=True, description_format="plain", verbose=0)
    if re.search(r"\b429\b", str(frame.attrs)):
        print(f"{board}: rate limited (HTTP 429). Wait before requesting more jobs.", file=sys.stderr)
    # Provider failures can return an empty or partial DataFrame instead of raising.
    if frame.attrs.get("errors"):
        raise RuntimeError("incomplete provider response")
    return frame.head(limit).to_dict(orient="records")


def save(records, seen):
    require_source("jobspy")
    # Search results are not complete inventories. Never close unseen jobs here.
    rows = [dict(record, last_seen=seen) for record in records]
    stmt = insert(Job).values(rows)
    fields = {name: stmt.excluded[name] for name in rows[0]
              if name not in {"id", "source", "required_skills", "preferred_skills"}}
    with engine.begin() as conn:
        # A driver can report rowcount=-1 for a multi-row upsert. RETURNING
        # also excludes conflicts skipped by the last_seen check.
        saved_ids = conn.scalars(stmt.on_conflict_do_update(
            index_elements=[Job.id], set_=fields,
            where=(Job.source == stmt.excluded.source)
            & (Job.last_seen.is_(None) | (Job.last_seen <= stmt.excluded.last_seen)),
        ).returning(Job.id))
        return len(saved_ids.all())


def search_boards(query, city, board, limit, preview=False):
    require_source(board)
    failures = 0
    for site in BOARDS if board == "both" else (board,):
        seen = datetime.now(timezone.utc)
        try:
            posts = fetch(site, query, city, limit)
            unique = {}
            skipped = Counter()
            for post in posts:
                try:
                    record = normalize(site, post)
                except ValueError as exc:
                    skipped[str(exc)] += 1
                    continue
                if record["id"] in unique:
                    skipped["duplicate"] += 1
                unique[record["id"]] = record
            count = len(unique)
            if preview:
                for row in unique.values():
                    print(f"{row['title']} | {row['company']} | {row['location']} | {row['apply_url']}")
            elif unique:
                count = save(unique.values(), seen)
            print(f"{site}: {len(posts)} returned, {count} {'previewed' if preview else 'inserted or refreshed'}"
                  + (f", skipped: {dict(skipped)}" if skipped else ""))
            if posts and not unique:
                failures += 1
        except ImportError:
            print("Install the board connector with python -m pip install -r backend/requirements-boards.txt",
                  file=sys.stderr)
            return 1
        except Exception as exc:
            print(f"{site}: import failed ({type(exc).__name__}). Existing listings preserved.",
                  file=sys.stderr)
            failures += 1
    return int(bool(failures))
