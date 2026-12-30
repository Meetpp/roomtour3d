"""Plan and payment (F22): the plan and the credits of a payer, and a test payment with Razorpay.

1. POST /billing/orders makes a Razorpay order. The server decides the price.
2. The browser opens the Razorpay window with that order.
3. The browser reports the payment to POST /billing/verify.
4. Razorpay reports it too, to POST /billing/webhook. So the plan also starts if the browser closed.
5. A page that finds an order with no result asks POST /billing/check, and we ask Razorpay. So a payment
   also counts if the browser closed and the webhook did not come.

Steps 3, 4 and 5 all end in _confirm. Only there a payment changes a plan or adds credits.

The Room Tour 3D admin changes the prices with /admin/prices, in US dollars, and the credits of each
action with /admin/rates. A new price counts from the next order, and new credits from the next action.
A payer sees the prices, and pays, in the currency of their country (app/currencies.py).
"""

import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Request, Response
from pydantic import AfterValidator, BaseModel, Field, model_validator
from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.orm import Session

from app import booking_payments, razorpay
from app.account_rules import country_of_phone
from app.auth import current_user, role_of
from app.config import settings
from app.credits import PAYERS, cost_of, payer_of, wallet_of
from app.currencies import DOLLARS, Currency, code_for, currency_now, decimals_of, known_code
from app.db import get_db
from app.models import User, new_id, now
from app.pagination import Paging, slice_page
from app.payment_models import BookingPayment, CreditEntry, Payment, PriceChange, RateChange, Wallet
from app.prices import (
    CHARGED,
    HIGHEST,
    HIGHEST_PRICE,
    MAX_MONTHS,
    PLAN_DAYS,
    RATES,
    START,
    WELCOME_CREDITS,
    Action,
    Item,
    Payer,
    changed,
    credits_text,
    items_for,
    items_now,
    lowest,
    max_months,
    rates_now,
    start_rates,
)
from app.routers.auth import platform_admin
from app.routers.plans import PlanUser
from app.schemas import Input
from app.security import costly_limit

logger = logging.getLogger("uvicorn.error")
router = APIRouter(tags=["billing"])

Db = Annotated[Session, Depends(get_db)]
HISTORY_LIMIT = 20
# The orders without a result that we ask Razorpay about. Nobody pays an older one: its window is gone.
OPEN_ORDERS = 5
OPEN_FOR = timedelta(days=1)
# A person has 3 minutes to type the code of the bank. A payment that started longer ago is probably given up.
STARTED_FOR = timedelta(minutes=3)


def payer(user: Annotated[User, Depends(current_user)]) -> User:
    """A person who pays: the owner or an admin for the business, or a person who works alone."""
    if role_of(user) not in PAYERS:
        raise HTTPException(403, "Only the owner or an admin of your business can open this page.")
    return user


PayingUser = Annotated[User, Depends(payer)]


class PlanOut(BaseModel):
    name: str
    state: Literal["none", "active", "ended"]
    ends_at: datetime | None


class CreditsOut(BaseModel):
    total: int
    plan: int
    extra: int
    level: Literal["ok", "low", "very_low", "empty"]


class CurrencyOut(BaseModel):
    code: str  # for example INR
    decimals: int  # of Razorpay. A browser can have another number, so it must use this one.


class ItemOut(BaseModel):
    id: str
    kind: Literal["plan", "pack"]
    name: str
    credits: int
    price: int  # in the smallest unit: US cents for the Room Tour 3D admin, the currency of the page for a payer


class InvoiceOut(BaseModel):
    """What an invoice says more than the list of payments."""

    number: str
    kind: Literal["plan", "pack"]
    credits: int
    months: int  # of a plan. 1 for a pack.
    paid_by: str
    email: str
    reference: str  # the payment ID of Razorpay


class PaymentOut(BaseModel):
    id: str
    name: str
    amount: int  # in the smallest unit of its own currency
    currency: CurrencyOut
    paid_at: datetime
    invoice: InvoiceOut


class RateOut(BaseModel):
    action: Action
    name: str
    credits: int  # 0: free


class BillingOut(BaseModel):
    ready: bool  # False: nobody can pay, because the Razorpay test keys are missing
    plan: PlanOut
    plan_days: int  # of one month
    max_months: int  # of the plan, in one payment
    credits: CreditsOut
    currency: CurrencyOut  # of every price in `items`
    items: list[ItemOut]
    rates: list[RateOut]  # only the actions that this payer can do, and that use credits now
    payments: list[PaymentOut]  # the newest first
    # settled: the person can pay. unknown: an order has no result, so POST /billing/check must come first.
    # waiting: Razorpay is busy with a payment of this payer.
    last_payment: Literal["settled", "unknown", "waiting"]


class OrderIn(Input):
    item: Annotated[str, Field(pattern="^[a-z0-9_]{1,20}$")]
    # What the page showed. If the price or the exchange rate changed since then, the person must see it first.
    currency: Annotated[str, Field(max_length=3), AfterValidator(known_code)] = DOLLARS.code
    # Both are for all months together.
    amount: Annotated[int, Field(ge=1, le=10**12)]  # in the smallest unit
    credits: Annotated[int, Field(ge=1, le=1_000_000 * MAX_MONTHS)]
    months: Annotated[int, Field(ge=1, le=MAX_MONTHS)] = 1


class OrderOut(BaseModel):
    key_id: str  # public: the Razorpay window needs it
    order_id: str
    name: str
    amount: int
    currency: str
    # What the payment window fills in. Empty: the page fills in the name and the email of the signed-in person.
    email: str | None = None
    phone: str | None = None


class ResultIn(Input):
    order_id: razorpay.OrderId
    payment_id: razorpay.PaymentId
    signature: Annotated[str, Field(pattern="^[0-9a-f]{64}$")]


class SeenPrice(Input):
    # An old price can be above the limit of today.
    credits: Annotated[int, Field(ge=1, le=1_000_000)]
    price: Annotated[int, Field(ge=1, le=HIGHEST)]


class PriceIn(Input):
    """The new price of one item. The limits stop a typing mistake, such as three zeros too many."""

    credits: Annotated[int, Field(ge=1, le=1_000_000)]
    price: Annotated[int, Field(ge=1, le=HIGHEST_PRICE)]  # US cents
    old: SeenPrice  # What the admin saw. If it is not true any more, another admin was faster.


class AdminItemOut(ItemOut):
    lowest: int


class ItemValues(BaseModel):
    credits: int
    price: int


class PriceChangeOut(BaseModel):
    id: str
    name: str  # as it was before the change
    changed_by: str
    at: datetime
    old: ItemValues
    new: ItemValues


class PricesOut(BaseModel):
    items: list[AdminItemOut]


# The limit stops a typing mistake. 0 makes the action free.
ActionCredits = Annotated[int, Field(ge=0, le=10_000)]


class SeenRate(Input):
    individual: ActionCredits | None = None
    enterprise: ActionCredits | None = None


class RateIn(Input):
    """The new credits of one action, for one payer or for both. A payer that is missing keeps its credits."""

    individual: ActionCredits | None = None
    enterprise: ActionCredits | None = None
    old: SeenRate  # What the admin saw, at least for each payer that changes.

    @model_validator(mode="after")
    def _not_empty(self):
        if self.individual is None and self.enterprise is None:
            raise ValueError("Give the credits for an individual or an enterprise.")
        return self


class AdminRateOut(BaseModel):
    action: Action
    name: str
    credits: dict[Payer, int]  # a payer that is missing cannot do this
    in_use: bool  # False: nobody pays for it yet, whatever the number is


class RateChangeOut(BaseModel):
    id: str
    name: str
    payer: Payer
    changed_by: str
    at: datetime
    old: int
    new: int


class RatesOut(BaseModel):
    rates: list[AdminRateOut]


def _item(item_id: str, item: Item, currency: Currency | None = None) -> dict:
    kind = "plan" if item.plan_of else "pack"
    # The admin edits base US cents. Only payer prices are converted and rounded.
    price = item.price if currency is None else currency.price(item.price)
    name = item.title if currency is None else item.name
    return {"id": item_id, "kind": kind, "name": name, "credits": item.credits, "price": price}


def _currency(code: str) -> CurrencyOut:
    return CurrencyOut(code=code, decimals=decimals_of(code))


def _level(db: Session, wallet: Wallet, plan: Item) -> str:
    """Warn at 20% and at 5% of the credits of the plan, or of the free credits without a plan."""
    full = WELCOME_CREDITS
    if wallet.plan_is_active:
        # What this payer got. The admin can change the credits of the plan later.
        bought = (
            select(Payment.credits)
            .where(Payment.wallet_id == wallet.id, Payment.item == wallet.plan, Payment.status == "paid")
            .order_by(Payment.paid_at.desc())
            .limit(1)
        )
        full = db.scalar(bought) or plan.credits
    if wallet.balance == 0:
        return "empty"
    if wallet.balance <= full * 0.05:
        return "very_low"
    return "low" if wallet.balance <= full * 0.2 else "ok"


def _mine(wallet: Wallet, user: User) -> ColumnElement[bool]:
    """Of the wallet of today, or paid by this person before they joined or left a business."""
    return or_(Payment.wallet_id == wallet.id, Payment.user_id == user.id)


def _open_orders(db: Session, wallet: Wallet, user: User) -> list[Payment]:
    """The newest orders with no result. A closed window looks the same as a payment that nobody reported."""
    if not razorpay.is_ready():
        return []
    return list(
        db.scalars(
            select(Payment)
            .where(
                _mine(wallet, user),
                Payment.status == "created",
                Payment.created_at > now() - OPEN_FOR,
            )
            .order_by(Payment.created_at.desc())
            .limit(OPEN_ORDERS)
        )
    )


def _out(
    db: Session, wallet: Wallet, user: User, currency: Currency, last_payment: str | None = None
) -> BillingOut:
    who = payer_of(wallet)
    items, rates = items_for(db, who), rates_now(db)
    plan = items[who.value]
    state = "none" if wallet.plan is None else "active" if wallet.plan_is_active else "ended"
    payments = db.execute(
        select(Payment, User.name, User.email)
        .join(User, User.id == Payment.user_id)
        .where(Payment.wallet_id == wallet.id, Payment.status == "paid")
        .order_by(Payment.paid_at.desc())
        .limit(HISTORY_LIMIT)
    )
    return BillingOut(
        ready=razorpay.is_ready(),
        plan=PlanOut(name=plan.name, state=state, ends_at=wallet.plan_ends_at),
        plan_days=PLAN_DAYS,
        max_months=max_months(plan),
        credits=CreditsOut(
            total=wallet.balance,
            plan=wallet.balance - wallet.extra_credits,
            extra=wallet.extra_credits,
            level=_level(db, wallet, plan),
        ),
        currency=_currency(currency.code),
        items=[ItemOut(**_item(item_id, item, currency)) for item_id, item in items.items()],
        rates=[
            RateOut(action=action, name=rate.name, credits=rates[who, action])
            for action, rate in RATES.items()
            if action in CHARGED and (who, action) in rates
        ],
        payments=[
            PaymentOut(
                id=payment.id,
                name=plan.name if payment.item == who.value else credits_text(payment.credits),
                amount=payment.amount,
                currency=_currency(payment.currency),
                paid_at=payment.paid_at,
                invoice=InvoiceOut(
                    number=f"TN-{payment.id[:13].upper()}",  # It never changes: it is a part of our own ID.
                    kind="plan" if payment.item == who.value else "pack",
                    credits=payment.credits,
                    months=payment.months,
                    paid_by=paid_by,
                    email=email,
                    reference=payment.razorpay_payment_id,
                ),
            )
            for payment, paid_by, email in payments
        ],
        last_payment=last_payment or ("unknown" if _open_orders(db, wallet, user) else "settled"),
    )


def _give(db: Session, wallet: Wallet, payment: Payment) -> None:
    """Add what the person paid for. An early renewal adds its days and credits to the plan."""
    if payment.item != payer_of(wallet).value:
        wallet.extra_credits += payment.credits
        entry = CreditEntry(action="buy_credits", extra_credits=payment.credits)
    else:
        active = wallet.plan_is_active
        wallet.plan_credits = payment.credits + (wallet.plan_credits if active else 0)
        wallet.plan_ends_at = (wallet.plan_ends_at if active else now()) + timedelta(
            days=PLAN_DAYS * payment.months
        )
        wallet.plan = payment.item
        entry = CreditEntry(action="buy_plan", plan_credits=payment.credits)
    entry.wallet_id, entry.user_id, entry.reference = wallet.id, payment.user_id, payment.id
    db.add(entry)


def _confirm(db: Session, payment: Payment, payment_id: str) -> bool:
    """Give what the person paid for, exactly one time. False: Razorpay does not have the money for it.

    The browser and the webhook come here for the same payment, often at the same moment. This
    function commits, and its one commit holds the payment, the wallet and the credit history.
    If anything fails before it, nothing changed, and the next report starts from the beginning.
    """
    db.commit()  # Do not keep the wallet locked while Razorpay answers.
    if payment.status == "paid":
        return True
    state = razorpay.read_payment(payment_id)
    if state.status in ("created", "authorized"):
        raise HTTPException(409, "Razorpay is not ready with this payment. Do not pay again. Check it again soon.")
    ours = (payment.razorpay_order_id, "captured", payment.amount, payment.currency)
    if (state.order_id, state.status, state.amount, state.currency) != ours:
        logger.error("Payment %s does not pay for order %s: %s", payment_id, payment.razorpay_order_id, state)
        return False

    # The first report locks the wallet. The second one waits here, then finds the payment paid.
    wallet = db.get_one(Wallet, payment.wallet_id, with_for_update=True, populate_existing=True)
    db.refresh(payment)
    if payment.status != "paid":
        payment.status = "paid"
        payment.razorpay_payment_id = payment_id
        payment.paid_at = now()
        _give(db, wallet, payment)
    db.commit()
    return True


def _page_currency(db: Session, user: User) -> Currency:
    """The choice of the person. Else a business pays in the currency of its phone number, and a person
    who works alone in US dollars."""
    code = user.currency or DOLLARS.code
    if user.currency is None and user.membership:
        business = user.membership.organization
        code = code_for(country_of_phone(business.phone) or business.country)
    db.commit()  # Do not keep a database connection while Razorpay answers.
    return currency_now(code) or DOLLARS


class CostOut(BaseModel):
    """What the page says before an action. The action itself checks the credits again."""

    cost: int  # 0: free, or already paid for this thing
    left: int
    can_buy: bool  # False: the owner or an admin of the business buys credits


@router.get("/credits/{action}")
def read_cost(action: Action, db: Db, user: PlanUser, reference: UUID | None = None) -> CostOut:
    wallet = wallet_of(db, user)
    cost = cost_of(db, wallet, action, str(reference) if reference else None) if action in CHARGED else 0
    out = CostOut(cost=cost or 0, left=wallet.balance, can_buy=role_of(user) in PAYERS)
    db.commit()  # The first call makes the wallet.
    return out


@router.get("/billing")
def read_billing(db: Db, user: PayingUser) -> BillingOut:
    currency = _page_currency(db, user)
    wallet = wallet_of(db, user)
    # Read everything before the lock ends, so a payment of this moment is on the page fully or not at all.
    out = _out(db, wallet, user, currency)
    db.commit()  # The first visit makes the wallet.
    return out


@router.post("/billing/orders", status_code=201)
@costly_limit
def create_order(request: Request, body: OrderIn, db: Db, user: PayingUser) -> OrderOut:
    wallet = wallet_of(db, user)
    db.commit()  # Do not keep the wallet locked while Razorpay answers.
    item = items_for(db, payer_of(wallet)).get(body.item)
    if item is None:
        raise HTTPException(400, "You cannot buy this.")
    most = max_months(item) if item.plan_of else 1
    if body.months > most:
        raise HTTPException(400, f"You can pay for {most} month{'' if most == 1 else 's'} at once.")
    db.commit()  # Do not keep a database connection while Razorpay answers.
    currency = currency_now(body.currency)
    # Each month has the rounded price that the page shows, so 3 months cost exactly 3 times as much.
    credits = item.credits * body.months
    if currency is None or (body.amount, body.credits) != (currency.price(item.price) * body.months, credits):
        raise HTTPException(409, "The price changed a moment ago. Look at the new price, then pay.")
    payment = Payment(
        id=new_id(),
        wallet_id=wallet.id,
        user_id=user.id,
        item=body.item,
        amount=body.amount,
        currency=currency.code,
        credits=credits,
        months=body.months,
    )
    payment.razorpay_order_id = razorpay.create_order(payment.id, payment.amount, payment.currency)
    db.add(payment)
    db.commit()
    return OrderOut(
        key_id=settings.razorpay_key_id,
        order_id=payment.razorpay_order_id,
        name=item.name if body.months == 1 else f"{item.name}, {body.months} months",
        amount=payment.amount,
        currency=payment.currency,
    )


@router.post("/billing/verify")
def verify_payment(body: ResultIn, db: Db, user: PayingUser) -> BillingOut:
    wallet = wallet_of(db, user)
    payment = db.scalar(select(Payment).where(Payment.razorpay_order_id == body.order_id, _mine(wallet, user)))
    if payment is None:
        raise HTTPException(404, "This payment does not exist.")
    if not razorpay.is_genuine(payment.razorpay_order_id, body.payment_id, body.signature):
        raise HTTPException(400, "This payment result is not genuine.")
    if not _confirm(db, payment, body.payment_id):
        # Only this status tells the page that no money came. After every other one it asks again.
        raise HTTPException(402, "Razorpay did not take this payment.")
    return _out(db, wallet, user, currency_now(payment.currency) or DOLLARS)


@router.post("/billing/check")
def check_payments(db: Db, user: PayingUser) -> BillingOut:
    """Did Razorpay take money for an order that nobody reported? Then give what the person paid for."""
    currency = _page_currency(db, user)
    orders = _open_orders(db, wallet_of(db, user), user)
    order_ids = [payment.razorpay_order_id for payment in orders]
    db.commit()  # Do not keep the wallet locked while Razorpay answers.
    waiting = False
    if orders:
        with ThreadPoolExecutor(OPEN_ORDERS) as pool:  # Together, so the page waits only for the slowest answer.
            tries = list(pool.map(razorpay.read_order, order_ids))
        started = (now() - STARTED_FOR).timestamp()
        for payment, states in zip(orders, tries):
            for state in states:
                if state.status == "captured":
                    _confirm(db, payment, state.id)
                elif state.status == "authorized" or (state.status == "created" and state.created_at > started):
                    waiting = True
    out = _out(db, wallet_of(db, user), user, currency, "waiting" if waiting else "settled")
    db.commit()
    return out


async def _raw_body(request: Request) -> bytes:
    return await request.body()


@router.post("/billing/webhook", status_code=204)
def razorpay_webhook(
    body: Annotated[bytes, Depends(_raw_body)],
    signature: Annotated[str, Header(alias="X-Razorpay-Signature", pattern="^[0-9a-f]{64}$")],
    db: Db,
) -> None:
    """Razorpay calls this, with no sign-in: its signature is the permission.

    An error answer makes Razorpay send the event again for a day, and then turn the webhook off.
    So answer with an error only if a later try can work.
    """
    reported = razorpay.read_event(body, signature)
    if reported is None:
        return
    # Not wallet_of: nobody is signed in here, and the money counts whatever happened to the person since.
    payment = db.scalar(select(Payment).where(Payment.razorpay_order_id == reported.order_id))
    if payment is None:
        # The booking amount of a buyer (F14) uses the same webhook.
        booking = db.scalar(select(BookingPayment).where(BookingPayment.razorpay_order_id == reported.order_id))
        if booking:
            booking_payments.confirm(db, booking, reported.id)
            return
        # Normal if another server, such as a laptop, uses the same Razorpay keys.
        logger.warning("Razorpay reports a payment for an order that is not here: %s", reported.order_id)
        return
    _confirm(db, payment, reported.id)


def _prices(db: Session) -> PricesOut:
    return PricesOut(
        items=[AdminItemOut(**_item(key, item), lowest=lowest(key)) for key, item in items_now(db).items()]
    )


def _one_admin_at_a_time(db: Session) -> None:
    """The next admin waits here until this change is saved, and then sees it. Reading never waits."""
    db.execute(select(func.pg_advisory_xact_lock(func.hashtext("admin prices"))))


CHANGED_BY_OTHER = "Another admin changed this a moment ago. Look at the new values, then change them again."


@router.get("/admin/prices", dependencies=[Depends(platform_admin)])
def read_prices(db: Db) -> PricesOut:
    return _prices(db)


@router.get("/admin/price-changes", dependencies=[Depends(platform_admin)])
def read_price_changes(response: Response, paging: Paging, db: Db) -> list[PriceChangeOut]:
    """Every new price, the newest first."""
    # Each row holds only its new values. The row before it holds the old ones, so we start at the first row.
    before, changes = dict(START), []
    rows = db.execute(
        select(PriceChange, User.name)
        .join(User, User.id == PriceChange.changed_by)
        .order_by(PriceChange.created_at)
    )
    for row, name in rows:
        if row.item not in START:
            continue
        old, new = before[row.item], changed(row.item, row)
        before[row.item] = new
        changes.append(
            PriceChangeOut(
                id=row.id,
                name=old.title,
                changed_by=name,
                at=row.created_at,
                old=ItemValues(credits=old.credits, price=old.price),
                new=ItemValues(credits=new.credits, price=new.price),
            )
        )
    return slice_page(response, paging, changes[::-1])


@router.put("/admin/prices/{item_id}")
def change_price(
    item_id: Annotated[str, Path(pattern="^[a-z0-9_]{1,20}$")],
    body: PriceIn,
    db: Db,
    admin: Annotated[User, Depends(platform_admin)],
) -> PricesOut:
    _one_admin_at_a_time(db)
    item = items_now(db).get(item_id)
    if item is None:
        raise HTTPException(404, "This plan or pack does not exist.")
    if body.price < lowest(item_id):
        raise HTTPException(400, f"The lowest price is ${lowest(item_id) // 100:,}.")
    if (body.credits, body.price) != (item.credits, item.price):
        if (body.old.credits, body.old.price) != (item.credits, item.price):
            raise HTTPException(409, CHANGED_BY_OTHER)
        db.add(PriceChange(item=item_id, credits=body.credits, price=body.price, changed_by=admin.id))
        db.commit()
    return _prices(db)


def _rates(db: Session) -> RatesOut:
    current = rates_now(db)
    return RatesOut(
        rates=[
            AdminRateOut(
                action=action,
                name=rate.name,
                credits={payer: current[payer, action] for payer in Payer if (payer, action) in current},
                in_use=action in CHARGED,
            )
            for action, rate in RATES.items()
        ]
    )


@router.get("/admin/rates", dependencies=[Depends(platform_admin)])
def read_rates(db: Db) -> RatesOut:
    return _rates(db)


@router.get("/admin/rate-changes", dependencies=[Depends(platform_admin)])
def read_rate_changes(response: Response, paging: Paging, db: Db) -> list[RateChangeOut]:
    """Every new number of credits of an action, the newest first."""
    before, changes = start_rates(), []
    rows = db.execute(
        select(RateChange, User.name).join(User, User.id == RateChange.changed_by).order_by(RateChange.created_at)
    )
    for row, name in rows:
        key = (row.payer, row.action)
        if key not in before:
            continue
        changes.append(
            RateChangeOut(
                id=row.id,
                name=RATES[row.action].name,
                payer=row.payer,
                changed_by=name,
                at=row.created_at,
                old=before[key],
                new=row.credits,
            )
        )
        before[key] = row.credits
    return slice_page(response, paging, changes[::-1])


@router.put("/admin/rates/{action}")
def change_rate(
    action: Annotated[str, Path(pattern="^[a-z0-9_]{1,40}$")],
    body: RateIn,
    db: Db,
    admin: Annotated[User, Depends(platform_admin)],
) -> RatesOut:
    if action not in RATES:
        raise HTTPException(404, "This action does not exist.")
    _one_admin_at_a_time(db)
    rates = rates_now(db)
    for payer_type in Payer:
        credits = getattr(body, payer_type.value)
        if credits is None:
            continue
        if (payer_type, action) not in rates:
            raise HTTPException(400, f"An {payer_type.value} account cannot do this action.")
        if credits != rates[payer_type, action]:
            if getattr(body.old, payer_type.value) != rates[payer_type, action]:
                raise HTTPException(409, CHANGED_BY_OTHER)
            db.add(RateChange(payer=payer_type.value, action=action, credits=credits, changed_by=admin.id))
    db.commit()  # Both payers together, or nothing.
    return _rates(db)
