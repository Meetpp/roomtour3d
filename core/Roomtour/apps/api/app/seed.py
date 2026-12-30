"""Create the Room Tour 3D admin from ADMIN_EMAIL and ADMIN_PASSWORD."""

import logging

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from app.config import settings
from app.db import SessionLocal
from app.models import User
from app.auth import hash_password

log = logging.getLogger("uvicorn.error")


def seed_admin() -> None:
    email = settings.admin_email.strip().lower()
    if not email or not settings.admin_password:
        return
    try:
        with SessionLocal() as db:
            user = db.scalar(select(User).where(User.email == email))
            if user is None:
                db.add(
                    User(
                        name="Room Tour 3D admin",
                        email=email,
                        password_hash=hash_password(settings.admin_password),
                        account_type="business",
                        is_platform_admin=True,
                    )
                )
                db.commit()
            elif not user.is_platform_admin:
                log.warning("ADMIN_EMAIL belongs to a normal account. No admin was created.")
    except SQLAlchemyError as error:
        # The API still starts, so /health works without a database.
        log.warning("Admin not created, database not ready: %s", type(error).__name__)
