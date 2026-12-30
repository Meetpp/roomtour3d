"""Alembic reads the database address from app.config, the same as the API."""

from alembic import context

from app.db import Base, engine
from app import ai_models, models, payment_models, policy_models, project_models  # noqa: F401  (registers the tables)

with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
