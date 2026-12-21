from typing import Literal
import json
import re
from urllib.error import URLError

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert


from backend.auth import RegisteredUser, get_current_user
from backend.database import engine
from backend.job_location import BrowserZone
from backend.models import AssistantSavedSearch, CandidateProfile
from backend.eligibility import Preferences
from backend.jobs import CatalogueListing, CatalogueSearch, JobMatch, match_candidates, search_jobs
from backend.prepare_job_rules import request_structured


router = APIRouter(prefix="/assistant", tags=["Career assistant"])


class SearchFilters(BaseModel):
    q: str = Field(max_length=200)
    company: str = Field(max_length=160)
    location: str = Field(max_length=160)
    employment_type: str = Field(max_length=80)


Intent = Literal["search", "recommend"]


class PreferenceProposal(BaseModel):
    target_role: str | None = Field(default=None, min_length=1, max_length=150)
    preferred_location: str | None = Field(default=None, min_length=1, max_length=150)


class SearchPlan(SearchFilters):
    intent: Literal["search", "recommend", "propose_preferences"]
    proposal: PreferenceProposal | None = None

class AssistantRequest(BaseModel):
    previous_intent: Intent = "search"
    message: str = Field(min_length=1, max_length=500)
    previous_filters: SearchFilters | None = None


class AssistantResponse(BaseModel):
    intent: Literal["search", "recommend", "propose_preferences"] = "search"
    proposal: PreferenceProposal | None = None
    matches: list[JobMatch] = Field(default_factory=list)
    filters: SearchFilters
    jobs: list[CatalogueListing]


SEARCH_INSTRUCTIONS = """
Choose recommend when the user asks about fit with their resume, personalized matches or eligibility.
Choose search for ordinary browsing. Preserve previous_intent on short refinements.
Use only explicitly requested role or skill keywords in q. Words about fit or explanations are not keywords.
For a standalone recommendation request use only its explicit filters; use previous filters for refinements.
Return the full resulting filters. Use an empty string for an unset field.

q: short keywords for the role, skill, or work requested.
company: the employer explicitly named by the user.
location: the city, region, or country explicitly requested.
employment_type: the requested job type, such as Internship or Full Time.

For a follow-up, keep previous filters unless the user changes or clears them.
For an explicitly new search, start with empty filters.
When the user says to drop a restriction and asks for just a company and location,
clear the unwanted field. Removing Internship does not imply Full Time.
Never invent an employer, location, or qualification.
Keep company and location out of q when they already have their own fields.
Do not add synonyms or commentary to q.
Choose propose_preferences when the user explicitly asks to remember, save,
or update a personal target role or preferred location for future matches.
"Find jobs in India" is search. "Which jobs in India fit me?" is recommend.
"Remember that I prefer India" is propose_preferences.

For propose_preferences, put only the role or location explicitly requested
in the current message into proposal.target_role or proposal.preferred_location.
Never copy previous search filters into a preference proposal.
Use null for an unspecified preference. Leave the four search filters empty.
Employment type, seniority, company, and eligibility answers are separate
from the target role. Never put "internship" into target_role merely because
the user requested internships. For other intents, return proposal as null.
"""

def get_my_preferences(current_user: RegisteredUser) -> dict:
    """Read the signed-in candidate's saved matching preferences."""
    query = select(
        CandidateProfile.target_role,
        CandidateProfile.preferred_location,
        CandidateProfile.matching_preferences,
    ).where(CandidateProfile.user_id == current_user.id)

    with engine.connect() as connection:
        profile = connection.execute(query).one_or_none()

    if profile is None:
        return {
            "profile_exists": False,
            "preferred_location": None,
            "target_roles": [],
            "levels": [],
        }

    preferences = Preferences.model_validate(profile.matching_preferences or {})
    roles = list(preferences.roles)
    if not profile.matching_preferences and profile.target_role:
        roles = [profile.target_role]

    return {
        "profile_exists": True,
        "preferred_location": profile.preferred_location,
        "target_roles": roles,
        "levels": list(preferences.levels),
    }

@router.get("/preferences")
def assistant_preferences(
    current_user: RegisteredUser = Depends(get_current_user),
):
    return get_my_preferences(current_user)

@router.post("/search", response_model=AssistantResponse)
def assistant_search(
    request: AssistantRequest,
    current_user: RegisteredUser = Depends(get_current_user),
    zone: BrowserZone = "",
):
    message = request.message.strip()
    if not message:
        raise HTTPException(422, "Enter a job-search question.")

    previous = request.previous_filters
    if re.match(r"^(?:show me|find|search for)\s+(?:all\s+)?(?:jobs|openings)\s+(?:at|for)\b", message, re.I):
        previous = None
    intent = request.previous_intent if previous else "search"
    context = {
        "previous_intent": intent,
        "message": message,
        "previous_filters": (
            previous.model_dump()
            if previous is not None
            else None
        ),
    }

    try:
        if previous and re.fullmatch(
            r"(?:(?:of|only)\s+)?internships?(?:\s+only)?[.!]?", message, re.IGNORECASE
        ):
            filters = previous.model_copy(update={"employment_type": "Internship"})
        else:
            plan = request_structured(
                SEARCH_INSTRUCTIONS,
                json.dumps(context, ensure_ascii=False),
                SearchPlan,
            )
            if plan.intent == "propose_preferences":
                proposal = plan.proposal or PreferenceProposal()
                if not proposal.target_role and not proposal.preferred_location:
                    raise HTTPException(
                        422,
                        "I can save a target role or preferred location. "
                        "Which would you like me to remember?",
                    )

                return AssistantResponse(
                    intent="propose_preferences",
                    proposal=proposal,
                    filters=SearchFilters(
                        q="", company="", location="", employment_type=""
                    ),
                    jobs=[],
                )

            filters = SearchFilters.model_validate(plan.model_dump())
            intent = plan.intent
    except (URLError, OSError, ValueError, KeyError, IndexError) as exc:
        raise HTTPException(
            503, "The assistant could not interpret your search. Try again shortly."
        ) from exc

    # A model may substitute full-time when the user drops internship.
    # Require explicit evidence for introducing a full-time restriction.
    if re.fullmatch(r"full[\s-]*time", filters.employment_type.strip(), re.I):
        if not re.search(r"\bfull[\s-]*time\b", message, re.I) and not (
            previous and re.fullmatch(r"full[\s-]*time", previous.employment_type.strip(), re.I)
        ):
            filters.employment_type = ""
    if re.search(r"\b(?:not|remove|drop)\s+(?:the\s+)?internships?\b", message, re.I) and re.search(r"\bjust\b", message, re.I) and not re.search(r"\b(?:full[ -]?time|part[ -]?time|contract|temporary|permanent)\b", message, re.I):
        filters.employment_type = ""

    if intent == "recommend":
        matches = match_candidates(current_user, 10, "both", company=filters.company,
                                   location=filters.location, employment_type=filters.employment_type,
                                   keywords=filters.q, zone=zone)
        return AssistantResponse(intent=intent, filters=filters, jobs=[], matches=matches)

    if not any(value.strip() for value in filters.model_dump().values()):
        raise HTTPException(422, "Include a role, skill, company, location, or job type.")

    search = CatalogueSearch(**filters.model_dump(), mode="keyword", offset=0)
    rows = search_jobs(search, current_user, zone=zone)
    return AssistantResponse(filters=filters, jobs=rows[:10])


@router.put("/saved-search", response_model=SearchFilters)
def remember_search(filters: SearchFilters, current_user: RegisteredUser = Depends(get_current_user)):
    values = {key: value.strip() for key, value in filters.model_dump().items()}
    if not any(values.values()):
        raise HTTPException(422, "Search for something before saving your filters.")

    record = insert(AssistantSavedSearch).values(user_id=current_user.id, filters=values)
    with engine.begin() as connection:
        connection.execute(record.on_conflict_do_update(
            index_elements=[AssistantSavedSearch.user_id],
            set_={"filters": record.excluded.filters},
        ))
    return values


@router.get("/saved-search", response_model=SearchFilters | None)
def recall_search(current_user: RegisteredUser = Depends(get_current_user)):
    with engine.connect() as connection:
        return connection.scalar(
            select(AssistantSavedSearch.filters).where(AssistantSavedSearch.user_id == current_user.id)
        )


@router.delete("/saved-search")
def forget_search(current_user: RegisteredUser = Depends(get_current_user)):
    with engine.begin() as connection:
        connection.execute(delete(AssistantSavedSearch).where(AssistantSavedSearch.user_id == current_user.id))
    return {"detail": "Saved search cleared."}
