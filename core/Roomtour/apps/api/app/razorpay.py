"""What Room Tour 3D needs from Razorpay (F22): an exchange rate, an order, who reports a payment, and its state.

Test mode only, so no real money moves. https://razorpay.com/docs/api/orders/create/
"""

import hashlib
import hmac
import logging
from typing import Annotated

import httpx
from fastapi import HTTPException
from pydantic import AliasPath, BaseModel, Field, ValidationError

from app.config import settings

logger = logging.getLogger("uvicorn.error")

ORDERS_URL = "https://api.razorpay.com/v1/orders"
PAYMENTS_URL = "https://api.razorpay.com/v1/payments"
RATES_URL = "https://api.razorpay.com/v1/forex_charges"
# Together not longer than the 10 seconds that the web app waits.
TIMEOUT = 8
RATE_TIMEOUT = 2

OrderId = Annotated[str, Field(pattern=r"^order_[A-Za-z0-9]{1,30}$")]
PaymentId = Annotated[str, Field(pattern=r"^pay_[A-Za-z0-9]{1,30}$")]

# The webhook events that say: Razorpay has the money. One of them is enough.
PAID_EVENTS = ("order.paid", "payment.captured")


class Order(BaseModel):
    id: OrderId
    amount: int
    currency: str


# Razorpay sends many more fields and adds new ones, so these classes ignore what they do not know.
class _Conversion(BaseModel):
    amount: int
    base_currency: str
    conversion_currency: str
    converted_amount: Annotated[int, Field(gt=0)]


class ReportedPayment(BaseModel):
    id: PaymentId
    order_id: OrderId | None = None  # None: somebody paid without an order, so it is not from Room Tour 3D.


class PaymentState(ReportedPayment):
    status: str
    amount: int
    currency: str
    created_at: int = 0  # in seconds since 1970


class _Payments(BaseModel):
    items: list[PaymentState]


class _Event(BaseModel):
    event: str


class _PaidEvent(BaseModel):
    payment: ReportedPayment = Field(validation_alias=AliasPath("payload", "payment", "entity"))


def _secret() -> str:
    return settings.razorpay_key_secret.get_secret_value() if settings.razorpay_key_secret else ""


def is_ready() -> bool:
    """False without keys, and also with a live key: this version must never take real money."""
    return settings.razorpay_key_id.startswith("rzp_test_") and bool(_secret())


def convert(cents: int, currency: str) -> int:
    """US cents in the smallest unit of another currency, at the exchange rate of Razorpay."""
    asked = {"amount": cents, "base_currency": "USD", "conversion_currency": currency}
    response = httpx.get(
        RATES_URL, params=asked, auth=(settings.razorpay_key_id, _secret()), timeout=RATE_TIMEOUT
    )
    response.raise_for_status()
    answer = _Conversion.model_validate_json(response.content)
    if answer.model_dump(exclude={"converted_amount"}) != asked:
        raise ValueError("Razorpay converted something else")
    return answer.converted_amount


def create_order(receipt: str, amount: int, currency: str) -> str:
    """Returns the ID of the order. `amount` is in the smallest unit."""
    if not is_ready():
        raise HTTPException(503, "Payments are not set up yet.")
    try:
        response = httpx.post(
            ORDERS_URL,
            json={"amount": amount, "currency": currency, "receipt": receipt},
            auth=(settings.razorpay_key_id, _secret()),
            timeout=TIMEOUT,
        )
        response.raise_for_status()
        order = Order.model_validate_json(response.content)
    except httpx.HTTPStatusError as error:
        # The body explains the problem and holds no secret. 401 means that the keys are wrong.
        logger.error("Razorpay refused an order: %s %.300s", error.response.status_code, error.response.text)
        raise HTTPException(502, "Razorpay did not accept this payment. You paid nothing.") from None
    except (httpx.HTTPError, ValidationError) as error:
        logger.error("Razorpay did not answer an order: %s", type(error).__name__)
        raise HTTPException(502, "Razorpay does not answer. You paid nothing. Try again.") from None
    if (order.amount, order.currency) != (amount, currency):
        logger.error("Razorpay answered with a different amount for %s", receipt)
        raise HTTPException(502, "Razorpay did not accept this payment. You paid nothing.")
    return order.id


def read_payment(payment_id: str) -> PaymentState:
    """What Razorpay says about this payment now.

    A signature proves who reports a payment, not that Razorpay keeps the money: a payment can
    wait for its capture, or go back to the person.
    """
    try:
        response = httpx.get(
            f"{PAYMENTS_URL}/{payment_id}", auth=(settings.razorpay_key_id, _secret()), timeout=TIMEOUT
        )
        response.raise_for_status()
        return PaymentState.model_validate_json(response.content)
    except (httpx.HTTPError, ValidationError) as error:
        logger.error("Razorpay did not give the state of %s: %s", payment_id, type(error).__name__)
        # The person probably paid, so never say here that they paid nothing.
        raise HTTPException(502, "Razorpay does not answer. Do not pay again. Check it again in a minute.") from None


def read_order(order_id: str) -> list[PaymentState]:
    """Every try to pay this order. Empty: nobody tried, or Razorpay does not know the order any more."""
    try:
        response = httpx.get(
            f"{ORDERS_URL}/{order_id}/payments", auth=(settings.razorpay_key_id, _secret()), timeout=TIMEOUT
        )
        if response.status_code in (400, 404):  # For example an order from before a change of the keys.
            return []
        response.raise_for_status()
        return _Payments.model_validate_json(response.content).items
    except (httpx.HTTPError, ValidationError) as error:
        logger.error("Razorpay did not give the payments of %s: %s", order_id, type(error).__name__)
        raise HTTPException(502, "Razorpay does not answer. Do not pay again. Check it again in a minute.") from None


def read_event(body: bytes, signature: str) -> ReportedPayment | None:
    """The payment that a webhook reports. None: the event is genuine, but not about a payment for Room Tour 3D.

    Razorpay signs the exact bytes, so check them before you read them. An event can arrive hours
    late, so use only its IDs, and get the state from read_payment.
    """
    secret = settings.razorpay_webhook_secret.get_secret_value() if settings.razorpay_webhook_secret else ""
    if not is_ready() or not secret:
        raise HTTPException(503, "Payments are not set up yet.")
    expected = hmac.new(secret.encode(), body, hashlib.sha256)
    if not hmac.compare_digest(expected.hexdigest(), signature):
        logger.warning("An event has a wrong signature. Is RAZORPAY_WEBHOOK_SECRET the secret of the webhook at Razorpay?")
        raise HTTPException(400, "This event is not genuine.")
    try:
        if _Event.model_validate_json(body).event not in PAID_EVENTS:
            return None
        payment = _PaidEvent.model_validate_json(body).payment
    except ValidationError as error:
        # Somebody paid and we cannot read it. The error answer makes Razorpay send it again for a day.
        logger.error("Cannot read an event of Razorpay: %s", [part["loc"] for part in error.errors()])
        raise HTTPException(400, "This event is not readable.") from None
    return payment if payment.order_id else None


def is_genuine(order_id: str, payment_id: str, signature: str) -> bool:
    """Did Razorpay sign this result? Use the order ID of our own table, not the one of the browser."""
    if not is_ready():
        return False
    expected = hmac.new(_secret().encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256)
    return hmac.compare_digest(expected.hexdigest(), signature)
