"""Import active listings from Arbeitnow's multi-employer European and UK feeds."""
from datetime import datetime, timezone
from hashlib import sha256
from html.parser import HTMLParser
import json
import re
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from sqlalchemy import text, update
from sqlalchemy.dialects.postgresql import insert

from backend.database import engine
from backend.description_text import clean_description
from backend.models import Job
from backend.source_policy import SourceDisabled, require_source


FEEDS = {"europe": "www.arbeitnow.com", "uk": "www.arbeitnow.co.uk"}


class DescriptionParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_starttag(self, tag, attrs):
        if tag in {"h1", "h2", "h3", "h4", "h5", "h6"}:
            self.parts.append("\x1e")
        elif tag in {"strong", "b"} and (not self.parts or self.parts[-1].endswith("\n")):
            self.parts.append("\x1e")
        elif tag in {"li", "br", "p", "div"}:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in {"p", "li", "div", "h1", "h2", "h3", "h4", "h5", "h6"}:
            self.parts.append("\n")

    def handle_data(self, data):
        self.parts.append(data)


def fetch_jobs(host, source):
    require_source(source)
    if FEEDS.get(source.removeprefix("arbeitnow:")) != host:
        raise ValueError("Unexpected feed host.")
    page = 1
    rows = {}
    while True:
        url = f"https://{host}/api/job-board-api?page={page}"
        request = Request(url, headers={"Accept": "application/json", "User-Agent": "CareerMatchAI/0.1 (job catalogue importer)"})
        with urlopen(request, timeout=45) as response:
            result = json.load(response)
        previous_count = len(rows)
        for post in result["data"]:
            link = post["url"]
            if urlsplit(link).scheme != "https" or not urlsplit(link).hostname:
                raise ValueError("Feed returned an invalid listing URL.")
            parser = DescriptionParser()
            parser.feed(post["description"])
            parser.close()
            sections = "".join(parser.parts).split("\x1e")
            description = "\n\n".join(
                re.sub(r"\n\s*\n", "\n", section.strip()) for section in sections if section.strip()
            )
            description = clean_description(description)
            if not description:
                raise ValueError("Feed returned an empty description.")
            identifier = sha256(post["slug"].encode()).hexdigest()
            key = f"{source}:{identifier}"
            rows[key] = dict(
                id=key, source=source, title=post["title"][:160],
                company=post["company_name"][:160], location=(post.get("location") or "Unspecified")[:160],
                work_mode="remote" if post.get("remote") else "See listing",
                employment_type=(", ".join(post.get("job_types") or []) or "See listing")[:40],
                description=description, apply_url=link, active=True, is_sample=False,
                required_skills=[], preferred_skills=[],
            )
        if not result["data"] or not result["links"]["next"]:
            return list(rows.values())
        if len(rows) == previous_count:
            raise ValueError("Pagination stopped making progress; catalogue preserved.")
        page += 1

# here python writes rows , insert in postgresql in job table
def refresh(region, host):
    source = f"arbeitnow:{region}"
    require_source(source)
    with engine.begin() as connection:
        connection.execute(text("SELECT pg_advisory_xact_lock(hashtext(:source))"), {"source": source})
        rows = fetch_jobs(host, source)
        now = datetime.now(timezone.utc)
        connection.execute(update(Job).where(Job.source == source).values(active=False))
        for start in range(0, len(rows), 200):
            batch = [dict(row, last_seen=now) for row in rows[start:start + 200]]
            statement = insert(Job).values(batch)
            fields = {key: statement.excluded[key] for key in batch[0]
                      if key not in {"id", "required_skills", "preferred_skills"}}
            connection.execute(statement.on_conflict_do_update(index_elements=[Job.id], set_=fields))
    print(f"{region}: {len(rows)} postings from {len({r['company'] for r in rows})} employers.")


if __name__ == "__main__":
    import sys
    failed = False
    refreshed = False
    for region, host in FEEDS.items():
        try:
            refresh(region, host)
            refreshed = True
        except SourceDisabled as exc:
            print(exc, file=sys.stderr)
        except HTTPError as exc:
            retry_after = exc.headers.get("Retry-After")
            print(f"{region}: HTTP {exc.code} {exc.reason} at {exc.geturl()}. "
                  "Previous listings preserved.", file=sys.stderr)
            if retry_after:
                print(f"Server Retry-After: {retry_after}", file=sys.stderr)
            failed = True
        except Exception as exc:
            print(f"{region} refresh failed ({type(exc).__name__}). Previous listings preserved.", file=sys.stderr)
            failed = True
    sys.exit(int(failed or not refreshed))
