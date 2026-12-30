"""Rules for a new password and for the details of a business.

A `UserError` has a text for the user. security.py sends it as the message of the 400.
"""

import phonenumbers
from pydantic_core import PydanticCustomError

USER_ERROR = "user_text"
COUNTRIES = phonenumbers.SUPPORTED_REGIONS


def UserError(text: str) -> PydanticCustomError:
    return PydanticCustomError(USER_ERROR, text)


def check_password(password: str) -> str:
    """The length is in schemas.py. A space is not a symbol."""
    has_letter = any(c.isalpha() for c in password)
    has_number = any(c.isdigit() for c in password)
    has_symbol = any(not c.isalnum() and not c.isspace() for c in password)
    if not (has_letter and has_number and has_symbol):
        raise UserError("Use at least one letter, one number and one symbol in the password.")
    return password


def check_city(city: str) -> str:
    if not any(letter.isalpha() for letter in city):
        raise UserError("Enter the name of a city.")
    return city


def check_country(country: str) -> str:
    if country not in COUNTRIES:
        raise UserError("Choose a country from the list.")
    return country


def country_of_phone(phone: str) -> str | None:
    """The country of a number with its country code. None: the number does not tell it."""
    try:
        return phonenumbers.region_code_for_number(phonenumbers.parse(phone))
    except phonenumbers.NumberParseException:
        return None


def international_phone(phone: str, country: str) -> str:
    """The number with its country code, for example +919999999999."""
    try:
        number = phonenumbers.parse(phone, country)
    except phonenumbers.NumberParseException:
        number = None
    if number is None or not phonenumbers.is_valid_number(number):
        raise UserError(
            "Enter a real phone number of the country that you chose, or start with + and the country code."
        )
    return phonenumbers.format_number(number, phonenumbers.PhoneNumberFormat.E164)
