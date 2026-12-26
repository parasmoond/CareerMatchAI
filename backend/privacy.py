"""Private account controls. Never accept a subject identifier from the client."""
import base64
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, SecretStr, StrictBool
from sqlalchemy import delete, select, update

from backend import models as m
from backend.auth import RegisteredUser, get_current_user, password_hasher
from backend.config import ai_permitted
from backend.database import engine
from backend.source_policy import publication_filters
from backend.usage import NOTICE_VERSION, enabled, reserve

router = APIRouter(prefix="/profile/privacy", tags=["Privacy"])


class Choice(BaseModel):
    model_config = ConfigDict(extra="forbid")
    allowed: StrictBool
    notice: Literal[NOTICE_VERSION]


@router.get("/ai")
def get_choice(user: RegisteredUser = Depends(get_current_user)):
    with engine.connect() as conn:
        allowed = conn.scalar(select(m.User.ai_allowed).where(
            m.User.id == user.id, m.User.ai_notice == NOTICE_VERSION))
    return {"allowed": allowed, "available": ai_permitted()}


@router.put("/ai")
def set_choice(choice: Choice, user: RegisteredUser = Depends(get_current_user)):
    if choice.allowed and not ai_permitted():
        raise HTTPException(503, "AI is currently unavailable.")
    with engine.begin() as conn:
        conn.execute(update(m.User).where(m.User.id == user.id).values(
            ai_allowed=choice.allowed, ai_notice=choice.notice, ai_changed_at=datetime.now(timezone.utc)))
    return {"allowed": choice.allowed, "available": ai_permitted()}


class Verification(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    password: SecretStr = Field(min_length=1, max_length=128)


class Removal(Verification):
    confirmation: Literal["DELETE"]


def verify(conn, user, request):
    if enabled():
        reserve([(f"privacy:user:{user.id}", 60, 1, 5)])
    row = conn.execute(select(m.User.password_hash, m.User.email, m.User.created_at,
                              m.User.signup_notice, m.User.ai_allowed, m.User.ai_notice,
                              m.User.ai_changed_at).where(m.User.id == user.id)
                       .with_for_update()).mappings().one_or_none()
    if not row or not password_hasher.verify(request.password.get_secret_value(), row["password_hash"]):
        raise HTTPException(403, "Check your current password.")
    return {key: row[key] for key in ("email", "created_at", "signup_notice", "ai_allowed",
                                      "ai_notice", "ai_changed_at")}


# Explicit fields prevent future private server-only columns from leaking into a download.
FIELDS = {
    m.AccountSettings: "display_name photo",
    m.CandidateProfile: "full_name target_role preferred_location matching_preferences preference_history",
    m.ConfirmedResume: "content",
    m.ResumeEmbedding: "model embedding",
    m.SavedJob: "job_id saved_at",
    m.JobSearchInterest: "job_ids searched_at",
    m.AssistantSavedSearch: "filters",
    m.JobFeedback: "job_id vote roles updated_at",
    m.LearningRoadmap: ("id job_id title target_role description analysis_snapshot existing_skills "
                        "missing_skills duration_weeks daily_minutes difficulty status created_at updated_at"),
    m.RoadmapTask: ("id roadmap_id week_number task_order title description skill task_type "
                    "estimated_minutes resources learning_outcome completed_at created_at"),
    m.RoadmapPreview: "payload saved_roadmap_id created_at expires_at",
}


@router.post("/export")
def export_data(request: Verification, user: RegisteredUser = Depends(get_current_user),
                format: Literal["pdf", "json"] = "pdf"):
    with engine.begin() as conn:
        data = {"account": verify(conn, user, request)}
        for model, fields in FIELDS.items():
            statement = select(*(getattr(model, field) for field in fields.split()))
            if model is m.RoadmapTask:
                statement = statement.join(m.LearningRoadmap).where(m.LearningRoadmap.user_id == user.id)
            else:
                statement = statement.where(model.user_id == user.id)
            data[model.__tablename__] = [dict(r) for r in conn.execute(statement).mappings()]
        jobs = {}
        if format == "pdf":
            ids = {r["job_id"] for key in ("saved_jobs", "job_feedback") for r in data[key]}
            for row in data["job_search_interest"]:
                ids.update(row["job_ids"])
            if ids:
                rows = conn.execute(select(m.Job.id, m.Job.title, m.Job.company, m.Job.location)
                                    .where(m.Job.id.in_(ids), *publication_filters()))
                jobs = {r.id: r for r in rows}
    if format == "pdf":
        # Load fonts only for downloads, after the database locks have been released.
        from backend.candidate_pdf import render_report
        return Response(render_report(data, jobs), media_type="application/pdf", headers={
            "Cache-Control": "private, no-store",
            "Content-Disposition": 'attachment; filename="CareerMatchAI-Profile.pdf"',
        })
    for profile in data["account_settings"]:
        photo = profile.pop("photo")
        if photo:
            profile["photo_jpeg_base64"] = base64.b64encode(photo).decode("ascii")
    for vector in data["resume_embeddings"]:
        vector["embedding"] = [float(x) for x in vector["embedding"]]
    return JSONResponse(jsonable_encoder(data), headers={
        "Cache-Control": "private, no-store",
        "Content-Disposition": 'attachment; filename="careermatchai-data.json"',
    })


@router.post("/delete", status_code=204)
def delete_account(request: Removal, user: RegisteredUser = Depends(get_current_user)):
    with engine.begin() as conn:
        account = verify(conn, user, request)
        conn.execute(delete(m.SignupCode).where(m.SignupCode.email == account["email"]))
        conn.execute(delete(m.UsageCounter).where(m.UsageCounter.bucket.in_(
            [f"{key}:user:{user.id}" for key in ("privacy", "api", "ai")])))
        # Foreign keys cascade to the account's profile, résumé, vector, jobs and learning data.
        conn.execute(delete(m.User).where(m.User.id == user.id))
    return Response(status_code=204, headers={"Cache-Control": "no-store"})
