"""Refresh India employer feeds, or search LinkedIn and Naukri with --query."""
import argparse
import re
import sys
from urllib.parse import urlsplit
from uuid import UUID

from backend.catalogue_sync import fetch_json, sync_feed
from backend.database import engine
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


def board_source(board):
    provider = "greenhouse" if board in GREENHOUSE else "ashby"
    return f"{provider}:in:{board.lower()}"


def refresh(board, company, *, deadline=None):
    source = board_source(board)
    return sync_feed(engine, source, lambda: fetch_jobs(board, company, deadline), deadline=deadline)


def fetch_jobs(board, company, deadline=None):
    source = board_source(board)
    require_source(source)
    greenhouse = board in GREENHOUSE
    url = (f"https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true"
           if greenhouse else f"https://api.ashbyhq.com/posting-api/job-board/{board}")
    payload = fetch_json(url, deadline)
    postings = payload["jobs"]
    if not isinstance(postings, list) or payload.get("meta", {}).get("total", len(postings)) != len(postings):
        raise ValueError("Incomplete jobs payload")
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
                                required_skills=[], preferred_skills=[])
            continue
        if post["isListed"] is not True:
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
                            required_skills=[], preferred_skills=[])
    return records.values()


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
            total = refresh(board, company)
            print(f"{company}: {total} active India listings.")
            refreshed += 1
        except SourceDisabled as exc:
            print(exc, file=sys.stderr)
        except Exception as exc:
            print(f"{company}: refresh failed ({type(exc).__name__}).", file=sys.stderr)
            failures += 1
    return int(bool(failures) or not refreshed)


if __name__ == "__main__":
    sys.exit(main())
