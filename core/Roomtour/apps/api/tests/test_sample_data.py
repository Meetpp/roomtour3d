"""The sample businesses for the demo and for the tests by hand."""

import pytest
from sqlalchemy import func, select

from app.config import settings
from app.db import SessionLocal
from app.models import Membership, Organization, User
from app.project_models import Project
from app.sample_data import add_sample_data
from tests.helpers import client, login

SAMPLE_PASSWORD = "sample-password-1"


@pytest.fixture
def password(monkeypatch):
    monkeypatch.setattr(settings, "sample_password", SAMPLE_PASSWORD)


def signed_in(email: str):
    who = client()
    assert login(who, email, SAMPLE_PASSWORD).status_code == 200
    return who


def project_names(email: str) -> set[str]:
    return {project["name"] for project in signed_in(email).get("/projects").json()}


def test_a_person_of_each_role_can_sign_in_and_sees_the_correct_projects(password):
    add_sample_data()

    everything = {"Canary View", "Quay House", "Mill Court"}
    assert project_names("alex@northgate.example.com") == everything  # owner
    assert project_names("sam@northgate.example.com") == everything  # admin
    assert project_names("noor@northgate.example.com") == everything  # architect
    assert project_names("maya@northgate.example.com") == {"Canary View", "Quay House"}
    assert project_names("tom@northgate.example.com") == {"Mill Court"}
    assert project_names("kim@northgate.example.com") == {"Canary View"}
    assert project_names("leo@northgate.example.com") == {"Quay House"}
    assert project_names("erin@harbour.example.com") == {"Dock Nine"}  # a different builder
    assert project_names("priya@home.example.com") == {"Our first home"}  # an individual


def test_all_of_it_has_a_sample_label(password):
    add_sample_data()
    with SessionLocal() as db:
        assert all(db.scalars(select(Project.is_sample)))
        assert all("(sample)" in name for name in db.scalars(select(Organization.name)))


def test_a_second_run_adds_nothing(password):
    def rows():
        with SessionLocal() as db:
            return [
                db.scalar(select(func.count()).select_from(table))
                for table in (User, Organization, Membership, Project)
            ]

    add_sample_data()
    first = rows()
    add_sample_data()
    assert rows() == first


@pytest.mark.parametrize("weak", ["", "short"])
def test_it_refuses_a_missing_or_a_short_password(monkeypatch, weak):
    monkeypatch.setattr(settings, "sample_password", weak)
    with pytest.raises(SystemExit, match="SAMPLE_PASSWORD"):
        add_sample_data()
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(Organization)) == 0
