# Working in this repository

Playbook is a Kanban task board: React and TypeScript on Vite, Supabase for Postgres, anonymous Auth, and Row Level Security. No custom server. Read `README.md` first, then the document that matches the work.

| Need | Read |
| --- | --- |
| What to build next and when it counts as done | `docs/build-plan.md` |
| How the code is organized and why | `docs/architecture.md` |
| Colors, type, sizes, motion, accessibility | `docs/design-system.md` |
| Tables, triggers, policies | `docs/data-model.md`, `supabase/migrations/` |
| Why a choice was made | `docs/decisions.md` |
| Exact layout and CSS of a screen | `design/mockup-source/` |

## Rules that do not bend

1. **Secrets.** Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` exist, read from `.env.local`. Never use, request, print, or commit a secret or service-role key. Never commit `.env.local`.
2. **Security lives in the database.** Every table has RLS. Never add a table without RLS, policies, and a `user_id` index in the same migration, and extend `supabase/tests/isolation.sql` to cover it. Never filter by user in the client as a substitute.
3. **Schema changes are new migration files.** `0001_initial_schema.sql` and `0002_tighten_grants_and_history.sql` are applied. Add `0003_...sql` and onward. Regenerate `src/types/database.ts` after each.
4. **The mockup decides appearance. The build plan decides behavior.** Where they differ, `docs/decisions.md` section "Departures from the mockup" has the ruling. The first column is "To Do". There is no sign-in gate.
5. **Use tokens.** No raw hex values, pixel radii, or durations in components. They come from `src/styles/tokens.css`.
6. **Every mutation is optimistic with rollback.** Follow the one pattern in `docs/architecture.md`. A failed save restores the previous state and shows a toast with Retry.
7. **Every state is designed.** Loading, empty, error, and offline are part of each feature, not a follow-up.
8. **Accessibility is part of done.** Keyboard path, visible focus, an accessible name on every control, no meaning by color alone, reduced motion respected.
9. **No AI model calls and no paid services.** "Quick answers" in the command menu are computed from board data in the browser.
10. **Nothing private in the repo.** No planning notes from outside this repository, no third-party company names, no personal details. Files in sibling folders outside the repository are never copied in.

## How to work

- One milestone at a time, in order. Finish its definition of done before starting the next.
- Small commits with imperative messages that say what changed and why: `Add optimistic reorder with rollback`. No "wip", no "fix stuff".
- Before each commit: `npm run typecheck && npm run lint && npm test`.
- Check current library documentation before using an API. Several of these libraries changed recently (Tailwind 4, Base UI 1.x, Zod 4, Supabase publishable keys). Do not rely on memory.
- If something in the docs turns out to be wrong, fix the doc in the same commit as the code.
- Keep components small. A feature folder owns its components, data hooks, and types. Shared UI goes in `src/components/`. Pure logic (positions, dates, filters) goes in `src/lib/` with unit tests.
- No dead code, no commented-out code, no `any`, no `console.log` left behind, no unused dependencies.

## Finishing the README

`README.md` was written before the app, as the target. It contains `<!-- FINALIZE: ... -->` comments. At the end of each milestone, update the "Status" column in its feature table. In the last milestone, resolve every `FINALIZE` comment, delete the comments, and make sure every statement in the README is true of the deployed app. Anything cut is listed under "Known limits and next steps", not left in the table.

## Commands

Node 22 or newer (`.nvmrc`). Keep this list current.

```bash
npm run dev          # local dev server
npm run build        # type-check and production build
npm run preview      # serve the production build on port 4173
npm run typecheck
npm run lint         # ESLint, Prettier in check mode, then the design-token check
npm run format       # Prettier in write mode
npm test             # unit tests (Vitest)
npm run test:e2e     # end-to-end tests (Playwright; builds with fake settings, mocks Supabase, no network)
npm run db:types     # regenerate src/types/database.ts from the schema
```

`npm run db:types` needs the Supabase CLI on the path, logged in (`supabase login`), and `SUPABASE_PROJECT_ID` set to the project ref. Before the first `npm run test:e2e` on a machine, run `npx playwright install chromium`.
