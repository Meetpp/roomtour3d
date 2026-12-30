# Agent instructions — Top Table code repo

## Design

**Read `DESIGN.md` in this folder before you write any UI.** It is binding, not advice, and it
outranks your defaults: shadcn's own docs, Tailwind palette classes and generic dashboard
styling are all wrong here. An identical copy sits next to `CLAUDE.md` in the root repo.

Motion is part of the rules: use the duration and ease tokens, animate only `transform` and
`opacity`, and never override the reduced motion block in `globals.css`.

## Repo rules

- Every call to the API goes in `apps/web/src/api.ts`. A component never calls `fetch`.
- Each feature gets `apps/web/src/features/<ID>/`. Routes under `src/app/` stay thin.
- One API router per feature in `apps/api/app/routers/`, included in `app/main.py`.
- One `.env` at this root for both apps. Only `NEXT_PUBLIC_` names reach the browser.
- Before merging to `main`: `npm run check` passes and `npm run dev` starts both apps.

The team workflow, the knowledge base and the task tracking are in the root repo. Open Claude
Code in the root folder to get those rules together with this code.
