import os
from datetime import datetime, timedelta, timezone

import hashlib
import logging
from fastapi import BackgroundTasks
from sqlalchemy import func, or_
from backend.verification_email import send_password_reset_email

import jwt
from sqlalchemy import delete, select, update
import hmac
import secrets
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pwdlib import PasswordHash
from pydantic import BaseModel, EmailStr, SecretStr , Field
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import OperationalError
from backend.verification_email import send_signup_code

from backend.database import engine
from backend.models import SignupCode, User

router = APIRouter(prefix="/auth", tags=["Authentication"])
password_hasher = PasswordHash.recommended()


class SignupEmail(BaseModel):
    email: EmailStr


class RegisterRequest(SignupEmail):
    password: SecretStr
    code: str = Field(pattern=r"^[0-9]{6}$")


class RegisteredUser(BaseModel):
    id: int
    email: str
    created_at: datetime
# here it will make a 64 digest code from the six digit code
def signup_digest(email: str, code: str) -> str:
    message = f"careermatchai-signup:{email}:{code}".encode()
    return hmac.digest(JWT_SECRET.encode(), message, "sha256").hex()


@router.post("/signup-code", status_code=202)
def request_signup_code(request: SignupEmail) -> dict[str, str]:
    email = str(request.email).lower()
    now = datetime.now(timezone.utc)
    #code generated
    code = f"{secrets.randbelow(1_000_000):06d}"
    #then digested it 
    digest = signup_digest(email, code)
    reply = {"detail": "If this address can be registered, check its inbox."}

    values = {
        "code_digest": digest,
        "sent_at": now,
        "expires_at": now + timedelta(minutes=10),
        "attempts": 0,
    }

    # One active code per address. Concurrent clicks can claim only one send.
    claim = (
        insert(SignupCode)
        .values(email=email, **values)
        .on_conflict_do_update(
            index_elements=[SignupCode.email],
            set_=values,
            where=SignupCode.sent_at <= now - timedelta(seconds=60),
        )
        .returning(SignupCode.email)
    )

    with engine.begin() as connection:
        existing = connection.execute(
            select(User.id).where(User.email == email)
        ).scalar_one_or_none()
        # if account already exist but user try to sign up with that same email
        if existing is not None:
            raise HTTPException(
        status_code=409,
        detail="An account with this email already exists. Please sign in.",
    )
        claimed = connection.execute(claim).scalar_one_or_none()

    if claimed is None:
        return reply

    try:
        send_signup_code(email, code)
    except (OSError, KeyError, ValueError) as exc:
        # Allow a retry after a delivery failure. Preserve any newer code.
        with engine.begin() as connection:
            connection.execute(
                delete(SignupCode).where(
                    SignupCode.email == email,
                    SignupCode.code_digest == digest,
                )
            )
        raise HTTPException(503, "Could not send the verification email.") from exc

    return reply


@router.post("/register", status_code=201, response_model=RegisteredUser)
def register_account(request: RegisterRequest) -> RegisteredUser:
    email = str(request.email).lower()
    password = request.password.get_secret_value()
    if not 15 <= len(password) <= 128:
        raise HTTPException(422, "Use a password between 15 and 128 characters.")

    user = None
    #here it lookup for the verific code to verify the mail
    with engine.begin() as connection:
        pending = connection.execute(
            select(SignupCode.__table__)
            .where(SignupCode.email == email)
            .with_for_update()
        ).mappings().one_or_none()

        if (
            pending is not None
            and pending["expires_at"] > datetime.now(timezone.utc)
            and pending["attempts"] < 5
        ):
            if hmac.compare_digest(
                pending["code_digest"], signup_digest(email, request.code)
            ):
                user = connection.execute(
                    insert(User)
                    .values(email=email, password_hash=password_hasher.hash(password))
                    .on_conflict_do_nothing(index_elements=[User.email])
                    .returning(User.id, User.email, User.created_at)
                ).mappings().one_or_none()

                connection.execute(delete(SignupCode).where(SignupCode.email == email))
            else:
                connection.execute(
                    update(SignupCode)
                    .where(SignupCode.email == email)
                    .values(attempts=SignupCode.attempts + 1)
                )

    # Raise after leaving the transaction so an incorrect attempt is recorded.
    if user is None:
        raise HTTPException(400, "Invalid or expired signup code. Request a new one.")

    return RegisteredUser(**user)



# login wala

class LoginRequest(BaseModel):
    email: EmailStr
    password: SecretStr


class LoginResponse(BaseModel):
    access_token: str
    token_type: str
    expires_in: int


TOKEN_LIFETIME = timedelta(hours=8)
JWT_SECRET = os.environ["JWT_SECRET"]
if len(JWT_SECRET.encode("utf-8")) < 32:
    raise RuntimeError("JWT_SECRET must contain at least 32 bytes.")

# Used so an unknown email still goes through a password verification.
DUMMY_PASSWORD_HASH = password_hasher.hash("unused login timing placeholder")


@router.post("/login", response_model=LoginResponse)
def login_account(request: LoginRequest) -> LoginResponse:
    email = str(request.email).lower()
    password = request.password.get_secret_value()

    statement = select(User.id, User.password_hash , User.session_version).where(User.email == email)

    try:
        with engine.connect() as connection:
            account = connection.execute(statement).mappings().one_or_none()
    except OperationalError as exc:
        raise HTTPException(
            status_code=503,
            detail="Login is temporarily unavailable.",
        ) from exc

    stored_hash = (
        account["password_hash"] if account is not None else DUMMY_PASSWORD_HASH
    )
    password_matches = (
        len(password) <= 128 and password_hasher.verify(password, stored_hash)
    )

    if account is None or not password_matches:
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    now = datetime.now(timezone.utc)
    access_token = jwt.encode(
        {
            "sub": str(account["id"]),
            "sv": account["session_version"],
            "iat": now,
            "exp": now + TOKEN_LIFETIME,
        },
        JWT_SECRET,
        algorithm="HS256",
    )

    return LoginResponse(
        access_token=access_token,
        token_type="bearer",
        expires_in=int(TOKEN_LIFETIME.total_seconds()),
    )


# Get /auth/me 

bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> RegisteredUser:
    unauthorized = HTTPException(
        status_code=401,
        detail="A valid access token is required.",
        headers={"WWW-Authenticate": "Bearer"},
    )

    if credentials is None:
        raise unauthorized

    try:
        claims = jwt.decode(
            credentials.credentials,
            JWT_SECRET,
            algorithms=["HS256"],
            options={"require": ["sub", "iat", "exp"]},
        )
        user_id = int(claims["sub"])
    except (jwt.InvalidTokenError, ValueError, TypeError) as exc:
        raise unauthorized from exc

    statement = select(User.id, User.email, User.created_at).where(
    User.id == user_id,
    User.session_version == claims.get("sv", 0),
)

    try:
        with engine.connect() as connection:
            account = connection.execute(statement).mappings().one_or_none()
    except OperationalError as exc:
        raise HTTPException(
            status_code=503,
            detail="Account lookup is temporarily unavailable.",
        ) from exc

    if account is None:
        raise unauthorized

    return RegisteredUser(**account)


@router.get("/me", response_model=RegisteredUser)
def read_my_account(
    current_user: RegisteredUser = Depends(get_current_user),
) -> RegisteredUser:
    return current_user


RESET_LIFETIME = timedelta(minutes=15)
RESET_COOLDOWN = timedelta(minutes=1)
reset_log = logging.getLogger(__name__)


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=43, max_length=43, pattern=r"^[A-Za-z0-9_-]+$")
    password: SecretStr


def reset_digest(token: str) -> str:
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def deliver_reset_link(email: str, link: str, digest: str) -> None:
    try:
        send_password_reset_email(email, link)
    except (OSError, KeyError, ValueError):
        # Clear only the token whose delivery failed, so the user can retry.
        with engine.begin() as connection:
            connection.execute(
                update(User)
                .where(User.reset_digest == digest)
                .values(reset_digest=None, reset_expires_at=None)
            )
        reset_log.error("Password reset email delivery failed.")


@router.post("/forgot-password", status_code=202)
def forgot_password(request: SignupEmail, background: BackgroundTasks):
    origin = os.environ["FRONTEND_ORIGIN"].rstrip("/")
    email = str(request.email).lower()
    now = datetime.now(timezone.utc)
    token = secrets.token_urlsafe(32)
    digest = reset_digest(token)

    # One active link per user. Repeated clicks within a minute reuse the
    # existing delivery window instead of replacing the link in the inbox.
    with engine.begin() as connection:
        recipient = connection.execute(
            update(User)
            .where(
                func.lower(User.email) == email,
                or_(
                    User.reset_expires_at.is_(None),
                    User.reset_expires_at <= now + RESET_LIFETIME - RESET_COOLDOWN,
                ),
            )
            .values(reset_digest=digest, reset_expires_at=now + RESET_LIFETIME)
            .returning(User.email)
        ).scalar_one_or_none()

    if recipient is not None:
        link = f"{origin}/reset-password#token={token}"
        background.add_task(deliver_reset_link, recipient, link, digest)

    return {"detail": "If an account uses that email, check its inbox for a reset link."}


@router.post("/reset-password")
def reset_password(request: ResetPasswordRequest):
    password = request.password.get_secret_value()
    if not 15 <= len(password) <= 128:
        raise HTTPException(422, "Use a password between 15 and 128 characters.")

    digest = reset_digest(request.token)
    invalid_link = "This reset link has expired or was already used. Request a new one."

    with engine.begin() as connection:
        account = connection.execute(
            select(User.id, User.password_hash)
            .where(
                User.reset_digest == digest,
                User.reset_expires_at > func.now(),
            )
            .with_for_update()
        ).one_or_none()

        if account is None:
            raise HTTPException(400, invalid_link)

        if password_hasher.verify(password, account.password_hash):
            raise HTTPException(422, "Choose a password different from your current password.")

        connection.execute(
            update(User)
            .where(User.id == account.id)
            .values(
                password_hash=password_hasher.hash(password),
                reset_digest=None,
                reset_expires_at=None,
                session_version=User.session_version + 1,
            )
        )

    return {"detail": "Password updated. Sign in with your new password."}