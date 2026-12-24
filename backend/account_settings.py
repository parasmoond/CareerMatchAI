"""Private account presentation, independent of the candidate's résumé."""
import base64
import io
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from backend.auth import RegisteredUser, get_current_user
from backend.database import engine
from backend.models import AccountSettings

router = APIRouter(prefix="/profile", tags=["Account"])


def clean_photo(value: str) -> bytes:
    # Only the small square crop is sent by the editor. Redraw it without metadata.
    try:
        raw = base64.b64decode(value, validate=True)
        with Image.open(io.BytesIO(raw), formats=("JPEG",)) as source:
            if source.width != source.height or not 64 <= source.width <= 512:
                raise ValueError("Invalid crop")
            image = source.convert("RGB")
            image.info.clear()
            image.thumbnail((384, 384), Image.Resampling.LANCZOS)
            output = io.BytesIO()
            image.save(output, format="JPEG", quality=90, optimize=True)
            return output.getvalue()
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise HTTPException(422, "Choose a valid square photo between 64 and 512 pixels.") from exc


class Changes(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, hide_input_in_errors=True)
    display_name: str | None = Field(None, min_length=1, max_length=80)
    photo: str | None = Field(None, max_length=512_000)

    @field_validator("display_name")
    @classmethod
    def single_line(cls, name: str | None):
        if name and not name.isprintable():
            raise ValueError("Use a single line for your display name.")
        return name


class Account(BaseModel):
    email: str
    created_at: datetime
    display_name: str | None
    photo: str | None


def view(response: Response, user: RegisteredUser, row) -> Account:
    response.headers["Cache-Control"] = "private, no-store"
    return Account(
        email=user.email, created_at=user.created_at,
        display_name=row.display_name if row else None,
        photo=base64.b64encode(row.photo).decode("ascii") if row and row.photo else None,
    )


@router.get("/account")
def read_account(response: Response, user: RegisteredUser = Depends(get_current_user)) -> Account:
    with engine.connect() as conn:
        row = conn.execute(select(AccountSettings.display_name, AccountSettings.photo).where(
            AccountSettings.user_id == user.id
        )).one_or_none()
    return view(response, user, row)


@router.patch("/account")
def edit_account(changes: Changes, response: Response,
                 user: RegisteredUser = Depends(get_current_user)) -> Account:
    # Omitted fields keep their old values. Explicit null removes the override.
    fields = changes.model_dump(exclude_unset=True)
    if not fields:
        raise HTTPException(422, "Choose a photo or edit your display name.")
    if changes.photo is not None:
        fields["photo"] = clean_photo(changes.photo)
    statement = insert(AccountSettings).values(user_id=user.id, **fields)
    statement = statement.on_conflict_do_update(
        index_elements=[AccountSettings.user_id], set_=fields,
    ).returning(AccountSettings.display_name, AccountSettings.photo)
    with engine.begin() as conn:
        row = conn.execute(statement).one()
    return view(response, user, row)
