"""F1 through the API. The AI is replaced, so the tests are free and always give the same answer."""

import io
from datetime import timedelta

import pypdfium2 as pdfium
import pytest
from PIL import Image

from app import plan_ai, plan_workflow
from app.ai_client import AiError
from app.config import settings
from app.db import SessionLocal
from app.models import Plan, now
from app.plan_files import PlanError
from app.plan_reading import TracedReading
from tests.helpers import business_owner, client, member, signup
from tests.plan_samples import found, reading, room, select_ai


def picture(format="PNG", size=(1000, 900)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, "white").save(out, format)
    return out.getvalue()


def pdf(pages=1) -> bytes:
    document = pdfium.PdfDocument.new()
    for _ in range(pages):
        document.new_page(595, 842)
    out = io.BytesIO()
    document.save(out)
    return out.getvalue()


@pytest.fixture(autouse=True)
def ai(monkeypatch, tmp_path):
    """What the AI answers. A test changes it."""
    monkeypatch.setattr(settings, "files_dir", str(tmp_path))
    monkeypatch.setattr(settings, "s3_bucket_name", None)
    answers = {"found": found((50, 50, 850, 850)), "reading": reading(), "calls": [], "crops": []}

    def find(ai, pages, deadline):
        answers["calls"].append("find")
        if isinstance(answers["found"], Exception):
            raise answers["found"]
        return answers["found"], [page.size for page in pages]

    def read(ai, plan, page, deadline):
        answers["calls"].append("read")
        answers["crops"].append(plan.size)
        return answers["reading"]

    monkeypatch.setattr(plan_ai, "find_plans", find)
    monkeypatch.setattr(plan_ai, "read_plan", read)
    # Our engine finds nothing here. test_plan_fallback.py has the tests with both readers.
    monkeypatch.setattr(plan_workflow, "_find_with_rules", lambda *_: [])
    monkeypatch.setattr(plan_workflow, "_read_with_rules", lambda *_: TracedReading(**reading(rooms=[]).model_dump()))
    select_ai("groq", "ai")
    return answers


@pytest.fixture
def asha():
    who = client()
    assert signup(who, "asha@example.com").status_code == 201
    return who


def add(who, data=None, name="Garden Court", filename="plan.pdf", scope="unit"):
    fields = {"name": name} | ({"scope": scope} if scope else {})
    return who.post("/plans", data=fields, files={"file": (filename, pdf() if data is None else data)})


def added(who, data=None, scope="unit") -> dict:
    """The test client runs the background work before it returns."""
    response = add(who, data, scope=scope)
    assert response.status_code == 202 and response.json()["status"] == "reading"
    return who.get(f"/plans/{response.json()['id']}").json()


def width(plan, room_id="room-1"):
    xs = [x for x, _ in next(r for r in plan["home"]["rooms"] if r["id"] == room_id)["corners"]]
    return round(max(xs) - min(xs), 2)


def test_from_the_file_to_the_3d_view(asha):
    plan = added(asha)
    assert plan["status"] == "check" and plan["choice"] == 0 and not plan["isPhoto"]
    assert [n["code"] for n in plan["needs"]] == ["north", "address", "floors", "unitFloor"]
    url = f"/plans/{plan['id']}"
    ready = asha.post(f"{url}/confirm")
    assert ready.status_code == 200 and ready.json()["status"] == "ready"
    assert ready.json()["home"] == plan["home"]
    assert asha.post(f"{url}/confirm").json()["updatedAt"] == ready.json()["updatedAt"]
    assert [p["status"] for p in asha.get("/plans").json()["plans"]] == ["ready"]


@pytest.mark.parametrize("format", ["PNG", "JPEG", "WEBP", "HEIF"])
def test_photos(asha, format):
    plan = added(asha, picture(format))
    assert plan["status"] == "check" and plan["isPhoto"]
    page = asha.get(f"/plans/{plan['id']}/pages/1")
    assert page.headers["content-type"] == "image/jpeg" and page.content[:2] == b"\xff\xd8"


@pytest.mark.parametrize("data", [b"", b"hello", b"<svg></svg>", b"GIF89a" + b"0" * 50, b"\x89PNG\r\n\x1a\n" + b"0" * 9])
def test_wrong_files_are_refused(asha, data):
    # The name says PDF, but the content decides.
    response = add(asha, data)
    assert response.status_code == 400 and "PDF, JPG, PNG, WebP or HEIC" in response.json()["message"]
    assert asha.get("/plans").json()["plans"] == []


def test_unknown_or_missing_fields_are_refused(asha):
    file = {"file": ("plan.pdf", pdf())}
    assert asha.post("/plans", data={"name": "A", "owner": "x"}, files=file).status_code == 400
    assert asha.post("/plans", files=file).status_code == 400
    assert asha.post("/plans", data={"name": "A"}).status_code == 400


def test_a_file_over_50_mb_is_refused(asha):
    assert add(asha, b"%PDF-" + b"0" * (50 * 1024 * 1024)).status_code == 400


def test_damaged_pdf_fails_with_a_reason(asha):
    plan = added(asha, b"%PDF-1.7 nothing")
    assert plan["status"] == "failed" and "cannot open" in plan["message"]


def test_not_a_floor_plan_then_try_again(asha, ai):
    ai["found"] = found()
    plan = added(asha)
    assert plan["status"] == "failed" and "no floor plan" in plan["message"]
    ai["found"] = found((50, 50, 850, 850))
    assert asha.post(f"/plans/{plan['id']}/read", json={}).status_code == 202
    assert asha.get(f"/plans/{plan['id']}").json()["status"] == "check"


def test_reader_errors_show_as_failed(asha, ai, monkeypatch):
    ai["found"] = AiError("Key refused")

    def broken(*_):
        raise error

    monkeypatch.setattr(plan_workflow, "_find_with_rules", broken)
    error = PlanError("This page is too dark.")
    assert added(asha)["message"] == "This page is too dark."
    error = RuntimeError("secret detail")
    plan = added(asha, picture())
    assert plan["status"] == "failed" and "secret" not in plan["message"]


def test_two_plans_reads_only_the_selected_one(asha, ai):
    ai["found"] = found((0, 0, 400, 800), (450, 0, 595, 400))
    plan = added(asha)
    assert plan["status"] == "check" and plan["home"] is None and len(plan["choices"]) == 2
    assert ai["calls"] == ["find"]
    url = f"/plans/{plan['id']}"
    assert asha.post(f"{url}/confirm").status_code == 409
    assert asha.post(f"{url}/read", json={}).status_code == 400
    assert asha.post(f"{url}/read", json={"choice": 2}).status_code == 400
    assert asha.post(f"{url}/read", json={"choice": 1}).status_code == 202
    plan = asha.get(url).json()
    assert plan["choice"] == 1 and plan["home"] and ai["calls"] == ["find", "read"]
    wide, high = ai["crops"][0]
    assert wide < high


def test_the_same_file_is_read_one_time(asha, ai):
    data = pdf()
    added(asha, data), added(asha, data)
    assert ai["calls"] == ["find", "read"]


def test_all_pages_of_a_long_pdf_are_read(asha, ai, monkeypatch):
    groups = []

    def find(ai, pages, deadline):
        groups.append(len(pages))
        # The only plan is on page 32: the second page of group 11. Groq takes 3 pictures at once.
        plans = found((50, 50, 850, 850), page=2) if len(groups) == 11 else found()
        return plans, [page.size for page in pages]

    monkeypatch.setattr(plan_ai, "find_plans", find)
    plan = added(asha, pdf(34))
    assert groups == [3] * 11 + [1] and (plan["pages"], plan["pagesInFile"]) == (34, 34)
    assert plan["status"] == "check" and [c["page"] for c in plan["choices"]] == [32] and plan["home"]
    assert asha.get(f"/plans/{plan['id']}/pages/34").status_code == 200
    assert asha.get(f"/plans/{plan['id']}/pages/35").status_code == 404


def test_too_many_pages_fails_with_a_reason(asha):
    plan = added(asha, pdf(101))
    assert plan["status"] == "failed" and "101 pages" in plan["message"]


def test_corrections_change_the_home_and_never_the_original(asha):
    data = pdf()
    plan = added(asha, data)
    url = f"/plans/{plan['id']}"
    asha.post(f"{url}/confirm")

    bigger = asha.post(f"{url}/room-size", json={"roomId": "room-1", "width": 4.2}).json()
    assert width(plan) == 3.6 and width(bigger) == 4.2 and bigger["status"] == "check"

    home = bigger["home"]
    home["rooms"][0]["name"], home["unit"], home["northDeg"], home["wallHeight"] = "Study", "ft", 90, 3
    home["openings"] = home["openings"][1:] + [{"id": "window-9", "kind": "window", "x": 1, "y": -0.2, "width": 1.5}]
    home.update(floors=8, unitFloor=3, address={"name": "Pune", "lat": 18.5, "lon": 73.8, "timezone": "Asia/Kolkata"})
    saved = asha.put(f"{url}/home", json=home)
    assert saved.status_code == 200 and saved.json()["needs"] == []
    ready = asha.post(f"{url}/confirm").json()
    assert ready["home"]["rooms"][0]["name"] == "Study" and len(ready["home"]["openings"]) == 4
    assert ready["home"]["openings"][-1]["y"] == 0 and width(ready) == 4.2

    original = asha.get(f"{url}/original")
    assert original.content == data and "attachment" in original.headers["content-disposition"]


def test_no_sizes_needs_one_known_wall(asha, ai):
    ai["reading"] = reading(rooms=[room("A", 0, 0, 360, 400)], openings=[])
    plan = added(asha)
    url = f"/plans/{plan['id']}"
    assert asha.post(f"{url}/confirm").status_code == 409
    # A normal save cannot skip the question.
    assert asha.put(f"{url}/home", json={**plan["home"], "sizesKnown": True}).json()["home"]["sizesKnown"] is False
    fixed = asha.post(f"{url}/known-size", json={"roomId": "room-1", "wall": 0, "length": 4.0}).json()
    assert width(fixed) == 4.0
    assert asha.post(f"{url}/confirm").json()["status"] == "ready"


def test_no_closed_room_stays_2d(asha, ai):
    ai["reading"] = reading(rooms=[], openings=[])
    plan = added(asha)
    response = asha.post(f"/plans/{plan['id']}/confirm")
    assert response.status_code == 409 and "closed room" in response.json()["message"]


@pytest.mark.parametrize(
    "change",
    [{"extra": 1}, {"northDeg": 360}, {"floors": 0}, {"wallHeight": 0.5}, {"unit": "yard"}, {"rooms": "x"},
     {"openings": [{"id": "a", "kind": "door", "x": 0, "y": 0, "width": 1}] * 2}],
)  # fmt: skip
def test_wrong_corrections_give_400(asha, change):
    plan = added(asha)
    assert asha.put(f"/plans/{plan['id']}/home", json={**plan["home"], **change}).status_code == 400


def test_wrong_sizes_give_400(asha):
    url = f"/plans/{added(asha)['id']}"
    for body in ({"roomId": "room-1"}, {"roomId": "room-1", "width": 0}, {"roomId": "room-77", "width": 3}):
        assert asha.post(f"{url}/room-size", json=body).status_code == 400
    assert asha.post(f"{url}/known-size", json={"roomId": "room-1", "wall": 9, "length": 3}).status_code == 400


def test_who_can_see_and_correct(asha):
    assert client().get("/plans").status_code == 401
    owner = business_owner()
    architect = member(owner, "architect", "arch@example.com")
    agent = member(member(owner, "executive", "exec@example.com"), "agent", "agent@example.com")
    url = f"/plans/{added(architect)['id']}"
    assert owner.get(url).json()["canEdit"] is False
    assert owner.post(f"{url}/confirm").status_code == 403
    assert asha.get(url).status_code == 404 and asha.get(f"{url}/original").status_code == 404
    assert asha.post(f"{url}/confirm").status_code == 404 and asha.get("/plans").json()["plans"] == []
    for call in (agent.get(url), agent.get("/plans"), add(agent)):
        assert call.status_code == 403 and "Agent" in call.json()["message"]
    pending = business_owner("new@example.com", decision=None)
    assert add(pending).status_code == 403


def test_a_lost_run_becomes_failed_and_an_old_run_cannot_overwrite(asha):
    plan = added(asha)
    with SessionLocal() as db:
        row = db.get_one(Plan, plan["id"])
        row.status, row.updated_at = "reading", now()
        db.commit()
    url = f"/plans/{plan['id']}"
    assert asha.post(f"{url}/read", json={"choice": 0}).status_code == 409
    assert asha.post(f"{url}/confirm").status_code == 409
    plan_workflow.run(plan["id"], attempt=0)
    assert asha.get(url).json()["status"] == "reading"
    with SessionLocal() as db:
        db.get_one(Plan, plan["id"]).updated_at = now() - timedelta(minutes=10)
        db.commit()
    assert asha.get(url).json()["status"] == "failed"


def test_the_reading_waits_for_unit_floor_or_building(asha, ai):
    answer = add(asha, scope=None)
    assert answer.status_code == 202 and answer.json()["status"] == "check" and answer.json()["scope"] is None
    url = f"/plans/{answer.json()['id']}"
    assert ai["calls"] == [] and asha.get(url).json()["choices"] == []
    assert asha.post(f"{url}/read", json={}).status_code == 400
    assert asha.post(f"{url}/read", json={"scope": "city"}).status_code == 400
    assert asha.post(f"{url}/read", json={"scope": "unit", "choice": 0}).status_code == 400
    assert asha.post(f"{url}/read", json={"scope": "floor"}).json()["status"] == "reading"
    plan = asha.get(url).json()
    assert plan["scope"] == "floor" and plan["home"] and ai["calls"] == ["find", "read"]
    assert add(asha, scope="city").status_code == 400


def test_only_plans_of_the_selected_scope(asha, ai, monkeypatch):
    kinds = iter(["floor", "unit", "unit"])
    monkeypatch.setattr(plan_workflow, "kind_of", lambda *_: next(kinds))
    ai["found"] = found((0, 0, 400, 300), (0, 310, 400, 600), (410, 0, 595, 600))
    plan = added(asha)
    assert [c["kind"] for c in plan["choices"]] == ["unit", "unit"] and plan["home"] is None
    url = f"/plans/{plan['id']}"
    # The file is not searched again, and one plan needs no selection.
    asha.post(f"{url}/read", json={"scope": "building"})
    plan = asha.get(url).json()
    assert [c["kind"] for c in plan["choices"]] == ["floor"] and plan["choice"] == 0 and plan["home"]
    assert ai["calls"] == ["find", "read"]
    # A new selection starts again, also after the 3D view.
    asha.post(f"{url}/read", json={"scope": "unit"})
    plan = asha.get(url).json()
    assert len(plan["choices"]) == 2 and plan["choice"] is None and plan["home"] is None


def test_a_file_without_the_selected_scope_shows_what_it_has(asha, ai, monkeypatch):
    monkeypatch.setattr(plan_workflow, "kind_of", lambda *_: "unit")
    ai["found"] = found((0, 0, 400, 800), (450, 0, 595, 400))
    plan = added(asha, scope="floor")
    assert [c["kind"] for c in plan["choices"]] == ["unit", "unit"] and plan["status"] == "check"


def test_a_building_needs_its_floors_and_not_its_sizes(asha, ai):
    ai["reading"] = reading(rooms=[room("A", 0, 0, 360, 400), room("B", 360, 0, 700, 400)], openings=[])
    plan = added(asha, scope="building")
    assert {need["code"]: need["blocks"] for need in plan["needs"]} == {
        "sizes": False, "north": False, "address": False, "floors": True,
    }  # fmt: skip
    assert not [room for room in plan["home"]["rooms"] if room["note"]]
    url = f"/plans/{plan['id']}"
    assert asha.post(f"{url}/confirm").status_code == 409
    asha.put(f"{url}/home", json={**plan["home"], "floors": 12})
    assert asha.post(f"{url}/confirm").json()["status"] == "ready"
