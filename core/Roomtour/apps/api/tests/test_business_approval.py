"""The Room Tour 3D admin approves or rejects a business."""

from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest

from tests.helpers import admin_client, business_owner, client, decide, invite, login, signup


def pending(admin) -> list[dict]:
    return admin.get("/admin/businesses").json()


def test_pending_list_shows_who_applied():
    signup(client(), "owner@example.com", "business")
    [business] = pending(admin_client())
    assert business["name"] == "Acme Homes"
    assert business["city"] == "Pune"
    assert business["owner_email"] == "owner@example.com"


def test_decided_business_leaves_the_pending_list():
    business_owner("a@example.com", "approve")
    business_owner("b@example.com", "reject")
    admin = admin_client()
    assert pending(admin) == []
    for status in ("approved", "rejected"):
        assert len(admin.get("/admin/businesses", params={"status": status}).json()) == 1


def test_rejected_owner_can_sign_in_but_cannot_invite():
    owner = business_owner(decision="reject")
    assert owner.get("/auth/me").json()["organization"]["status"] == "rejected"
    assert login(client(), "owner@example.com").status_code == 200
    assert invite(owner, "executive").status_code == 403


def test_pending_owner_cannot_invite():
    response = invite(business_owner(decision=None), "executive")
    assert response.status_code == 403
    assert response.json() == {"message": "Your business is not approved yet."}


@pytest.mark.parametrize("first, second", [("approve", "approve"), ("approve", "reject"), ("reject", "approve")])
def test_a_decision_cannot_be_changed(first, second):
    signup(client(), "owner@example.com", "business")
    admin = admin_client()
    [business] = pending(admin)
    assert decide(admin, business["id"], first).status_code == 200
    assert decide(admin, business["id"], second).status_code == 409


def test_only_one_of_several_decisions_at_the_same_time_wins():
    signup(client(), "owner@example.com", "business")
    admin = admin_client()
    url = f"/admin/businesses/{pending(admin)[0]['id']}/approve"
    with ThreadPoolExecutor(5) as pool:
        statuses = list(pool.map(lambda _: admin.post(url).status_code, range(5)))
    assert sorted(statuses) == [200, 409, 409, 409, 409]


@pytest.mark.parametrize("method, url", [("get", "/admin/businesses"), ("post", f"/admin/businesses/{uuid4()}/approve")])
def test_only_the_admin_can_decide(method, url):
    owner = business_owner()
    individual = client()
    signup(individual, "person@example.com")
    assert getattr(client(), method)(url).status_code == 401
    assert getattr(owner, method)(url).status_code == 403
    assert getattr(individual, method)(url).status_code == 403


def test_unknown_business():
    response = admin_client().post(f"/admin/businesses/{uuid4()}/approve")
    assert response.status_code == 404


@pytest.mark.parametrize("bad_id", ["1", "not-a-uuid", "%00", "x" * 500])
def test_malformed_business_id_is_400(bad_id):
    assert admin_client().post(f"/admin/businesses/{bad_id}/approve").status_code == 400


def test_unknown_decision_and_status_are_400():
    admin = admin_client()
    assert admin.post(f"/admin/businesses/{uuid4()}/delete").status_code == 400
    assert admin.get("/admin/businesses", params={"status": "all"}).status_code == 400
