"""Finds an endpoint where somebody forgot the role check (FR-19.2, risk RK-6).

If this test fails for your new endpoint, do one of these:
- It works on a project: use ProjectFor(Action....) from app/access.py. This is the normal case.
- It works on a business: use OrganizationFor(Action....).
- It needs no role: add it to PUBLIC or EACH_ROLE below, with the reason.
"""

from collections.abc import Iterator

import pytest
from fastapi.routing import APIRoute

from app.access import OrganizationFor, ProjectFor
from app.auth import current_user
from app.main import app
from app.routers.auth import platform_admin, refused_business
from app.routers.billing import payer
from app.routers.invitations import inviter
from app.routers.overview import business_admin
from app.routers.plans import plan_user

# Everybody can call these, with no sign-in.
PUBLIC = {
    "GET /health": "state of the server",
    "POST /auth/signup": "before the sign-in",
    "POST /auth/login": "before the sign-in",
    "POST /auth/login/code": "before the sign-in; the cookie of the first step is the permission",
    "POST /auth/forgot-password": "before the sign-in",
    "POST /auth/reset-password": "the secret link is the permission",
    "POST /auth/confirm-email": "the secret link and the password are the permission",
    "POST /auth/logout": "ends only the own session",
    "POST /invitations/lookup": "the secret link is the permission",
    "POST /invitations/accept": "the secret link is the permission",
    "GET /shared/{key}": "checks the access of the project",
    "GET /shared/{key}/units": "checks the access of the project; the others must be open for everybody",
    "GET /shared/{key}/plans/{plan_id}": "checks the access of the project; the others must be open for everybody",
    "POST /billing/webhook": "the signature of Razorpay is the permission",
    "POST /leads/receiver": "tells a buyer with no account if the form has a receiver",
    "POST /leads": "a buyer with no account sends the interest form",
    "POST /leads/visitor": "a buyer with no account accepts cookies after the form; needs the ID of that request",
    "POST /events": "counts the visit of a buyer who agreed, with no account",
    "GET /policy": "everybody reads the privacy policy",
    "POST /policy/visits": "the answer of a visitor with no account",
    "GET /conditions/address": "public map data",
    "GET /conditions/area": "public map data",
    "GET /conditions/climate": "public weather data",
    "GET /conditions/rates": "public exchange rates",
    "GET /conditions/weather": "public weather data",
    "GET /homes/{home_id}/settings": "a buyer needs them to show the home",
    "POST /homes/{home_id}/copies": "a buyer with no account makes an own copy",
    "GET /homes/{home_id}/copies/{copy_id}": "the random id is the permission",
    "PUT /homes/{home_id}/copies/{copy_id}": "needs the secret edit key of the copy",
}
# Temporary: one shared builder key, from before the roles. Change them to ProjectFor
# when a home belongs to a project, then remove this list.
BUILDER_KEY = {
    "PUT /homes/{home_id}/settings",
    "POST /homes/{home_id}/choices",
}
# A signed-in person of each role can call these.
EACH_ROLE = {
    "GET /auth/me": "the own account",
    "PATCH /auth/me": "the own account",
    "POST /auth/change-password": "the own account",
    "POST /auth/email-code": "the own account",
    "POST /auth/email-code/confirm": "the own account, with the code from the email",
    "GET /settings": "the own account",
    "PUT /settings": "the own account",
    "POST /organizations/{organization_id}/leave": "the own membership",
    "POST /invitations/join": "the secret link is the permission, for the account with its email",
    "GET /projects": "the query returns only the projects of this person",
    "PUT /my-links/{key}": "checks the access of the project, and writes only the own list",
    "GET /my-links/units": "the query returns only the links of this person",
    "GET /my-copies/{home_id}": "the query returns only the copies of this person",
    "PUT /my-copies/{home_id}": "needs the secret edit key of the copy",
}
# visible_to in routers/leads.py refuses the roles that have no leads, and limits the query.
# test_the_leads_use_the_same_rule in test_permissions.py compares it with the table.
LEAD_RULE = {
    "GET /leads", "GET /leads/{lead_id}", "PATCH /leads/{lead_id}", "GET /activity",
    # The same rule, and Action.CREATE_BOOKING. test_bookings.py checks each role.
    "GET /leads/{lead_id}/units", "POST /leads/{lead_id}/booking", "GET /bookings", "GET /bookings/{booking_id}",
    "POST /bookings/{booking_id}/builder", "POST /bookings/{booking_id}/buyer", "DELETE /bookings/{booking_id}",
    "POST /bookings/{booking_id}/payment", "POST /bookings/{booking_id}/payment/verify",
}  # fmt: skip


def endpoints(routes=None) -> Iterator[APIRoute]:
    for route in app.routes if routes is None else routes:
        if isinstance(route, APIRoute):
            yield route
        elif hasattr(route, "original_router"):  # This FastAPI version keeps routers nested.
            yield from endpoints(route.original_router.routes)


def checks(dependant) -> Iterator[object]:
    for dependency in dependant.dependencies:
        yield dependency.call
        yield from checks(dependency)


ALL = {
    f"{method} {route.path}": list(checks(route.dependant))
    for route in endpoints()
    for method in route.methods
}


def test_the_search_finds_the_endpoints():
    assert {"GET /health", "GET /auth/me", "GET /projects", "GET /shared/{key}"} <= set(ALL)


@pytest.mark.parametrize("name", sorted(ALL))
def test_endpoint_has_a_check(name):
    if name in PUBLIC or name in BUILDER_KEY:
        return
    if name in EACH_ROLE or name in LEAD_RULE:
        assert current_user in ALL[name], f"{name} needs Depends(current_user)"
        return
    assert any(
        isinstance(check, (ProjectFor, OrganizationFor))
        or check in (platform_admin, inviter, refused_business, payer, plan_user, business_admin)
        for check in ALL[name]
    ), f"{name} has no role check. Read the top of this file."


def test_the_lists_have_no_old_endpoint():
    assert set(PUBLIC) | set(EACH_ROLE) | LEAD_RULE | BUILDER_KEY <= set(ALL)
