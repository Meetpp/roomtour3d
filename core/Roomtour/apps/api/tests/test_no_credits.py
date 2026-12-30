"""A business with no free credits left can look, and can pay, but cannot change anything."""

from sqlalchemy import update

from app.db import SessionLocal
from app.payment_models import Wallet
from tests.helpers import business_owner


def test_a_business_with_no_credits_cannot_change_anything():
    owner = business_owner()
    assert owner.get("/billing").status_code == 200  # Makes the wallet, with the welcome credits.
    assert owner.post("/projects", json={"name": "Green Park"}).status_code == 201
    with SessionLocal() as db:
        db.execute(update(Wallet).values(extra_credits=0))
        db.commit()

    refused = owner.post("/projects", json={"name": "Lake View"})
    assert refused.status_code == 402
    assert "no free credits left" in refused.json()["message"]
    assert owner.get("/projects").status_code == 200
    assert owner.post("/billing/check").status_code != 402
    assert owner.post("/auth/logout").status_code == 204
