"""Says at startup whether the database answers and is on the newest migration.

It only logs. A database that is down does not stop the API, so /health still answers.
The password is never logged.
"""

import logging
from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.engine import make_url

from app.config import settings
from app.db import engine

log = logging.getLogger("uvicorn.error")

ALEMBIC_INI = Path(__file__).resolve().parent.parent / "alembic.ini"


def _newest_migration() -> str | None:
    try:
        config = Config(str(ALEMBIC_INI))
        config.set_main_option("script_location", str(ALEMBIC_INI.parent / "alembic"))
        return ScriptDirectory.from_config(config).get_current_head()
    except Exception:  # noqa: BLE001 - only for the message
        return None


def log_database_status() -> None:
    url = make_url(settings.database_url.get_secret_value())
    where = f"{url.host}:{url.port or 5432}/{url.database}"
    try:
        with engine.connect() as connection:
            current = connection.execute(text("select version_num from alembic_version")).scalar()
    except Exception as error:  # noqa: BLE001 - the startup must go on
        # The class name says enough (for example OperationalError) and holds no secret.
        log.error("Database: NOT reachable at %s (%s). Check DATABASE_URL in .env.", where, type(error).__name__)
        return

    newest = _newest_migration()
    if newest and current != newest:
        log.warning(
            "Database: connected to %s, but on migration %s and the code needs %s. Run: npm run db:migrate",
            where, current, newest,
        )
    else:
        log.info("Database: connected to %s, migration %s (newest).", where, current)
