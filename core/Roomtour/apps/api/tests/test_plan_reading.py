"""The page of the Room Tour 3D admin that selects who reads the plans. No test calls a real AI."""

import pytest

from app.ai_client import AiError, ModelInfo, ModelList
from app.config import settings
from app.routers import plan_reading
from tests.helpers import admin_client, business_owner, client, member, signup

KEY = "fake-key-of-the-tests-123456"
PAGE = "/admin/plan-reading"
SELECT = "Select an AI that has a key and a tested model."


@pytest.fixture
def ai(monkeypatch):
    """What the companies answer. An AiError in it is raised."""
    state = {"list": ModelList(models=[ModelInfo(id="m-1", label="M 1")], imageChecked=False), "test": None}

    def answer(name):
        if isinstance(state[name], AiError):
            raise state[name]
        return state[name]

    monkeypatch.setattr(plan_reading, "list_models", lambda company, key: answer("list"))
    monkeypatch.setattr(plan_reading.plan_ai, "check_model", lambda ai, deadline: answer("test"))
    return state


@pytest.fixture
def admin(ai):
    return admin_client()


def company(admin, id="gemini") -> dict:
    return next(row for row in admin.get(PAGE).json()["companies"] if row["id"] == id)


def save(admin, mode="ai", selected="gemini", id="gemini", **changes):
    row = {"id": id, "model": "m-1", "label": None, "shown": True, **changes}
    return admin.put(PAGE, json={"mode": mode, "company": selected, "companies": [row]})


def prepare(admin, id="gemini") -> None:
    assert admin.put(f"{PAGE}/{id}/key", json={"key": KEY}).status_code == 200
    assert admin.post(f"{PAGE}/{id}/test", json={"model": "m-1"}).json()["ok"]


CALLS = [
    ("GET", PAGE, None),
    ("PUT", PAGE, {"mode": "engine", "company": None, "companies": []}),
    ("PUT", f"{PAGE}/gemini/key", {"key": KEY}),
    ("DELETE", f"{PAGE}/gemini/key", None),
    ("PUT", f"{PAGE}/gemini/spare-key", {"key": KEY}),
    ("DELETE", f"{PAGE}/gemini/spare-key", None),
    ("GET", f"{PAGE}/gemini/models", None),
    ("POST", f"{PAGE}/gemini/test", {"model": "m-1"}),
]


def test_only_the_twinnest_admin(ai):
    owner, single = business_owner(), client()
    signup(single, "person@example.com")
    people = [owner, member(owner, "admin", "a@example.com"), member(owner, "architect", "b@example.com"),
              member(owner, "agent", "c@example.com"), single]  # fmt: skip
    for method, path, body in CALLS:
        assert client().request(method, path, json=body).status_code == 401
        assert {who.request(method, path, json=body).status_code for who in people} == {403}, path
        # The answer for an unknown company must not tell which companies we know.
        unknown = path.replace("gemini", "mistral")
        assert client().request(method, unknown, json=body).status_code == 401
        assert {who.request(method, unknown, json=body).status_code for who in people} == {403}, unknown


def test_the_first_state(admin):
    body = admin.get(PAGE).json()
    assert (body["mode"], body["company"], body["canSaveKeys"]) == ("engine", None, True)
    assert [row["id"] for row in body["companies"]] == ["gemini", "groq", "claude", "openai", "cerebras"]
    assert not any(row["hasKey"] or row["ready"] or row["keyLost"] for row in body["companies"])


def test_the_key_never_comes_back(admin, ai):
    answers = [admin.request(method, path, json=body) for method, path, body in CALLS if method != "DELETE"]
    answers.append(admin.get("/admin/overview"))
    ai["list"] = AiError("Key refused")
    answers.append(admin.put(f"{PAGE}/gemini/key", json={"key": KEY}))
    for body in ({"key": KEY, "other": 1}, {"kei": KEY}, {"key": KEY[:9]}, {"key": f"{KEY} {KEY}"},
                 {"key": f"{KEY}é"}, {"key": KEY * 20}):  # fmt: skip
        answers.append(admin.put(f"{PAGE}/groq/key", json=body))
        assert answers[-1].status_code == 400
    assert all(KEY[:9] not in answer.text for answer in answers)


def test_the_whole_way(admin):
    after_key = admin.put(f"{PAGE}/gemini/key", json={"key": KEY})
    assert after_key.status_code == 200 and company(admin)["hasKey"]
    assert admin.get(f"{PAGE}/gemini/models").json()["models"] == [{"id": "m-1", "label": "M 1"}]
    tested = admin.post(f"{PAGE}/gemini/test", json={"model": "m-1"}).json()
    row = next(row for row in tested["settings"]["companies"] if row["id"] == "gemini")
    assert tested["ok"] and tested["reason"] is None and row["testedModel"] == "m-1" and not row["ready"]
    assert save(admin, label=" Our reader ").status_code == 200
    body, row = admin.get(PAGE).json(), company(admin)
    assert (body["mode"], body["company"]) == ("ai", "gemini")
    assert row["ready"] and (row["model"], row["label"]) == ("m-1", "Our reader") and row["lastOkAt"]


def test_ai_mode_needs_a_ready_ai(admin):
    before = admin.get(PAGE).json()
    answers = [save(admin), save(admin, selected=None)]
    assert admin.put(f"{PAGE}/gemini/key", json={"key": KEY}).status_code == 200
    answers.append(save(admin))  # not tested
    prepare(admin)
    answers += [save(admin, model=None), save(admin, model="m-2"), save(admin, shown=False)]
    for answer in answers:
        assert (answer.status_code, answer.json()["message"]) == (400, SELECT)
    after = admin.get(PAGE).json()
    assert (after["mode"], after["company"], company(admin)["model"]) == (before["mode"], None, None)


def test_an_untested_model_of_another_company_does_not_block(admin):
    prepare(admin)
    rows = [{"id": "gemini", "model": "m-1", "label": None, "shown": True},
            {"id": "groq", "model": "never-tested", "label": None, "shown": True}]  # fmt: skip
    assert admin.put(PAGE, json={"mode": "ai", "company": "gemini", "companies": rows}).status_code == 200
    assert company(admin, "groq")["model"] == "never-tested" and not company(admin, "groq")["ready"]


def test_a_test_of_another_model_does_not_change_the_saved_one(admin, ai):
    prepare(admin)
    save(admin)
    assert admin.post(f"{PAGE}/gemini/test", json={"model": "m-2"}).json()["ok"]
    assert company(admin)["ready"] and save(admin).status_code == 200 and company(admin)["ready"]
    ai["test"] = AiError("Puts walls or doors in the wrong place")
    answer = admin.post(f"{PAGE}/gemini/test", json={"model": "m-3"})
    assert answer.status_code == 200
    assert (answer.json()["ok"], answer.json()["reason"]) == (False, "Puts walls or doors in the wrong place")
    assert company(admin)["ready"] and company(admin)["testedModel"] == "m-2"


def test_a_refused_key_keeps_the_old_one(admin, ai):
    prepare(admin)
    save(admin)
    ai["list"] = AiError("Key refused")
    answer = admin.put(f"{PAGE}/gemini/key", json={"key": KEY + "-new"})
    assert (answer.status_code, answer.json()["message"]) == (400, "Key refused")
    assert company(admin)["ready"]


def test_a_new_key_needs_a_new_test(admin):
    def problem():
        return admin.get("/admin/overview").json()["plan_reading_problem"]

    prepare(admin)
    save(admin)
    assert problem() is False
    assert admin.put(f"{PAGE}/gemini/key", json={"key": KEY + "-new"}).status_code == 200
    assert problem() is True and not company(admin)["ready"] and company(admin)["testedModel"] is None
    assert admin.post(f"{PAGE}/gemini/test", json={"model": "m-1"}).json()["ok"]
    assert problem() is False and company(admin)["ready"]


def test_a_key_that_changes_during_the_test_is_not_tested(admin, ai, monkeypatch):
    prepare(admin)

    def slow_test(ai, deadline):
        assert admin.put(f"{PAGE}/gemini/key", json={"key": KEY + "-new"}).status_code == 200

    monkeypatch.setattr(plan_reading.plan_ai, "check_model", slow_test)
    answer = admin.post(f"{PAGE}/gemini/test", json={"model": "m-1"}).json()
    assert (answer["ok"], answer["reason"]) == (False, "The key changed. Test the model again")
    assert company(admin)["testedModel"] is None


def test_delete_the_key_in_use(admin):
    prepare(admin)
    save(admin)
    body = admin.delete(f"{PAGE}/gemini/key").json()
    assert (body["mode"], body["company"]) == ("engine", None)
    row = company(admin)
    assert not (row["hasKey"] or row["ready"]) and row["testedModel"] is None


def test_delete_the_key_of_another_company(admin):
    prepare(admin)
    prepare(admin, "groq")
    save(admin)
    body = admin.delete(f"{PAGE}/groq/key").json()
    assert (body["mode"], body["company"]) == ("ai", "gemini")


def test_no_secret_gives_503(admin, monkeypatch):
    prepare(admin)
    monkeypatch.setattr(settings, "ai_keys_secret", None)
    answer = admin.put(f"{PAGE}/gemini/key", json={"key": KEY})
    assert answer.status_code == 503 and "AI_KEYS_SECRET" in answer.json()["message"]
    assert admin.get(PAGE).json()["canSaveKeys"] is False
    assert company(admin)["keyLost"] and not company(admin)["hasKey"]


def test_no_key_no_list_and_no_test(admin):
    for answer in (admin.get(f"{PAGE}/gemini/models"), admin.post(f"{PAGE}/gemini/test", json={"model": "m-1"})):
        assert (answer.status_code, answer.json()["message"]) == (400, "Add a key first.")


def test_a_list_that_fails(admin, ai):
    prepare(admin)
    ai["list"] = AiError("No connection")
    answer = admin.get(f"{PAGE}/gemini/models")
    assert (answer.status_code, answer.json()["message"]) == (400, "No connection")


@pytest.mark.parametrize(
    "body",
    [{"mode": "both"}, {"company": "other"}, {"more": 1}, {"companies": [{"id": "other", "shown": True}]},
     {"companies": [{"id": "groq", "model": "bad id", "label": None, "shown": True}]},
     {"companies": [{"id": "groq", "model": "m\n", "label": None, "shown": True}]},
     {"companies": [{"id": "groq", "model": None, "label": "x" * 61, "shown": True}]},
     {"companies": [{"id": "groq", "model": None, "label": None, "shown": True}] * 2}],
)  # fmt: skip
def test_wrong_input(admin, body):
    assert admin.put(PAGE, json={"mode": "engine", "company": None, "companies": [], **body}).status_code == 400


def test_an_unknown_company(admin):
    for method, path, body in CALLS[2:]:
        assert admin.request(method, path.replace("gemini", "other"), json=body).status_code == 404


# --- The spare key ---


def test_a_spare_key(admin, monkeypatch):
    assert admin.put(f"{PAGE}/gemini/spare-key", json={"key": KEY}).json()["message"] == "Add a key first."
    prepare(admin)
    save(admin)
    assert not company(admin)["hasSpareKey"]
    assert admin.put(f"{PAGE}/gemini/spare-key", json={"key": f"{KEY}-2"}).status_code == 200
    row = company(admin)
    assert row["hasSpareKey"] and row["ready"] and row["testedModel"] == "m-1"

    asked = []
    monkeypatch.setattr(plan_reading.plan_ai, "check_model", lambda ai, deadline: asked.append(ai))
    admin.post(f"{PAGE}/gemini/test", json={"model": "m-1"})
    assert (asked[0].key.get_secret_value(), asked[0].spare.get_secret_value()) == (KEY, f"{KEY}-2")

    body = admin.delete(f"{PAGE}/gemini/spare-key").json()
    row = company(admin)
    assert body["mode"] == "ai" and row["hasKey"] and row["ready"] and not row["hasSpareKey"]


def test_a_refused_spare_key_is_not_saved(admin, ai):
    prepare(admin)
    ai["list"] = AiError("Key refused")
    assert admin.put(f"{PAGE}/gemini/spare-key", json={"key": f"{KEY}-2"}).json()["message"] == "Key refused"
    assert not company(admin)["hasSpareKey"]


def test_remove_the_first_key_then_the_spare_key_takes_its_place(admin):
    prepare(admin)
    admin.put(f"{PAGE}/gemini/spare-key", json={"key": f"{KEY}-2"})
    admin.delete(f"{PAGE}/gemini/key")
    row = company(admin)
    assert row["hasKey"] and not row["hasSpareKey"] and row["testedModel"] is None


def test_the_list_of_models_uses_the_spare_key(admin, monkeypatch):
    prepare(admin)
    admin.put(f"{PAGE}/gemini/spare-key", json={"key": f"{KEY}-2"})

    def refuses_the_first(company, key):
        if key.get_secret_value() == KEY:
            raise AiError("Key refused")
        return ModelList(models=[ModelInfo(id="m-2", label="M 2")], imageChecked=False)

    monkeypatch.setattr(plan_reading, "list_models", refuses_the_first)
    assert admin.get(f"{PAGE}/gemini/models").json()["models"] == [{"id": "m-2", "label": "M 2"}]
