<!-- BEGIN:toptable-design-rules -->

# Read DESIGN.md before you write any UI

The design rules for this app are in `DESIGN.md` at the root of this repo (an identical copy
sits next to `CLAUDE.md` in the root repo). They are binding, not advice.

They outrank your defaults. shadcn's own docs, Tailwind palette classes such as `bg-zinc-800`,
and generic "modern dashboard" styling are all wrong here.

The short version:

- Never write a raw colour, radius or shadow. Use the tokens in `src/app/globals.css`.
- All 63 shadcn components are already installed in `src/components/ui/`. Reuse them.
- This build uses Base UI, not Radix: `<Button render={<Link href="..." />} nativeButton={false}>`,
  never `asChild`. `nativeButton={false}` is required for any non-button render.
- Controls are pills, cards are `rounded-2xl`, one primary action per screen.
- Dark is the design. Build and judge in dark first.
- Animate with duration and ease tokens, `transform` and `opacity` only, never `transition-all`.
  Never override the reduced motion block.
- The shell is applied once in `src/app/layout.tsx`. A screen renders content only.
- Every call to the API lives in `src/api.ts`.
- The app is in English, Spanish and Arabic. Each new text goes into `src/i18n/en.ts` or
  `src/messages/en.json`, and in the same change into the `es` and `ar` files beside it. Use `ms-`,
  `me-`, `start-` and `end-`, not `ml-`, `mr-`, `left-` and `right-`. `npm test` lists what is missing.
- Open `/design` with `npm run dev` to see every token and pattern.

A passing typecheck does not mean a screen looks right. Open it in a browser and look.

<!-- END:toptable-design-rules -->

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
