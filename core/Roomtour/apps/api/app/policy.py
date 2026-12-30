"""The rules of the privacy policy (F23): versions, the allowed text, and who accepted what.

A new account needs one line, before the commit. It refuses an account without the policy:

    from app import policy

    policy.accept(db, user, body.policy_version)

A sign-up that sends an email also calls policy.check() first, before it hides why it stopped.
"""

import json
import logging
import re
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.db import SessionLocal
from app.models import User
from app.policy_models import Consent, PolicyDraft, PolicyVersion

log = logging.getLogger("uvicorn.error")

FIRST_VERSION = Path(__file__).with_name("first_policy.json")
# These words of the sentence become the link to the policy.
LINK_WORDS = "privacy policy"
# An HTML tag or comment, a link or picture, and code. The page shows them as plain text, never as code.
NOT_ALLOWED = re.compile(r"<[a-z/!?]|\]\(|`", re.IGNORECASE)


def current(db: Session) -> PolicyVersion | None:
    """The version that is online."""
    return db.scalar(
        select(PolicyVersion).order_by(PolicyVersion.major.desc(), PolicyVersion.minor.desc()).limit(1)
    )


def find(db: Session, number: str) -> PolicyVersion | None:
    parts = re.fullmatch(r"([0-9]{1,6})\.([0-9]{1,6})", number)
    if parts is None:
        return None
    major, minor = map(int, parts.groups())
    return db.scalar(select(PolicyVersion).filter_by(major=major, minor=minor))


def next_number(online: PolicyVersion | None, important: bool) -> tuple[int, int]:
    """1.0 becomes 1.1 after a small change, and 2.0 after an important one."""
    if online is None:
        return 1, 0
    return (online.major + 1, 0) if important else (online.major, online.minor + 1)


def check_text(text: str) -> None:
    if NOT_ALLOWED.search(text):
        raise HTTPException(
            400, "Use only headings, paragraphs, bold and lists. Links and code do not work here."
        )


def publish(db: Session, admin: User, important: bool, what_changed: str) -> PolicyVersion:
    """The draft becomes a new version. The caller commits."""
    # The lock stops two publications of one draft. The second one finds no draft.
    draft = db.get(PolicyDraft, 1, with_for_update=True)
    online = current(db)
    if draft is None or (
        online and (draft.title, draft.text, draft.sentence) == (online.title, online.text, online.sentence)
    ):
        raise HTTPException(400, "Nothing changed. Edit the policy first.")
    missing = [
        name
        for name, is_there in (
            ("a title", draft.title),
            ("a text", draft.text.strip()),
            ("one sentence about what changed", what_changed),
        )
        if not is_there
    ]
    if missing:
        raise HTTPException(400, f"Before you publish, add: {', '.join(missing)}.")
    if LINK_WORDS not in draft.sentence.lower():
        raise HTTPException(
            400, "The sentence for the sign-up must have the words Privacy Policy. They become the link."
        )

    major, minor = next_number(online, important)
    version = PolicyVersion(
        major=major,
        minor=minor,
        title=draft.title,
        text=draft.text,
        sentence=draft.sentence,
        what_changed=what_changed,
        published_by=admin.id,
    )
    db.add(version)
    db.delete(draft)
    db.flush()
    return version


def check(db: Session, number: str | None) -> PolicyVersion | None:
    """The version that is online, if this is the one that the person accepts. If not, refuse the account.

    With no policy in the database there is nothing to accept. The server adds the first one when it starts.
    """
    online = current(db)
    if online and number != online.number:
        raise HTTPException(
            409,
            "The privacy policy changed. Read it and accept it again."
            if number
            else "Accept the privacy policy first.",
        )
    return online


def accept(db: Session, user: User, number: str | None) -> None:
    """Save that this new person accepts the policy, or refuse the account. The caller commits."""
    online = check(db, number)
    if online:
        db.add(Consent(kind="account", answer=True, version_id=online.id, user_id=user.id))


def agree_to_contact(db: Session, visitor_id: str | None) -> None:
    """A person asks for a call, so the builder may contact them. The caller commits."""
    online = current(db)
    if online:
        db.add(Consent(kind="contact", answer=True, version_id=online.id, visitor_id=visitor_id))


def seed_policy() -> None:
    """Put the first version online in a new database. It never changes a policy that is there."""
    try:
        with SessionLocal() as db:
            if current(db) is None:
                db.add(PolicyVersion(major=1, minor=0, **json.loads(FIRST_VERSION.read_text())))
                db.commit()
    except SQLAlchemyError as error:
        # The API still starts, so /health works without a database.
        log.warning("First privacy policy not added, database not ready: %s", type(error).__name__)
