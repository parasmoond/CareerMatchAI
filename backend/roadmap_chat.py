from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from sqlalchemy import select, func

from backend.database import engine
from backend.models import RoadmapPreview

from backend.roadmap_engine import (
    RoadmapRequest,
    preview_learning_roadmap,
)

from backend.roadmap_storage import (
    get_my_roadmaps,
    get_roadmap_details,
)

def roadmap_declarations(declaration):

    return [

        declaration(
            "create_learning_roadmap",
            (
                "Generate a personalized learning roadmap "
                "for a selected job using the candidate's "
                "saved resume and actual skill gaps. "
                "Creates a temporary preview only."
            ),
            {
                "job_id": (
                    "Exact job ID from selected job context, "
                    "search results or matching results."
                ),

                "duration_weeks": (
                    "Number of weeks between 1 and 52. "
                    "Example: 4."
                ),

                "daily_minutes": (
                    "Available study minutes per day. "
                    "Two hours means 120."
                ),

                "difficulty": (
                    "One of beginner, intermediate or advanced."
                ),
            },
            ("job_id",),
        ),

        declaration(
            "list_learning_roadmaps",
            (
                "Retrieve the signed-in candidate's saved "
                "learning roadmaps, completion percentages "
                "and estimated study hours."
            ),
            {
                "offset": "Number of roadmaps to skip. Default 0.",
            },
        ),

        declaration(
            "read_learning_roadmap",
            (
                "Read a specific saved roadmap or temporary "
                "preview. Retrieve progress, remaining skills, "
                "weekly assignments and the next incomplete task."
            ),
            {
                "roadmap_id": (
                    "Exact numeric ID of a saved roadmap."
                ),

                "preview_id": (
                    "Exact temporary preview ID from conversation "
                    "context. Use only for unsaved roadmaps."
                ),

                "week_number": (
                    "Optional week number when the user asks "
                    "about a specific week."
                ),
            },
        ),
    ]


def read_roadmap_preview(preview_id, user):

    with engine.connect() as connection:

        preview = connection.execute(
            select(
                RoadmapPreview.payload,
                RoadmapPreview.saved_roadmap_id,
            )
            .where(
                RoadmapPreview.id == preview_id,
                RoadmapPreview.user_id == user.id,
                (
                    (RoadmapPreview.expires_at > func.now())
                    |
                    (RoadmapPreview.saved_roadmap_id.is_not(None))
                ),
            )
        ).mappings().one_or_none()

    if preview is None:
        raise HTTPException(
            status_code=404,
            detail="This roadmap preview is unavailable or expired.",
        )

    if preview["saved_roadmap_id"] is not None:

        return get_roadmap_details(
            roadmap_id=preview["saved_roadmap_id"],
            current_user=user,
        )

    return {
        **preview["payload"],
        "preview_id": preview_id,
        "status": "preview",
    }


def summarize_roadmap(plan, week_number=None):

    tasks = plan["tasks"]

    remaining = [
        task
        for task in tasks
        if not task.get("completed", False)
    ]

    completed_count = len(tasks) - len(remaining)

    remaining_skills = list(
        dict.fromkeys(
            task["skill"]
            for task in remaining
        )
    )

    if week_number is not None:

        if not 1 <= week_number <= plan["duration_weeks"]:
            return {
                "error": (
                    f"This roadmap contains "
                    f"{plan['duration_weeks']} weeks."
                )
            }

        selected_tasks = [
            task
            for task in tasks
            if task["week_number"] == week_number
        ]

    else:

        selected_tasks = remaining[:5]

    def task_details(task):

        return {
            "task_id": task.get("id"),
            "week": task["week_number"],
            "order": task["task_order"],
            "title": task["title"],
            "description": task["description"][:800],
            "skill": task["skill"],
            "task_type": task["task_type"],
            "minutes": task["estimated_minutes"],
            "learning_outcome": task["learning_outcome"],
            "resources": task.get("resources", []),
            "completed": task.get("completed", False),
        }

    return {
        "roadmap_id": plan.get("id"),
        "preview_id": plan.get("preview_id"),
        "title": plan["title"],
        "target_role": plan["target_role"],
        "company": plan.get("company"),

        "status": plan.get("status", "preview"),

        "difficulty": plan["difficulty"],
        "duration_weeks": plan["duration_weeks"],
        "daily_minutes": plan["daily_minutes"],

        "total_tasks": len(tasks),
        "completed_tasks": completed_count,
        "remaining_tasks": len(remaining),

        "progress_percentage": (
            round(completed_count / len(tasks) * 100, 1)
            if tasks else 0
        ),

        "remaining_skills": remaining_skills,

        "uncovered_gaps": plan.get(
            "uncovered_gaps", []
        ),

        "remaining_study_hours": round(
            sum(
                task["estimated_minutes"]
                for task in remaining
            ) / 60,
            2,
        ),

        "next_task": (
            task_details(remaining[0])
            if remaining else None
        ),

        "requested_week": week_number,

        "selected_tasks": [
            task_details(task)
            for task in selected_tasks
        ],

        "tasks_truncated": (
            week_number is None
            and len(remaining) > 5
        ),
    }


ROADMAP_TOOL_NAMES = {
    "create_learning_roadmap",
    "list_learning_roadmaps",
    "read_learning_roadmap",
}


def run_roadmap_tool(name, args, user, result):

    # Tool 1: Generate a personalized roadmap.

    if name == "create_learning_roadmap":

        if result.roadmap_preview is not None:
            return {
                "error": (
                    "A roadmap was already generated "
                    "during this request."
                )
            }

        request = RoadmapRequest.model_validate(args)

        preview = preview_learning_roadmap(
            request=request,
            current_user=user,
        )

        result.intent = "chat"

        result.roadmap_preview = {
            "preview_id": preview["preview_id"],
            "title": preview["title"],
            "duration_weeks": preview["duration_weeks"],
            "total_tasks": preview["total_tasks"],
            "total_study_hours": preview["total_study_hours"],
        }

        weekly_overview = []

        for week in range(
            1,
            preview["duration_weeks"] + 1,
        ):

            week_tasks = [
                task
                for task in preview["tasks"]
                if task["week_number"] == week
            ]

            weekly_overview.append(
                {
                    "week": week,

                    "skills": list(
                        dict.fromkeys(
                            task["skill"]
                            for task in week_tasks
                        )
                    ),

                    "tasks": [
                        task["title"]
                        for task in week_tasks
                    ],
                }
            )

        return {
            "success": True,
            "saved": False,
            "message": "Learning roadmap preview generated.",
            "description": preview["description"],
            "weekly_overview": weekly_overview,
            **summarize_roadmap(preview),
            "preview_id": preview["preview_id"],
        }

    # Tool 2: Retrieve saved roadmaps.

    if name == "list_learning_roadmaps":

        try:
            offset = int(args.get("offset", 0))

        except (ValueError, TypeError):
            return {
                "error": "Invalid roadmap offset."
            }

        if not 0 <= offset <= 2147483647:
            return {
                "error": "Invalid roadmap offset."
            }

        roadmaps = get_my_roadmaps(
            limit=21,
            offset=offset,
            current_user=user,
        )

        return {
            "count": len(roadmaps[:20]),
            "has_more": len(roadmaps) > 20,
            "offset": offset,
            "roadmaps": jsonable_encoder(
                roadmaps[:20]
            ),
        }

    # Tool 3: Read a selected roadmap.

    if name == "read_learning_roadmap":

        roadmap_id = args.get("roadmap_id")

        preview_id = args.get("preview_id")

        week = args.get("week_number")

        if bool(roadmap_id) == bool(preview_id):
            return {
                "error": (
                    "Provide either one saved roadmap ID "
                    "or one preview ID."
                )
            }

        try:

            week_number = (
                int(week)
                if week is not None else None
            )

            if roadmap_id:

                roadmap_id = int(roadmap_id)

                if not 1 <= roadmap_id <= 2147483647:
                    return {
                        "error": "Invalid roadmap ID."
                    }

                plan = get_roadmap_details(
                    roadmap_id=roadmap_id,
                    current_user=user,
                )

            else:

                if (
                    not isinstance(preview_id, str)
                    or len(preview_id) != 32
                ):
                    return {
                        "error": "Invalid preview ID."
                    }

                plan = read_roadmap_preview(
                    preview_id=preview_id,
                    user=user,
                )

        except (ValueError, TypeError):
            return {
                "error": "Invalid roadmap ID or week number."
            }

        return jsonable_encoder(
            summarize_roadmap(
                plan,
                week_number,
            )
        )

    return {
        "error": "Unknown roadmap tool."
    }