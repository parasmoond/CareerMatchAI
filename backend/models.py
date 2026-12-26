from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.dialects.postgresql import JSONB

from pgvector.sqlalchemy import Vector

class Base(DeclarativeBase):
    pass


class UsageCounter(Base):
    __tablename__ = "usage_counters"

    expires_at: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    bucket: Mapped[str] = mapped_column(String(96), primary_key=True)
    amount: Mapped[int] = mapped_column(BigInteger)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True)
    password_hash: Mapped[str] = mapped_column(Text)
    reset_digest: Mapped[str | None] = mapped_column(String(64), unique=True)
    reset_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    session_version: Mapped[int] = mapped_column(server_default="0")
    signup_notice: Mapped[str | None] = mapped_column(String(32))
    ai_allowed: Mapped[bool | None] = mapped_column()
    ai_notice: Mapped[str | None] = mapped_column(String(32))
    ai_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )


class AccountSettings(Base):
    """Cosmetic account details stay out of matching and model prompts."""
    __tablename__ = "account_settings"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    display_name: Mapped[str | None] = mapped_column(String(80))
    photo: Mapped[bytes | None] = mapped_column(LargeBinary)


class CandidateProfile(Base):
    __tablename__ = "candidate_profiles"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    full_name: Mapped[str | None] = mapped_column(String(150))
    target_role: Mapped[str | None] = mapped_column(String(150))
    preferred_location: Mapped[str | None] = mapped_column(String(150))
    matching_preferences: Mapped[dict] = mapped_column(JSONB, server_default="{}")
    preference_history: Mapped[list[dict]] = mapped_column(
        JSONB,
        server_default="[]",
        nullable=False,
    )

class ConfirmedResume(Base):
    __tablename__ = "confirmed_resumes"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    content: Mapped[dict] = mapped_column(JSONB, nullable=False)

class SignupCode(Base):
    __tablename__ = "signup_codes"

    email: Mapped[str] = mapped_column(String(320), primary_key=True)
    code_digest: Mapped[str] = mapped_column(String(64))
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(default=0)


class Job(Base):
    __tablename__ = "jobs"

    id: Mapped[str] = mapped_column(String(100), primary_key=True)
    title: Mapped[str] = mapped_column(String(160))
    company: Mapped[str] = mapped_column(String(160))
    location: Mapped[str] = mapped_column(String(160))
    work_mode: Mapped[str] = mapped_column(String(30))
    employment_type: Mapped[str] = mapped_column(String(40))
    description: Mapped[str] = mapped_column(Text)
    required_skills: Mapped[list[str]] = mapped_column(JSONB)
    preferred_skills: Mapped[list[str]] = mapped_column(JSONB)
    evidence_criteria: Mapped[dict] = mapped_column(JSONB, server_default="{}")
    is_sample: Mapped[bool] = mapped_column(nullable=False)
    source: Mapped[str | None] = mapped_column(String(120))
    apply_url: Mapped[str | None] = mapped_column(Text)
    last_seen: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    active: Mapped[bool] = mapped_column(server_default="true")

#this table tracks the workers activity
class PreparationAttempt(Base):
    __tablename__ = "preparation_attempts"

    id: Mapped[int] = mapped_column(primary_key=True)
    job_id: Mapped[str] = mapped_column(String(100))
    fingerprint: Mapped[str] = mapped_column(String(64))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    state: Mapped[str] = mapped_column(String(20))



class SavedJob(Base):
    __tablename__ = "saved_jobs"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    job_id: Mapped[str] = mapped_column(
        ForeignKey("jobs.id", ondelete="CASCADE"),
        primary_key=True,
    )
    saved_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )

class JobSearchInterest(Base):
    __tablename__ = "job_search_interest"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    job_ids: Mapped[list[str]] = mapped_column(JSONB, nullable=False)
    searched_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )


class JobEmbedding(Base):
    __tablename__ = "job_embeddings"

    job_id: Mapped[str] = mapped_column(
        ForeignKey("jobs.id", ondelete="CASCADE"),
        primary_key=True,
    )
    model: Mapped[str] = mapped_column(String(100))
    content_hash: Mapped[str] = mapped_column(String(32))
    embedding: Mapped[list[float]] = mapped_column(Vector(768))

class ResumeEmbedding(Base):
    __tablename__ = "resume_embeddings"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("confirmed_resumes.user_id", ondelete="CASCADE"),
        primary_key=True,
    )
    model: Mapped[str] = mapped_column(String(100))
    content_hash: Mapped[str] = mapped_column(String(64))
    embedding: Mapped[list[float]] = mapped_column(Vector(768))


class AssistantSavedSearch(Base):
    __tablename__ = "assistant_saved_searches"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    filters: Mapped[dict] = mapped_column(JSONB, nullable=False)


class LearningRoadmap(Base):
    __tablename__ = "learning_roadmaps"

    id: Mapped[int] = mapped_column(primary_key=True)

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
    )

    job_id: Mapped[str | None] = mapped_column(
        ForeignKey("jobs.id", ondelete="SET NULL"),
        index=True,
    )

    title: Mapped[str] = mapped_column(String(250))

    target_role: Mapped[str] = mapped_column(String(160))

    description: Mapped[str] = mapped_column(Text)

    analysis_snapshot: Mapped[dict] = mapped_column(
        JSONB,
        server_default="{}",
    )

    existing_skills: Mapped[list[str]] = mapped_column(
        JSONB,
        server_default="[]",
    )

    missing_skills: Mapped[list[str]] = mapped_column(
        JSONB,
        server_default="[]",
    )

    duration_weeks: Mapped[int] = mapped_column()

    daily_minutes: Mapped[int] = mapped_column()

    difficulty: Mapped[str] = mapped_column(String(20))

    status: Mapped[str] = mapped_column(
        String(20),
        server_default="active",
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
    )

    __table_args__ = (
        CheckConstraint(
            "duration_weeks BETWEEN 1 AND 52",
            name="ck_roadmap_duration",
        ),
        CheckConstraint(
            "daily_minutes BETWEEN 1 AND 1440",
            name="ck_roadmap_daily_minutes",
        ),
        CheckConstraint(
            "difficulty IN ('beginner', 'intermediate', 'advanced')",
            name="ck_roadmap_difficulty",
        ),
        CheckConstraint(
            "status IN ('active', 'paused', 'completed', 'archived')",
            name="ck_roadmap_status",
        ),
    )


class RoadmapTask(Base):
    __tablename__ = "roadmap_tasks"

    id: Mapped[int] = mapped_column(primary_key=True)

    roadmap_id: Mapped[int] = mapped_column(
        ForeignKey(
            "learning_roadmaps.id",
            ondelete="CASCADE",
        ),
    )

    week_number: Mapped[int] = mapped_column()

    task_order: Mapped[int] = mapped_column()

    title: Mapped[str] = mapped_column(String(250))

    description: Mapped[str] = mapped_column(Text)

    skill: Mapped[str] = mapped_column(String(160))

    task_type: Mapped[str] = mapped_column(String(30))

    estimated_minutes: Mapped[int] = mapped_column()

    resources: Mapped[list[dict]] = mapped_column(
        JSONB,
        server_default="[]",
    )

    learning_outcome: Mapped[str] = mapped_column(Text)

    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )

    __table_args__ = (
        UniqueConstraint(
            "roadmap_id",
            "week_number",
            "task_order",
            name="uq_roadmap_task_order",
        ),
        CheckConstraint(
            "week_number BETWEEN 1 AND 52",
            name="ck_roadmap_task_week",
        ),
        CheckConstraint(
            "task_order > 0",
            name="ck_roadmap_task_order",
        ),
        CheckConstraint(
            "estimated_minutes > 0",
            name="ck_roadmap_task_minutes",
        ),
        CheckConstraint(
            """
            task_type IN (
                'learning',
                'practice',
                'project',
                'assessment',
                'revision'
            )
            """,
            name="ck_roadmap_task_type",
        ),
    )


class RoadmapPreview(Base):
    __tablename__ = "roadmap_previews"

    id: Mapped[str] = mapped_column(
        String(32),
        primary_key=True,
    )

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
    )

    payload: Mapped[dict] = mapped_column(JSONB)

    saved_roadmap_id: Mapped[int | None] = mapped_column(
        ForeignKey(
            "learning_roadmaps.id",
            ondelete="CASCADE",
        ),
        unique=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )

    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        index=True,
    )


#Feedback table , stores the feedbacs given by the user

class JobFeedback(Base):
    __tablename__ = "job_feedback"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )

    job_id: Mapped[str] = mapped_column(
        ForeignKey("jobs.id", ondelete="CASCADE"),
        primary_key=True,
    )

    vote: Mapped[int] = mapped_column()

    roles: Mapped[list[str]] = mapped_column(JSONB)

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
    )

    __table_args__ = (
        CheckConstraint("vote IN (-1, 1)", name="ck_job_vote"),
    )
