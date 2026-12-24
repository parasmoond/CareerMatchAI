from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field

from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.exc import OperationalError

from backend.auth import RegisteredUser, get_current_user
from backend.database import engine
from backend.source_policy import publication_filters

from backend.models import (
    Job,
    LearningRoadmap,
    RoadmapTask,
    RoadmapPreview,
)


router = APIRouter(
    prefix="/roadmaps",
    tags=["Learning Roadmaps"],
)


PREVIEW_LIFETIME = timedelta(hours=24)


class SaveRoadmapRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    preview_id: str = Field(
        pattern=r"^[a-f0-9]{32}$",
    )


@contextmanager
def roadmap_transaction():
    try:
        with engine.begin() as connection:
            yield connection

    except OperationalError as exc:
        raise HTTPException(
            status_code=503,
            detail="Roadmap storage is temporarily unavailable.",
        ) from exc


#stores the temporary previews

def store_roadmap_preview(
    roadmap: dict,
    user_id: int,
) -> dict:

    preview_id = uuid4().hex

    expires_at = (
        datetime.now(timezone.utc)
        + PREVIEW_LIFETIME
    )

    with roadmap_transaction() as connection:

        # Remove expired, unsaved previews.

        connection.execute(
            delete(RoadmapPreview).where(
                RoadmapPreview.expires_at <= func.now(),
                RoadmapPreview.saved_roadmap_id.is_(None),
            )
        )

        # Temporarily store the generated roadmap.

        connection.execute(
            insert(RoadmapPreview).values(
                id=preview_id,
                user_id=user_id,
                payload=roadmap,
                expires_at=expires_at,
            )
        )

    return {
        "preview_id": preview_id,
        "expires_at": expires_at,
        **roadmap,
    }

#primary saving function

@router.post("")
def save_roadmap(
    request: SaveRoadmapRequest,
    current_user: RegisteredUser = Depends(get_current_user),
):

    with roadmap_transaction() as connection:

        # Find the preview belonging to this user.
        # Lock the row to prevent simultaneous duplicate saves.

        preview = connection.execute(
            select(RoadmapPreview)
            .where(
                RoadmapPreview.id == request.preview_id,
                RoadmapPreview.user_id == current_user.id,
            )
            .with_for_update()
        ).mappings().one_or_none()

        if preview is None:
            raise HTTPException(
                status_code=404,
                detail="Roadmap preview not found.",
            )

        # Return the existing roadmap if already saved.

        if preview["saved_roadmap_id"] is not None:
            return {
                "roadmap_id": preview["saved_roadmap_id"],
                "message": "Roadmap already saved.",
                "already_saved": True,
            }

        # Check expiration.

        if preview["expires_at"] <= datetime.now(timezone.utc):
            raise HTTPException(
                status_code=410,
                detail="This roadmap preview has expired.",
            )

        data = preview["payload"]

        # Preserve the roadmap even if the job was removed.

        job_id = connection.scalar(
            select(Job.id)
            .where(Job.id == data["job_id"], *publication_filters())
            .with_for_update(read=True, key_share=True)
        )

        # Save the main roadmap.

        roadmap_id = connection.scalar(
            insert(LearningRoadmap)
            .values(
                user_id=current_user.id,
                job_id=job_id,
                title=data["title"],
                target_role=data["target_role"],
                description=data["description"],
                existing_skills=data["existing_skills"],
                missing_skills=data["missing_skills"],
                duration_weeks=data["duration_weeks"],
                daily_minutes=data["daily_minutes"],
                difficulty=data["difficulty"],
                status="active",

                analysis_snapshot={
                    "company": data["company"],
                    "eligibility": data["eligibility"],
                    "uncovered_gaps": data["uncovered_gaps"],
                },
            )
            .returning(LearningRoadmap.id)
        )

        # Prepare individual tasks for bulk insertion.

        task_rows = []

        for task in data["tasks"]:
            task_rows.append(
                {
                    "roadmap_id": roadmap_id,
                    "week_number": task["week_number"],
                    "task_order": task["task_order"],
                    "title": task["title"],
                    "description": task["description"],
                    "skill": task["skill"],
                    "task_type": task["task_type"],
                    "estimated_minutes": task["estimated_minutes"],
                    "resources": task["resources"],
                    "learning_outcome": task["learning_outcome"],
                }
            )

        # Save all tasks together.

        connection.execute(
            insert(RoadmapTask),
            task_rows,
        )

        # Remember that this preview has been saved.
        # Remove the duplicate JSON payload.

        connection.execute(
            update(RoadmapPreview)
            .where(
                RoadmapPreview.id == request.preview_id,
                RoadmapPreview.user_id == current_user.id,
            )
            .values(
                saved_roadmap_id=roadmap_id,
                payload={},
            )
        )

    return {
        "roadmap_id": roadmap_id,
        "message": "Roadmap saved successfully.",
        "total_tasks": len(task_rows),
        "already_saved": False,
    }


@router.get("")
def get_my_roadmaps(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    current_user: RegisteredUser = Depends(get_current_user),
):

    statement = (
        select(
            LearningRoadmap.id,
            LearningRoadmap.title,
            LearningRoadmap.target_role,
            LearningRoadmap.difficulty,
            LearningRoadmap.duration_weeks,
            LearningRoadmap.daily_minutes,
            LearningRoadmap.status,
            LearningRoadmap.created_at,

            func.count(RoadmapTask.id).label(
                "total_tasks"
            ),

            func.count(RoadmapTask.completed_at).label(
                "completed_tasks"
            ),

            func.coalesce(
                func.sum(RoadmapTask.estimated_minutes),
                0,
            ).label("total_study_minutes"),
        )
        .outerjoin(
            RoadmapTask,
            RoadmapTask.roadmap_id == LearningRoadmap.id,
        )
        .where(
            LearningRoadmap.user_id == current_user.id,
        )
        .group_by(LearningRoadmap.id)
        .order_by(
            LearningRoadmap.created_at.desc(),
            LearningRoadmap.id.desc(),
        )
        .limit(limit)
        .offset(offset)
    )

    with roadmap_transaction() as connection:

        rows = connection.execute(
            statement
        ).mappings().all()

    roadmaps = []

    for row in rows:

        total = row["total_tasks"]
        completed = row["completed_tasks"]

        progress = (
            round(completed / total * 100, 1)
            if total else 0
        )

        roadmaps.append(
            {
                **dict(row),
                "progress_percentage": progress,
                "total_study_hours": round(
                    row["total_study_minutes"] / 60,
                    2,
                ),
            }
        )

    return roadmaps


@router.get("/{roadmap_id}")
def get_roadmap_details(
    roadmap_id: int,
    current_user: RegisteredUser = Depends(get_current_user),
):

    with roadmap_transaction() as connection:

        roadmap = connection.execute(
            select(LearningRoadmap)
            .where(
                LearningRoadmap.id == roadmap_id,
                LearningRoadmap.user_id == current_user.id,
            )
        ).mappings().one_or_none()

        if roadmap is None:
            raise HTTPException(
                status_code=404,
                detail="Roadmap not found.",
            )

        task_rows = connection.execute(
            select(RoadmapTask)
            .where(
                RoadmapTask.roadmap_id == roadmap_id,
            )
            .order_by(
                RoadmapTask.week_number,
                RoadmapTask.task_order,
            )
        ).mappings().all()

    tasks = []

    completed_tasks = 0
    total_minutes = 0

    for row in task_rows:

        completed = row["completed_at"] is not None

        if completed:
            completed_tasks += 1

        total_minutes += row["estimated_minutes"]

        tasks.append(
            {
                **dict(row),
                "completed": completed,
            }
        )

    total_tasks = len(tasks)

    progress = (
        round(completed_tasks / total_tasks * 100, 1)
        if total_tasks else 0
    )

    snapshot = roadmap["analysis_snapshot"] or {}

    return {
        "id": roadmap["id"],
        "job_id": roadmap["job_id"],
        "company": snapshot.get("company"),
        "title": roadmap["title"],
        "description": roadmap["description"],
        "target_role": roadmap["target_role"],
        "difficulty": roadmap["difficulty"],
        "duration_weeks": roadmap["duration_weeks"],
        "daily_minutes": roadmap["daily_minutes"],
        "status": roadmap["status"],

        "existing_skills": roadmap["existing_skills"],
        "missing_skills": roadmap["missing_skills"],

        "eligibility": snapshot.get("eligibility", []),
        "uncovered_gaps": snapshot.get("uncovered_gaps", []),

        "total_tasks": total_tasks,
        "completed_tasks": completed_tasks,
        "remaining_tasks": total_tasks - completed_tasks,
        "progress_percentage": progress,

        "total_study_minutes": total_minutes,
        "total_study_hours": round(total_minutes / 60, 2),

        "created_at": roadmap["created_at"],
        "updated_at": roadmap["updated_at"],

        "tasks": tasks,
    }


@router.delete("/{roadmap_id}", status_code=204)
def delete_roadmap(
    roadmap_id: int,
    current_user: RegisteredUser = Depends(get_current_user),
):

    with roadmap_transaction() as connection:

        deleted_id = connection.scalar(
            delete(LearningRoadmap)
            .where(
                LearningRoadmap.id == roadmap_id,
                LearningRoadmap.user_id == current_user.id,
            )
            .returning(LearningRoadmap.id)
        )

        if deleted_id is None:
            raise HTTPException(
                status_code=404,
                detail="Roadmap not found.",
            )

    return Response(status_code=204)

class TaskProgressRequest(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )

    completed: bool = Field(strict=True)


@router.patch("/{roadmap_id}/tasks/{task_id}")
def update_task_progress(
    roadmap_id: int,
    task_id: int,
    request: TaskProgressRequest,
    current_user: RegisteredUser = Depends(get_current_user),
):

    with roadmap_transaction() as connection:

        # 1. Verify roadmap ownership and lock the roadmap.

        roadmap = connection.execute(
            select(
                LearningRoadmap.id,
                LearningRoadmap.status,
            )
            .where(
                LearningRoadmap.id == roadmap_id,
                LearningRoadmap.user_id == current_user.id,
            )
            .with_for_update()
        ).mappings().one_or_none()

        if roadmap is None:
            raise HTTPException(
                status_code=404,
                detail="Roadmap not found.",
            )

        if roadmap["status"] == "archived":
            raise HTTPException(
                status_code=409,
                detail="Archived roadmaps cannot be updated.",
            )

        # 2. Find the requested task.

        task = connection.execute(
            select(
                RoadmapTask.id,
                RoadmapTask.completed_at,
            )
            .where(
                RoadmapTask.id == task_id,
                RoadmapTask.roadmap_id == roadmap_id,
            )
            .with_for_update()
        ).mappings().one_or_none()

        if task is None:
            raise HTTPException(
                status_code=404,
                detail="Task not found in this roadmap.",
            )

        # 3. Check its current completion state.

        previously_completed = (
            task["completed_at"] is not None
        )

        changed = previously_completed != request.completed

        completed_at = task["completed_at"]

        # 4. Update the task only when necessary.

        if changed:
            # The roadmap lock above serializes progress changes across tabs.
            # Complete in study order and undo in reverse order.
            if request.completed:
                eligible = RoadmapTask.completed_at.is_(None)
                order = (RoadmapTask.week_number, RoadmapTask.task_order, RoadmapTask.id)
                detail = "Finish the earlier tasks first."
            else:
                eligible = RoadmapTask.completed_at.is_not(None)
                order = (RoadmapTask.week_number.desc(), RoadmapTask.task_order.desc(), RoadmapTask.id.desc())
                detail = "Undo the later tasks first."

            allowed_id = connection.execute(
                select(RoadmapTask.id)
                .where(RoadmapTask.roadmap_id == roadmap_id, eligible)
                .order_by(*order)
                .limit(1)
            ).scalar_one_or_none()
            if allowed_id != task_id:
                raise HTTPException(status_code=409, detail=detail)

            completed_at = (
                datetime.now(timezone.utc)
                if request.completed
                else None
            )

            connection.execute(
                update(RoadmapTask)
                .where(
                    RoadmapTask.id == task_id,
                    RoadmapTask.roadmap_id == roadmap_id,
                )
                .values(
                    completed_at=completed_at,
                )
            )

        # 5. Calculate overall progress.

        statistics = connection.execute(
            select(
                func.count(
                    RoadmapTask.id
                ).label("total_tasks"),

                func.count(
                    RoadmapTask.completed_at
                ).label("completed_tasks"),

                func.coalesce(
                    func.sum(RoadmapTask.estimated_minutes),
                    0,
                ).label("total_minutes"),

                func.coalesce(
                    func.sum(
                        RoadmapTask.estimated_minutes
                    ).filter(
                        RoadmapTask.completed_at.is_not(None)
                    ),
                    0,
                ).label("completed_minutes"),
            )
            .where(
                RoadmapTask.roadmap_id == roadmap_id,
            )
        ).mappings().one()

        total_tasks = statistics["total_tasks"]

        completed_tasks = statistics["completed_tasks"]

        remaining_tasks = total_tasks - completed_tasks

        progress_percentage = (
            round(completed_tasks / total_tasks * 100, 1)
            if total_tasks else 0
        )

        # 6. Automatically update roadmap status.

        new_status = roadmap["status"]

        if total_tasks > 0 and completed_tasks == total_tasks:
            new_status = "completed"

        elif roadmap["status"] == "completed":
            new_status = "active"

        if changed or new_status != roadmap["status"]:

            connection.execute(
                update(LearningRoadmap)
                .where(
                    LearningRoadmap.id == roadmap_id,
                    LearningRoadmap.user_id == current_user.id,
                )
                .values(
                    status=new_status,
                    updated_at=datetime.now(timezone.utc),
                )
            )

        # 7. Calculate estimated learning hours.

        completed_hours = round(
            statistics["completed_minutes"] / 60,
            2,
        )

        remaining_hours = round(
            (
                statistics["total_minutes"]
                - statistics["completed_minutes"]
            ) / 60,
            2,
        )

    return {
        "roadmap_id": roadmap_id,
        "task_id": task_id,

        "completed": request.completed,
        "completed_at": completed_at,
        "changed": changed,

        "roadmap_status": new_status,

        "total_tasks": total_tasks,
        "completed_tasks": completed_tasks,
        "remaining_tasks": remaining_tasks,

        "progress_percentage": progress_percentage,

        "estimated_completed_hours": completed_hours,
        "estimated_remaining_hours": remaining_hours,
    }

