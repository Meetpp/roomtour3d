"""The rules of the account forms, the own account, and a business that sends its form again."""

import pytest

from tests.helpers import (
    BUSINESS, PASSWORD, REASON, accept, admin_client, business_owner, client, decide, invite, login, signup,
)

WEAK = "Use at least one letter, one number and one symbol in the password."
PHONE = "Enter a real phone number of the country that you chose, or start with + and the country code."


def refused(response, message: str, status: int = 400) -> None:
    assert (response.status_code, response.json()) == (status, {"message": message})


def business_signup(**changes):
    return signup(client(), "owner@example.com", "business", business={**BUSINESS, **changes})


# --- Passwords ---


@pytest.mark.parametrize("password", ["12345678", "abcdefgh!", "abcd1234", "1234567!", "abc 1234", " " * 8])
def test_a_password_without_a_letter_number_and_symbol_is_refused(password):
    refused(signup(client(), "a@example.com", password=password), WEAK)


@pytest.mark.parametrize("password", ["Password123!", "tree-lamp-7", "  abc123# ", "पासवर्ड-मेरा-7"])
def test_a_good_password_works(password):
    assert signup(client(), "a@example.com", password=password).status_code == 201


def test_an_invited_person_also_needs_a_good_password():
    token = invite(business_owner(), "agent", "a@example.com").json()["token"]
    refused(accept(client(), token, "a@example.com", password="12345678"), WEAK)


# --- Phone, city and messages ---


@pytest.mark.parametrize(
    "country, phone, saved",
    [("IN", "99999 99999", "+919999999999"), ("IN", "+44 20 7946 0958", "+442079460958"), ("GB", "020 7946 0958", "+442079460958")],
)
def test_the_phone_is_saved_with_its_country_code(country, phone, saved):
    assert business_signup(country=country, phone=phone).status_code == 201
    [business] = admin_client().get("/admin/businesses").json()
    assert business["phone"] == saved


@pytest.mark.parametrize("phone", ["abc", "123", "000", "+999 1234567"])
def test_a_false_phone_is_refused(phone):
    refused(business_signup(phone=phone), PHONE)


@pytest.mark.parametrize(
    "changes, message",
    [
        ({"city": "12345"}, "Enter the name of a city."),
        ({"country": "XX"}, "Choose a country from the list."),
        ({"country": "India"}, "Check the country."),
        ({"kind": "bank"}, "Check the type of business."),
        ({"name": "   "}, "Enter your business name."),
        ({"unknown": 1}, "Check these fields: business.unknown"),
    ],
)
def test_a_wrong_business_field_has_a_clear_message(changes, message):
    refused(business_signup(**changes), message)


def test_the_messages_have_no_technical_names():
    answer = signup(client(), "not an email", "business", name="  ", business={**BUSINESS, "name": " "})
    message = answer.json()["message"]
    assert "Enter the name." in message and "Enter your business name." in message
    assert "Check the email address." in message and "business.name" not in message
    refused(signup(client(), "a@example.com", password="short"), "Use at least 8 characters for the password.")


def test_the_admin_sees_the_answers_of_the_form():
    business_signup()
    [business] = admin_client().get("/admin/businesses").json()
    assert {key: business[key] for key in ("kind", "project_count", "has_architect", "country")} == {
        "kind": "builder", "project_count": "2-5", "has_architect": True, "country": "IN",
    }


# --- The own account ---


def change(who, current: str = PASSWORD, new: str = "a-new-password-1"):
    return who.post("/auth/change-password", json={"current_password": current, "password": new})


def test_a_person_changes_their_name():
    who = client()
    signup(who, "a@example.com")
    assert who.patch("/auth/me", json={"name": " Asha Patil "}).json()["name"] == "Asha Patil"
    assert who.get("/auth/me").json()["name"] == "Asha Patil"
    assert who.patch("/auth/me", json={"name": "x", "email": "b@example.com"}).status_code == 400
    assert client().patch("/auth/me", json={"name": "x"}).status_code == 401


def test_a_new_password_ends_only_the_other_sessions():
    laptop, phone, stranger = client(), client(), client()
    signup(laptop, "a@example.com")
    login(phone, "a@example.com")
    signup(stranger, "b@example.com")
    assert change(laptop).status_code == 204
    assert laptop.get("/auth/me").status_code == 200
    assert phone.get("/auth/me").status_code == 401
    assert stranger.get("/auth/me").status_code == 200
    assert login(client(), "a@example.com").status_code == 401
    assert login(client(), "a@example.com", "a-new-password-1").status_code == 200


def test_the_old_password_is_necessary_and_nobody_can_guess_it():
    who = client()
    signup(who, "a@example.com")
    refused(change(who, "wrong-password"), "The old password is not correct.")
    refused(change(who, new="12345678"), "Use at least one letter, one number and one symbol in the password.")
    assert [change(who, "wrong-password").status_code for _ in range(10)] == [400] * 9 + [429]
    assert change(client()).status_code == 401


# --- A refused business ---


def test_a_refusal_needs_a_reason():
    signup(client(), "owner@example.com", "business")
    admin = admin_client()
    [business] = admin.get("/admin/businesses").json()
    url = f"/admin/businesses/{business['id']}/reject"
    refused(admin.post(url), "Enter the reason. The owner needs it to correct the form.")
    refused(admin.post(url, json={"reason": "  "}), "Enter the reason.")
    assert admin.post(url, json={"reason": "x" * 501}).status_code == 400
    assert admin.post(url, json={"reason": "Line one\nLine two"}).status_code == 200


def test_the_owner_of_a_refused_business_corrects_the_form():
    owner = business_owner(decision="reject")
    assert owner.get("/auth/me").json()["organization"]["reason"] == REASON
    assert owner.get("/auth/business").json()["city"] == "Pune"

    answer = owner.put("/auth/business", json={**BUSINESS, "city": "Mumbai", "phone": "98765 43210"})
    assert (answer.status_code, answer.json()["status"]) == (200, "pending")
    me = owner.get("/auth/me").json()["organization"]
    assert (me["status"], me["reason"]) == ("pending", None)

    admin = admin_client()
    [business] = admin.get("/admin/businesses").json()
    # The admin still sees why they refused it before.
    assert (business["city"], business["phone"], business["reason"]) == ("Mumbai", "+919876543210", REASON)
    assert decide(admin, business["id"], "approve").json()["reason"] is None
    assert invite(owner, "agent").status_code == 201


@pytest.mark.parametrize("decision, status", [("approve", 409), (None, 409)])
def test_only_a_refused_form_can_change(decision, status):
    owner = business_owner(decision=decision)
    assert owner.get("/auth/business").status_code == status
    assert owner.put("/auth/business", json=BUSINESS).status_code == status


def test_only_the_owner_can_send_the_form_again():
    person = client()
    signup(person, "a@example.com")
    assert person.put("/auth/business", json=BUSINESS).status_code == 403
    assert client().put("/auth/business", json=BUSINESS).status_code == 401
    assert business_owner(decision="reject").put("/auth/business", json={**BUSINESS, "status": "approved"}).status_code == 400
