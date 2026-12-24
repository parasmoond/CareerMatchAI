# this file is for embedding the jobs
import argparse
import hashlib
import json
import math
import os
from collections import defaultdict
from functools import lru_cache
from urllib.error import HTTPError, URLError
from urllib.request import Request
from backend.usage import UsageLimit, gemini_json

from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert

from backend.database import engine
from backend.source_policy import publication_filters
from backend.eligibility import preparation_status
from backend.job_location import Locality, location_filter
from backend.models import Job, JobEmbedding


MODEL = "gemini-embedding-2"
DIMENSIONS = 768
# Change this version if you change document formatting or truncation.
INDEX_VERSION = f"{MODEL}:jobs-v1"
POOL_SIZE = 200
RRF_K = 60


class EmbeddingUnavailable(Exception):
    pass


def searchable_document():
    # One shared expression for indexing and freshness checks.
    return func.concat(
        "title: ", Job.title,
        " | company: ", Job.company,
        " | text: ", func.left(Job.description, 6000),
    )


def embed(value: str) -> list[float]:
    key = os.getenv("GEMINI_API_KEY")
    if not key:
        raise EmbeddingUnavailable("GEMINI_API_KEY is missing.")

    url = (
        "https://generativelanguage.googleapis.com/v1beta/"
        f"models/{MODEL}:embedContent"
    )
    body = {
        "model": f"models/{MODEL}",
        "content": {"parts": [{"text": value}]},
        "outputDimensionality": DIMENSIONS,
    }
    request = Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", "x-goog-api-key": key},
        method="POST",
    )

    try:
        values = gemini_json(request, timeout=20)["embedding"]["values"]
        if len(values) != DIMENSIONS:
            raise ValueError("Unexpected vector dimension")
        vector = [float(item) for item in values]
        if not all(math.isfinite(item) for item in vector) or not any(vector):
            raise ValueError("Invalid vector")
        return vector
    except HTTPError as exc:
        raise EmbeddingUnavailable(f"Gemini embedding request returned HTTP {exc.code}.") from exc
    except (URLError, TimeoutError, OSError, KeyError, TypeError, ValueError) as exc:
        raise EmbeddingUnavailable("Could not obtain a valid embedding.") from exc


@lru_cache(maxsize=256)
def query_embedding(query: str) -> list[float]:
    return embed(f"task: search result | query: {query}")


def employment_filter(value: str):
    if value.strip().casefold() in {"intern", "internship", "internships"}:
        pattern = r"\m(intern|interns|internships?)\M"
        return or_(Job.employment_type.regexp_match(pattern, flags="i"),
                   Job.title.regexp_match(pattern, flags="i"))
    return Job.employment_type.icontains(value.strip(), autoescape=True)


def active_filters(location: str = "", employment_type: str = "", company: str = ""):
    conditions = [Job.active.is_(True), Job.is_sample.is_(False), *publication_filters()]
    if company.strip():
        conditions.append(
            func.trim(Job.company).istartswith(company.strip(), autoescape=True)
        )
    if location.strip():
        conditions.append(location_filter(location))
    if employment_type.strip():
        conditions.append(employment_filter(employment_type))
    return conditions


def current_embedding():
    return (
        (JobEmbedding.model == INDEX_VERSION)
        & (JobEmbedding.content_hash == func.md5(searchable_document()))
    )


def index_jobs(limit: int, title: str, job_id: str | None = None, *,
               match_ready_only: bool = False, preview: bool = False) -> int:
    document = searchable_document()
    statement = (
        select(Job.id, Job.title, Job.company, Job.location, document.label("document"))
        .outerjoin(JobEmbedding, JobEmbedding.job_id == Job.id)
        .where(
            *active_filters(),
            or_(JobEmbedding.job_id.is_(None), ~current_embedding()),
        )
        .order_by(Job.id)
    )
    if job_id is not None:
        statement = statement.where(Job.id == job_id)
    if title.strip():
        statement = statement.where(Job.title.icontains(title.strip(), autoescape=True))
    if match_ready_only:
        statement = statement.add_columns(Job.description, Job.evidence_criteria).where(
            Job.evidence_criteria["rules"]["complete"].as_boolean().is_(True)
        )

    # Read in small pages. No database connection is held during a Gemini call.
    last_id = None
    saved = 0
    examined = 0
    while not limit or examined < limit:
        page_size = min(25, limit - examined) if limit else 25
        page = statement.limit(page_size)
        if last_id is not None:
            page = page.where(Job.id > last_id)
        with engine.connect() as connection:
            rows = connection.execute(page).all()
        if not rows:
            break

        for row in rows:
            last_id = row.id
            if match_ready_only and preparation_status(row.title, row.description, row.evidence_criteria or {}) != "ready":
                continue
            examined += 1
            if preview:
                print(f"{row.title} | {row.company} | {row.location} | {row.id}")
                continue
            digest = hashlib.md5(row.document.encode("utf-8")).hexdigest()
            vector = embed(row.document)

            with engine.begin() as connection:
                # An importer may have changed the posting during the API call.
                still_current = connection.scalar(
                    select(Job.id)
                    .where(
                        Job.id == row.id,
                        *active_filters(),
                        func.md5(searchable_document()) == digest,
                    )
                    .with_for_update()
                )
                if still_current is None:
                    continue

                record = insert(JobEmbedding).values(
                    job_id=row.id,
                    model=INDEX_VERSION,
                    content_hash=digest,
                    embedding=vector,
                )
                connection.execute(
                    record.on_conflict_do_update(
                        index_elements=[JobEmbedding.job_id],
                        set_={
                            "model": record.excluded.model,
                            "content_hash": record.excluded.content_hash,
                            "embedding": record.excluded.embedding,
                        },
                    )
                )
            saved += 1
            print(f"Indexed {saved}: {row.id}", flush=True)

    if preview:
        print(f"Preview: {examined} listings selected.")
        return 0
    print(f"Finished. Saved {saved} current job embeddings.")
    return saved


def ranked_ids(query: str, location: str, employment_type: str, mode: str, company: str = "",
               *, nearby: Locality = Locality()):
    query = " ".join(query.split())
    filters = active_filters(location, employment_type, company)
    vector = query_embedding(query)
    distance = JobEmbedding.embedding.cosine_distance(vector)

    tier = nearby.tier().label("location_tier")
    semantic = (
        select(Job.id, tier)
        .join(JobEmbedding, JobEmbedding.job_id == Job.id)
        .where(*filters, current_embedding())
        # Apply locality before the pool limit so a globally crowded result
        # set cannot exclude every local posting before ranking starts.
        .order_by(*nearby.order(), distance, Job.id)
        .limit(POOL_SIZE)
    )

    with engine.connect() as connection:
        tiers = dict(connection.execute(semantic).all())
        semantic_ids = list(tiers)
        if mode == "semantic":
            return semantic_ids

        # Preserve literal searches such as C++ while using full-text ranking
        # to reward matches in titles and company names.
        words = list(dict.fromkeys(query.split()))
        lexical = select(Job.id, tier).where(*filters)
        for word in words:
            lexical = lexical.where(
                or_(
                    Job.title.icontains(word, autoescape=True),
                    Job.company.icontains(word, autoescape=True),
                    Job.description.icontains(word, autoescape=True),
                )
            )

        title_vector = func.to_tsvector("simple", func.concat(Job.title, " ", Job.company))
        body_vector = func.to_tsvector("simple", Job.description)
        text_query = func.plainto_tsquery("simple", query)
        relevance = (
            3 * func.ts_rank_cd(title_vector, text_query)
            + func.ts_rank_cd(body_vector, text_query)
        )
        keyword_rows = connection.execute(
            lexical.order_by(*nearby.order(), relevance.desc(), Job.id).limit(POOL_SIZE)
        ).all()
        tiers.update(keyword_rows)
        keyword_ids = [row[0] for row in keyword_rows]

    scores = defaultdict(float)
    for ranking in (keyword_ids, semantic_ids):
        for position, job_id in enumerate(ranking, start=1):
            scores[job_id] += 1 / (RRF_K + position)

    return sorted(scores, key=lambda job_id: (tiers[job_id], -scores[job_id], job_id))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=10, help="0 indexes all remaining jobs")
    parser.add_argument("--title", default="", help="Only index matching job titles")
    parser.add_argument("--job-id", help="Only index this exact catalogue listing")
    parser.add_argument("--match-ready-only", action="store_true", help="Require complete, current matching rules")
    parser.add_argument("--preview", action="store_true", help="Show selected listings without embedding or writing")
    args = parser.parse_args()
    if args.limit < 0:
        parser.error("--limit must be zero or positive")
    try:
        index_jobs(args.limit, args.title, args.job_id, match_ready_only=args.match_ready_only, preview=args.preview)
    except (EmbeddingUnavailable, UsageLimit) as exc:
        raise SystemExit(str(exc)) from exc
