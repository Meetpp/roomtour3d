"""Passwords, sign-in sessions and the current user.

Other features use `current_user` to require a signed-in user:

    def endpoint(user: User = Depends(current_user)): ...
"""

import hashlib
import secrets
from datetime import timedelta

from fastapi import Cookie, Depends, HTTPException, Request, Response
from pwdlib import PasswordHash
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import AuthSession, Role, User, now

COOKIE_NAME = "tn_session"

# A business with no free credits left can still do these: pay, and look after its own accounts.
OPEN_WITH_NO_CREDITS = ("/auth/", "/billing/", "/settings", "/admin/", "/events", "/policy/")

_hasher = PasswordHash.recommended()  # Argon2id
# Checked when the email is unknown, so both failures take the same time.
_dummy_hash = _hasher.hash(secrets.token_hex(16))


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    matches = _hasher.verify(password, password_hash or _dummy_hash)
    return matches and password_hash is not None


def new_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """Only the hash of a token is stored."""
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(db: Session, response: Response, user: User) -> None:
    """Add a session row and set the cookie. The caller commits."""
    token = new_token()
    lifetime = timedelta(days=settings.session_days)
    db.add(AuthSession(token_hash=hash_token(token), user_id=user.id, expires_at=now() + lifetime))
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=int(lifetime.total_seconds()),
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
    )


def end_other_sessions(db: Session, user: User, token: str | None) -> None:
    """Sign the person out everywhere but here. The caller commits."""
    others = delete(AuthSession).where(AuthSession.user_id == user.id)
    if token:
        others = others.where(AuthSession.token_hash != hash_token(token))
    db.execute(others)


def end_session(db: Session, response: Response, token: str | None) -> None:
    if token:
        session = db.get(AuthSession, hash_token(token))
        if session:
            db.delete(session)
            db.commit()
    response.delete_cookie(COOKIE_NAME, httponly=True, samesite="lax", secure=settings.cookie_secure)


def signed_in(
    tn_session: str | None = Cookie(default=None, max_length=4096),
    db: Session = Depends(get_db),
) -> User:
    session = db.get(AuthSession, hash_token(tn_session)) if tn_session else None
    if session is None or session.expires_at <= now():
        raise HTTPException(401, "Please sign in.")
    return db.get_one(User, session.user_id)


def current_user(
    request: Request,
    tn_session: str | None = Cookie(default=None, max_length=4096),
    db: Session = Depends(get_db),
) -> User:
    """The signed-in person. It also refuses a change when their business has no free credits left."""
    user = signed_in(tn_session, db)
    path = request.url.path
    changes = request.method not in ("GET", "HEAD", "OPTIONS")
    # A payment that already runs must always finish, also one of a booking.
    if changes and not path.startswith(OPEN_WITH_NO_CREDITS) and not path.endswith("/payment/verify"):
        from app.credits import check_credits_left  # app.credits imports this file.

        check_credits_left(db, user)
    return user


def role_of(user: User) -> Role:
    if user.is_platform_admin:
        return Role.PLATFORM_ADMIN
    # A person with more than one business is an agent in each, so the first one is enough.
    if user.membership:
        return Role(user.membership.role)
    return Role.INDIVIDUAL
