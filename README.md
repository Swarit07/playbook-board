# Playbook

A Kanban task board for a small team. Open the link and you are working on your own private board in about a second, with no sign-up. Create tasks, drag them through four stages, and open any task for its details, subtasks, comments, and history.

Built with React, TypeScript, and Supabase. Every row is protected by Postgres Row Level Security, so each guest can only ever see their own data.

<!-- FINALIZE: replace both placeholders once deployed. -->
**Live demo:** `<live URL>`
**Status:** `<one line: what is deployed and when it was last updated>`

<!-- FINALIZE: remove this notice when Milestone 7 in docs/build-plan.md is complete. -->
> **Repository status.** This repository currently contains the design source, the database schema with its passing isolation test, and the technical documentation. The application code is added milestone by milestone following [`docs/build-plan.md`](docs/build-plan.md). The "Status" column in the feature table below is the source of truth for what exists.

<!-- FINALIZE: add 3 to 5 real screenshots from the deployed app to docs/screenshots/ and reference them here.
     Suggested: board.png, task-drawer.png, dragging.png, insights.png, phone.png -->
| Board | Task drawer |
| --- | --- |
| `docs/screenshots/board.png` | `docs/screenshots/task-drawer.png` |

## Contents

- [What it does](#what-it-does)
- [Features](#features)
- [How it is built](#how-it-is-built)
- [Project structure](#project-structure)
- [Data model](#data-model)
- [Security](#security)
- [Run it locally](#run-it-locally)
- [Testing](#testing)
- [Design](#design)
- [Decisions and trade-offs](#decisions-and-trade-offs)
- [Known limits and next steps](#known-limits-and-next-steps)
- [How AI tools were used](#how-ai-tools-were-used)

## What it does

1. **You land on a board, not a form.** On first load the app signs you in as an anonymous guest through Supabase Auth and opens your board. The session is kept in the browser, so a refresh or a return visit shows the same board.
2. **Work moves left to right.** Four fixed columns: To Do, In Progress, In Review, Done. Drag a card to another column to change its status, or within a column to reorder it. The move shows instantly and is saved in the background. If the save fails, the card returns to where it was and a message offers a retry.
3. **Every task opens into a drawer.** Title, status, priority, due date, assignees, labels, description, subtasks, comments, and a timeline of every change.
4. **The board explains itself.** Summary panes show open work and what is due, a label map and quick filters narrow the board, and a command menu (Cmd or Ctrl K) finds any task or action.

## Features

<!-- FINALIZE: set each Status to Built only after it works on the deployed app. Delete rows that were cut,
     and say so under "Known limits and next steps". Keep the "Where" column pointing at real paths. -->

| Area | Feature | Status | Where |
| --- | --- | --- | --- |
| Session | Automatic anonymous guest session on first load, persisted across visits | Planned | `src/features/auth/` |
| Board | Four columns with counts, in fixed order | Planned | `src/features/board/` |
| Board | Drag and drop between and within columns, with pointer, touch, and keyboard | Planned | `src/features/board/` |
| Board | Optimistic updates with rollback and retry on failure | Planned | `src/features/board/`, `src/lib/` |
| Board | Move buttons on each card as a non-drag alternative | Planned | `src/features/board/` |
| Tasks | Create with a title, then edit description, priority, and due date | Planned | `src/features/tasks/` |
| Tasks | Delete with Undo in the toast | Planned | `src/features/tasks/` |
| Tasks | Per-guest task numbers (PB-1, PB-2, ...) | Schema done | `supabase/migrations/` |
| States | Loading skeleton, empty board, empty column, no results, load error, save error, offline | Planned | `src/features/board/`, `src/components/` |
| Team | Add team members with a name and color, shown in the sidebar | Planned | `src/features/team/` |
| Team | Assign one or more members to a task, with avatars on the card | Planned | `src/features/team/` |
| Labels | Create custom labels, assign several to a task, filter the board by label | Planned | `src/features/labels/` |
| Due dates | Overdue, due today, and due soon are each marked on the card with an icon and color | Planned | `src/features/tasks/` |
| Search | Filter by title, quick filters for priority and due date, filter by assignee and label | Planned | `src/features/filters/` |
| Summary | Total, done, overdue, and percent complete, plus a due-date timeline and label map | Planned | `src/features/summary/` |
| Comments | Write comments on a task, shown in order with timestamps | Planned | `src/features/comments/` |
| Activity | Timeline of status changes, edits, assignments, labels, and subtasks | Schema done | `src/features/activity/`, `supabase/migrations/` |
| Subtasks | Checklist inside a task with progress shown on the card | Schema done | `src/features/subtasks/` |
| Command menu | Search tasks, run actions, and get quick answers about the board | Planned | `src/features/command/` |
| Insights | A second page of charts with widgets that can be rearranged | Planned | `src/features/insights/` |
| Layout | Responsive from phone to desktop, sidebar becomes a drawer on small screens | Planned | `src/app/` |
| Accessibility | Full keyboard operation, visible focus, screen reader announcements, reduced motion | Planned | throughout |

## How it is built

```
Browser (React single-page app, hosted on Vercel)
   │
   │  supabase-js, using only the project URL and the publishable key
   ▼
Supabase
   ├── Auth        anonymous sign-in, session stored in the browser
   ├── Postgres    8 tables, Row Level Security on every one
   │               triggers write the activity log and task numbers
   └── (no custom server, no secret keys)
```

| Layer | Choice | Why |
| --- | --- | --- |
| Language | TypeScript (strict) | Types generated from the database schema catch a renamed column at build time |
| UI | React 19 | |
| Build | Vite | The app is entirely client-side, so there is nothing for a server to render |
| Styling | Tailwind CSS 4, with design tokens as CSS variables | One source for every color, radius, and duration |
| Routing | React Router (data mode) | Code-split pages, each with its own error boundary |
| Primitives | Base UI | Accessible dialogs, menus, and popovers with no visual defaults to fight |
| Drag and drop | dnd kit | Sortable lists across containers, with keyboard and touch support built in |
| Server state | TanStack Query | Caching, loading and error states, and optimistic updates with rollback |
| Backend | Supabase (Postgres, Auth, RLS) | Access rules live in the database, in one place |
| Tests | Vitest, Playwright, and a SQL isolation test | |
| Hosting | Vercel | Static deploy from `main`, preview per pull request |

<!-- FINALIZE: confirm each row matches package.json, and add exact major versions. -->

The longer explanation, including the options that were rejected, is in [`docs/architecture.md`](docs/architecture.md).

**The pattern that makes it feel instant.** Every change follows the same four steps: update the cached data immediately, send the change to Supabase, restore the previous cache and show a retry if it fails, and do nothing visible if it succeeds.

**Card order.** Each task has a numeric `position`. A dropped card takes the midpoint of its new neighbors, so a move writes one row no matter how long the column is.

## Project structure

<!-- FINALIZE: regenerate this tree from the real repository. -->

```
.
├── src/
│   ├── app/              App shell, router, providers, error boundary
│   ├── features/         One folder per feature: its components, data hooks, and types
│   │   ├── auth/         Guest session bootstrap
│   │   ├── board/        Columns, cards, drag and drop, ordering
│   │   ├── tasks/        Create, edit, delete, task drawer
│   │   ├── team/         Members and assignees
│   │   ├── labels/
│   │   ├── subtasks/
│   │   ├── comments/
│   │   ├── activity/
│   │   ├── filters/      Search and filter state, kept in the URL
│   │   ├── summary/      KPI panes, due timeline, label map
│   │   ├── command/      Command menu
│   │   └── insights/     Insights page
│   ├── components/       Shared UI: button, input, popover, tag, avatar, toast, glyph field
│   ├── lib/              Supabase client, query client, dates, positions
│   ├── styles/           Design tokens and global CSS
│   └── types/            Types generated from the database
├── supabase/
│   ├── migrations/       The schema as SQL
│   └── tests/            The isolation test
├── tests/                Unit and end-to-end tests
├── docs/                 Architecture, data model, design system, decisions, build plan
├── design/               Original design mockup source
├── .env.example
└── README.md
```

## Data model

Eight tables. Every one has a `user_id` that defaults to the signed-in guest, and Row Level Security enabled.

```
auth.users  (one row per guest, managed by Supabase)
   │
   ├── tasks ──────────┬── task_assignees ──── team_members
   │                   ├── task_labels ─────── labels
   │                   ├── subtasks
   │                   ├── comments
   │                   └── task_activity   (written by triggers, read-only to the client)
   ├── team_members
   └── labels
```

| Table | Holds | Notable columns |
| --- | --- | --- |
| `tasks` | The cards | `title`, `status` (`todo`, `in_progress`, `in_review`, `done`), `priority` (`low`, `normal`, `high`, `urgent`), `due_date`, `position`, `number` |
| `team_members` | People work can be assigned to | `name`, `color` |
| `task_assignees` | Which members are on which task | `task_id`, `member_id` |
| `labels` | Custom labels | `name` (unique per guest, case-insensitive), `color` |
| `task_labels` | Which labels are on which task | `task_id`, `label_id` |
| `subtasks` | Checklist items in a task | `title`, `is_done`, `position` |
| `comments` | Comments on a task | `body`, `created_at` |
| `task_activity` | History of changes | `kind`, `detail` (JSON), `created_at` |

The full schema is one file: [`supabase/migrations/0001_initial_schema.sql`](supabase/migrations/0001_initial_schema.sql). The reasoning behind it is in [`docs/data-model.md`](docs/data-model.md).

## Security

- **Row Level Security on every table.** Four policies per table (select, insert, update, delete), each checking `(select auth.uid()) = user_id` and limited to the `authenticated` role, which is the role Supabase gives anonymous guests. A request with no session gets no table access at all.
- **Defense in depth.** Child tables reference `(task_id, user_id)` together, so the database refuses a row that links one guest's label, member, or comment to another guest's task even if a policy were wrong.
- **A history that cannot be forged.** The activity log is written by database triggers. The client has read access only.
- **No secrets in the project.** The frontend uses the project URL and the publishable key, both public by design. No secret or service-role key is used or stored anywhere. `.env.local` is git-ignored and `.env.example` holds placeholders.
- **Proven, not assumed.** [`supabase/tests/isolation.sql`](supabase/tests/isolation.sql) signs in as two guests and checks twelve things, including that the second guest cannot read, update, delete, or attach anything to the first guest's rows. It passes against Postgres 16.

<!-- FINALIZE: add one line confirming the isolation test was also run against the live Supabase project, with the date. -->

## Run it locally

<!-- FINALIZE: verify every command below on a clean clone and correct any that differ. -->

You need Node 22 or newer and a free Supabase project.

1. **Create the Supabase project.** In the dashboard, open Authentication, then Sign In / Providers, and turn on "Allow anonymous sign-ins".
2. **Apply the schema.** Open the SQL editor, paste [`supabase/migrations/0001_initial_schema.sql`](supabase/migrations/0001_initial_schema.sql), and run it.
3. **Configure the app.**
   ```bash
   cp .env.example .env.local
   ```
   Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from Project Settings, API Keys.
4. **Install and run.**
   ```bash
   npm install
   npm run dev
   ```
   Open the printed local address. A guest session is created automatically.

## Testing

<!-- FINALIZE: list the real scripts from package.json and the real counts. -->

| What | Command | Covers |
| --- | --- | --- |
| Types and lint | `npm run typecheck`, `npm run lint` | |
| Unit | `npm test` | Card ordering, due-date urgency, filters |
| End to end | `npm run test:e2e` | Create a task, drag it, refresh, confirm it persisted, on desktop and phone sizes |
| Isolation | See [`supabase/README.md`](supabase/README.md) | Two guests cannot see or change each other's data |

## Design

The interface follows an original mockup, kept in [`design/`](design/). A near-black canvas, smoked-glass panes, one ice-blue accent, Geist and Geist Mono type, and a quiet animated glyph field behind everything. Glass is used for panes and floating layers. Cards are solid so text stays crisp.

Every color, size, radius, and duration is written down in [`docs/design-system.md`](docs/design-system.md) and implemented as tokens in `src/styles/`.

Accessibility was treated as part of the design: every drag has a keyboard and a button alternative, status and urgency are never shown by color alone, focus is always visible, and all motion respects the reduced-motion setting.

## Decisions and trade-offs

The short version. Each is explained in [`docs/decisions.md`](docs/decisions.md).

| Decision | Trade-off accepted |
| --- | --- |
| Call Supabase directly from the browser, no custom API | Business rules that must not be trusted to the client live in Postgres triggers and policies instead of application code |
| A client-only Vite app instead of a server-rendered framework | No server-side rendering, which this app does not need |
| Activity log written by triggers | Slightly more SQL to maintain, in exchange for a history the client cannot skip or fake |
| Many-to-many assignees through a join table | One extra table, in exchange for assigning several people to a task |
| Fractional `position` for ordering | Positions need an occasional re-spacing after many moves in the same gap |
| No CAPTCHA on guest sign-in | Simpler first visit, at the cost of relying on Supabase's rate limit against scripted sign-ups |
| "Quick answers" in the command menu are computed in the browser | No AI model, no API key, and no cost, so answers are limited to what can be derived from the board |
| Dark theme only | One finished theme rather than two partial ones |

## Known limits and next steps

<!-- FINALIZE: rewrite from what was actually built, cut, or found during testing. Be specific and honest. -->

- **A board lives with its browser session.** Clearing site data or switching device starts a new, empty board. Supabase supports linking an email to an anonymous user, which would be the first thing to add.
- **Team members are records, not accounts.** Real collaboration would need shared boards and membership-based policies.
- **No per-guest quotas** on rows, and old guest accounts are cleaned up by hand with the query at the end of the migration.
- **With more time:** email linking for guests, live sync between tabs through Supabase Realtime, shared boards, and per-guest quotas.

## How AI tools were used

<!-- FINALIZE: the author writes or confirms this section in their own words. Keep it factual. -->

This project was planned and built with Claude Code as a pair programmer. The design mockup, product decisions, and review of every change are mine. The database schema, the isolation test, and the test suite exist so that the result can be verified rather than trusted.

## More documentation

| Document | Covers |
| --- | --- |
| [`docs/architecture.md`](docs/architecture.md) | How the app is put together, and what was considered and rejected |
| [`docs/data-model.md`](docs/data-model.md) | Tables, constraints, triggers, policies, and how isolation is proven |
| [`docs/design-system.md`](docs/design-system.md) | Tokens, components, motion, and accessibility |
| [`docs/decisions.md`](docs/decisions.md) | The decisions behind the trade-offs above |
| [`docs/build-plan.md`](docs/build-plan.md) | Milestones and the definition of done for each |
| [`supabase/README.md`](supabase/README.md) | Applying the schema and running the isolation test |
