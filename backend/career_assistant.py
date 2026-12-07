import json
import re
from urllib.error import URLError

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert

from backend.auth import RegisteredUser, get_current_user
from backend.database import engine
from backend.models import AssistantSavedSearch
from backend.jobs import CatalogueListing, CatalogueSearch, search_jobs
from backend.prepare_job_rules import request_structured


router = APIRouter(prefix="/assistant", tags=["Career assistant"])


class SearchFilters(BaseModel):
    q: str = Field(max_length=200)
    company: str = Field(max_length=160)
    location: str = Field(max_length=160)
    employment_type: str = Field(max_length=80)


class AssistantRequest(BaseModel):
    message: str = Field(min_length=1, max_length=500)
    previous_filters: SearchFilters | None = None


class AssistantResponse(BaseModel):
    filters: SearchFilters
    jobs: list[CatalogueListing]


SEARCH_INSTRUCTIONS = """
Convert the user's job-search message into the four search fields.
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
"""


@router.post("/search", response_model=AssistantResponse)
def assistant_search(
    request: AssistantRequest,
    current_user: RegisteredUser = Depends(get_current_user),
):
    message = request.message.strip()
    if not message:
        raise HTTPException(422, "Enter a job-search question.")

    previous = request.previous_filters
    if re.match(r"^(?:show me|find|search for)\s+(?:all\s+)?(?:jobs|openings)\s+(?:at|for)\b", message, re.I):
        previous = None
    context = {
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
            filters = request_structured(
                SEARCH_INSTRUCTIONS,
                json.dumps(context, ensure_ascii=False),
                SearchFilters,
            )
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

    if not any(value.strip() for value in filters.model_dump().values()):
        raise HTTPException(422, "Include a role, skill, company, location, or job type.")

    search = CatalogueSearch(**filters.model_dump(), mode="keyword", offset=0)
    rows = search_jobs(search, current_user)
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
