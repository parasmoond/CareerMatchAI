from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import OperationalError
from sqlalchemy import select

from backend.auth import RegisteredUser, get_current_user
from backend.database import engine
from backend.models import CandidateProfile
from backend.eligibility import Preferences

from pydantic import model_validator
from sqlalchemy import cast, func
from sqlalchemy.dialects.postgresql import JSONB

router = APIRouter(prefix="/profile", tags=["Candidate Profile"])

ProfileText = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=150),
]


class ProfileInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: ProfileText | None
    target_role: ProfileText | None
    preferred_location: ProfileText | None


class SavedProfile(ProfileInput):
    user_id: int

#put /profile/me 
@router.put("/me", response_model=SavedProfile)
def save_my_profile(
    profile: ProfileInput,
    current_user: RegisteredUser = Depends(get_current_user),
) -> SavedProfile:
    details = profile.model_dump()

    statement = (
        insert(CandidateProfile)
        .values(user_id=current_user.id, **details)
        .on_conflict_do_update(
            index_elements=[CandidateProfile.user_id],
            set_=details,
        )
        .returning(
            CandidateProfile.user_id,
            CandidateProfile.full_name,
            CandidateProfile.target_role,
            CandidateProfile.preferred_location,
        )
    )

    try:
        with engine.begin() as connection:
            saved = connection.execute(statement).mappings().one()
    except OperationalError as exc:
        raise HTTPException(
            status_code=503,
            detail="Profile saving is temporarily unavailable.",
        ) from exc

    return SavedProfile(**saved)

# get /profile/me
@router.get("/me", response_model=SavedProfile)
def get_my_profile(
    current_user: RegisteredUser = Depends(get_current_user),
) -> SavedProfile:
    statement = select(
        CandidateProfile.user_id,
        CandidateProfile.full_name,
        CandidateProfile.target_role,
        CandidateProfile.preferred_location,
    ).where(CandidateProfile.user_id == current_user.id)

    try:
        with engine.connect() as connection:
            profile = connection.execute(statement).mappings().one_or_none()
    except OperationalError as exc:
        raise HTTPException(
            status_code=503,
            detail="Profile lookup is temporarily unavailable.",
        ) from exc

    if profile is None:
        raise HTTPException(status_code=404, detail="You haven't saved a profile yet.")

    return SavedProfile(**profile)


@router.get("/matching", response_model=Preferences)
def get_matching(current_user: RegisteredUser = Depends(get_current_user)):
    with engine.connect() as connection:
        row = connection.execute(select(CandidateProfile.matching_preferences, CandidateProfile.target_role)
                                 .where(CandidateProfile.user_id == current_user.id)).one_or_none()
    if row and row.matching_preferences:
        return Preferences.model_validate(row.matching_preferences)
    return Preferences(roles=[row.target_role] if row and row.target_role else [])


@router.put("/matching", response_model=Preferences)
def save_matching(prefs: Preferences, current_user: RegisteredUser = Depends(get_current_user)):
    statement = insert(CandidateProfile).values(user_id=current_user.id, matching_preferences=prefs.model_dump())
    with engine.begin() as connection:
        connection.execute(statement.on_conflict_do_update(index_elements=[CandidateProfile.user_id],
                           set_={"matching_preferences": statement.excluded.matching_preferences}))
    return prefs



class ChatPreferenceUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    target_role: ProfileText | None = None
    preferred_location: ProfileText | None = None

    @model_validator(mode="after")
    def check_changes(self):
        if not self.model_fields_set:
            raise ValueError("Provide a target role or preferred location.")
        if any(getattr(self, name) is None for name in self.model_fields_set):
            raise ValueError("Provide a value for each preference you want to update.")
        return self


@router.patch("/preferences", response_model=SavedProfile)
def update_my_preferences(
    changes: ChatPreferenceUpdate,
    current_user: RegisteredUser = Depends(get_current_user),
) -> SavedProfile:
    fields = changes.model_dump(exclude_unset=True)
    insert_values = dict(fields)
    update_values = dict(fields)

    if changes.target_role is not None:
        # My Matches reads matching_preferences.roles when preferences exist.
        # Keep it in sync with the target_role shown on the profile.
        role_update = {"roles": [changes.target_role]}
        insert_values["matching_preferences"] = role_update
        existing_preferences = func.coalesce(
            CandidateProfile.matching_preferences,
            cast({}, JSONB),
        )
        update_values["matching_preferences"] = existing_preferences.op("||")(
            cast(role_update, JSONB)
        )

    statement = (
        insert(CandidateProfile)
        .values(user_id=current_user.id, **insert_values)
        .on_conflict_do_update(
            index_elements=[CandidateProfile.user_id],
            set_=update_values,
        )
        .returning(
            CandidateProfile.user_id,
            CandidateProfile.full_name,
            CandidateProfile.target_role,
            CandidateProfile.preferred_location,
        )
    )

    try:
        with engine.begin() as connection:
            saved = connection.execute(statement).mappings().one()
    except OperationalError as exc:
        raise HTTPException(
            status_code=503,
            detail="Preference saving is temporarily unavailable.",
        ) from exc

    return SavedProfile(**saved)
