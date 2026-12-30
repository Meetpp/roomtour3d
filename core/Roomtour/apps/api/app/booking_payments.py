"""The test payment of a booking amount (F14), with the Razorpay code of F22.

The payment is a row of its own. The booking record is locked, so nothing here changes it.
"""

import logging

from sqlalchemy import select
from sqlalchemy.orm import Session
from fastapi import HTTPException

from app import razorpay
from app.models import BookingRecord, now
from app.payment_models import BookingPayment

logger = logging.getLogger("uvicorn.error")


def paid_for(db: Session, booking_id: str) -> BookingPayment | None:
    return db.scalar(
        select(BookingPayment).where(BookingPayment.booking_id == booking_id, BookingPayment.status == "paid")
    )


def confirm(db: Session, payment: BookingPayment, payment_id: str) -> bool:
    """Mark the payment as paid, one time. False: Razorpay does not have the money for it.

    The browser and the webhook come here for the same payment, often at the same moment.
    """
    db.commit()  # Do not keep a database connection while Razorpay answers.
    if payment.status != "created":
        return True
    state = razorpay.read_payment(payment_id)
    if state.status in ("created", "authorized"):
        raise HTTPException(409, "Razorpay is not ready with this payment. Do not pay again. Check it again soon.")
    ours = (payment.razorpay_order_id, "captured", payment.amount, payment.currency)
    if (state.order_id, state.status, state.amount, state.currency) != ours:
        logger.error("Payment %s does not pay for booking order %s", payment_id, payment.razorpay_order_id)
        return False

    # Every report about this record waits here for the one before it.
    db.get_one(BookingRecord, payment.booking_id, with_for_update=True)
    db.refresh(payment)
    if payment.status == "created":
        extra = paid_for(db, payment.booking_id) is not None
        if extra:
            logger.error("Booking %s was paid two times. Give payment %s back.", payment.booking_id, payment_id)
        payment.status = "extra" if extra else "paid"
        payment.razorpay_payment_id, payment.paid_at = payment_id, now()
    db.commit()
    return True
