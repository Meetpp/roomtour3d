# Context and decisions

## Context
- The code repo was empty: branch `master`, no commit. `CLAUDE.md` says to switch to `main` before the first commit, so we did.
- `kb/01-scope.md` and `kb/03-frd.md` are empty, so the scaffold has no feature code. Only a health check.
- The machine of Meet has Node 22.23.3, npm 10.9.9, Python 3.10.12, uv and Docker Compose 2.35.1.

## Decisions
| # | Date | Decision | Why | Who |
|---|---|---|---|---|
| 1 | 2026-12-25 | Web app is React + Vite + TypeScript | Fastest to start, the team knows React | Meet |
| 2 | 2026-12-25 | API is FastAPI (Python) | The AI work is expected to be Python | Meet |
| 3 | 2026-12-25 | npm workspaces, with only `apps/web` as a workspace | npm cannot manage Python. Root scripts start the API instead | Meet |
| 4 | 2026-12-25 | uv with `pyproject.toml` and `uv.lock` for the API | Fast install and a lock file. Each person must install uv once | Meet |
| 5 | 2026-12-25 | No database and no shared types package | Nothing needs them yet. Add one when a feature asks for it | Meet |
| 6 | 2026-12-25 | Every call to the API goes through `apps/web/src/api.ts` | One place to change when the contract changes | Meet |
| 7 | 2026-12-25 | Vite reads the environment from the repo root (`envDir: '../../'`) | One `.env` for both apps | Meet |

## Tried and dropped
- `tsc -b` in the web build: it needs a composite project. Changed to `tsc --noEmit && vite build`.

## Checked on 2026-12-25
- `npm run check` passes: web type check clean, API imports.
- `npm run build` produces `apps/web/dist`.
- `npm run dev` starts both. `GET /health` returns `{"status":"ok","service":"toptable-api"}` with the CORS header for http://localhost:5173, and the web page shows "API is up: toptable-api".
- Not checked: Docker Compose, and the apps on macOS or Windows.

## Change log
- 2026-12-25, Meet: checked that `main` on CodeCommit is at `8525782`.
- 2026-12-25, Meet: wrote the stack, the commands and the code rules into `kb/05-tech-stack.md` and `CLAUDE.md`.
- 2026-12-25, Meet: created the monorepo, commit `8525782` in the code repo.
