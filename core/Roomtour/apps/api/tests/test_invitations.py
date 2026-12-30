"""Invite links: who can invite, and what a link can do."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Invitation, Membership, User, now
from tests.helpers import accept, admin_client, business_owner, client, invite, login, lookup, member, signup

# The rule of the sign-in plan. Everything not listed is refused.
ALLOWED = {
    "owner": {"admin", "architect", "executive", "agent"},
    "admin": {"architect", "executive", "agent"},
    "executive": {"agent"},
    "architect": set(),
    "agent": set(),
}
ALL_ROLES = ["platform_admin", "owner", "admin", "architect", "executive", "agent", "buyer", "individual"]


def test_the_demo_flow():
    """A business is approved, its Owner invites an Executive, the Executive signs in elsewhere."""
    owner = business_owner()
    created = invite(owner, "executive", "exec@example.com")
    assert created.status_code == 201
    token = created.json()["token"]
    info = lookup(client(), token).json()
    assert info.pop("expires_at") == created.json()["expires_at"]
    assert info == {
        "organization_name": "Acme Homes",
        "role": "executive",
        "name": "Ravi",
        "email": "exec@example.com",
        "invited_by_name": "Asha",
        "has_account": False,
    }

    first_phone = client()
    joined = accept(first_phone, token, "exec@example.com")
    assert joined.status_code == 201
    assert joined.json()["role"] == "executive"
    assert joined.json()["organization"] == owner.get("/auth/me").json()["organization"]
    assert first_phone.post("/auth/logout").status_code == 204

    other_phone = client()
    assert login(other_phone, "exec@example.com").status_code == 200
    assert other_phone.get("/auth/me").json()["role"] == "executive"


@pytest.mark.parametrize("inviter", ALLOWED)
def test_who_can_invite_whom(inviter):
    owner = business_owner()
    who = owner if inviter == "owner" else member(owner, inviter, f"member-{inviter}@example.com")
    for role in ALL_ROLES:
        expected = 201 if role in ALLOWED[inviter] else 403
        assert invite(who, role).status_code == expected, f"{inviter} invites {role}"


def test_visitors_individuals_and_the_platform_admin_cannot_invite():
    individual = client()
    signup(individual, "person@example.com")
    assert invite(client(), "agent").status_code == 401
    assert invite(individual, "agent").status_code == 403
    assert invite(admin_client(), "agent").status_code == 403


def test_unknown_role_is_400():
    assert invite(business_owner(), "superuser").status_code == 400


def test_the_inviter_is_recorded():
    owner = business_owner()
    executive = member(owner, "executive", "exec@example.com")
    member(executive, "agent", "agent@example.com")
    with SessionLocal() as db:
        rows = dict(
            db.execute(select(User.email, Membership.invited_by).join(Membership, Membership.user_id == User.id)).all()
        )
    assert rows["agent@example.com"] == executive.get("/auth/me").json()["id"]
    assert rows["owner@example.com"] is None


def test_members_join_only_the_business_of_the_inviter():
    first = business_owner("one@example.com")
    second = business_owner("two@example.com")
    joined = member(second, "agent", "agent@example.com").get("/auth/me").json()
    assert joined["organization"]["id"] == second.get("/auth/me").json()["organization"]["id"]
    assert joined["organization"]["id"] != first.get("/auth/me").json()["organization"]["id"]


def test_a_link_works_one_time():
    token = invite(business_owner(), "agent", "a@example.com").json()["token"]
    assert accept(client(), token, "a@example.com").status_code == 201
    assert accept(client(), token, "b@example.com").status_code == 410
    assert lookup(client(), token).status_code == 410


def test_only_one_of_several_people_can_use_a_link_at_the_same_time():
    token = invite(business_owner(), "agent", "a@example.com").json()["token"]
    with ThreadPoolExecutor(5) as pool:
        statuses = list(
            pool.map(lambda n: accept(client(), token, "a@example.com").status_code, range(5))
        )
    assert sorted(statuses) == [201, 410, 410, 410, 410]


def test_link_lasts_48_hours():
    owner = business_owner()
    body = invite(owner, "agent", "late@example.com").json()
    with SessionLocal() as db:
        invitation = db.scalars(select(Invitation)).one()
        left = invitation.expires_at - now()
        assert timedelta(days=6, hours=23) < left <= timedelta(days=7)
        assert invitation.token_hash != body["token"]
        invitation.expires_at = now() - timedelta(seconds=1)
        db.commit()
    assert lookup(client(), body["token"]).status_code == 410
    assert accept(client(), body["token"], "late@example.com").status_code == 410


def test_unknown_link():
    assert lookup(client(), "nope").status_code == 404
    assert accept(client(), "nope", "a@example.com").status_code == 404


def test_overlong_link_is_400():
    assert lookup(client(), "x" * 500).status_code == 400


def test_only_the_invited_email_can_accept():
    token = invite(business_owner(), "agent", "new@example.com").json()["token"]
    assert accept(client(), token, "other@example.com").status_code == 403
    assert accept(client(), token, "NEW@example.com").status_code == 201


def test_taken_email_does_not_use_up_the_link():
    owner = business_owner()
    token = invite(owner, "agent", "new@example.com").json()["token"]
    signup(client(), "new@example.com")
    assert accept(client(), token, "new@example.com").status_code == 409
    with SessionLocal() as db:
        assert db.scalars(select(Invitation)).one().used_at is None


def test_wrong_input_does_not_use_up_the_link():
    token = invite(business_owner(), "agent", "a@example.com").json()["token"]
    assert accept(client(), token, "a@example.com", password="short").status_code == 400
    assert accept(client(), token, "a@example.com").status_code == 201


def test_the_invited_person_cannot_choose_the_role():
    token = invite(business_owner(), "agent", "a@example.com").json()["token"]
    assert accept(client(), token, "a@example.com", role="owner").status_code == 400
    assert accept(client(), token, "a@example.com").json()["role"] == "agent"


def test_no_address_holds_the_token():
    """A server log keeps every address."""
    from app.main import app

    assert not [path for path in app.openapi()["paths"] if "token" in path]


def history(who):
    response = who.get("/invitations")
    assert response.status_code == 200
    return response.json()


def test_the_history_keeps_every_invitation():
    owner = business_owner()
    member(owner, "agent", "joined@example.com")
    revoked = invite(owner, "agent", "revoked@example.com").json()
    assert owner.post(f"/invitations/{revoked['id']}/revoke").status_code == 200
    expired = invite(owner, "agent", "expired@example.com").json()
    with SessionLocal() as db:
        row = db.scalars(select(Invitation).where(Invitation.id == expired["id"])).one()
        row.expires_at = now() - timedelta(seconds=1)
        db.commit()
    invite(owner, "admin", "pending@example.com")

    rows = history(owner)
    assert [(row["email"], row["status"]) for row in rows] == [
        ("pending@example.com", "pending"),
        ("expired@example.com", "expired"),
        ("revoked@example.com", "revoked"),
        ("joined@example.com", "accepted"),
    ]
    assert rows[2]["revoked_by_name"] == "Asha"
    assert rows[3]["accepted_at"] is not None
    assert all("token" not in row and "token_hash" not in row for row in rows)


def test_a_revoked_link_stops_working():
    owner = business_owner()
    created = invite(owner, "agent", "a@example.com").json()
    assert owner.post(f"/invitations/{created['id']}/revoke").json()["status"] == "revoked"
    assert lookup(client(), created["token"]).status_code == 410
    assert accept(client(), created["token"], "a@example.com").status_code == 410
    assert owner.post(f"/invitations/{created['id']}/revoke").status_code == 409


def test_renew_makes_a_new_link_and_ends_the_old_one():
    owner = business_owner()
    old = invite(owner, "agent", "a@example.com").json()
    renewed = owner.post(f"/invitations/{old['id']}/renew")
    assert renewed.status_code == 201
    assert accept(client(), old["token"], "a@example.com").status_code == 410
    assert [row["status"] for row in history(owner)] == ["pending", "replaced"]
    assert owner.post(f"/invitations/{old['id']}/renew").status_code == 409
    assert accept(client(), renewed.json()["token"], "a@example.com").status_code == 201
    assert owner.post(f"/invitations/{renewed.json()['id']}/renew").status_code == 409


def test_one_pending_invitation_for_each_email():
    owner = business_owner()
    first = invite(owner, "agent", "a@example.com").json()
    assert invite(owner, "agent", "A@example.com").status_code == 409
    owner.post(f"/invitations/{first['id']}/revoke")
    assert invite(owner, "agent", "a@example.com").status_code == 201
    # The revoked one cannot come back beside the new one.
    assert owner.post(f"/invitations/{first['id']}/renew").status_code == 409


def test_an_email_with_an_account_cannot_be_invited():
    assert invite(business_owner(), "agent", "owner@example.com").status_code == 409


def test_an_executive_sees_and_changes_only_their_own():
    owner = business_owner()
    executive = member(owner, "executive", "exec@example.com")
    by_owner = invite(owner, "agent", "one@example.com").json()
    invite(executive, "agent", "two@example.com")
    assert [row["email"] for row in history(executive)] == ["two@example.com"]
    assert executive.post(f"/invitations/{by_owner['id']}/revoke").status_code == 404
    assert len(history(owner)) == 3


def test_an_admin_cannot_change_an_admin_invitation():
    owner = business_owner()
    admin = member(owner, "admin", "admin2@example.com")
    target = invite(owner, "admin", "a@example.com").json()
    row = next(row for row in history(admin) if row["id"] == target["id"])
    assert (row["can_revoke"], row["can_renew"]) == (False, False)
    assert admin.post(f"/invitations/{target['id']}/revoke").status_code == 403


def test_another_business_sees_nothing():
    first = business_owner("one@example.com")
    second = business_owner("two@example.com")
    created = invite(first, "agent").json()
    assert history(second) == []
    assert second.post(f"/invitations/{created['id']}/revoke").status_code == 404
    assert second.post(f"/invitations/{created['id']}/renew").status_code == 404


def test_history_needs_a_role_that_can_invite():
    agent = member(business_owner(), "agent", "agent@example.com")
    assert agent.get("/invitations").status_code == 403
    assert client().get("/invitations").status_code == 401
