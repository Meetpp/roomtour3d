"""The Settings page: the choices of the signed-in person, and the values they can choose."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth import current_user
from app.db import get_db
from app.models import User
from app.schemas import Input

router = APIRouter(tags=["settings"])

# The texts are in apps/web/src/i18n and apps/web/src/messages. A new language needs its files there first.
LANGUAGES = {"en": "English", "es": "Español", "ar": "العربية"}
# Prices are converted with GET /conditions/rates, which knows all of these.
CURRENCIES = {
    "USD": "US Dollar",
    "EUR": "Euro",
    "GBP": "British Pound",
    "INR": "Indian Rupee",
    "AED": "UAE Dirham",
    "SAR": "Saudi Riyal",
    "SGD": "Singapore Dollar",
    "AUD": "Australian Dollar",
    "CAD": "Canadian Dollar",
    "CNY": "Chinese Yuan",
    "JPY": "Japanese Yen",
}
SIZE_UNITS = {"m": "Metres", "ft": "Feet"}

Code = Annotated[str, Field(min_length=1, max_length=5, pattern="^[A-Za-z]+$")]


class Option(BaseModel):
    value: str
    label: str


class Options(BaseModel):
    languages: list[Option]
    currencies: list[Option]
    units: list[Option]


class Values(BaseModel):
    language: str
    # Null: the currency of each unit.
    currency: str | None
    unit: Literal["m", "ft"]


class SettingsOut(BaseModel):
    values: Values
    options: Options


class SettingsIn(Input):
    language: Code
    currency: Annotated[str, Field(pattern="^[A-Z]{3}$")] | None
    unit: Literal["m", "ft"]


def listed(choices: dict[str, str]) -> list[Option]:
    return [Option(value=value, label=label) for value, label in choices.items()]


def to_settings(user: User) -> SettingsOut:
    return SettingsOut(
        values=Values(
            language=user.language,
            currency=user.currency,
            unit=user.size_unit,
        ),
        options=Options(
            languages=listed(LANGUAGES),
            currencies=listed(CURRENCIES),
            units=listed(SIZE_UNITS),
        ),
    )


@router.get("/settings")
def my_settings(user: User = Depends(current_user)) -> SettingsOut:
    return to_settings(user)


@router.put("/settings")
def save_settings(
    body: SettingsIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> SettingsOut:
    if body.language not in LANGUAGES:
        raise HTTPException(400, "Choose a language from the list.")
    if body.currency is not None and body.currency not in CURRENCIES:
        raise HTTPException(400, "Choose a currency from the list.")
    user.language = body.language
    user.currency = body.currency
    user.size_unit = body.unit
    db.commit()
    return to_settings(user)
