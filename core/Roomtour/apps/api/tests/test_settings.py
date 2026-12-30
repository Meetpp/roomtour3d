"""The Settings page: the choices are saved on the account."""

from tests.helpers import client, login, signup

GOOD = {"language": "en", "currency": "EUR", "unit": "ft"}


def test_new_account_has_the_default_settings_and_the_options():
    user = client()
    signup(user, "a@example.com")
    answer = user.get("/settings").json()
    assert answer["values"] == {"language": "en", "currency": None, "unit": "m"}
    assert {"value": "INR", "label": "Indian Rupee"} in answer["options"]["currencies"]
    assert answer["options"]["languages"] == [
        {"value": "en", "label": "English"},
        {"value": "es", "label": "Español"},
        {"value": "ar", "label": "العربية"},
    ]


def test_settings_stay_on_the_account_in_a_new_session():
    signup(client(), "a@example.com")
    assert login(client(), "a@example.com").status_code == 200
    first = client()
    login(first, "a@example.com")
    assert first.put("/settings", json=GOOD).json()["values"] == GOOD
    other = client()
    login(other, "a@example.com")
    assert other.get("/settings").json()["values"] == GOOD


def test_wrong_settings_are_refused():
    user = client()
    signup(user, "a@example.com")
    for wrong in (
        {**GOOD, "currency": "XYZ"},
        {**GOOD, "language": "fr"},
        {**GOOD, "unit": "km"},
        {**GOOD, "extra": 1},
        {**GOOD, "temp": "F"},  # Not a choice any more: it follows the unit.
        {**GOOD, "currency": "E" * 500},
    ):
        response = user.put("/settings", json=wrong)
        assert response.status_code == 400, wrong
        assert "message" in response.json()
    assert user.get("/settings").json()["values"]["currency"] is None


def test_settings_need_a_sign_in():
    assert client().get("/settings").status_code == 401
    assert client().put("/settings", json=GOOD).status_code == 401
