"""Credits (F22). Other features use `spend` before they do work that costs credits:

    spend(db, user, Action.READ_PLAN, plan.id)
    db.commit()
    ...
    refund(db, Action.READ_PLAN, plan.id)  # only if the work fails, then commit again

`reference` names the thing that the user pays for. The same action and reference cost
credits one time. So use the plan ID for the reading and the 3D view, the lead ID for its
booking record, and a new ID for each clip.

Lock the thing first (the plan, the project) and call `spend` after it. Everybody then takes the
locks in the same order.

The Room Tour 3D admin sets the credits of each action, and can make an action free. So never
write a number of credits in a feature. A new number counts from the next `spend`.

`spend` checks the credits, not the role. The endpoint must check the role first.
A buyer who opens a shared link pays nothing: do not call `spend` there.
An agent can work for several businesses, and `spend` uses the first one. So before an agent can use
credits, `spend` must get the business of the project.
"""

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.auth import role_of
from app.models import OrgStatus, Role, User, new_id, now
from app.payment_models import CreditEntry, Wallet
from app.prices import CHARGED, CHECKS, WELCOME_CREDITS, Action, Payer, credits_text, rates_now

# The owner or an admin pays for the business, and a person who works alone pays for themselves.
PAYERS = (Role.OWNER, Role.ADMIN, Role.INDIVIDUAL)


def payer_of(wallet: Wallet) -> Payer:
    return Payer.ENTERPRISE if wallet.organization_id else Payer.INDIVIDUAL


def wallet_of(db: Session, user: User) -> Wallet:
    """The wallet that pays for this user, locked until the caller commits.

    The first call makes the wallet, with the welcome credits.
    """
    if user.is_platform_admin:
        raise HTTPException(403, "The Room Tour 3D admin has no credits.")
    if user.membership:
        if user.membership.organization.status != OrgStatus.APPROVED.value:
            raise HTTPException(403, "Room Tour 3D must approve your business first.")
        column, payer_id = Wallet.organization_id, user.membership.organization_id
    else:
        column, payer_id = Wallet.user_id, user.id

    # Two first requests can come together, so only one of them may add the wallet.
    created = db.scalar(
        insert(Wallet)
        .values({"id": new_id(), column.key: payer_id, "extra_credits": WELCOME_CREDITS})
        .on_conflict_do_nothing(index_elements=[column.key])
        .returning(Wallet.id)
    )
    if created:
        db.add(
            CreditEntry(wallet_id=created, action="welcome", reference="welcome", extra_credits=WELCOME_CREDITS)
        )
        db.flush()
    return db.scalars(
        select(Wallet).where(column == payer_id).with_for_update().execution_options(populate_existing=True)
    ).one()


def check_credits_left(db: Session, user: User) -> None:
    """Refuse a business with no plan and too few credits for any paid action. A person who works alone is not stopped."""
    if user.is_platform_admin or not user.membership:
        return
    if user.membership.organization.status != OrgStatus.APPROVED.value:
        return
    # No wallet: the welcome credits are still all there.
    wallet = db.scalars(select(Wallet).where(Wallet.organization_id == user.membership.organization_id)).first()
    if wallet is None or wallet.plan_is_active:
        return
    rates = rates_now(db)
    costs = [cost for action in CHARGED if (cost := rates.get((Payer.ENTERPRISE, action)))]
    if costs and wallet.extra_credits < min(costs):
        more = (
            "Buy the plan or credits on the page Plan and payment."
            if role_of(user) in PAYERS
            else "Ask the owner or an admin to buy the plan or credits."
        )
        raise HTTPException(402, f"Your business has no free credits left. {more}")


def _paid(db: Session, wallet: Wallet, actions: set[Action], reference: str) -> CreditEntry | None:
    return db.scalars(
        select(CreditEntry).where(
            CreditEntry.wallet_id == wallet.id,
            CreditEntry.action.in_([action.value for action in actions]),
            CreditEntry.reference == reference,
            CreditEntry.refunded_at.is_(None),
        )
    ).first()


def cost_of(db: Session, wallet: Wallet, action: Action, reference: str | None) -> int | None:
    """What this action costs now for this thing. 0: free, or already paid. None: this payer cannot do it."""
    cost = rates_now(db).get((payer_of(wallet), action))
    if cost and reference:
        covered_by = {action, Action.ALL_CHECKS} if action in CHECKS else {action}
        return 0 if _paid(db, wallet, covered_by, reference) else cost
    return cost


def keep_paid(db: Session, user: User, action: Action, reference: str) -> None:
    """This user already has the thing, for example from the time when it was free. So it stays free."""
    wallet = wallet_of(db, user)
    if not _paid(db, wallet, {action}, reference):
        db.add(CreditEntry(wallet_id=wallet.id, user_id=user.id, action=action.value, reference=reference))
        db.flush()


def spend(db: Session, user: User, action: Action, reference: str) -> CreditEntry | None:
    """Use credits. Returns None when there is nothing to pay. The caller commits."""
    wallet = wallet_of(db, user)
    cost = cost_of(db, wallet, action, reference)
    if cost is None:
        raise HTTPException(403, "Your account type cannot do this.")
    if cost == 0:
        return None
    # Read the clock one time: the plan can end between two reads.
    plan_credits = wallet.plan_credits if wallet.plan_is_active else 0
    balance = plan_credits + wallet.extra_credits
    if balance < cost:
        who, more = (
            ("You have", "Buy more on the page Plan and payment.")
            if role_of(user) in PAYERS
            else ("Your business has", "Ask the owner or an admin to buy more.")
        )
        raise HTTPException(402, f"This needs {credits_text(cost)}. {who} {balance}. {more}")

    # Plan credits go first, because they end with the plan.
    from_plan = min(plan_credits, cost)
    from_extra = cost - from_plan
    wallet.plan_credits -= from_plan
    wallet.extra_credits -= from_extra
    entry = CreditEntry(
        wallet_id=wallet.id,
        user_id=user.id,
        action=action.value,
        reference=reference,
        plan_credits=-from_plan,
        extra_credits=-from_extra,
    )
    db.add(entry)
    db.flush()
    return entry


def refund(db: Session, action: Action, reference: str) -> None:
    """Give the credits back when the work failed. A second call does nothing. The caller commits."""
    paid = select(CreditEntry).where(
        CreditEntry.action == action.value,
        CreditEntry.reference == reference,
        CreditEntry.refunded_at.is_(None),
    )
    for entry in db.scalars(paid).all():
        # The same order of locks as in spend: first the wallet, then the entry.
        wallet = db.get_one(Wallet, entry.wallet_id, with_for_update=True, populate_existing=True)
        db.refresh(entry)
        if entry.refunded_at:
            continue
        wallet.plan_credits -= entry.plan_credits
        wallet.extra_credits -= entry.extra_credits
        entry.refunded_at = now()
    db.flush()
