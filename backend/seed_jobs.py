from sqlalchemy.dialects.postgresql import insert

from backend.database import engine
from backend.models import Job


SAMPLE_JOBS = [
    {
        "id": "sample-backend-intern",
        "title": "Backend Engineering Intern",
        "company": "Sample Company A",
        "location": "Bengaluru",
        "work_mode": "hybrid",
        "employment_type": "internship",
        "description": (
            "Build and test Python API endpoints, write SQL queries, "
            "and help maintain a PostgreSQL-backed application."
        ),
        "required_skills": ["Python", "SQL", "PostgreSQL"],
        "preferred_skills": ["FastAPI", "Docker"],
        "evidence_criteria": {"projects": {"API development": ["API endpoint", "API endpoints", "REST API", "REST APIs"], "SQL queries": ["SQL queries", "SQL query"]}},
        "is_sample": True,
    },
    {
        "id": "sample-frontend-intern",
        "title": "Frontend Engineering Intern",
        "company": "Sample Company B",
        "location": "India",
        "work_mode": "remote",
        "employment_type": "internship",
        "description": (
            "Build accessible React forms, integrate REST APIs, "
            "and test responsive interfaces."
        ),
        "required_skills": ["React", "TypeScript", "CSS"],
        "preferred_skills": ["Accessibility", "Vitest"],
        "evidence_criteria": {"projects": {"Responsive interfaces": ["responsive interfaces", "responsive design", "responsive layout"], "Accessible forms": ["accessible forms", "accessible form"]}},
        "is_sample": True,
    },
    {
        "id": "sample-data-engineer",
        "title": "Junior Data Engineer",
        "company": "Sample Company C",
        "location": "Pune",
        "work_mode": "on-site",
        "employment_type": "full-time",
        "description": (
            "Write SQL transformations, build Python ingestion scripts, "
            "and validate incoming datasets."
        ),
        "required_skills": ["SQL", "Python"],
        "preferred_skills": ["PostgreSQL", "Data modelling"],
        "evidence_criteria": {"experience": {"Data ingestion": ["data ingestion", "ingestion scripts", "ingestion pipeline"]}, "projects": {"Data validation": ["data validation", "validated datasets", "validate datasets"]}},
        "is_sample": True,
    },
    {
        "id": "sample-inventory-operations",
        "title": "Inventory Operations Associate",
        "company": "Sample Company D",
        "location": "Mumbai",
        "work_mode": "on-site",
        "employment_type": "full-time",
        "description": "Use Excel to reconcile inventory. Relevant stock reconciliation experience, an inventory reporting project, supply chain coursework, and a CPIM certification are valued.",
        "required_skills": ["Microsoft Excel"],
        "preferred_skills": [],
        "evidence_criteria": {
            "experience": {"Stock reconciliation": ["reconciled inventory", "inventory reconciliation", "reconciled stock", "stock reconciliation"]},
            "projects": {"Inventory reporting": ["inventory report", "inventory reports", "inventory reporting"]},
            "education": {"Supply chain coursework": ["supply chain", "supply-chain"]},
            "certifications": {"CPIM": ["CPIM", "Certified in Planning and Inventory Management"]},
        },
        "is_sample": True,
    },
]


def seed_jobs() -> None:
    statement = insert(Job).values(SAMPLE_JOBS)
    update_fields = {
        name: statement.excluded[name]
        for name in SAMPLE_JOBS[0]
        if name != "id"
    }

    with engine.begin() as connection:
        connection.execute(
            statement.on_conflict_do_update(
                index_elements=[Job.id],
                set_=update_fields,
            )
        )

    print(f"Imported {len(SAMPLE_JOBS)} sample job listings.")


if __name__ == "__main__":
    seed_jobs()
