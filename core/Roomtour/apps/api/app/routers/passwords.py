"""Forgot password, confirm the email address, and change the password.

The emails are in app/email_links.py.
"""

from fastapi import APIRouter, BackgroundTasks, Cookie, Depends, HTTPException, Request, Response
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app import schemas, two_factor
from app.auth import (
    current_user,
    end_other_sessions,
    hash_password,
    hash_token,
    start_session,
    verify_password,
)
from app.db import get_db
from app.email_links import send_reset_email
from app.models import EmailLink, LinkPurpose, User, now
from app.routers.auth import to_me
from app.security import count_email, count_login, login_worked, sign_in_limit

router = APIRouter()


def _use_link(db: Session, token: str, purpose: LinkPurpose) -> tuple[EmailLink, User]:
    # The row lock stops two requests from using one link at the same time.
    link = db.get(EmailLink, hash_token(token), with_for_update=True)
    if link is None or link.purpose != purpose.value or link.expires_at <= now():
        raise HTTPException(410, "This link was used or has expired. Ask for a new one.")
    return link, db.get_one(User, link.user_id)


@router.post("/auth/forgot-password", status_code=202)
@sign_in_limit
def forgot_password(
    request: Request, body: schemas.ForgotPasswordIn, background: BackgroundTasks
) -> dict[str, str]:
    """The same answer for each address, so nobody can find out who has an account."""
    count_email(body.email)
    background.add_task(send_reset_email, body.email)
    return {"status": "received"}


@router.post("/auth/reset-password", status_code=204)
@sign_in_limit
def reset_password(
    request: Request, body: schemas.ResetPasswordIn, db: Session = Depends(get_db)
) -> None:
    link, user = _use_link(db, body.token, LinkPurpose.RESET)
    user.password_hash = hash_password(body.password)
    # The link came by email, so the address is theirs.
    user.email_pending = False
    user.email_confirmed = True
    db.delete(link)
    two_factor.end_steps(db, user)
    # Somebody who knew the old password must not stay signed in.
    end_other_sessions(db, user, None)
    db.commit()
    login_worked(user.email)


@router.post("/auth/confirm-email")
@sign_in_limit
def confirm_email(
    request: Request,
    body: schemas.ConfirmEmailIn,
    response: Response,
    db: Session = Depends(get_db),
) -> schemas.Me:
    """Start the account. It needs the link and the password of the sign-up.

    With the link alone, a stranger could sign up with your address, wait until you open the
    link, and then use the account that you confirmed.
    """
    link, user = _use_link(db, body.token, LinkPurpose.CONFIRM)
    count_login(user.email)
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(400, "This is not the password of the sign-up. Try again, or sign up again.")
    login_worked(user.email)
    user.email_pending = False
    user.email_confirmed = True
    db.delete(link)
    start_session(db, response, user)
    db.commit()
    return to_me(user)


@router.post("/auth/change-password", status_code=204)
@sign_in_limit
def change_password(
    request: Request,
    body: schemas.ChangePasswordIn,
    tn_session: str | None = Cookie(default=None, max_length=4096),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> None:
    count_login(user.email)
    # 400 and not 401: the person is still signed in.
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(400, "The old password is not correct.")
    login_worked(user.email)
    user.password_hash = hash_password(body.password)
    # An open reset link must not undo this change.
    db.execute(delete(EmailLink).where(EmailLink.user_id == user.id))
    two_factor.end_steps(db, user)
    end_other_sessions(db, user, tn_session)
    db.commit()
