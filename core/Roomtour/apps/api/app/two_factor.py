"""Two-step sign-in (2FA): a code by email after the password. The Room Tour 3D admin turns it on or
off for every account together. A person has no choice of their own. It is off at the start.

The same code also confirms an email address, for a home that is shared with some people only.

The code is only in the email. We save a hash of it together with the token of the step, and that
token is only in the cookie of the browser. So the database alone does not give the code.

While it is on and the email cannot go out, nobody can sign in. Never skip the code.
`npm run 2fa:off` turns it off without a sign-in.
"""

import logging
import secrets
from datetime import timedelta

from fastapi import HTTPException, Response
from sqlalchemy import delete, or_
from sqlalchemy.orm import Session

from app.auth import hash_token, new_token
from app.config import settings
from app.email_template import EmailContent, render
from app.mailer import send_email
from app.models import PlatformSetting, SignInStep, StepPurpose, User, now
from app.security import code_worked, count_code, count_code_email

log = logging.getLogger("uvicorn.error")

STEP_COOKIE = "tn_step"
STEP_LIFETIME = timedelta(minutes=10)

# The code is not in the subject: a locked phone shows the subject.
SUBJECT = "Your Room Tour 3D code"
EMAIL = {
    StepPurpose.LOGIN: EmailContent(
        subject=SUBJECT,
        title="Your sign-in code",
        intro="Enter this code to sign in to Room Tour 3D.",
        note="It works one time, for 10 minutes. Never give it to anybody. "
        "If you did not sign in, somebody knows your password. Change it now.",
    ),
    # A stranger can have made the account with this address, so it does not say "your account".
    StepPurpose.CONFIRM: EmailContent(
        subject=SUBJECT,
        title="Confirm your email address",
        intro="Enter this code in Room Tour 3D to open the home that was shared with you.",
        note="It works one time, for 10 minutes. Never give it to anybody. "
        "If you did not ask for it, somebody else used your email address. Do nothing.",
    ),
}


def _hash_code(token: str, code: str) -> str:
    return hash_token(f"{token}:{code}")


def send_code(db: Session, response: Response, user: User, purpose: StepPurpose) -> None:
    """It gives no session, only the cookie of the step. For LOGIN, first check the
    password. Commits."""
    count_code_email(user.id)
    token = new_token()
    code = f"{secrets.randbelow(1_000_000):06}"
    # The old ones too, so the table stays small.
    db.execute(
        delete(SignInStep).where(
            SignInStep.user_id == user.id,
            or_(SignInStep.purpose != StepPurpose.LOGIN.value, SignInStep.expires_at <= now()),
        )
    )
    db.add(
        SignInStep(
            token_hash=hash_token(token),
            user_id=user.id,
            purpose=purpose.value,
            code_hash=_hash_code(token, code),
            expires_at=now() + STEP_LIFETIME,
        )
    )
    # Before the email: a slow mail server must not hold the database.
    db.commit()
    try:
        send_email(user.email, SUBJECT, *render(EMAIL[purpose], name=user.name, code=code))
    except Exception as error:
        # Only the type: the text of a mail error can hold the address.
        log.error("A sign-in code was not sent: %s", type(error).__name__)
        raise HTTPException(503, "We could not send the code. Try again in a few minutes.") from None
    response.set_cookie(
        STEP_COOKIE,
        token,
        max_age=int(STEP_LIFETIME.total_seconds()),
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
    )


def use_code(db: Session, response: Response, token: str | None, purpose: StepPurpose, code: str) -> User:
    """The person of this step, if the code is correct. The step ends. The caller commits."""
    # The row lock stops two requests from using one step at the same time.
    step = db.get(SignInStep, hash_token(token), with_for_update=True) if token else None
    if step is None or step.purpose != purpose.value or step.expires_at <= now():
        raise HTTPException(410, "This code has ended. Start again to get a new one.")
    count_code(step.user_id)
    if not secrets.compare_digest(step.code_hash, _hash_code(token, code)):
        raise HTTPException(400, "This code is not correct. Try again.")
    code_worked(step.user_id)
    db.delete(step)
    response.delete_cookie(STEP_COOKIE, httponly=True, samesite="lax", secure=settings.cookie_secure)
    user = db.get_one(User, step.user_id)
    # The code came by email, so the address is theirs.
    user.email_confirmed = True
    return user


def end_steps(db: Session, user: User) -> None:
    """Every open step of this person. The caller commits."""
    db.execute(delete(SignInStep).where(SignInStep.user_id == user.id))


def is_on(db: Session) -> bool:
    row = db.get(PlatformSetting, 1)
    return row is not None and row.two_factor


def set_on(db: Session, on: bool) -> None:
    """For every account. The caller commits."""
    row = db.get(PlatformSetting, 1)
    if row is None:
        db.add(PlatformSetting(id=1, two_factor=on))
    else:
        row.two_factor = on
