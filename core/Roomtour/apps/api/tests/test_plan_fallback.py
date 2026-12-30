"""Two readers: our engine and the selected AI. The second one takes over when the first one fails."""

import json
import time
from datetime import timedelta

import pytest

from app import ai_settings, plan_ai, plan_workflow
from app.ai_client import AiError
from app.config import settings
from app.db import SessionLocal
from app.models import Plan, now
from app.plan_files import PlanError
from app.plan_reading import TracedReading
from app.plan_workflow import NO_PLAN, Choice, Run
from tests.helpers import client, signup
from tests.plan_samples import found, opening, reading, room, select_ai
from tests.test_plans import added, pdf

BOX = (0.05, 0.05, 0.9, 0.9)
NO_ROOM = reading(rooms=[], openings=[])


def home_of(name: str, **changes):
    return reading(rooms=[room(name, 100, 100, 460, 500, "3.60", "4.00")], openings=[], **changes)


@pytest.fixture(autouse=True)
def work(monkeypatch, tmp_path):
    """What each reader gives, and the calls. An exception in it is raised."""
    monkeypatch.setattr(settings, "files_dir", str(tmp_path))
    monkeypatch.setattr(settings, "s3_bucket_name", None)
    state = {
        "ai find": found((50, 50, 900, 900)), "ai read": home_of("From the AI"),
        "engine find": [Choice(page=1, label="Plan", box=BOX)], "engine read": home_of("From the engine"),
        "calls": [], "models": [],
    }  # fmt: skip

    def give(name):
        state["calls"].append(name)
        if isinstance(state[name], Exception):
            raise state[name]
        return state[name]

    def ai_read(ai, plan, page, deadline):
        state["models"].append(ai.model)
        return give("ai read").model_copy(deep=True)

    def ai_find(ai, pages, deadline):
        return give("ai find"), [(1000, 1000)] * len(pages)

    monkeypatch.setattr(plan_ai, "find_plans", ai_find)
    monkeypatch.setattr(plan_ai, "read_plan", ai_read)
    monkeypatch.setattr(plan_workflow, "_find_with_rules", lambda *_: give("engine find"))
    monkeypatch.setattr(plan_workflow, "_read_with_rules", lambda *_: TracedReading(**give("engine read").model_dump()))
    return state


@pytest.fixture
def asha():
    who = client()
    assert signup(who, "asha@example.com").status_code == 201
    return who


def names(plan) -> list[str]:
    return [item["name"] for item in plan["home"]["rooms"]]


def last_error(company="groq") -> str | None:
    with SessionLocal() as db:
        return ai_settings.provider_of(db, company).last_error


@pytest.mark.parametrize(
    ("changes", "calls", "error"),
    [
        ({"ai find": AiError("Key refused")}, ["ai find", "engine find", "engine read"], "Key refused"),
        ({"ai find": RuntimeError("x")}, ["ai find", "engine find", "engine read"], "Unexpected error"),
        ({"ai find": found()}, ["ai find", "engine find", "ai read"], None),
        ({"ai read": AiError("No credit left")}, ["ai find", "ai read", "engine read"], "No credit left"),
        ({"ai read": NO_ROOM}, ["ai find", "ai read", "engine read"], None),
    ],
)
def test_ai_fails_then_the_engine_reads(asha, work, changes, calls, error):
    select_ai("groq", "ai")
    work.update(changes)
    plan = added(asha)
    assert plan["status"] == "check" and work["calls"] == calls and last_error() == error
    assert names(plan) == ["From the engine" if calls[-1] == "engine read" else "From the AI"]


@pytest.mark.parametrize(
    ("changes", "calls"),
    [
        ({"engine find": PlanError("x")}, ["engine find", "ai find", "ai read"]),
        ({"engine find": RuntimeError("x")}, ["engine find", "ai find", "ai read"]),
        ({"engine find": []}, ["engine find", "ai find", "engine read"]),
        ({"engine read": RuntimeError("x")}, ["engine find", "engine read", "ai read"]),
        ({"engine read": NO_ROOM}, ["engine find", "engine read", "ai read"]),
    ],
)
def test_engine_fails_then_the_ai_reads(asha, work, changes, calls):
    select_ai("groq", "engine")
    work.update(changes)
    plan = added(asha)
    assert plan["status"] == "check" and work["calls"] == calls
    assert names(plan) == ["From the AI" if calls[-1] == "ai read" else "From the engine"]


def test_engine_mode_with_no_ai_works_as_today(asha, work):
    assert names(added(asha)) == ["From the engine"] and work["calls"] == ["engine find", "engine read"]
    work["engine find"] = PlanError("This page is too dark.")
    assert added(asha, pdf(2))["message"] == "This page is too dark."
    assert not any(call.startswith("ai") for call in work["calls"])


def test_ai_mode_with_an_ai_that_is_not_ready_uses_the_engine(asha, work):
    select_ai("groq", "ai")
    with SessionLocal() as db:
        ai_settings.provider_of(db, "groq").model_ok = False
        db.commit()
    assert names(added(asha)) == ["From the engine"] and work["calls"] == ["engine find", "engine read"]


def test_a_wrong_looking_result_does_not_change_the_reader(asha, work):
    select_ai("groq", "ai")
    work["ai read"] = home_of("From the AI").model_copy(update={"openings": [opening("door", 250, 300, 340, 300)]})
    assert names(added(asha)) == ["From the AI"] and work["calls"] == ["ai find", "ai read"]


def test_both_find_nothing(asha, work):
    select_ai("groq", "ai")
    work.update({"ai find": found(), "engine find": []})
    plan = added(asha)
    assert (plan["status"], plan["message"]) == ("failed", NO_PLAN)
    with SessionLocal() as db:
        assert not ai_settings.needs_attention(db)


def test_both_break(asha, work):
    select_ai("groq", "ai")
    work.update({"ai find": AiError("Key refused"), "engine find": PlanError("This page is too dark.")})
    plan = added(asha)
    assert (plan["status"], plan["message"]) == ("failed", "This page is too dark.")
    with SessionLocal() as db:
        assert ai_settings.needs_attention(db)


@pytest.mark.parametrize("mode", ["ai", "engine"])
def test_both_find_no_room(asha, work, mode):
    select_ai("groq", mode)
    work.update({"ai read": NO_ROOM, "engine read": NO_ROOM})
    plan = added(asha)
    assert plan["status"] == "check" and "closedRoom" in [need["code"] for need in plan["needs"]]


def test_no_room_after_a_failure_says_try_again(asha, work):
    """The AI did not answer, so nobody can say that the plan has no rooms."""
    select_ai("groq", "ai")
    good = work["ai read"]
    work.update({"ai read": AiError("The service does not answer"), "engine read": NO_ROOM})
    plan = added(asha)
    assert (plan["status"], plan["message"]) == ("failed", plan_workflow.NOT_NOW)
    work["ai read"] = good
    assert asha.post(f"/plans/{plan['id']}/read", json={"choice": None}).status_code == 202
    assert names(asha.get(f"/plans/{plan['id']}").json()) == ["From the AI"]


def test_a_failure_is_not_saved(asha, work):
    select_ai("groq", "ai")
    data, good = pdf(), work["ai read"]
    work["ai read"] = AiError("No connection")
    assert names(added(asha, data)) == ["From the engine"]
    work["ai read"] = good
    assert names(added(asha, data)) == ["From the AI"]
    work["calls"].clear()
    assert names(added(asha, data)) == ["From the AI"] and work["calls"] == []


def test_a_different_box_is_a_different_reading(asha, work):
    data = pdf()
    select_ai("groq", "ai")
    assert names(added(asha, data)) == ["From the AI"]
    # The engine finds a different box, and then it breaks. The saved reading belongs to the first box.
    select_ai("groq", "engine")
    work.update({"engine find": [Choice(page=1, label="Plan", box=(0.4, 0.4, 0.9, 0.9))], "engine read": PlanError("x")})
    work["ai read"], work["calls"] = home_of("The other box"), []
    assert names(added(asha, data)) == ["The other box"]
    assert work["calls"] == ["engine find", "engine read", "ai read"]


def test_a_new_model_reads_again(asha, work):
    data = pdf()
    for model in ("model-1", "model-1", "model-2"):
        select_ai("groq", "ai", model)
        added(asha, data)
    assert work["models"] == ["model-1", "model-2"]


@pytest.mark.parametrize(
    "changes",
    [{}, {"ai find": AiError("Key refused")}, {"ai find": AiError("x"), "engine find": RuntimeError("engine")}],
)
def test_nobody_sees_who_read_the_plan(asha, work, changes):
    select_ai("groq", "ai")
    work.update({"ai read": home_of("Hall"), "engine read": home_of("Hall"), **changes})
    answer = json.dumps(added(asha)).lower() + asha.get("/plans").text.lower()
    for word in ("gemini", "groq", "claude", "openai", "cerebras", "engine", '"ai"', "model-1", "key refused"):
        assert word not in answer


def test_times(monkeypatch):
    clock = {"now": 1000.0}
    monkeypatch.setattr(plan_workflow.time, "monotonic", lambda: clock["now"])
    run = Run("ai", None)
    assert run.deadline("ai") == 1180
    clock["now"] = 1080
    # Each question to the AI gets its own time. The engine has one time for all its steps.
    assert run.deadline("ai") == 1260 and run.deadline("engine") == 1320
    clock["now"] = 1200
    assert run.deadline("engine") == 1320 and run.deadline("ai") == 1330  # never after the end of the run


def test_a_slow_search_leaves_the_ai_its_time_to_read(asha, work, monkeypatch):
    """A real sketch: 50 seconds to find the plan and 97 to read it. The engine cannot read it at all."""
    clock, start = {"more": 0.0}, time.monotonic
    monkeypatch.setattr(plan_workflow.time, "monotonic", lambda: start() + clock["more"])
    select_ai("groq", "ai")
    work["engine read"] = NO_ROOM

    def slow_find(ai, pages, deadline):
        clock["more"] += 50
        return found((50, 50, 900, 900)), [(1000, 1000)]

    def slow_read(ai, plan, page, deadline):
        if deadline - plan_workflow.time.monotonic() < 97:
            raise AiError("No answer in time")
        return home_of("From the AI")

    monkeypatch.setattr(plan_ai, "find_plans", slow_find)
    monkeypatch.setattr(plan_ai, "read_plan", slow_read)
    assert names(added(asha)) == ["From the AI"]


def test_reading_again_with_no_rooms_keeps_what_the_user_typed(asha, work):
    select_ai("groq", "ai")
    work.update({"ai read": NO_ROOM, "engine read": NO_ROOM})
    plan = added(asha)
    typed = {**plan["home"], "floors": 2, "unitFloor": 1, "northDeg": 90}
    assert asha.put(f"/plans/{plan['id']}/home", json=typed).status_code == 200
    work["ai read"] = home_of("From the AI", floors=3)
    assert asha.post(f"/plans/{plan['id']}/read", json={"choice": 0}).status_code == 202
    again = asha.get(f"/plans/{plan['id']}").json()
    assert names(again) == ["From the AI"]
    assert (again["home"]["floors"], again["home"]["unitFloor"], again["home"]["northDeg"]) == (2, 1, 90)


def test_a_lost_run_stops_after_the_longest_time(asha):
    ids = [added(asha, pdf(pages))["id"] for pages in (1, 2)]
    with SessionLocal() as db:
        for id, seconds in zip(ids, (380, 400)):
            plan = db.get_one(Plan, id)
            plan.status, plan.updated_at = "reading", now() - timedelta(seconds=seconds)
        db.commit()
        plan_workflow.stop_lost_runs(db)
    assert [asha.get(f"/plans/{id}").json()["status"] for id in ids] == ["reading", "failed"]
