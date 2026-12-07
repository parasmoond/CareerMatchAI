from hashlib import sha256

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from backend.database import engine
from backend.eligibility import canonical_skills
from backend.job_search import MODEL, embed
from backend.models import ConfirmedResume, ResumeEmbedding


RESUME_VERSION = f"{MODEL}:resume-v1"

# A budget per section keeps a long experience entry from crowding out
# education, projects, or certifications.
SECTION_LIMITS = {
    "experience": 2200,
    "projects": 1800,
    "skills": 1000,
    "education": 600,
    "certifications": 400,
}


def resume_document(resume: dict) -> str:
    sections = []
    for section, limit in SECTION_LIMITS.items():
        entries = [
            canonical_skills(entry)
            for entry in resume.get(section, [])
            if isinstance(entry, str) and entry.strip()
        ]
        if entries:
            sections.append(f"{section}: " + "; ".join(entries)[:limit])
    return "\n".join(sections)


def get_resume_vector(user_id: int, resume: dict) -> list[float] | None:
    document = resume_document(resume)
    if not document:
        return None

    digest = sha256(document.encode("utf-8")).hexdigest()
    with engine.connect() as connection:
        cached = connection.scalar(
            select(ResumeEmbedding.embedding).where(
                ResumeEmbedding.user_id == user_id,
                ResumeEmbedding.model == RESUME_VERSION,
                ResumeEmbedding.content_hash == digest,
            )
        )
    if cached is not None:
        return list(cached)

    # No database transaction is held open while Gemini answers.
    vector = embed(f"task: search result | query: Find jobs for this candidate.\n{document}")

    with engine.begin() as connection:
        current = connection.scalar(
            select(ConfirmedResume.content)
            .where(ConfirmedResume.user_id == user_id)
            .with_for_update()
        )
        # A concurrent résumé save must not be overwritten by an older request.
        if current is None or resume_document(current) != document:
            return None

        record = insert(ResumeEmbedding).values(
            user_id=user_id,
            model=RESUME_VERSION,
            content_hash=digest,
            embedding=vector,
        )
        connection.execute(record.on_conflict_do_update(
            index_elements=[ResumeEmbedding.user_id],
            set_={
                "model": record.excluded.model,
                "content_hash": record.excluded.content_hash,
                "embedding": record.excluded.embedding,
            },
        ))
    return vector