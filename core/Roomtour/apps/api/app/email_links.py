"""Emails with a secret link: a new password, or the confirmation of an address.

The endpoints that use the links are in routers/passwords.py.
"""

import logging
from datetime import timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.auth import hash_token, new_token
from app.config import settings
from app.db import SessionLocal
from app.email_template import EmailContent, render
from app.mailer import send_email
from app.models import EmailLink, LinkPurpose, User, now

log = logging.getLogger("uvicorn.error")

LIFETIME = {LinkPurpose.RESET: timedelta(hours=1), LinkPurpose.CONFIRM: timedelta(hours=24)}
PAGE = {LinkPurpose.RESET: "reset-password", LinkPurpose.CONFIRM: "confirm-email"}

RESET = EmailContent(
    subject="Set a new Room Tour 3D password",
    title="Set a new password",
    intro="Somebody asked for a new password for your Room Tour 3D account.",
    button="Set a new password",
    note="The button works one time, for 1 hour. If you did not ask for it, do nothing. "
    "Your password stays the same.",
)
CONFIRM = EmailContent(
    subject="Confirm your email address for Room Tour 3D",
    title="Confirm your email address",
    intro="Somebody made a Room Tour 3D account with this email address. If it was you, confirm the "
    "address and enter your password.",
    button="Confirm my email",
    note="The button works for 24 hours. If it was not you, do nothing. The account does not start.",
)
HAS_ACCOUNT = EmailContent(
    subject="You already have a Room Tour 3D account",
    title="You already have an account",
    intro="Somebody tried to make a Room Tour 3D account with this email address, but you have one already.",
    button="Sign in",
    note="If you forgot your password, you can set a new one on that page. If it was not you, do nothing.",
)


def web(path: str) -> str:
    return f"{settings.frontend_base_url.rstrip('/')}/{path}"


def _new_link(db: Session, user: User, purpose: LinkPurpose) -> str:
    """Replace the last link of this person for this purpose. The caller commits."""
    token = new_token()
    db.execute(
        delete(EmailLink).where(EmailLink.user_id == user.id, EmailLink.purpose == purpose.value)
    )
    db.add(
        EmailLink(
            token_hash=hash_token(token),
            user_id=user.id,
            purpose=purpose.value,
            expires_at=now() + LIFETIME[purpose],
        )
    )
    # After "#", because the browser never sends that part to a server.
    return web(f"{PAGE[purpose]}#token={token}")


def _send(email: str, *, signup: bool) -> None:
    """Runs after the answer, so the time of the answer does not show who has an account."""
    try:
        with SessionLocal() as db:
            # The lock makes two requests at the same time wait. Only the last link works.
            user = db.scalar(select(User).where(User.email == email).with_for_update())
            if user is None:
                return
            if not signup:
                content, link = RESET, _new_link(db, user, LinkPurpose.RESET)
            elif user.email_pending:
                content, link = CONFIRM, _new_link(db, user, LinkPurpose.CONFIRM)
            else:
                content, link = HAS_ACCOUNT, web("login")
            name = user.name
            db.commit()
        send_email(email, content.subject, *render(content, name=name, link=link))
    except Exception as error:
        # Only the type: the text of a mail error can hold the address.
        log.error("An email with a link was not sent: %s", type(error).__name__)


def send_reset_email(email: str) -> None:
    _send(email, signup=False)


def send_signup_email(email: str) -> None:
    _send(email, signup=True)
