"""The last answers of the outside services."""

from collections.abc import Callable
from datetime import timedelta
from typing import Any

import httpx
from fastapi import HTTPException
from sqlalchemy.dialects.postgresql import insert

from app.db import SessionLocal
from app.models import ServiceAnswer, now


def saved_answer(key: str, max_age: float, fetch: Callable[[], Any], what: str) -> dict[str, Any]:
    """Return a fresh answer. If the service fails, return the last saved one."""
    # Not get_db(): that keeps a database connection busy while a slow service answers.
    with SessionLocal() as db:
        row = db.get(ServiceAnswer, key)
    if row and now() - row.saved_at < timedelta(seconds=max_age):
        return {"data": row.answer, "savedAt": row.saved_at.timestamp(), "stale": False}
    try:
        data = fetch()
    except (httpx.HTTPError, KeyError, ValueError, TypeError) as error:
        if row:
            return {"data": row.answer, "savedAt": row.saved_at.timestamp(), "stale": True}
        raise HTTPException(503, f"The {what} service does not answer. Try again in a minute.") from error
    values = {"answer": data, "saved_at": now()}
    with SessionLocal() as db:
        # Two people can ask the same thing at the same time, so insert or update in one step.
        db.execute(
            insert(ServiceAnswer).values(key=key, **values).on_conflict_do_update(index_elements=["key"], set_=values)
        )
        db.commit()
    return {"data": data, "savedAt": values["saved_at"].timestamp(), "stale": False}
