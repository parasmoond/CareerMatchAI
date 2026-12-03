import os
from datetime import datetime, timedelta, timezone

import jwt
from sqlalchemy import select

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pwdlib import PasswordHash
from pydantic import BaseModel, EmailStr, SecretStr
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import OperationalError

from backend.database import engine
from backend.models import User

router = APIRouter(prefix="/auth", tags=["Authentication"])
password_hasher = PasswordHash.recommended()


class RegisterRequest(BaseModel):
    email: EmailStr
    password: SecretStr


class RegisteredUser(BaseModel):
    id: int
    email: str
    created_at: datetime


@router.post(
    "/register",
    status_code=status.HTTP_201_CREATED,
    response_model=RegisteredUser,
)
def register_account(request: RegisterRequest) -> RegisteredUser:
    password = request.password.get_secret_value()
    if not 15 <= len(password) <= 128:
        raise HTTPException(
            status_code=422,
            detail="Use a password between 15 and 128 characters.",
        )

    email = str(request.email).lower()
    password_hash = password_hasher.hash(password)

    statement = (
        insert(User)
        .values(email=email, password_hash=password_hash)
        .on_conflict_do_nothing(index_elements=[User.email])
        .returning(User.id, User.email, User.created_at)
    )

    try:
        with engine.begin() as connection:
            row = connection.execute(statement).mappings().one_or_none()
    except OperationalError as exc:
        raise HTTPException(
            status_code=503,
            detail="Registration is temporarily unavailable.",
        ) from exc

    if row is None:
        raise HTTPException(status_code=409, detail="Email already registered.")

    return RegisteredUser(**row)



# login wala

class LoginRequest(BaseModel):
    email: EmailStr
    password: SecretStr


class LoginResponse(BaseModel):
    access_token: str
    token_type: str
    expires_in: int


TOKEN_LIFETIME = timedelta(minutes=15)
JWT_SECRET = os.environ["JWT_SECRET"]
if len(JWT_SECRET.encode("utf-8")) < 32:
    raise RuntimeError("JWT_SECRET must contain at least 32 bytes.")

# Used so an unknown email still goes through a password verification.
DUMMY_PASSWORD_HASH = password_hasher.hash("unused login timing placeholder")


@router.post("/login", response_model=LoginResponse)
def login_account(request: LoginRequest) -> LoginResponse:
    email = str(request.email).lower()
    password = request.password.get_secret_value()

    statement = select(User.id, User.password_hash).where(User.email == email)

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
        User.id == user_id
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
