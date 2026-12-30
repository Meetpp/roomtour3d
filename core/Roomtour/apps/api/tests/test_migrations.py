"""The server runs every migration before it starts. One of these two mistakes stops it.

- Two files with the same ID: the file that is not in `develop` yet gets a new ID.
- Two last migrations after a merge: run `uv run alembic merge heads -m "join <your feature>"`.
"""

import re
from pathlib import Path

import pytest
from alembic.script import ScriptDirectory

FOLDER = Path(__file__).parents[1] / "alembic"


@pytest.fixture(autouse=True)
def empty_database():
    """These tests only read files, so they need no tables."""


def test_each_migration_has_its_own_id():
    files = {}
    for file in sorted((FOLDER / "versions").glob("*.py")):
        migration = re.search(r"^revision\b.*= [\"'](.+)[\"']", file.read_text(), re.MULTILINE).group(1)
        assert migration not in files, f"{file.name} and {files[migration]} have the same ID"
        files[migration] = file.name


def test_there_is_only_one_last_migration():
    last = ScriptDirectory(str(FOLDER)).get_heads()
    assert len(last) == 1, f"More than one last migration: {', '.join(sorted(last))}"
