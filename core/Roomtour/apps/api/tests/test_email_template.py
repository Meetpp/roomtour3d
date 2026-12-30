"""The look of the emails: a button or a code, the sender, and a safe name."""

from email.message import EmailMessage

import pytest

from app import mailer
from app.email_links import CONFIRM, HAS_ACCOUNT, RESET
from app.email_template import SENDER, render
from app.models import StepPurpose
from app.two_factor import EMAIL

LINK = "http://localhost:3000/reset-password#token=abc"


@pytest.mark.parametrize("content", [RESET, CONFIRM, HAS_ACCOUNT])
def test_the_link_is_behind_a_button(content):
    text, html = render(content, name="Asha", link=LINK)
    assert html.count(LINK) == 1 and f'<a href="{LINK}"' in html  # the button, never as words
    assert f">{content.button}</a>" in html
    assert LINK in text  # a mail app without HTML has no button
    assert SENDER in html and text.rstrip().endswith(SENDER)


@pytest.mark.parametrize("purpose", list(StepPurpose))
def test_the_code_is_not_in_the_preview(purpose):
    text, html = render(EMAIL[purpose], name="Asha", code="004213")
    assert html.count("004213") == 1 and "\n004213\n" in text
    assert "004213" not in html[: html.index("</div>")]
    assert "<a " not in html
    assert SENDER in html and text.rstrip().endswith(SENDER)


def test_a_name_cannot_add_html():
    _, html = render(RESET, name='<a href="https://bad.example">Click</a>', link=LINK)
    assert "&lt;a href=" in html and html.count("<a ") == 1


@pytest.fixture
def sent(monkeypatch) -> list[EmailMessage]:
    emails: list[EmailMessage] = []

    class Server:
        def __enter__(self):
            return self

        def __exit__(self, *_):
            pass

        def send_message(self, message):
            emails.append(message)

    monkeypatch.setattr(mailer, "_connect", Server)
    monkeypatch.setattr(mailer.settings, "smtp_user", "")
    return emails


def send():
    mailer.send_email("asha@example.com", RESET.subject, *render(RESET, name="Asha", link=LINK))


def test_the_email_has_text_html_and_the_logo(sent):
    send()
    types = [part.get_content_type() for part in sent[0].walk()]
    assert types == [
        "multipart/alternative", "text/plain", "multipart/related", "text/html", "image/png",
    ]
    logo = list(sent[0].walk())[-1]
    assert logo.get_filename() == "room-tour-3d-logo.png"  # not "noname" in Gmail
    assert f"cid:{logo['Content-ID'].strip('<>')}" in sent[0].get_body(("html",)).get_content()


def test_gmail_does_not_join_two_emails(sent):
    """In one conversation, Gmail hides the text that repeats, so the second email looks empty."""
    send()
    send()
    for header in ("References", "X-Entity-Ref-ID"):
        assert sent[0][header] != sent[1][header]
    assert sent[0]["Subject"] == RESET.subject
