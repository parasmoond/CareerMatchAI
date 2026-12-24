from heapq import nsmallest
from collections import Counter
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel , ValidationError , Field
from sqlalchemy import or_ , select
from sqlalchemy.exc import OperationalError
from backend.models import JobFeedback
from backend.eligibility import role_key
from sqlalchemy import and_
from backend.job_search import current_embedding
from backend.usage import UsageLimit
from backend.models import JobEmbedding
from backend.resume_matching import get_resume_vector
from math import isfinite
from sqlalchemy import func

from backend.job_search import EmbeddingUnavailable, employment_filter, ranked_ids

from datetime import datetime, timezone
from backend.models import JobSearchInterest

from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert

from backend.models import SavedJob

from backend.database import engine
from backend.source_policy import publication_filters
from backend.models import Job, ConfirmedResume, CandidateProfile
from backend.employer_matching import RequirementMatch
from backend.eligibility import Preferences, ParsedJob, PreparationStatus, evaluate, fingerprint, preparation_status

from backend.auth import RegisteredUser, bearer_scheme, get_current_user
from backend.job_location import BrowserZone, Locality, locality, location_filter, viewer_locality


router = APIRouter(prefix="/jobs", tags=["Jobs"])


class JobListing(BaseModel):
    id: str
    title: str
    company: str
    location: str
    work_mode: str
    employment_type: str
    description: str
    required_skills: list[str]
    preferred_skills: list[str]
    is_sample: bool
    apply_url: str | None = None
    source: str | None = None


class CatalogueListing(JobListing):
    preparation_status: PreparationStatus
    priority_location: str = ""


def catalogue_user(credentials=Depends(bearer_scheme)):
    return get_current_user(credentials) if credentials else None


@router.get("", response_model=list[CatalogueListing])
def list_jobs(
    live_only: bool = False,
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    q: str = Query(default="", max_length=200),
    location: str = Query(default="", max_length=160),
    employment_type: str = Query(default="", max_length=80),
    company: str = Query(default="", max_length=160),
    current_user: RegisteredUser | None = Depends(catalogue_user),
    zone: BrowserZone = "",
) -> list[CatalogueListing]:
    statement = select(Job.__table__).where(Job.active.is_(True), *publication_filters())

    if live_only:
        statement = statement.where(Job.is_sample.is_(False))

    for word in q.split():
        statement = statement.where(
            or_(
                Job.title.icontains(word, autoescape=True),
                Job.company.icontains(word, autoescape=True),
                Job.description.icontains(word, autoescape=True),
            )
        )

    if company.strip():
        statement = statement.where(
            func.trim(Job.company).istartswith(company.strip(), autoescape=True)
        )

    location = location.strip()
    if location:
        statement = statement.where(location_filter(location))

    employment_type = employment_type.strip()
    if employment_type:
        statement = statement.where(employment_filter(employment_type))

    try:
        with engine.connect() as connection:
            nearby = viewer_locality(connection, current_user, zone, location)
            statement = statement.order_by(*nearby.order(), Job.id).offset(offset).limit(limit)
            rows = connection.execute(statement).mappings().all()
    except OperationalError as exc:
        raise HTTPException(
            503, "The job catalogue is temporarily unavailable."
        ) from exc

    return [
        CatalogueListing(
            **row,
            priority_location=nearby.label,
            preparation_status=preparation_status(
                row["title"],
                row["description"],
                row["evidence_criteria"] or {},
            ),
        )
        for row in rows
    ]


class EligibilityCheck(BaseModel):
    key: str
    quote: str
    status: Literal["unknown", "satisfied"]


class JobMatch(BaseModel):
    job: JobListing
    match_score: float | None
    evidence: list[RequirementMatch]
    checks: list[EligibilityCheck]
    pending: bool
    feedback:int = 0


class MatchReport(BaseModel):
    matches: list[JobMatch]
    counts: dict[str, int]
    semantic_status: str = ""
    priority_location: str = ""


@router.get("/matches/me", response_model=list[JobMatch] | MatchReport)
def match_my_jobs(
    current_user: RegisteredUser = Depends(get_current_user),
    limit: int = Query(default=10, ge=1, le=100),
    view: Literal["recommended", "pending"] = "recommended",
    explain: bool = False,
    zone: BrowserZone = "",
) -> list[JobMatch] | MatchReport:
    return match_candidates(current_user, limit, view, explain, zone=zone)


class FeedbackInput(BaseModel):
    job_id: str = Field(min_length=1, max_length=100)
    vote: int = Field(strict=True, ge=-1, le=1)


def role_keys(parsed):
    return sorted({
        role_key(r) for r in parsed.roles if r.strip()
    })


@router.put("/feedback/me")
def save_feedback(
    data: FeedbackInput,
    current_user: RegisteredUser = Depends(get_current_user),
):
    F = JobFeedback
    uid = current_user.id

    with engine.begin() as conn:

        if data.vote == 0:
            conn.execute(
                delete(F).where(
                    F.user_id == uid,
                    F.job_id == data.job_id,
                )
            )
            return {"vote": 0}

        row = conn.execute(
            select(
                Job.title,
                Job.description,
                Job.evidence_criteria,
            )
            .where(
                Job.id == data.job_id,
                *publication_filters(),
                Job.active.is_(True),
                Job.is_sample.is_(False),
                Job.apply_url.is_not(None),
            )
            .with_for_update()
        ).one_or_none()

        if row is None:
            raise HTTPException(404, "Opening unavailable.")

        cache = row.evidence_criteria or {}

        if preparation_status(
            row.title, row.description, cache
        ) != "ready":
            raise HTTPException(
                409, "Refresh your matches first."
            )

        roles = role_keys(
            ParsedJob.model_validate(cache["rules"])
        )

        stmt = insert(F).values(
            user_id=uid,
            job_id=data.job_id,
            vote=data.vote,
            roles=roles,
        )

        conn.execute(
            stmt.on_conflict_do_update(
                index_elements=[F.user_id, F.job_id],
                set_={
                    "vote": data.vote,
                    "roles": roles,
                    "updated_at": func.now(),
                },
            )
        )

    return {"vote": data.vote}


def match_candidates(current_user, limit, view, explain=False, *, company="", location="", employment_type="", keywords="", zone=""):
    resume_query = select(ConfirmedResume.content).where(
        ConfirmedResume.user_id == current_user.id
    )

    try:
        with engine.connect() as connection:
            resume = connection.execute(resume_query).scalar_one_or_none()
            if resume is None:
                raise HTTPException(404, "Review and save your résumé before matching jobs.")
            profile = connection.execute(select(CandidateProfile.target_role, CandidateProfile.matching_preferences ,CandidateProfile.preferred_location,)
                                         .where(CandidateProfile.user_id == current_user.id)).one_or_none()
            prefs = Preferences.model_validate(profile.matching_preferences) if profile else Preferences()
            if profile and not profile.matching_preferences and profile.target_role:
                prefs.roles = [profile.target_role]
            if not prefs.roles:
                raise HTTPException(422, "Set your target roles in Matching preferences first.")

        try:
            vector = get_resume_vector(current_user.id, resume)
            semantic_status = "active" if vector is not None else "no_resume_vector"
        except (EmbeddingUnavailable, UsageLimit):
            vector = None
            semantic_status = "provider_unavailable"

        query = select(Job.__table__).where(
            *publication_filters(),
            Job.active.is_(True),
            Job.is_sample.is_(False),
            Job.apply_url.is_not(None),
        )

        if company:
            query = query.where(Job.company.istartswith(company, autoescape=True))
        if employment_type:
            query = query.where(employment_filter(employment_type))
        for term in keywords.split():
            query = query.where(Job.title.icontains(term, autoescape=True) | Job.description.icontains(term, autoescape=True))
        location = location.strip()
        nearby = Locality() if location else locality(profile.preferred_location if profile else None, zone)
        query = query.add_columns(nearby.tier().label("location_tier"))
        if location:
            query = query.where(
                location_filter(location)
                | Job.work_mode.icontains(location, autoescape=True)
            )

        if vector is not None:
            query = query.outerjoin(
                JobEmbedding,
                and_(JobEmbedding.job_id == Job.id, current_embedding()),
            ).add_columns(
                JobEmbedding.embedding.cosine_distance(vector).label("distance")
            )

        counts = Counter()
        candidates = []
        tiers = {}

        with engine.connect() as connection:
            votes = {}
            totals = Counter()
            samples = Counter()
            adjustments = {}

            for item in connection.execute(
                select(
                    JobFeedback.job_id,
                    JobFeedback.vote,
                    JobFeedback.roles,
                ).where(
                    JobFeedback.user_id == current_user.id
                )
            ):
                votes[item.job_id] = item.vote

                for role in item.roles:
                    totals[role] += item.vote
                    samples[role] += 1
            records = connection.execute(
                query.execution_options(yield_per=100)
            ).mappings()

            for row in records:
                counts["active"] += 1
                cached = row["evidence_criteria"] or {}
                if cached.get("fingerprint") != fingerprint(row["title"], row["description"]):
                    counts["unprepared"] += 1
                    continue
                try:
                    parsed = ParsedJob.model_validate(cached.get("rules"))
                except ValidationError:
                    counts["incomplete"] += 1
                    continue

                verdict = evaluate(
                    row["id"], row["title"], parsed, prefs, resume,
                    counts_by_reason=counts,
                )
                if verdict is None:
                    continue

                bucket = "pending" if verdict["pending"] else "recommended"
                counts[bucket] += 1
                if view != "both" and bucket != view:
                    continue

                match = JobMatch(job=JobListing(**row), **verdict)
                match.feedback = votes.get(row["id"], 0)

                roles = role_keys(parsed)

                trend = sum(
                    totals[r] / (samples[r] + 2)
                    for r in roles
                )

                adjustments[row["id"]] = 3 * (
                    match.feedback
                    or trend / max(1, len(roles))
                )
                distance = row.get("distance")
                tiers[match.job.id] = row["location_tier"]
                candidates.append((match, distance))

        def personalized(match):
            if match.pending or match.match_score is None:
                return 0

            return (
                match.match_score
                + adjustments[match.job.id]
            )
        # Fuse the two orderings. Evidence gets twice the weight of similarity.
        def evidence_key(item):
            match, _ = item

            hits = sum(
                1 for entry in match.evidence
                if entry.excerpt
                and entry.group in ("work", "capability")
            )

            return (
                -personalized(match),
                -hits,
                match.job.id,
            )

        def valid_distance(distance):
            return (
                distance is not None
                and isfinite(distance)
                and -0.000001 <= distance <= 2.000001
            )

        def semantic_key(item):
            match, distance = item

            similarity = max(-1.0, min(1.0, 1 - float(distance)))

            ranking_score = personalized(match) + 2 * similarity

            return (
                -round(ranking_score, 8),
                *evidence_key(item),
            )

        recommended = sorted(
            [item for item in candidates if not item[0].pending],
            key=evidence_key,
        )

        pending = sorted(
            [item for item in candidates if item[0].pending],
            key=evidence_key,
        )

        positions = [
            i for i, (_, distance) in enumerate(recommended)
            if valid_distance(distance)
        ]

        semantic_results = sorted(
            [recommended[i] for i in positions],
            key=semantic_key,
        )

        for position, result in zip(positions, semantic_results):
            recommended[position] = result

        if vector is not None and candidates and not any(
            valid_distance(distance) for _, distance in candidates
        ):
            semantic_status = "no_current_job_vectors"

        # Stable grouping keeps feedback and evidence ordering within each area.
        # Apply it after vector reranking and before limiting either section.
        if nearby.label:
            for group in (recommended, pending):
                group.sort(key=lambda item: tiers[item[0].job.id])
        ordered = recommended + pending
        matches = [match for match, _ in ordered[:limit]]

        if view == "both":
            recommended = [match for match, _ in ordered if not match.pending][:limit]
            pending = [match for match, _ in ordered if match.pending][:3]
            return recommended + pending

        if explain:
            return MatchReport(
                matches=matches,
                counts=dict(counts),
                semantic_status=semantic_status,
                priority_location=nearby.label,
            )
        return matches
    except OperationalError as exc:
        raise HTTPException(503, "Job matching is temporarily unavailable.") from exc



class SavedJobListing(BaseModel):
    id: str
    title: str
    company: str
    location: str
    apply_url: str | None
    active: bool
    work_mode: str
    employment_type: str
    preparation_status: PreparationStatus
    requirements: list[str]


@router.get("/saved/me", response_model=list[SavedJobListing])
def list_saved_jobs(
    current_user: RegisteredUser = Depends(get_current_user),
    zone: BrowserZone = "",
):
    statement = (
        select(
            Job.id, Job.title, Job.company, Job.location,
            Job.apply_url, Job.active, Job.work_mode, Job.employment_type,
            Job.description, Job.evidence_criteria,
        )
        .join(SavedJob, SavedJob.job_id == Job.id)
        .where(SavedJob.user_id == current_user.id, *publication_filters())
    )

    with engine.connect() as connection:
        nearby = viewer_locality(connection, current_user, zone)
        statement = statement.order_by(*nearby.order(), SavedJob.saved_at.desc(), Job.id)
        rows = connection.execute(statement).mappings().all()
    listings = []
    for row in rows:
        cache = row["evidence_criteria"] or {}
        state = preparation_status(row["title"], row["description"], cache)
        quotes = [gate["quote"] for gate in cache["rules"]["gates"]] if state == "ready" else []
        listings.append(SavedJobListing(**row, preparation_status=state, requirements=quotes))
    return listings


@router.put("/saved/me/{job_id}")
def save_job(
    job_id: str,
    current_user: RegisteredUser = Depends(get_current_user),
):
    with engine.begin() as connection:
        active = connection.scalar(
            select(Job.active)
            .where(Job.id == job_id, Job.is_sample.is_(False), *publication_filters())
            .with_for_update()
        )
        if active is None:
            raise HTTPException(404, "Job not found.")
        if not active:
            raise HTTPException(409, "This opening has closed.")

        connection.execute(
            insert(SavedJob)
            .values(user_id=current_user.id, job_id=job_id)
            .on_conflict_do_nothing(
                index_elements=[SavedJob.user_id, SavedJob.job_id]
            )
        )

    return {"saved": True}


@router.delete("/saved/me/{job_id}")
def remove_saved_job(
    job_id: str,
    current_user: RegisteredUser = Depends(get_current_user),
):
    with engine.begin() as connection:
        connection.execute(
            delete(SavedJob).where(
                SavedJob.user_id == current_user.id,
                SavedJob.job_id == job_id,
            )
        )

    return {"saved": False}


class CatalogueSearch(BaseModel):
    q: str = Field(default="", max_length=200)
    location: str = Field(default="", max_length=160)
    employment_type: str = Field(default="", max_length=80)
    offset: int = Field(default=0, ge=0)
    mode: Literal["keyword", "semantic", "hybrid"] = "keyword"
    company: str = Field(default="", max_length=160)    


@router.post("/search", response_model=list[CatalogueListing])
def search_jobs(
    request: CatalogueSearch,
    current_user: RegisteredUser = Depends(get_current_user),
    zone: BrowserZone = "",
):
    page_size = 10

    # Keep browsing and keyword pagination in the same order.
    if request.mode == "keyword" or not request.q.strip():
        rows = list_jobs(
            live_only=True,
            limit=page_size + 1,
            offset=request.offset,
            q=request.q,
            location=request.location,
            employment_type=request.employment_type,
            company=request.company,
            current_user=current_user,
            zone=zone,
        )
    else:
        try:
            with engine.connect() as connection:
                nearby = viewer_locality(connection, current_user, zone, request.location)
            ordered_ids = ranked_ids(
                request.q,
                request.location,
                request.employment_type,
                request.mode,
                company=request.company,
                nearby=nearby,
            )
        except EmbeddingUnavailable as exc:
            raise HTTPException(
                503, f"{exc} Keyword search is available."
            ) from exc

        page_ids = ordered_ids[request.offset:request.offset + page_size + 1]
        rows = []
        if page_ids:
            with engine.connect() as connection:
                records = connection.execute(
                    select(Job.__table__).where(
                        Job.id.in_(page_ids),
                        *publication_filters(),
                        Job.active.is_(True),
                        Job.is_sample.is_(False),
                    )
                ).mappings().all()

            by_id = {record["id"]: record for record in records}
            for job_id in page_ids:
                record = by_id.get(job_id)
                if record is not None:
                    rows.append(
                        CatalogueListing(
                            **record,
                            priority_location=nearby.label,
                            preparation_status=preparation_status(
                                record["title"],
                                record["description"],
                                record["evidence_criteria"] or {},
                            ),
                        )
                    )

    filtered = any(
        value.strip()
        for value in (request.q, request.company, request.location, request.employment_type)
    )
    if filtered:
        # The eleventh row only tells React whether to show Next.
        visible_ids = [job.id for job in rows[:page_size]]
        record = insert(JobSearchInterest).values(
            user_id=current_user.id,
            job_ids=visible_ids,
            searched_at=datetime.now(timezone.utc),
        )
        with engine.begin() as connection:
            connection.execute(
                record.on_conflict_do_update(
                    index_elements=[JobSearchInterest.user_id],
                    set_={
                        "job_ids": record.excluded.job_ids,
                        "searched_at": record.excluded.searched_at,
                    },
                )
            )

    return rows
