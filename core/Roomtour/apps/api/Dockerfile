FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

WORKDIR /srv

# --locked installs exactly what uv.lock says, and fails if it is out of date.
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev

COPY app ./app
COPY alembic ./alembic
COPY alembic.ini ./

# Run as a normal user. uvicorn starts from the venv, because "uv run" writes to it.
RUN useradd --system --no-create-home app
USER app
ENV PATH="/srv/.venv/bin:$PATH" APP_ENV=production

EXPOSE 8000
# Creates or updates the tables first, so a new version never runs on old tables.
# If that fails, the API does not start, and the log says why.
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port 8000"]
