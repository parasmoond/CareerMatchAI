"""Refresh one employer's published Lever postings."""
import argparse
from datetime import datetime, timezone
import json
import re
from html.parser import HTMLParser
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from sqlalchemy import text, update
from sqlalchemy.dialects.postgresql import insert

from backend.database import engine
from backend.description_text import clean_description
from backend.models import Job
from backend.source_policy import require_source


class SectionText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)

    def handle_starttag(self, tag, attrs):
        if tag in {"li", "br", "p", "div"}:
            self.parts.append("\n")

    def handle_endtag(self, tag):
        if tag in {"li", "p", "div"}:
            self.parts.append("\n")


def posting_description(post):
    sections = [post.get("descriptionPlain") or ""]
    for section in post.get("lists", []):
        parser = SectionText()
        parser.feed(section["content"])
        parser.close()
        lines = [line.strip() for line in "".join(parser.parts).splitlines() if line.strip()]
        sections.append("\n".join([section["text"].strip(), *lines]))
    sections.append(post.get("additionalPlain") or "")
    return clean_description("\n\n".join(part.strip() for part in sections if part.strip()))


def download(board):
    require_source(f"lever:{board}")
    rows = []
    seen = set()
    while True:
        query = urlencode({"mode": "json", "limit": 100, "skip": len(rows)})
        url = f"https://api.lever.co/v0/postings/{board}?{query}"
        with urlopen(Request(url, headers={"Accept": "application/json"}), timeout=30) as response:
            page = json.load(response)
        if not isinstance(page, list):
            raise ValueError("Unexpected feed response.")
        if not page:
            return rows
        for post in page:
            if post["id"] in seen:
                raise ValueError("Feed changed during pagination. Retry the refresh.")
            seen.add(post["id"])
            rows.append(post)


def refresh(board, company, posting_id=None):
    if not re.fullmatch(r"[a-zA-Z0-9-]{1,48}", board):
        raise ValueError("Use the board slug from the employer's Lever URL.")
    board = board.lower()
    source = f"lever:{board}"
    require_source(source)
    with engine.begin() as connection:
        connection.execute(text("SELECT pg_advisory_xact_lock(hashtext(:source))"), {"source": source})
        if posting_id:
            if not re.fullmatch(r"[a-zA-Z0-9-]+", posting_id):
                raise ValueError("Invalid Lever posting ID.")
            url = f"https://api.lever.co/v0/postings/{board}/{posting_id}?mode=json"
            with urlopen(url, timeout=30) as response:
                post = json.load(response)
            if post.get("id") != posting_id:
                raise ValueError("Unexpected posting ID.")
            postings = [post]
        else:
            postings = download(board)
            connection.execute(update(Job).where(Job.source == source).values(active=False))
        now = datetime.now(timezone.utc)
        for post in postings:
            link = post["applyUrl"]
            parsed = urlsplit(link)
            if parsed.scheme != "https" or parsed.netloc != "jobs.lever.co":
                raise ValueError("Unexpected application URL; refresh cancelled.")
            categories = post.get("categories") or {}
            fields = dict(
                title=post["text"], company=company, location=categories.get("location") or "Unspecified",
                employment_type=categories.get("commitment") or "Unspecified",
                work_mode=post.get("workplaceType") or "Unspecified",
                description=posting_description(post), source=source, apply_url=link,
                active=True, last_seen=now, is_sample=False,
            )
            statement = insert(Job).values(
                id=f"{source}:{post['id']}", required_skills=[], preferred_skills=[], **fields
            )
            connection.execute(statement.on_conflict_do_update(index_elements=[Job.id], set_=fields))
    return len(postings)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("board", help="Global Lever board slug")
    parser.add_argument("company", help="Employer display name")
    parser.add_argument("--posting-id", help="Import only this posting; leave other listings untouched")
    args = parser.parse_args()
    print(f"Refreshed {refresh(args.board, args.company, args.posting_id)} published postings for {args.company}.")
