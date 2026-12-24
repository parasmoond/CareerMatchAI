import os
from contextlib import asynccontextmanager
from threading import Event, Thread

import psycopg
from backend.config import database_tls, production, validate_production
from backend.http_security import ProductionHTTP, private_validation_error
from fastapi.exceptions import RequestValidationError
from fastapi import Depends, FastAPI, HTTPException
from backend.usage import request_limits
from backend.career_assistant import router as assistant_router
from backend.jobs import router as jobs_router
from backend.assistant_chat import router as assistant_chat_router
from backend.resumes import router as resumes_router
from backend.skill_gap import router as skill_gap_router
from backend.profile import router as profile_router
from backend.account_settings import router as account_router
from backend.roadmap_engine import router as roadmap_router
from backend.auth import router as auth_router
from backend.roadmap_storage import router as roadmap_storage_router
from backend.preference_engine import router as preference_engine_router

@asynccontextmanager
async def lifespan(app: FastAPI):
    from backend.preparation_worker import run

    if production(os.environ):
        validate_production(os.environ)

    daily_limit = int(os.getenv("JOB_PREP_DAILY_LIMIT", "10"))
    embedding_limit = int(os.getenv("JOB_EMBED_DAILY_LIMIT", str(daily_limit)))
    stop = Event()
    # Production uses one separate service, independent of API replica count.
    if not production(os.environ) and (daily_limit > 0 or embedding_limit > 0):
        Thread(target=run, args=(stop, daily_limit, embedding_limit), name="job-preparation", daemon=True).start()
    try:
        yield
    finally:
        stop.set()


deployed = production(os.environ)
app = FastAPI(title="CareerMatchAI", version="0.1.0", lifespan=lifespan,
              openapi_url=None if deployed else "/openapi.json",
              dependencies=[Depends(request_limits)])
if deployed:
    app.add_middleware(ProductionHTTP)
    app.add_exception_handler(RequestValidationError, private_validation_error)

app.include_router(auth_router)

app.include_router(profile_router)
app.include_router(account_router)
app.include_router(resumes_router)
app.include_router(jobs_router)
app.include_router(skill_gap_router)
app.include_router(assistant_router)
app.include_router(assistant_chat_router)
app.include_router(roadmap_router)
app.include_router(roadmap_storage_router)
app.include_router(preference_engine_router)

@app.get("/health/live")
def liveness() -> dict[str, str]:
    return {"service": "CareerMatchAI", "status": "alive"}


@app.get("/health/ready")
def readiness() -> dict[str, str]:
    try:
        with psycopg.connect(
            host=os.getenv("POSTGRES_HOST", "127.0.0.1"),
            port=os.getenv("POSTGRES_PORT", "5432"),
            dbname=os.environ["POSTGRES_DB"],
            user=os.environ["POSTGRES_USER"],
            password=os.environ["POSTGRES_PASSWORD"],
            connect_timeout=3,
            options="-c statement_timeout=3000",
            **database_tls(os.environ),
        ) as connection:
            with connection.cursor() as cursor:
                cursor.execute("SELECT '[1,0]'::vector <=> '[1,0]'::vector")
                row = cursor.fetchone()
    except KeyError as exc:
        raise HTTPException(503, "Database configuration is incomplete.") from exc
    except psycopg.Error as exc:
        raise HTTPException(503, "Database readiness check failed.") from exc

    if row is None or row[0] != 0:
        raise HTTPException(503, "Vector readiness check failed.")

    return {"service": "CareerMatchAI", "status": "ready"}
