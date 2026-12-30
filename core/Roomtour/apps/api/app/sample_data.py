"""Two sample builders with people of each role, and one individual.

    npm run db:sample

Set SAMPLE_PASSWORD in .env first: every sample person signs in with it.
A second run changes nothing.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import hash_password
from app.config import settings
from app.db import SessionLocal, engine
from app.models import Membership, Organization, OrgStatus, Role, User
from app.project_models import Project, ProjectPerson

FIRST_PERSON = "alex@northgate.example.com"


def add_sample_data() -> None:
    if len(settings.sample_password) < 12:
        raise SystemExit("Set SAMPLE_PASSWORD in .env, with 12 characters or more.")
    with SessionLocal() as db:
        if db.scalar(select(User).where(User.email == FIRST_PERSON)):
            print("The sample data is already there. Nothing changed.")
            return
        _add(db, hash_password(settings.sample_password))
        db.commit()


def _add(db: Session, password_hash: str) -> None:
    def person(name: str, domain: str, account_type: str = "business") -> User:
        email = f"{name.lower()}@{domain}.example.com"
        user = User(name=name, email=email, password_hash=password_hash, account_type=account_type)
        db.add(user)
        db.flush()  # The database checks the links between the tables, so it needs the person now.
        return user

    def business(name: str, city: str) -> Organization:
        organization = Organization(
            name=f"{name} (sample)", city=city, phone="000", status=OrgStatus.APPROVED.value
        )
        db.add(organization)
        db.flush()
        return organization

    def member(
        name: str, domain: str, organization: Organization, role: Role, invited_by: User | None
    ) -> User:
        user = person(name, domain)
        db.add(
            Membership(
                user_id=user.id,
                organization_id=organization.id,
                role=role.value,
                invited_by=invited_by.id if invited_by else None,
            )
        )
        db.flush()
        return user

    def project(name: str, address: str, creator: User, organization=None, people=()) -> None:
        added = Project(
            name=name,
            address=address,
            created_by=creator.id,
            organization_id=organization.id if organization else None,
            owner_user_id=None if organization else creator.id,
            is_sample=True,
        )
        db.add(added)
        db.flush()
        db.add_all(ProjectPerson(project_id=added.id, user_id=user.id) for user in people)

    northgate = business("Northgate Homes", "London")
    alex = member("Alex", "northgate", northgate, Role.OWNER, None)
    member("Sam", "northgate", northgate, Role.ADMIN, alex)
    member("Noor", "northgate", northgate, Role.ARCHITECT, alex)
    maya = member("Maya", "northgate", northgate, Role.EXECUTIVE, alex)
    tom = member("Tom", "northgate", northgate, Role.EXECUTIVE, alex)
    kim = member("Kim", "northgate", northgate, Role.AGENT, maya)
    leo = member("Leo", "northgate", northgate, Role.AGENT, maya)
    project("Canary View", "1 Sample Quay, London", maya, northgate, (kim,))
    project("Quay House", "8 Sample Street, London", alex, northgate, (maya, leo))
    project("Mill Court", "24 Sample Lane, Leeds", tom, northgate)

    harbour = business("Harbour Living", "Bristol")
    erin = member("Erin", "harbour", harbour, Role.OWNER, None)
    jun = member("Jun", "harbour", harbour, Role.EXECUTIVE, erin)
    ana = member("Ana", "harbour", harbour, Role.AGENT, jun)
    project("Dock Nine", "9 Sample Dock, Bristol", jun, harbour, (ana,))

    priya = person("Priya", "home", "individual")
    project("Our first home", "3 Sample Close, Leeds", priya)


if __name__ == "__main__":
    print(f"Database: {engine.url.host}/{engine.url.database}")
    add_sample_data()
    print("Sign in as alex, sam, noor, maya, tom, kim or leo @northgate.example.com,")
    print("erin, jun or ana @harbour.example.com, or priya@home.example.com.")
