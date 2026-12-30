"""A business with a full team, for the tests of roles and link access."""

from dataclasses import dataclass

from fastapi.testclient import TestClient

from app.db import SessionLocal
from app.project_models import Project, ProjectPerson
from tests.helpers import business_owner, member


@dataclass
class Team:
    owner: TestClient
    admin: TestClient
    architect: TestClient
    maya: TestClient  # Executive. Invited both agents.
    tom: TestClient  # Executive. Invited nobody.
    kim: TestClient  # Agent.
    leo: TestClient  # Agent.


def full_team() -> Team:
    owner = business_owner("owner@example.com")
    maya = member(owner, "executive", "maya@example.com")
    return Team(
        owner=owner,
        admin=member(owner, "admin", "admin2@example.com"),
        architect=member(owner, "architect", "architect@example.com"),
        maya=maya,
        tom=member(owner, "executive", "tom@example.com"),
        kim=member(maya, "agent", "kim@example.com"),
        leo=member(maya, "agent", "leo@example.com"),
    )


def me(who: TestClient) -> dict:
    return who.get("/auth/me").json()


def user_id(who: TestClient) -> str:
    return me(who)["id"]


def organization_id(who: TestClient) -> str:
    return me(who)["organization"]["id"]


def add_project(creator: TestClient, name: str = "Canary View", people: tuple = ()) -> str:
    """F17 will create projects in the app. Until then the tests write them in the database."""
    person = me(creator)
    organization = person["organization"]
    with SessionLocal() as db:
        project = Project(
            name=name,
            address="1 Sample Street",
            created_by=person["id"],
            organization_id=organization["id"] if organization else None,
            owner_user_id=None if organization else person["id"],
        )
        db.add(project)
        db.flush()
        db.add_all(ProjectPerson(project_id=project.id, user_id=user_id(who)) for who in people)
        db.commit()
        return project.id


def refused(response, status: int, message: str) -> None:
    assert (response.status_code, response.json()) == (status, {"message": message})
