"""The invited person gets the link by email."""

import re

import pytest

from app import invitation_email
from tests.helpers import accept, business_owner, invite


@pytest.fixture
def sent(monkeypatch) -> list[tuple[str, str, str, str]]:
    emails = []
    monkeypatch.setattr(invitation_email, "send_email", lambda *email: emails.append(email))
    return emails


def test_the_email_has_a_link_that_works(sent):
    created = invite(business_owner(), "agent", "agent@example.com")
    assert created.json()["email_sent"] is True
    [(to, subject, text, html)] = sent
    assert to == "agent@example.com"
    assert subject == "Asha invited you to join Acme Homes on Room Tour 3D"
    for words in ("Acme Homes", "Your role: Agent", "Sign in with: agent@example.com"):
        assert words in text
    token = re.search(r"http://localhost:3000/invite#token=(\S+)", text).group(1)
    assert token == created.json()["token"] and f"invite#token={token}" in html
    assert accept(business_owner("other@example.com"), token, "agent@example.com").status_code == 201


def test_renew_sends_the_new_link(sent):
    owner = business_owner()
    old = invite(owner, "agent", "agent@example.com").json()
    new = owner.post(f"/invitations/{old['id']}/renew").json()
    assert new["email_sent"] is True
    assert len(sent) == 2 and new["token"] in sent[1][2]


def test_a_refused_invitation_sends_nothing(sent):
    assert invite(business_owner(), "owner").status_code == 403
    assert sent == []


def test_a_broken_mail_server_keeps_the_invitation(monkeypatch):
    def fail(*_):
        raise OSError("no server")

    monkeypatch.setattr(invitation_email, "send_email", fail)
    owner = business_owner()
    created = invite(owner, "agent", "agent@example.com")
    assert created.status_code == 201
    assert created.json()["email_sent"] is False and created.json()["token"]
    assert len(owner.get("/invitations").json()) == 1
