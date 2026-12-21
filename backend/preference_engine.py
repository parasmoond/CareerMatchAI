import hashlib
import json

from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException

from pydantic import BaseModel, ConfigDict, Field

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import OperationalError

from backend.auth import RegisteredUser, get_current_user
from backend.database import engine
from backend.eligibility import Preferences
from backend.models import CandidateProfile


router = APIRouter(
    prefix="/profile",
    tags=["Preference Management"],
)


class PreferenceAction(BaseModel):

    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )

    action: Literal[
        "set_location",
        "clear_location",
        "restore_location",
        "set_roles",
        "add_roles",
        "remove_roles",
        "set_levels",
        "clear_levels",
        "undo",
    ]

    value: str | None = Field(
        default=None,
        min_length=1,
        max_length=1000,
    )


class PreferenceChange(BaseModel):

    model_config = ConfigDict(extra="forbid")

    request: PreferenceAction

    before: dict

    after: dict

    version: str


def extract_state(row):

    if row is None:
        return {
            "preferred_location": None,
            "roles": [],
            "levels": [],
        }

    raw = row["matching_preferences"] or {}

    prefs = Preferences.model_validate(raw)

    roles = list(prefs.roles)

    if not raw and row["target_role"]:
        roles = [row["target_role"]]

    return {
        "preferred_location": row["preferred_location"],
        "roles": roles,
        "levels": list(prefs.levels),
    }


def state_version(state, history):

    content = json.dumps(
        {
            "state": state,
            "history": history,
        },
        sort_keys=True,
        ensure_ascii=False,
    )

    return hashlib.sha256(
        content.encode("utf-8")
    ).hexdigest()


def parse_values(value):

    if not value:
        raise HTTPException(
            status_code=422,
            detail="Please provide a preference value.",
        )

    values = {}

    for item in value.split(","):

        item = item.strip()

        if not item:
            continue

        if len(item) > 150:
            raise HTTPException(
                422,
                "Individual preferences cannot exceed 150 characters.",
            )

        values.setdefault(
            item.casefold(),
            item,
        )

    if not values:
        raise HTTPException(
            422,
            "No valid preferences were provided.",
        )

    return list(values.values())

def calculate_change(request, state, history):

    action = request.action
    value = request.value

    no_value_actions = {
        "clear_location",
        "restore_location",
        "clear_levels",
        "undo",
    }

    if action in no_value_actions and value is not None:
        raise HTTPException(
            422,
            "This action does not accept a value.",
        )

    new_state = dict(state)

    if action == "set_location":

        if not value or len(value) > 150:
            raise HTTPException(
                422,
                "Provide a valid location.",
            )

        new_state["preferred_location"] = value

    elif action == "clear_location":

        new_state["preferred_location"] = None

    elif action in {
        "set_roles",
        "add_roles",
        "remove_roles",
    }:

        requested = parse_values(value)

        existing = {
            role.casefold(): role
            for role in state["roles"]
        }

        if action == "set_roles":

            roles = requested

        elif action == "add_roles":

            for role in requested:

                existing.setdefault(
                    role.casefold(),
                    role,
                )

            roles = list(existing.values())

        else:

            for role in requested:

                existing.pop(
                    role.casefold(),
                    None,
                )

            roles = list(existing.values())

        if not roles:
            raise HTTPException(
                422,
                "Keep at least one target role for matching.",
            )

        if len(roles) > 20:
            raise HTTPException(
                422,
                "You can save up to 20 target roles.",
            )

        new_state["roles"] = roles

    elif action == "set_levels":

        levels = [
            item.casefold()
            for item in parse_values(value)
        ]

        allowed = {
            "intern",
            "entry",
            "mid",
            "senior",
            "lead",
        }

        if not set(levels).issubset(allowed):
            raise HTTPException(
                422,
                "Unsupported seniority level.",
            )

        new_state["levels"] = levels

    elif action == "clear_levels":

        new_state["levels"] = []

    elif action in {"undo", "restore_location"}:

        entry = next(
            (
                item
                for item in reversed(history)
                if action == "undo"
                or "preferred_location" in item["before"]
            ),
            None,
        )

        if entry is None:
            raise HTTPException(
                409,
                "There is no previous preference to restore.",
            )

        fields = (
            ["preferred_location"]
            if action == "restore_location"
            else list(entry["before"])
        )

        for field in fields:

            if state[field] != entry["after"][field]:
                raise HTTPException(
                    409,
                    "Preferences have changed since then. "
                    "Please review your current preferences.",
                )

            new_state[field] = entry["before"][field]

    before = {}
    after = {}

    for key in state:

        if state[key] != new_state[key]:

            before[key] = state[key]
            after[key] = new_state[key]

    if not after:
        raise HTTPException(
            409,
            "Your preferences already match this request.",
        )

    return before, after


def propose_change(
    request: PreferenceAction,
    current_user: RegisteredUser,
):

    with engine.connect() as connection:

        row = connection.execute(
            select(CandidateProfile)
            .where(
                CandidateProfile.user_id == current_user.id
            )
        ).mappings().one_or_none()

    state = extract_state(row)

    history = (
        row["preference_history"] or []
        if row else []
    )

    before, after = calculate_change(
        request,
        state,
        history,
    )

    return PreferenceChange(
        request=request,
        before=before,
        after=after,
        version=state_version(state, history),
    )


@router.post(
    "/preferences/preview",
    response_model=PreferenceChange,
)
def preview_preference_change(
    request: PreferenceAction,
    current_user: RegisteredUser = Depends(get_current_user),
):

    try:
        return propose_change(
            request,
            current_user,
        )

    except OperationalError as exc:
        raise HTTPException(
            503,
            "Preference lookup is temporarily unavailable.",
        ) from exc

@router.post("/preferences/confirm")
def confirm_preference_change(
    proposal: PreferenceChange,
    current_user: RegisteredUser = Depends(get_current_user),
):

    try:

        with engine.begin() as connection:

            # Create the profile if it does not exist.

            connection.execute(
                insert(CandidateProfile)
                .values(
                    user_id=current_user.id,
                )
                .on_conflict_do_nothing(
                    index_elements=[
                        CandidateProfile.user_id
                    ]
                )
            )

            # Lock the candidate's profile.

            row = connection.execute(
                select(CandidateProfile)
                .where(
                    CandidateProfile.user_id == current_user.id
                )
                .with_for_update()
            ).mappings().one()

            state = extract_state(row)

            history = list(
                row["preference_history"] or []
            )

            # Prevent outdated confirmations.

            if proposal.version != state_version(
                state,
                history,
            ):
                raise HTTPException(
                    409,
                    "Preferences changed. Request a new preview.",
                )

            # Recalculate the requested operation.

            before, after = calculate_change(
                proposal.request,
                state,
                history,
            )

            if (
                before != proposal.before
                or after != proposal.after
            ):
                raise HTTPException(
                    409,
                    "The proposed changes are no longer valid.",
                )

            updates = {}

            if "preferred_location" in after:

                updates["preferred_location"] = (
                    after["preferred_location"]
                )

            if "roles" in after or "levels" in after:

                matching = dict(
                    row["matching_preferences"] or {}
                )

                matching["roles"] = after.get(
                    "roles",
                    state["roles"],
                )

                matching["levels"] = after.get(
                    "levels",
                    state["levels"],
                )

                # Preserve experience, education,
                # languages and eligibility answers.

                Preferences.model_validate(matching)

                updates["matching_preferences"] = matching

                if "roles" in after:

                    updates["target_role"] = (
                        after["roles"][0]
                        if after["roles"] else None
                    )

            # Maintain undo history.

            if proposal.request.action == "undo":

                history.pop()

            elif proposal.request.action == "restore_location":

                for index in range(
                    len(history) - 1,
                    -1,
                    -1,
                ):

                    if "preferred_location" in history[index]["before"]:

                        history.pop(index)

                        break

            else:

                history.append(
                    {
                        "action": proposal.request.action,
                        "before": before,
                        "after": after,
                        "changed_at": datetime.now(
                            timezone.utc
                        ).isoformat(),
                    }
                )

            updates["preference_history"] = history[-20:]

            connection.execute(
                update(CandidateProfile)
                .where(
                    CandidateProfile.user_id == current_user.id
                )
                .values(**updates)
            )

    except OperationalError as exc:

        raise HTTPException(
            503,
            "Preference saving is temporarily unavailable.",
        ) from exc

    return {
        "success": True,
        "message": "Preferences updated successfully.",
        "preferences": {
            **state,
            **after,
        },
        "undo_available": bool(history),
    }