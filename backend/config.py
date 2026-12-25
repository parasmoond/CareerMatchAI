"""Shared environment loading and an offline production configuration check."""
import argparse
import os
from collections.abc import Mapping
from ipaddress import ip_address
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import dotenv_values, load_dotenv
from email_validator import EmailNotValidError, validate_email


# Costs are integer cents per UTC day. An unset production budget blocks AI.
LIMIT_DEFAULTS = {
    "API_PER_MINUTE": 90, "AUTH_PER_MINUTE": 15, "AUTH_EMAIL_PER_MINUTE": 5,
    "AI_PER_USER_MINUTE": 10, "AI_DAILY_CENTS": 0, "AI_WORKER_DAILY_CENTS": 0,
    "JOB_WORKER_INTERVAL_SECONDS": 300,
}


def limit(name: str) -> int:
    return int(os.getenv(name, str(LIMIT_DEFAULTS[name])))


def validate_limits(env: Mapping[str, str]) -> None:
    for key, default in LIMIT_DEFAULTS.items():
        value = env.get(key, str(default))
        minimum = 30 if key == "JOB_WORKER_INTERVAL_SECONDS" else 0
        if not value.isascii() or not value.isdecimal() or len(value) > 9 or int(value) < minimum:
            raise RuntimeError(f"Invalid {key}. Use an integer of at least {minimum}.")


def production(env: Mapping[str, str]) -> bool:
    return env.get("APP_ENV") == "production" or bool(env.get("RAILWAY_ENVIRONMENT_ID"))


def database_tls(env: Mapping[str, str]) -> dict[str, str]:
    if not production(env):
        return {}
    return {
        "sslmode": "verify-full",
        "sslrootcert": env.get("PGSSLROOTCERT") or __import__("certifi").where(),
    }


def ai_permitted() -> bool:
    return not production(os.environ) or os.getenv("GEMINI_DATA_USE_APPROVED") == "1"


def load_environment() -> None:
    if not production(os.environ):
        load_dotenv(Path(__file__).resolve().parents[1] / ".env")
    if os.getenv("APP_ENV", "development") not in {"development", "production", "test"}:
        raise RuntimeError("APP_ENV must be development, test or production.")


def frontend_origin(env: Mapping[str, str]) -> str:
    """Use the configured website, never a request's Host or Origin header."""
    deployed = production(env)
    raw = env.get("FRONTEND_ORIGIN", "" if deployed else "http://127.0.0.1:5173").strip()
    parts = urlsplit(raw)
    host = parts.hostname or ""
    local = host in {"localhost", "127.0.0.1", "::1"}
    if (
        not host or parts.username is not None or parts.password is not None
        or parts.path not in {"", "/"} or "?" in raw or "#" in raw or "\\" in raw
        or any(c.isspace() for c in raw) or parts.port == 0
        or (parts.scheme != "https" and not (parts.scheme == "http" and local and not deployed))
    ):
        raise ValueError("Invalid FRONTEND_ORIGIN")
    if deployed:
        try:
            address = ip_address(host)
        except ValueError:
            if "." not in host or host.endswith((".invalid", ".localhost", ".local", ".")):
                raise ValueError("Invalid production hostname")
        else:
            if not address.is_global:
                raise ValueError("Invalid production address")
    return raw.rstrip("/")


def validate_production(env: Mapping[str, str]) -> None:
    """Report setting names only. Never print secret values."""
    validate_limits(env)
    required = {
        "POSTGRES_HOST", "POSTGRES_USER", "POSTGRES_DB", "POSTGRES_PASSWORD",
        "JWT_SECRET", "FRONTEND_ORIGIN", "EMAIL_PROVIDER",
    }
    if env.get("GEMINI_DATA_USE_APPROVED") == "1":
        required.add("GEMINI_API_KEY")
    errors = set()
    if env.get("APP_ENV") != "production":
        errors.add("APP_ENV")
    provider = env.get("EMAIL_PROVIDER")
    if provider == "smtp":
        required.update({"SMTP_HOST", "SMTP_USERNAME", "SMTP_PASSWORD", "SMTP_FROM"})
    elif provider == "resend":
        required.update({"RESEND_API_KEY", "EMAIL_FROM"})
    else:
        errors.add("EMAIL_PROVIDER")
    sender = "EMAIL_FROM" if provider == "resend" else "SMTP_FROM"
    if env.get(sender):
        try:
            validate_email(env[sender], check_deliverability=False, allow_display_name=True)
        except EmailNotValidError:
            errors.add(sender)
    errors.update(key for key in required if not env.get(key, "").strip())
    if len(env.get("JWT_SECRET", "").strip().encode()) < 32:
        errors.add("JWT_SECRET")
    try:
        frontend_origin(env)
    except ValueError:
        errors.add("FRONTEND_ORIGIN")
    for key in ("POSTGRES_PORT", "SMTP_PORT", "JOB_PREP_DAILY_LIMIT", "JOB_EMBED_DAILY_LIMIT"):
        if key not in env or (key == "SMTP_PORT" and provider != "smtp"):
            continue
        try:
            number = int(env[key])
            if number < 0 or (key.endswith("_PORT") and not 1 <= number <= 65535):
                errors.add(key)
        except ValueError:
            errors.add(key)
    if errors:
        raise RuntimeError("Missing or invalid production settings: " + ", ".join(sorted(errors)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Check production settings without connecting to services.")
    parser.add_argument("--file", type=Path, help="Read only this file instead of the process environment.")
    args = parser.parse_args()
    if args.file and not args.file.is_file():
        parser.error("Configuration file does not exist.")
    settings = {k: v or "" for k, v in dotenv_values(args.file, interpolate=False).items()} if args.file else os.environ
    try:
        validate_production(settings)
    except RuntimeError as exc:
        raise SystemExit(str(exc)) from None
    print("Production settings passed offline validation. Credentials and delivery were not tested.")
    if not settings.get("APPROVED_JOB_SOURCES", "").strip():
        print("Catalogue disabled. No production job sources approved.")
    if settings.get("GEMINI_DATA_USE_APPROVED") != "1":
        print("AI and the preparation worker are disabled pending data-use approval.")
