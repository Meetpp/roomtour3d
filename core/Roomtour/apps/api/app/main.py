"""FastAPI application for Team Top Table.

Add one router per feature in app/routers/ and include it below.
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.config import settings
from app.db_status import log_database_status
from app.policy import seed_policy
from app.routers import (
    bookings,
    access,
    activity,
    auth,
    billing,
    compare,
    conditions,
    designs,
    health,
    homes,
    invitations,
    leads,
    overview,
    passwords,
    plan_reading,
    plans,
    policy,
    projects,
    settings as user_settings,
    share,
    two_factor,
    units,
)
from app.security import setup_security
from app.seed import seed_admin


@asynccontextmanager
async def lifespan(_: FastAPI):
    log_database_status()
    seed_admin()
    seed_policy()
    yield


app = FastAPI(
    title="Team Top Table API",
    version="0.1.0",
    lifespan=lifespan,
    # The docs show every endpoint, so they are off in production.
    openapi_url=None if settings.is_production else "/openapi.json",
)

setup_security(app)

app.include_router(health.router)
app.include_router(auth.router)
app.include_router(passwords.router)
app.include_router(two_factor.router)
app.include_router(invitations.router)
app.include_router(conditions.router)
app.include_router(homes.router)
app.include_router(plans.router)
app.include_router(plan_reading.router)
app.include_router(projects.router)
app.include_router(units.router)
app.include_router(designs.router)
app.include_router(leads.router)
app.include_router(bookings.router)
app.include_router(activity.router)
app.include_router(overview.router)
app.include_router(billing.router)
app.include_router(access.router)
app.include_router(share.router)
app.include_router(compare.router)
app.include_router(user_settings.router)
app.include_router(policy.router)
