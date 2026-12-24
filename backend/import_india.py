"""Refresh India employer feeds, or search LinkedIn and Naukri with --query."""
import argparse
import json
import re
import sys
from datetime import datetime, timezone
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from uuid import UUID

from sqlalchemy import text, update
from sqlalchemy.dialects.postgresql import insert

from backend.database import engine
from backend.models import Job
from backend.source_policy import SourceDisabled, require_source
from backend.description_text import clean_description

BOARDS = {"sarvam": "Sarvam", "Niural": "Niural", "openai": "OpenAI"}
GREENHOUSE = {"capco": "Capco", "project44": "project44", "trgscreen": "TRG Screen"}
INDIA_LOCATION = re.compile(
    r"\b(india|bengaluru|bangalore|hyderabad|mumbai|pune|new delhi|gurugram|"
    r"gurgaon|chennai|noida|kolkata|ahmedabad)\b", re.I
)


def india_location(post):
    places = []
    for place in [post, *(post.get("secondaryLocations") or [])]:
        address = place.get("address") or {}
        postal = address.get("postalAddress") or address
        country = (postal.get("addressCountry") or "").strip().lower()
        label = place.get("location") or postal.get("addressLocality") or ""
        if country in {"in", "ind", "india"} or (not country and INDIA_LOCATION.search(label)):
            places.append(label or "India")
    if places:
        location = " / ".join(dict.fromkeys(places))
        return location if re.search(r"\bindia\b", location, re.I) and len(location) <= 160 else location[:153] + ", India"


def refresh(board, company):
    greenhouse = board in GREENHOUSE
    provider = "greenhouse" if greenhouse else "ashby"
    source = f"{provider}:in:{board.lower()}"
    require_source(source)
    with engine.begin() as conn:
        conn.execute(text("SELECT pg_advisory_xact_lock(hashtext(:source))"), {"source": source})
        url = (f"https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true"
               if greenhouse else f"https://api.ashbyhq.com/posting-api/job-board/{board}")
        request = Request(url,
                          headers={"Accept": "application/json", "User-Agent": "CareerMatchAI/1.0"})
        with urlopen(request, timeout=45) as response:
            postings = json.load(response)["jobs"]
        if not isinstance(postings, list):
            raise ValueError("Unexpected jobs payload")
        now = datetime.now(timezone.utc)
        records = {}
        for post in postings:
            if greenhouse:
                location = india_location({"location": post["location"]["name"]})
                if not location:
                    continue
                apply = post["absolute_url"]
                if urlsplit(apply).scheme != "https" or not urlsplit(apply).hostname:
                    raise ValueError("Invalid employer posting link")
                key = f"{source}:{int(post['id'])}"
                description = clean_description(post["content"]).strip()
                if not description:
                    raise ValueError("Missing description")
                records[key] = dict(id=key, source=source, title=post["title"][:160], company=company,
                                    location=location, employment_type="See listing", work_mode="See listing",
                                    description=description, apply_url=apply, active=True, is_sample=False,
                                    last_seen=now, required_skills=[], preferred_skills=[])
                continue
            if post.get("isListed") is not True:
                continue
            location = india_location(post)
            if not location:
                continue
            link = urlsplit(post["jobUrl"])
            if link.scheme != "https" or link.hostname != "jobs.ashbyhq.com":
                raise ValueError("Unexpected posting URL")
            key = f"{source}:{UUID(link.path.rstrip('/').split('/')[-1])}"
            apply = post["applyUrl"]
            if urlsplit(apply).scheme != "https" or urlsplit(apply).hostname != link.hostname:
                raise ValueError("Unexpected application URL")
            description = post["descriptionPlain"].strip()
            if not description:
                raise ValueError("Missing description")
            records[key] = dict(id=key, source=source, title=post["title"][:160], company=company,
                                location=location, employment_type=post.get("employmentType") or "Unspecified",
                                work_mode=post.get("workplaceType") or ("Remote" if post.get("isRemote") else "Unspecified"),
                                description=description, apply_url=apply, active=True, is_sample=False,
                                last_seen=now, required_skills=[], preferred_skills=[])
        conn.execute(update(Job).where(Job.source == source).values(active=False))
        for record in records.values():
            stmt = insert(Job).values(**record)
            fields = {k: stmt.excluded[k] for k in record if k not in {"id", "required_skills", "preferred_skills"}}
            conn.execute(stmt.on_conflict_do_update(index_elements=[Job.id], set_=fields))
    print(f"{company}: {len(records)} active India listings from {len(postings)} board postings.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--query", type=str.strip, help="Search job boards instead of refreshing employer feeds")
    parser.add_argument("--location", type=str.strip, help="Indian city, e.g. Pune (default: all India)")
    parser.add_argument("--board", choices=("linkedin", "naukri", "both"), help="Default: both")
    parser.add_argument("--limit", type=int, help="Results requested per board, 1-50 (default: 10)")
    parser.add_argument("--preview", action="store_true", help="Show board results without saving them")
    args = parser.parse_args()
    if args.query is not None:
        try:
            require_source(args.board or "both")
        except SourceDisabled:
            parser.error("JobSpy board collection is disabled in production.")
        if not args.query or len(args.query) > 160:
            parser.error("--query needs 1-160 characters")
        if args.limit is not None and not 1 <= args.limit <= 50:
            parser.error("--limit must be between 1 and 50 per board")
        from backend.import_boards import search_boards
        return search_boards(args.query, args.location or "", args.board or "both",
                             args.limit or 10, args.preview)
    if args.preview or args.board or args.location is not None or args.limit is not None:
        parser.error("Board options require --query")

    failures = 0
    refreshed = 0
    for board, company in (BOARDS | GREENHOUSE).items():
        try:
            refresh(board, company)
            refreshed += 1
        except SourceDisabled as exc:
            print(exc, file=sys.stderr)
        except Exception as exc:
            print(f"{company}: refresh failed ({type(exc).__name__}).", file=sys.stderr)
            failures += 1
    return int(bool(failures) or not refreshed)


if __name__ == "__main__":
    sys.exit(main())
