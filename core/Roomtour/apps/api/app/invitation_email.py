"""The email that brings an invited person to their invite link."""

import logging
from datetime import datetime
from zoneinfo import ZoneInfo

from app.email_links import web
from app.email_template import EmailContent, render
from app.mailer import send_email
from app.models import Role

log = logging.getLogger("uvicorn.error")

# The business chose a country, but an email has no time zone of its reader. We show India time.
ZONE = ZoneInfo("Asia/Kolkata")
ROLE_NAME = {
    Role.ADMIN: "Admin",
    Role.ARCHITECT: "Architect",
    Role.EXECUTIVE: "Executive",
    Role.AGENT: "Agent",
}


def _line(text: str) -> str:
    """A person typed it: one line only, so it is safe in a subject."""
    return " ".join(text.split())


def send_invitation_email(
    *,
    to: str,
    name: str,
    business: str,
    inviter: str,
    role: Role,
    token: str,
    expires_at: datetime,
) -> bool:
    """False: the mail server did not take it. The invitation and its link still work."""
    business, inviter = _line(business), _line(inviter)
    until = expires_at.astimezone(ZONE)
    content = EmailContent(
        subject=f"{inviter} invited you to join {business} on Room Tour 3D",
        title=f"Join {business}",
        intro=f"{inviter} invited you to work with {business} on Room Tour 3D.",
        details=(
            ("Business", business),
            ("Your role", ROLE_NAME[role]),
            ("Sign in with", to),
            ("Link works until", f"{until.day} {until:%B %Y, %I:%M %p} (India time)"),
        ),
        button="Accept the invitation",
        note="The link works one time and only for this email address. If you did not expect "
        "this invitation, do nothing.",
    )
    # After "#", because the browser never sends that part to a server.
    link = web(f"invite#token={token}")
    try:
        send_email(to, content.subject, *render(content, name=_line(name), link=link))
    except Exception as error:
        # Only the type: the text of a mail error can hold the address.
        log.error("An invitation email was not sent: %s", type(error).__name__)
        return False
    return True
