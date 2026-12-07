from fastapi import APIRouter, Depends, HTTPException, UploadFile
from pydantic import BaseModel
from pypdf import PdfReader
from pypdf.errors import PyPdfError
from backend.resume_extraction import ResumeDraft, extract_draft

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import OperationalError

from backend.database import engine
from backend.models import ConfirmedResume

from backend.auth import RegisteredUser, get_current_user

router = APIRouter(prefix="/resumes", tags=["Résumés"])

MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_PAGES = 10


class ResumePreview(BaseModel):
    user_id: int
    page_count: int
    text: str


@router.post("/upload", response_model=ResumePreview)
def upload_resume(
    file: UploadFile,
    current_user: RegisteredUser = Depends(get_current_user),
) -> ResumePreview:
    # FastAPI gives us a seekable file. Measure it, then return to the start.
    stream = file.file
    size = stream.seek(0, 2)
    stream.seek(0)

    if size == 0:
        raise HTTPException(status_code=422, detail="The uploaded file is empty.")
    if size > MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="Upload a PDF of 5 MiB or less.")

    # Check the file contents as well as letting the PDF parser validate them.
    if stream.read(5) != b"%PDF-":
        raise HTTPException(status_code=415, detail="Please upload a PDF file.")
    stream.seek(0)

    try:
        reader = PdfReader(stream)
        if reader.is_encrypted:
            raise HTTPException(
                status_code=422,
                detail="Upload a PDF without password protection.",
            )

        page_count = len(reader.pages)
        if page_count > MAX_PAGES:
            raise HTTPException(
                status_code=422,
                detail="Upload a résumé of 10 pages or fewer.",
            )

        pages = [(page.extract_text() or "").strip() for page in reader.pages]
    except (PyPdfError, ValueError, OSError, EOFError) as exc:
        raise HTTPException(
            status_code=422,
            detail="Could not read this PDF. Try exporting a fresh copy.",
        ) from exc

    text = "\n\n".join(page for page in pages if page)
    if not text:
        raise HTTPException(
            status_code=422,
            detail="No readable text found. Try a PDF exported from Word or Google Docs.",
        )

    return ResumePreview(
        user_id=current_user.id,
        page_count=page_count,
        text=text,
    )

@router.post("/extract", response_model=ResumeDraft)
def extract_resume(
    preview: ResumePreview = Depends(upload_resume),
) -> ResumeDraft:
    return extract_draft(preview.text)



@router.put("/me", response_model=ResumeDraft)
def save_reviewed_resume(
    reviewed: ResumeDraft,
    current_user: RegisteredUser = Depends(get_current_user),
) -> ResumeDraft:
    content = reviewed.model_dump(mode="json")

    statement = insert(ConfirmedResume).values(
        user_id=current_user.id,
        content=content,
    )
    statement = statement.on_conflict_do_update(
        index_elements=[ConfirmedResume.user_id],
        set_={"content": statement.excluded.content},
    )

    try:
        with engine.begin() as connection:
            connection.execute(statement)
    except OperationalError as exc:
        raise HTTPException(503, "Résumé saving is temporarily unavailable.") from exc

    return reviewed


@router.get("/me", response_model=ResumeDraft)
def get_reviewed_resume(
    current_user: RegisteredUser = Depends(get_current_user),
) -> ResumeDraft:
    statement = select(ConfirmedResume.content).where(
        ConfirmedResume.user_id == current_user.id
    )

    try:
        with engine.connect() as connection:
            content = connection.execute(statement).scalar_one_or_none()
    except OperationalError as exc:
        raise HTTPException(503, "Résumé lookup is temporarily unavailable.") from exc

    if content is None:
        raise HTTPException(404, "You haven't saved a reviewed résumé yet.")

    return ResumeDraft.model_validate(content)