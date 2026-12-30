"""Pages for every list endpoint.

A list endpoint takes `?page=1&size=20`. The body stays the plain list, so a client that
sends no `page` gets the list as before (with the old limit of that endpoint). The numbers
go in headers:

    X-Total-Count   all rows that match, over all pages
    X-Page          the page of this answer, from 1
    X-Page-Size     the rows on a full page
    X-Status-Counts JSON {"status": count}, for a list with a status filter (optional)

Use it like this:

    @router.get("/things")
    def things(response: Response, paging: Paging, db: Db) -> list[ThingOut]:
        rows = paginate(db, response, paging, select(Thing).order_by(Thing.created_at.desc()))
"""

import json
from dataclasses import dataclass
from typing import Annotated, Any, TypeVar

from fastapi import Depends, Query, Response
from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

DEFAULT_SIZE = 20
MAX_SIZE = 100
MAX_PAGE = 10_000
EXPOSED = ["X-Total-Count", "X-Page", "X-Page-Size", "X-Status-Counts"]

Row = TypeVar("Row")


@dataclass
class PageQuery:
    # None: the client asked for no page, so it gets the old full list.
    page: int | None
    size: int


def page_query(
    page: Annotated[int | None, Query(ge=1, le=MAX_PAGE)] = None,
    size: Annotated[int, Query(ge=1, le=MAX_SIZE)] = DEFAULT_SIZE,
) -> PageQuery:
    return PageQuery(page, size)


Paging = Annotated[PageQuery, Depends(page_query)]


def count_of(db: Session, query: Select[Any]) -> int:
    return db.scalar(select(func.count()).select_from(query.order_by(None).subquery())) or 0


def set_headers(response: Response, paging: PageQuery, total: int) -> None:
    response.headers["X-Total-Count"] = str(total)
    response.headers["X-Page"] = str(paging.page or 1)
    response.headers["X-Page-Size"] = str(paging.size)


def set_counts(response: Response, counts: dict[str, int]) -> None:
    response.headers["X-Status-Counts"] = json.dumps(counts, separators=(",", ":"))


def paginate(db: Session, response: Response, paging: PageQuery, query: Select[Any], old_limit: int | None = None):
    """The rows of one page, as scalars. Without a page: the old list, cut at `old_limit`."""
    if paging.page is None:
        rows = db.scalars(query.limit(old_limit) if old_limit else query).all()
        set_headers(response, PageQuery(None, len(rows) or 1), len(rows))
        return rows
    set_headers(response, paging, count_of(db, query))
    return db.scalars(query.limit(paging.size).offset((paging.page - 1) * paging.size)).all()


def slice_page(response: Response, paging: PageQuery, rows: list[Row]) -> list[Row]:
    """For a list that is already in memory."""
    if paging.page is None:
        set_headers(response, PageQuery(None, len(rows) or 1), len(rows))
        return rows
    set_headers(response, paging, len(rows))
    start = (paging.page - 1) * paging.size
    return rows[start : start + paging.size]
