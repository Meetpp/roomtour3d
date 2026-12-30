"""The plans, the credit packs and the credit rates.

The Room Tour 3D admin changes all of them on the page /admin/payments. So read them with
`items_now(db)` and `rates_now(db)`. START and RATES hold only the first values, for a thing
that nobody changed yet.
Mukund must still approve them.
"""

from dataclasses import dataclass, replace
from enum import Enum

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.payment_models import PriceChange, RateChange


class Payer(str, Enum):
    INDIVIDUAL = "individual"
    ENTERPRISE = "enterprise"


def credits_text(credits: int) -> str:
    return f"{credits:,} credit{'' if credits == 1 else 's'}"


@dataclass(frozen=True)
class Item:
    title: str  # for the Room Tour 3D admin. It stays the same when the credits change.
    credits: int
    price: int  # US cents. app/currencies.py converts it for the payer.
    # The plan of this payer. None: a credit pack, for every payer.
    plan_of: Payer | None = None

    @property
    def name(self) -> str:
        """For the payer: a pack is called by what it gives."""
        return self.title if self.plan_of else credits_text(self.credits)


# The ID of a pack is only an ID: the admin can change its number of credits.
START = {
    "individual": Item("Individual", 625, 5_00, Payer.INDIVIDUAL),
    "enterprise": Item("Enterprise", 1_000, 59_00, Payer.ENTERPRISE),
    "pack_500": Item("Small pack", 500, 5_00),
    "pack_2000": Item("Medium pack", 2_000, 20_00),
    "pack_5000": Item("Large pack", 5_000, 50_00),
}
# Razorpay tells what this many US cents are in another currency. A large amount gives an exact rate.
HIGHEST = 10_000_00
# The admin cannot go above or below these prices. Razorpay refuses a payment above 500,000 rupees, in
# every currency. That is about $5,400 to $6,000, and the rate changes each day.
HIGHEST_PRICE = 5_000_00
_LOWEST = {"enterprise": 54_00}
PLAN_DAYS = 30  # one month of a plan
MAX_MONTHS = 12  # that a person can pay at once

WELCOME_CREDITS = 150


def max_months(plan: Item) -> int:
    """Fewer than 12 for an expensive plan: one payment has the same limit as one price."""
    return max(1, min(MAX_MONTHS, HIGHEST_PRICE // plan.price))


def lowest(item_id: str) -> int:
    return _LOWEST.get(item_id, 1_00)


def changed(item_id: str, change: PriceChange) -> Item:
    return replace(START[item_id], credits=change.credits, price=change.price)


def items_now(db: Session) -> dict[str, Item]:
    """Every plan and pack with its price of this moment, by ID."""
    newest = db.scalars(
        select(PriceChange)
        .distinct(PriceChange.item)
        .order_by(PriceChange.item, PriceChange.created_at.desc())
    )
    return START | {row.item: changed(row.item, row) for row in newest if row.item in START}


def items_for(db: Session, payer: Payer) -> dict[str, Item]:
    """What this payer can buy, by ID: their own plan, and every credit pack."""
    return {key: item for key, item in items_now(db).items() if item.plan_of in (payer, None)}


class Action(str, Enum):
    READ_PLAN = "read_plan"
    CREATE_3D = "create_3d"
    CLIP = "clip"
    ROOM_IMAGES = "room_images"
    BOOKING_RECORD = "booking_record"
    # The six checks of a home.
    SUNLIGHT = "sunlight"
    AIRFLOW = "airflow"
    VASTU = "vastu"
    FURNITURE = "furniture"
    COLOURS = "colours"
    AREA = "area"
    ALL_CHECKS = "all_checks"


CHECKS = {Action.SUNLIGHT, Action.AIRFLOW, Action.VASTU, Action.FURNITURE, Action.COLOURS, Action.AREA}


@dataclass(frozen=True)
class Rate:
    """The first number of credits of an action. 0: free. None: this payer cannot do it."""

    name: str  # on the page of the payer and on the page of the Room Tour 3D admin
    individual: int | None
    enterprise: int | None


# To add an action, add it to Action and here. Both pages show it, and the admin can change it.
RATES: dict[Action, Rate] = {
    Action.READ_PLAN: Rate("Read a floor plan, once for each plan", 50, 50),
    Action.CREATE_3D: Rate("Create the 3D view, once for each home", 50, 50),
    Action.CLIP: Rate("Make a video clip", 30, 30),
    Action.ROOM_IMAGES: Rate("Images of one room", 5, 5),
    Action.SUNLIGHT: Rate("Sunlight check", 10, 0),
    Action.AIRFLOW: Rate("Airflow check", 10, 0),
    Action.VASTU: Rate("Vastu check", 10, 0),
    Action.FURNITURE: Rate("Furniture check", 10, 0),
    Action.COLOURS: Rate("Colour check", 10, 0),
    Action.AREA: Rate("Area check", 10, 0),
    Action.ALL_CHECKS: Rate("All six checks of a home", 40, 0),
    Action.BOOKING_RECORD: Rate("Make a booking record, once for each buyer", None, 50),
}

# The actions that call `spend` now. The payer sees only these, because the others are free or not built yet.
# After you add `spend` to a feature, add its action here.
CHARGED = {Action.READ_PLAN, Action.CREATE_3D, Action.BOOKING_RECORD}


def start_rates() -> dict[tuple[Payer, Action], int]:
    """The first credits of each action that a payer can do."""
    return {
        (payer, action): credits
        for action, rate in RATES.items()
        for payer in Payer
        if (credits := getattr(rate, payer.value)) is not None
    }


def rates_now(db: Session) -> dict[tuple[Payer, Action], int]:
    """The credits of this moment. A pair that is missing here is not available for that payer."""
    rates = start_rates()
    newest = db.scalars(
        select(RateChange)
        .distinct(RateChange.payer, RateChange.action)
        .order_by(RateChange.payer, RateChange.action, RateChange.created_at.desc())
    )
    # A row of an action that the code no longer has does not count.
    return rates | {(row.payer, row.action): row.credits for row in newest if (row.payer, row.action) in rates}
