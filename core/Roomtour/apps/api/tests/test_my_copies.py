"""F11: the account keeps the own copy of a home, so a person finds it on each device."""

import pytest

from tests.helpers import client, login, signup

HOME = "plan-1"
STATE = {
    "floors": 1,
    "unitFloor": 0,
    "northDeg": 0,
    "place": {"name": "Pune", "lat": 18.5, "lon": 73.8, "timezone": "Asia/Kolkata"},
    "wallColours": {"room-1:top": "#aabbcc"},
    "finishes": {},
    "items": [],
    "closed": [],
}
WRONG_KEY = "Only the owner of this copy can change it."


@pytest.fixture
def buyer():
    who = client()
    assert signup(who, "asha@example.com").status_code == 201
    return who


def make_copy(who, home: str = HOME, consent: bool = False) -> dict:
    response = who.post(f"/homes/{home}/copies", json={"state": STATE, "consent": consent})
    assert response.status_code == 201, response.text
    return response.json()


def keep(who, copy: dict, home: str = HOME):
    return who.put(f"/my-copies/{home}", json=copy)


def mine(who, home: str = HOME) -> dict | None:
    response = who.get(f"/my-copies/{home}")
    assert response.status_code == 200, response.text
    return response.json()["saved"]


def test_a_saved_copy_opens_on_a_second_device_and_can_be_changed_there(buyer):
    assert mine(buyer) is None
    copy = make_copy(buyer, consent=True)
    assert keep(buyer, copy).status_code == 204

    laptop = client()
    assert login(laptop, "asha@example.com").status_code == 200
    found = mine(laptop)

    assert found == {**copy, "consent": True}
    body = {"state": {**STATE, "floors": 2}, "consent": False, "editKey": found["editKey"]}
    assert laptop.put(f"/homes/{HOME}/copies/{found['id']}", json=body).status_code == 200
    # The first device still has its key.
    assert mine(buyer) == {**copy, "consent": False}
    assert buyer.put(f"/homes/{HOME}/copies/{copy['id']}", json={**body, "editKey": copy["editKey"]}).status_code == 200


def test_a_copy_belongs_to_one_account_and_to_one_home(buyer):
    keep(buyer, make_copy(buyer))
    other = client()
    signup(other, "ben@example.com")
    assert mine(other) is None
    assert mine(buyer, "plan-2") is None


def test_the_newest_copy_opens(buyer):
    first, second = make_copy(buyer), make_copy(buyer)
    keep(buyer, second)
    keep(buyer, first)
    assert mine(buyer)["id"] == second["id"]
    # A change makes a copy the newest one.
    body = {"state": STATE, "consent": True, "editKey": first["editKey"]}
    assert buyer.put(f"/homes/{HOME}/copies/{first['id']}", json=body).status_code == 200
    assert mine(buyer)["id"] == first["id"]


def test_each_save_can_send_the_same_copy_again(buyer):
    copy = make_copy(buyer)
    assert [keep(buyer, copy).status_code for _ in range(2)] == [204, 204]
    assert mine(buyer)["id"] == copy["id"]


def test_nobody_keeps_the_copy_of_a_different_person(buyer):
    copy = make_copy(client())
    refused = keep(buyer, {**copy, "editKey": "a-wrong-key"})
    assert (refused.status_code, refused.json()["message"]) == (403, WRONG_KEY)
    assert keep(buyer, copy, "plan-2").status_code == 404
    assert mine(buyer) is None


def test_it_needs_an_account_and_a_correct_request(buyer):
    copy = make_copy(client())
    assert keep(client(), copy).status_code == 401
    assert client().get(f"/my-copies/{HOME}").status_code == 401
    assert keep(buyer, {**copy, "admin": True}).status_code == 400
    assert keep(buyer, {"id": "x", "editKey": copy["editKey"]}).status_code == 400
    assert buyer.get("/my-copies/NOT_A_HOME").status_code == 400
