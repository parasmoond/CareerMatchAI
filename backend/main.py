import os
from pathlib import Path

import psycopg
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException

from backend.profile import router as profile_router

from backend.auth import router as auth_router

PROJECT_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(PROJECT_ROOT / ".env")

app = FastAPI(title="CareerMatchAI", version="0.1.0")

app.include_router(auth_router)

app.include_router(profile_router)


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