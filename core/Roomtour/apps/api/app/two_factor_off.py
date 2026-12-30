"""Turn two-step sign-in off for every account, when the codes do not arrive and the admin cannot
sign in.

    npm run 2fa:off

After this, the password alone opens every account.
"""

from app import two_factor
from app.db import SessionLocal


def main() -> str:
    with SessionLocal() as db:
        if not two_factor.is_on(db):
            return "Two-step sign-in is off already. Nothing changed."
        two_factor.set_on(db, False)
        db.commit()
        return "Two-step sign-in is off for every account."


if __name__ == "__main__":
    print(main())
