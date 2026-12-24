"""Apply and check the CareerMatchAI schema using a direct cloud connection."""
import argparse
import os
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from dotenv import dotenv_values
from sqlalchemy import Connection, URL, create_engine, inspect, text
from sqlalchemy.exc import SQLAlchemyError

from backend.models import Base


def cloud_url(settings) -> URL:
    host = settings.get("POSTGRES_DIRECT_HOST") or settings.get("POSTGRES_HOST", "")
    if settings.get("APP_ENV") != "production":
        raise ValueError("Set APP_ENV=production in the cloud settings.")
    if not host or "." not in host or host in ("127.0.0.1", "0.0.0.0") or host.endswith(".invalid"):
        raise ValueError("Set POSTGRES_HOST to the cloud database hostname.")
    if "-pooler." in host:
        raise ValueError("Set POSTGRES_DIRECT_HOST to the unpooled Neon hostname for migrations.")
    for name in ("POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB"):
        if not settings.get(name):
            raise ValueError(f"Missing {name}.")
    port = settings.get("POSTGRES_PORT", "5432")
    if not port or not port.isdecimal() or not 0 < int(port) < 65536:
        raise ValueError("Invalid POSTGRES_PORT.")
    return URL.create(
        "postgresql+psycopg", host=host, port=int(port),
        username=settings["POSTGRES_USER"], password=settings["POSTGRES_PASSWORD"],
        database=settings["POSTGRES_DB"],
        query={"sslmode": "verify-full", "sslrootcert": settings.get("PGSSLROOTCERT") or "system"},
    )


def migrate(connection: Connection) -> str:
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    config.attributes["connection"] = connection
    expected = ScriptDirectory.from_config(config).get_current_head()
    connection.execute(text("SET LOCAL lock_timeout = '10s'"))
    connection.execute(text("SET LOCAL search_path = public"))
    connection.execute(text("SELECT pg_advisory_xact_lock(hashtext('careermatchai.migrations'))"))
    existing = set(inspect(connection).get_table_names(schema="public"))
    if existing and ("alembic_version" not in existing or "users" not in existing):
        raise RuntimeError("This database already contains unrelated or unversioned tables.")

    command.upgrade(config, "head")
    current = connection.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
    if current != expected:
        raise RuntimeError("The migration revision does not match the application.")
    command.check(config)
    for table in ("job_embeddings", "resume_embeddings"):
        column = Base.metadata.tables[table].c.embedding
        actual = connection.scalar(text(
            "SELECT format_type(atttypid, atttypmod) FROM pg_attribute "
            "WHERE attrelid = to_regclass(:table) AND attname = 'embedding' AND NOT attisdropped"
        ), {"table": table})
        if actual != f"vector({column.type.dim})":
            raise RuntimeError(f"Unexpected vector dimension in {table}.")
    if connection.scalar(text("SELECT '[1,0]'::vector <=> '[1,0]'::vector")) != 0:
        raise RuntimeError("pgvector similarity check failed.")
    return current


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", type=Path, help="Read only this file, never the local .env.")
    args = parser.parse_args()
    if args.file and not args.file.is_file():
        parser.error("Cloud settings file does not exist.")
    settings = dotenv_values(args.file, interpolate=False) if args.file else os.environ
    try:
        url = cloud_url(settings)
    except ValueError as exc:
        parser.error(str(exc))
    engine = create_engine(url, hide_parameters=True, connect_args={"connect_timeout": 15})
    try:
        with engine.begin() as connection:
            revision = migrate(connection)
    except SQLAlchemyError as exc:
        code = getattr(getattr(exc, "orig", None), "sqlstate", None)
        raise SystemExit(f"Cloud migration failed ({code or type(exc).__name__}). Check the direct host, TLS, credentials and database permissions.") from None
    finally:
        engine.dispose()
    print(f"Verified revision {revision}, {len(Base.metadata.tables)} application tables and pgvector.")


if __name__ == "__main__":
    main()
