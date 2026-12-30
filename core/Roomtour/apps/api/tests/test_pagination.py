"""Every list endpoint takes ?page=&size= and tells the total in X-Total-Count (app/pagination.py)."""

import json

from tests.helpers import admin_client, business_owner, invite, member
from tests.test_leads import my_id, send


def numbers(response) -> tuple[int, int, int]:
    headers = response.headers
    return int(headers["x-total-count"]), int(headers["x-page"]), int(headers["x-page-size"])


def test_projects_come_in_pages():
    owner = business_owner()
    for number in range(5):
        assert owner.post("/projects", json={"name": f"Tower {number}"}).status_code == 201

    old = owner.get("/projects")  # No page: the full list, as before.
    assert len(old.json()) == 5 and numbers(old)[0] == 5

    first = owner.get("/projects?page=1&size=2")
    assert [p["name"] for p in first.json()] == ["Tower 4", "Tower 3"]
    assert numbers(first) == (5, 1, 2)
    last = owner.get("/projects?page=3&size=2")
    assert [p["name"] for p in last.json()] == ["Tower 0"]
    assert owner.get("/projects?page=4&size=2").json() == []


def test_wrong_page_numbers_are_refused():
    owner = business_owner()
    for query in ("page=0", "page=-1", "size=0", "size=101", "page=abc"):
        response = owner.get(f"/projects?{query}")
        assert response.status_code == 400, query
        assert set(response.json()) == {"message"}


def test_leads_filter_search_and_count_on_the_server():
    owner = business_owner()
    for name in ("Priya Shah", "Ravi Kumar", "Priya Nair"):
        assert send(my_id(owner), name=name, email=f"{name.split()[1].lower()}@example.com").status_code == 201
    lead = owner.get("/leads").json()[0]
    assert owner.patch(f"/leads/{lead['id']}", json={"status": "hold"}).status_code == 200

    found = owner.get("/leads?q=priya&page=1&size=1")
    assert len(found.json()) == 1 and numbers(found)[0] == 2
    counts = json.loads(found.headers["x-status-counts"])
    assert sum(counts.values()) == 2

    held = owner.get("/leads?status=hold&page=1&size=10")
    assert [row["status"] for row in held.json()] == ["hold"]
    assert owner.get("/leads?status=wrong").status_code == 400


def test_invitations_filter_and_count_on_the_server():
    owner = business_owner()
    for _ in range(3):
        assert invite(owner, "agent").status_code == 201
    page = owner.get("/invitations?status=pending&page=1&size=2")
    assert len(page.json()) == 2 and numbers(page)[0] == 3
    assert json.loads(page.headers["x-status-counts"]) == {"pending": 3}
    assert owner.get("/invitations?q=nobody&page=1").json() == []


def test_members_and_businesses_come_in_pages():
    owner = business_owner()
    member(owner, "agent", "a1@example.com")
    member(owner, "agent", "a2@example.com")
    organization = owner.get("/auth/me").json()["organization"]["id"]
    page = owner.get(f"/organizations/{organization}/members?page=2&size=2")
    assert len(page.json()) == 1 and numbers(page) == (3, 2, 2)

    business_owner("second@example.com")
    admin = admin_client()
    approved = admin.get("/admin/businesses?status=approved&page=1&size=1")
    assert len(approved.json()) == 1 and numbers(approved)[0] == 2


def test_plans_filter_by_status():
    owner = business_owner()
    answer = owner.get("/plans?status=check&status=failed&page=1&size=1")
    assert answer.status_code == 200 and numbers(answer)[0] == 0
    assert owner.get("/plans?status=lost").status_code == 400


def test_businesses_search_on_the_server():
    business_owner("first@example.com")
    business_owner("second@example.com")
    admin = admin_client()
    found = admin.get("/admin/businesses?status=approved&q=second&page=1")
    assert [row["owner_email"] for row in found.json()] == ["second@example.com"]
