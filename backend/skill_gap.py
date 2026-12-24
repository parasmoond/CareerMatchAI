from hashlib import sha256
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import OperationalError

from backend.auth import RegisteredUser, get_current_user
from backend.database import engine
from backend.source_policy import publication_filters

from backend.models import (
    Job,
    ConfirmedResume,
    CandidateProfile,
)

from backend.eligibility import (
    ParsedJob,
    Preferences,
    condition_result,
    evidence_for,
    normalized,
    preparation_status,
)


router = APIRouter(
    prefix="/jobs",
    tags=["Skill Gap Analysis"],
)

# Response structures
class SkillAssessment(BaseModel):
    skill: str
    requirement: str

    category: Literal[
        "work",
        "capability",
        "preferred",
    ]

    status: Literal[
        "evidence_found",
        "no_evidence",
    ]

    priority: Literal[
        "high",
        "medium",
        "low",
    ] | None = None

    resume_section: str | None = None
    resume_evidence: str | None = None
    matched_term: str | None = None


class EligibilityAssessment(BaseModel):
    key: str
    requirement: str

    status: Literal[
        "satisfied",
        "not_satisfied",
        "unknown",
    ]


class GapSummary(BaseModel):
    total_criteria: int
    evidence_found: int
    no_evidence: int

    eligibility_satisfied: int
    eligibility_failed: int
    eligibility_unknown: int

    evidence_coverage: float | None


class SkillGapReport(BaseModel):
    job_id: str
    job_title: str
    company: str

    summary: GapSummary

    strengths: list[SkillAssessment]
    gaps: list[SkillAssessment]

    eligibility: list[EligibilityAssessment]


# Assess mandatory eligibility requirements
def assess_eligibility(job_id, parsed, prefs):
    checks = []

    for gate in parsed.gates:

        outcomes = [
            condition_result(rule, prefs)
            for rule in gate.alternatives
        ]

        key = sha256(
            (job_id + "\0" + normalized(gate.quote)).encode()
        ).hexdigest()

        if True in outcomes:
            result = True

        elif all(value is False for value in outcomes):
            result = False

        else:
            result = prefs.confirmations.get(key)

        if result is True:
            status = "satisfied"

        elif result is False:
            status = "not_satisfied"

        else:
            status = "unknown"

        checks.append(
            EligibilityAssessment(
                key=key,
                requirement=gate.quote,
                status=status,
            )
        )

    return checks


# Compare the résumé against job requirements
def analyze_requirements(parsed, resume):

    strengths = []
    gaps = []

    priorities = {
        "capability": "high",
        "work": "medium",
        "preferred": "low",
    }

    seen = set()

    for criterion in parsed.criteria:

        if not criterion.concepts:
            continue

        skill = criterion.concepts[0].strip()

        if not skill:
            continue

        identity = (
            criterion.group,
            normalized(skill),
            normalized(criterion.quote),
        )

        if identity in seen:
            continue

        seen.add(identity)

        section, excerpt, concept = evidence_for(
            criterion,
            resume,
        )

        if excerpt is not None:

            strengths.append(
                SkillAssessment(
                    skill=skill,
                    requirement=criterion.quote,
                    category=criterion.group,
                    status="evidence_found",
                    resume_section=section,
                    resume_evidence=excerpt,
                    matched_term=concept,
                )
            )

        else:

            gaps.append(
                SkillAssessment(
                    skill=skill,
                    requirement=criterion.quote,
                    category=criterion.group,
                    status="no_evidence",
                    priority=priorities[criterion.group],
                )
            )

    priority_order = {
        "high": 0,
        "medium": 1,
        "low": 2,
    }

    gaps.sort(
        key=lambda item: (
            priority_order[item.priority],
            item.skill.casefold(),
        )
    )

    return strengths, gaps


# Main skill-gap analysis engine
def analyze_skill_gap(
    job_id: str,
    current_user: RegisteredUser,
) -> SkillGapReport:

    if not job_id.strip() or len(job_id) > 100:
        raise HTTPException(
            status_code=422,
            detail="Invalid job ID.",
        )

    try:
        with engine.connect() as connection:

            # Read the approved résumé of the logged-in user.

            resume = connection.scalar(
                select(ConfirmedResume.content)
                .where(
                    ConfirmedResume.user_id == current_user.id
                )
            )

            if not resume:
                raise HTTPException(
                    status_code=404,
                    detail="Please review and save your résumé first.",
                )

            # Read the selected real job.

            job = connection.execute(
                select(
                    Job.id,
                    Job.title,
                    Job.company,
                    Job.description,
                    Job.evidence_criteria,
                ).where(
                    Job.id == job_id,
                    *publication_filters(),
                    Job.active.is_(True),
                    Job.is_sample.is_(False),
                )
            ).mappings().one_or_none()

            if job is None:
                raise HTTPException(
                    status_code=404,
                    detail="This job is unavailable or expired.",
                )

            # Read confirmed candidate preferences.

            preferences = connection.scalar(
                select(CandidateProfile.matching_preferences)
                .where(
                    CandidateProfile.user_id == current_user.id
                )
            )

    except OperationalError as exc:
        raise HTTPException(
            status_code=503,
            detail="The career database is temporarily unavailable.",
        ) from exc

    # Verify that the job has current AI-generated rules.

    cache = job["evidence_criteria"] or {}

    status = preparation_status(
        job["title"],
        job["description"],
        cache,
    )

    if status == "awaiting":
        raise HTTPException(
            status_code=409,
            detail="This job is awaiting requirement preparation.",
        )

    if status == "incomplete":
        raise HTTPException(
            status_code=409,
            detail="This job has incomplete requirement analysis.",
        )

    parsed = ParsedJob.model_validate(cache["rules"])

    prefs = Preferences.model_validate(
        preferences or {}
    )

    # Run both analysis components.

    strengths, gaps = analyze_requirements(
        parsed,
        resume,
    )

    eligibility = assess_eligibility(
        job_id,
        parsed,
        prefs,
    )

    total = len(strengths) + len(gaps)

    coverage = (
        round(len(strengths) / total * 100, 1)
        if total
        else None
    )

    summary = GapSummary(
        total_criteria=total,
        evidence_found=len(strengths),
        no_evidence=len(gaps),

        eligibility_satisfied=sum(
            check.status == "satisfied"
            for check in eligibility
        ),

        eligibility_failed=sum(
            check.status == "not_satisfied"
            for check in eligibility
        ),

        eligibility_unknown=sum(
            check.status == "unknown"
            for check in eligibility
        ),

        evidence_coverage=coverage,
    )

    return SkillGapReport(
        job_id=job["id"],
        job_title=job["title"],
        company=job["company"],
        summary=summary,
        strengths=strengths,
        gaps=gaps,
        eligibility=eligibility,
    )



# FastAPI endpoint
@router.post(
    "/{job_id}/skill-gap",
    response_model=SkillGapReport,
)
def get_skill_gap(
    job_id: str,
    current_user: RegisteredUser = Depends(get_current_user),
) -> SkillGapReport:

    return analyze_skill_gap(
        job_id=job_id,
        current_user=current_user,
    )
