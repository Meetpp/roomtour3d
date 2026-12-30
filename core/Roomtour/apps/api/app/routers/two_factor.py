"""Two-step sign-in: the code of the sign-in, and the switch of the admin. Also the code that
confirms an email address. See app/two_factor.py.
"""

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from app import schemas, two_factor
from app.auth import current_user, start_session
from app.db import get_db
from app.models import StepPurpose, User
from app.routers.auth import platform_admin, to_me
from app.security import sign_in_limit

router = APIRouter()


@router.post("/auth/login/code")
@sign_in_limit
def login_code(
    request: Request,
    body: schemas.CodeIn,
    response: Response,
    tn_step: str | None = Cookie(default=None, max_length=4096),
    db: Session = Depends(get_db),
) -> schemas.Me:
    """The second step, after POST /auth/login answered "code_needed"."""
    user = two_factor.use_code(db, response, tn_step, StepPurpose.LOGIN, body.code)
    start_session(db, response, user)
    db.commit()
    return to_me(user)


@router.get("/admin/two-factor")
def setting(
    user: User = Depends(platform_admin), db: Session = Depends(get_db)
) -> schemas.TwoFactorSetting:
    return schemas.TwoFactorSetting(on=two_factor.is_on(db))


@router.post("/admin/two-factor", status_code=204)
def turn_on(user: User = Depends(platform_admin), db: Session = Depends(get_db)) -> None:
    """On for every account. A person who is signed in stays signed in.

    Nothing tests the email first. If it cannot go out, `npm run 2fa:off` on the server turns it off.
    """
    two_factor.set_on(db, True)
    db.commit()


@router.post("/admin/two-factor/off", status_code=204)
def off(user: User = Depends(platform_admin), db: Session = Depends(get_db)) -> None:
    two_factor.set_on(db, False)
    db.commit()


@router.post("/auth/email-code", status_code=202)
@sign_in_limit
def send_email_code(
    request: Request,
    response: Response,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> schemas.CodeNeeded:
    """Send a code to the address of the account. It opens the homes shared with that address."""
    if user.email_confirmed:
        raise HTTPException(409, "Your email address is confirmed already.")
    two_factor.send_code(db, response, user, StepPurpose.CONFIRM)
    return schemas.CodeNeeded()


@router.post("/auth/email-code/confirm", status_code=204)
@sign_in_limit
def confirm_email_code(
    request: Request,
    body: schemas.CodeIn,
    response: Response,
    tn_step: str | None = Cookie(default=None, max_length=4096),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> None:
    if two_factor.use_code(db, response, tn_step, StepPurpose.CONFIRM, body.code).id != user.id:
        raise HTTPException(410, "This code is for a different account. Start again.")
    db.commit()
