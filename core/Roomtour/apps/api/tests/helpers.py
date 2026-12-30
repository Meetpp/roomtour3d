"""Shortcuts for the sign-in tests."""

from itertools import count

from fastapi.testclient import TestClient

from app.main import app

_addresses = count()
PASSWORD = "correct-horse-1"
ADMIN = ("admin@example.com", "admin-password")
BUSINESS = {
    "name": "Acme Homes",
    "kind": "builder",
    "project_count": "2-5",
    "has_architect": True,
    "country": "IN",
    "city": "Pune",
    "phone": "+91 99999 99999",
}
REASON = "We cannot reach the phone number."


def client() -> TestClient:
    """A separate browser, with its own cookies."""
    return TestClient(app)


def signup_body(email: str, account_type: str = "individual", **extra) -> dict:
    body = {"account_type": account_type, "name": "Asha", "email": email, "password": PASSWORD}
    if account_type == "business":
        body["business"] = dict(BUSINESS)
    return {**body, **extra}


def signup(who: TestClient, email: str, account_type: str = "individual", **extra):
    return who.post("/auth/signup", json=signup_body(email, account_type, **extra))


def login(who: TestClient, email: str, password: str = PASSWORD):
    return who.post("/auth/login", json={"email": email, "password": password})


def admin_client() -> TestClient:
    admin = client()
    assert login(admin, *ADMIN).status_code == 200
    return admin


def business_owner(email: str = "owner@example.com", decision: str | None = "approve") -> TestClient:
    """A business Owner. decision: "approve", "reject" or None for pending."""
    owner = client()
    organization = signup(owner, email, "business").json()["organization"]
    if decision:
        assert decide(admin_client(), organization["id"], decision).status_code == 200
    return owner


def decide(admin: TestClient, organization_id: str, decision: str):
    body = {"reason": REASON} if decision == "reject" else None
    return admin.post(f"/admin/businesses/{organization_id}/{decision}", json=body)


def invite(who: TestClient, role: str, email: str | None = None):
    # A new address each time: one address can have only one pending invitation.
    email = email or f"invited-{next(_addresses)}@example.com"
    return who.post("/invitations", json={"name": "Ravi", "email": email, "role": role})


def lookup(who: TestClient, token: str):
    return who.post("/invitations/lookup", json={"token": token})


def accept(who: TestClient, token: str, email: str, **extra):
    body = {"token": token, "name": "Ravi", "email": email, "password": PASSWORD}
    return who.post("/invitations/accept", json={**body, **extra})


def join(who: TestClient, token: str):
    return who.post("/invitations/join", json={"token": token})


def member(inviter: TestClient, role: str, email: str) -> TestClient:
    who = client()
    token = invite(inviter, role, email).json()["token"]
    assert accept(who, token, email).status_code == 201
    return who
