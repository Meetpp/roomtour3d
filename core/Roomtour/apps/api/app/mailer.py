"""Send an email over SMTP.

Without settings it goes to the mail catcher (`npm run mail:up`, inbox on http://localhost:8025).
"""

import smtplib
import ssl
from email.message import EmailMessage
from email.utils import make_msgid
from pathlib import Path

from app.config import settings
from app.email_template import LOGO_ID

TIMEOUT_SECONDS = 10
TLS_FROM_THE_START = 465
# In the email itself: mail apps show no SVG, and they often block pictures from the web.
LOGO = Path(__file__).with_name("email_logo.png").read_bytes()


class EmailDisabled(Exception):
    """EMAIL_ENABLED is off. The callers handle it like a mail server that is down."""


def _connect() -> smtplib.SMTP:
    """With a user it is a real mail server: never send the password without TLS."""
    address = {"host": settings.smtp_host, "port": settings.smtp_port, "timeout": TIMEOUT_SECONDS}
    if settings.smtp_port == TLS_FROM_THE_START:
        return smtplib.SMTP_SSL(**address, context=ssl.create_default_context())
    server = smtplib.SMTP(**address)
    if settings.smtp_user:
        try:
            server.starttls(context=ssl.create_default_context())
        except Exception:
            server.close()
            raise
    return server


def send_email(to: str, subject: str, text: str, html: str) -> None:
    """`text` and `html` come from app/email_template.py. The mail app shows one of them."""
    if not settings.email_enabled:
        raise EmailDisabled
    message = EmailMessage()
    message["From"] = settings.email_from
    message["To"] = to
    message["Subject"] = subject
    # Gmail can put two emails in one conversation and hide the text that repeats. So each
    # email has its own reference.
    message["References"] = message["X-Entity-Ref-ID"] = make_msgid(domain="twinnest.homes")
    message.set_content(text)
    message.add_alternative(html, subtype="html")
    message.get_payload()[1].add_related(
        LOGO, "image", "png", cid=f"<{LOGO_ID}>", disposition="inline",
        filename="room-tour-3d-logo.png",  # without a name, Gmail shows "noname"
    )
    with _connect() as server:
        if settings.smtp_user:
            password = settings.smtp_password.get_secret_value() if settings.smtp_password else ""
            server.login(settings.smtp_user, password)
        server.send_message(message)
