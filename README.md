# Playbook

A Kanban task board for a small team. Open the link and you are working on your own private board, with no sign-up. Create tasks, drag them through four stages, and open any task for its details, subtasks, comments, and history.

Built with React, TypeScript, and Supabase. Every row is protected by Postgres Row Level Security, so each guest can only ever see their own data.

**Live demo:** [nextplaysde.vercel.app](https://nextplaysde.vercel.app)
**Status:** Every feature in the table below is built and covered by the test suite. The live demo is deployed from `main`.

![The board with the sample tasks: summary panes for open work and due dates above four columns, To Do, In Progress, In Review and Done, with label tags, priorities, due dates and assignees on each card.](docs/screenshots/board.png)

| Task drawer | Dragging a card |
| --- | --- |
| ![A task open in the drawer: status, priority, due date, assignees and labels, then the description, subtasks with a progress bar, a comment and the activity history.](docs/screenshots/task-drawer.png) | ![A card lifted from To Do and held over the In Review column, which is outlined, with a faded copy of the card where it will land.](docs/screenshots/dragging.png) |

| Insights | On a phone |
| --- | --- |
| ![The Insights page: tasks per column, completion, tasks by label, the next due dates and the priority mix, each in a widget that can be rearranged.](docs/screenshots/insights.png) | ![The board on a phone: quick filters above the To Do column, with the next column showing at the edge to scroll to.](docs/screenshots/phone.png) |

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
- [More documentation](#more-documentation)

## What it does

1. **You start on the board.** On first load the app signs you in as an anonymous guest through Supabase Auth and opens your board. The session is kept in the browser, so a refresh or a return visit shows the same board.
2. **Four columns.** To Do, In Progress, In Review, and Done, in a fixed order. Drag a card to another column to change its status, or within a column to reorder it. The move shows instantly and is saved in the background. If the save fails, the card returns to where it was and a message offers a retry.
3. **Each task opens in a side panel.** The panel holds the title, status, priority, due date, assignees, labels, description, subtasks, comments, and a timeline of every change.
4. **Summaries and search.** Summary panes show open work and what is due. A label map and quick filters narrow the board. A command menu (Cmd or Ctrl K) finds any task or action.

## Features

| Area | Feature | Status | Where |
| --- | --- | --- | --- |
| Session | Automatic anonymous guest session on first load, persisted across visits | Built | `src/features/auth/` |
| Board | Four columns with counts, in fixed order | Built | `src/features/board/` |
| Board | Drag and drop between and within columns, with pointer, touch, and keyboard | Built | `src/features/board/` |
| Board | Optimistic updates with rollback and retry on failure | Built | `src/features/board/`, `src/lib/` |
| Board | Move buttons on each card as a non-drag alternative | Built | `src/features/board/components/TaskCard.tsx` |
| Tasks | Create with a title, then edit description, priority, and due date | Built | `src/features/task/` |
| Tasks | Delete with Undo in the toast | Built | `src/features/board/data/`, `src/components/toast/` |
| Tasks | Per-guest task numbers (PB-1, PB-2, ...) | Built | `supabase/migrations/`, `src/features/board/components/TaskKey.tsx` |
| States | Loading skeleton, empty board, empty column, no results, load error, save error, offline | Built | `src/features/board/`, `src/components/` |
| Team | Add team members with a name and color, shown in the sidebar | Built | `src/features/team/` |
| Team | Assign one or more members to a task, with avatars on the card | Built | `src/features/team/`, `src/components/MultiPicker.tsx` |
| Labels | Create custom labels, assign several to a task, filter the board by label | Built | `src/features/labels/` |
| Due dates | Overdue, due today, and due soon are each marked on the card with an icon and color | Built | `src/features/board/components/DueDate.tsx`, `src/lib/dates.ts` |
| Search | Filter by title, quick filters for priority and due date, filter by assignee and label | Built | `src/lib/filters.ts`, `src/features/board/components/FilterBar.tsx` |
| Summary | Total, done, overdue, and percent complete, plus a due-date timeline and label map | Built | `src/features/summary/` |
| Comments | Write comments on a task, shown in order with timestamps | Built | `src/features/task/` |
| Activity | Timeline of status changes, edits, assignments, labels, and subtasks | Built, with gaps listed under [Known limits](#known-limits-and-next-steps) | `src/features/task/`, `supabase/migrations/` |
| Subtasks | Checklist inside a task with progress shown on the card | Built | `src/features/task/` |
| Command menu | Search tasks, run actions, and get quick answers about the board | Built | `src/features/command/`, `src/app/CommandHost.tsx` |
| Insights | A second page of charts with widgets that can be rearranged | Built | `src/features/insights/` |
| Layout | Responsive from phone to desktop, sidebar becomes a drawer on small screens | Built | `src/app/` |
| Accessibility | Full keyboard operation, visible focus, screen reader announcements, reduced motion | Built; checks by a person still to do, see [Known limits](#known-limits-and-next-steps) | throughout |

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
| Language | TypeScript 6 (strict) | Types generated from the database schema catch a renamed column at build time |
| UI | React 19 | The component libraries below are built for it |
| Build | Vite 8 | The app is entirely client-side, so there is nothing for a server to render |
| Styling | Tailwind CSS 4, with design tokens as CSS variables | One source for every color, radius, and duration |
| Routing | React Router 8 (data mode) | Code-split pages, each with its own error boundary |
| Primitives | Base UI 1 | Accessible dialogs, menus, and popovers with no visual defaults to fight |
| Drag and drop | dnd kit (core 6, sortable 10) | Sortable lists across containers, with keyboard and touch support built in |
| Server state | TanStack Query 5 | Caching, loading and error states, and optimistic updates with rollback |
| Validation | Zod 4 | Every response from Supabase is parsed before it reaches the cache |
| Backend | Supabase (Postgres, Auth, RLS), supabase-js 2 | Access rules live in the database, in one place |
| Tests | Vitest 5, Playwright 1.65 with axe, and a SQL isolation test | Logic, the app in a real browser, and the access rules are each tested where they live |
| Hosting | Vercel | Static deploy from `main`, preview per pull request |

The longer explanation, including the options that were rejected, is in [`docs/architecture.md`](docs/architecture.md).

**Saving changes.** Every change follows the same four steps:

1. Update the cached data at once, so the change shows immediately.
2. Send the change to Supabase.
3. If it fails, restore the previous data and show a message with Retry.
4. If it succeeds, do nothing visible.

**Card order.** Each task has a numeric `position`. A dropped card takes the midpoint of its new neighbors, so a move writes one row no matter how long the column is.

## Project structure

```
.
├── src/
│   ├── app/              Shell, router, sidebar, top bar, command menu host, error boundary
│   ├── features/         One folder per feature: its components, data hooks, and types
│   │   ├── auth/         Guest session: start, end, other tabs, Sign in
│   │   ├── board/        Board page, columns, cards, drag and drop, filter bar, sample board
│   │   ├── task/         The task drawer: fields, subtasks, comments, activity
│   │   ├── team/         Members
│   │   ├── labels/       Labels and the label editor
│   │   ├── summary/      Open tasks, due ahead, work by label, next up
│   │   ├── command/      Command menu and quick answers
│   │   └── insights/     Insights page and widgets
│   ├── components/       Shared UI: pickers, calendar, toast, avatars, field errors, glyph field, icons
│   ├── lib/              Supabase client and request guard, query client, dates, positions, filters
│   ├── styles/           Design tokens, global CSS, fonts
│   └── types/            Types generated from the database
├── supabase/
│   ├── migrations/       The schema as SQL
│   └── tests/            The isolation test
├── tests/
│   ├── unit/             Vitest
│   └── e2e/              Playwright, with a mocked Supabase
├── scripts/              Build and lint checks: design tokens, publishable key, chunk size
├── docs/                 Walkthrough, architecture, data model, design system, decisions, build plan
├── design/               Original design mockup source
├── public/fonts/         Geist and Geist Mono
├── .github/workflows/    CI, and a daily keep-alive for the Supabase project
├── vercel.json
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

The schema is two files in [`supabase/migrations/`](supabase/migrations/): `0001_initial_schema.sql` creates it, and `0002_tighten_grants_and_history.sql` narrows what a guest may write to subtasks and comments, records subtask renames and member or label deletions in the history, and caps descriptions at 4,000 characters. The reasoning behind it is in [`docs/data-model.md`](docs/data-model.md).

## Security

- **Row Level Security on every table.** Each table has a policy per operation: select, insert, update, and delete. Comments have only select and insert, because they are never edited. Every policy checks `(select auth.uid()) = user_id` and applies only to the `authenticated` role, which is the role Supabase gives anonymous guests. A request with no session gets no table access at all.
- **A second check on links.** Child tables reference `(task_id, user_id)` together. So the database refuses a row that links one guest's label, member, or comment to another guest's task, even if a policy were wrong.
- **History the app cannot write.** The activity log is written by database triggers. The client has read access only.
- **Only the columns the app writes.** Subtasks and comments grant a guest exactly the columns the app sends, so a request cannot move one to another task or backdate it.
- **No secrets in the project.** The frontend uses the project URL and the publishable key, both public by design. No secret or service-role key is used or stored anywhere. `.env.local` is git-ignored and `.env.example` holds placeholders.
- **Tested on the live database.** [`supabase/tests/isolation.sql`](supabase/tests/isolation.sql) signs in as two guests and checks twenty-five things. It checks that the second guest cannot read, update, delete, or attach anything to the first guest's rows. It also checks that the column grants, history triggers, and description cap hold. The test passes against Postgres 16. It was run against the live Supabase project on December 8, 2026, after the second migration was applied. All twenty-five checks passed, and the run rolled back.

## Run it locally

You need Node 22 or newer and a free Supabase project.

1. **Create the Supabase project.** In the dashboard, open Authentication, then Sign In / Providers, and turn on "Allow anonymous sign-ins".
2. **Apply the schema.** Open the SQL editor and run each file in [`supabase/migrations/`](supabase/migrations/) in order: `0001_initial_schema.sql`, then `0002_tighten_grants_and_history.sql`. For a project that already has 0001, follow [`supabase/README.md`](supabase/README.md).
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
   Open the printed local address. A guest session is created automatically. To try the production build instead, run `npm run build` and then `npm run preview`.

## Testing

| What | Command | Covers |
| --- | --- | --- |
| Types and lint | `npm run typecheck`, `npm run lint` | Strict TypeScript, then ESLint, Prettier, and a check that every design token used exists |
| Unit | `npm test` | 1,176 tests of ordering, dates, filters, quick answers, the data hooks with rollback and Retry, the guest session, the request guard, the toast, and the build guards |
| End to end | `npx playwright install chromium` once, then `npm run test:e2e` | 629 test runs on desktop, phone, and tablet (73 more skipped where a test does not fit that size), covering drag by pointer, touch, and keyboard, every state, and accessibility |
| Build | `npm run build` | Also fails if a secret key would be bundled, or a JavaScript chunk passes 500 kB |
| Isolation | See [`supabase/README.md`](supabase/README.md) | Twenty-five checks that two guests cannot see or change each other's data, and that the grants, history triggers and description cap hold |

The end-to-end suite needs no Supabase project and no network: Supabase is mocked. CI runs all of the above except Isolation.

**What the end-to-end suite covers**

- The board loop, with persistence after reload
- Drag by pointer, touch, and keyboard
- The drawer, team and labels, filters, and the command menu
- Insights
- Guest sessions across tabs
- Every state
- Touch-target sizes and reduced motion
- Interaction polish: computed easing, transform origins, and press feedback
- Rough use: double clicks, and bursts of opening and closing
- Accessibility: a keyboard-only run, what a screen reader is told, measured contrast, and axe

### Lighthouse

Measured on the deployed app with Lighthouse 13.7.0 on Dec 8, 2026, on a first visit as a new guest with an empty board.

| | Performance | Accessibility | Best Practices | SEO |
| --- | --- | --- | --- | --- |
| Phone (default throttling) | 86 (85 to 86 over three runs) | 100 | 100 | 100 |
| Desktop | 99 | 100 | 100 | 100 |

Phone performance is under 90 because the board's first content paints only after the guest sign-up and the first reads finish. See "Known limits and next steps".

## Design

The interface follows an original mockup, kept in [`design/`](design/). It has a near-black canvas, smoked-glass panes, one ice-blue accent, Geist and Geist Mono type, and a quiet animated glyph field behind everything. Glass is used for panes and floating layers. Cards are solid so text stays crisp.

Every color, size, radius, and duration is written down in [`docs/design-system.md`](docs/design-system.md) and implemented as tokens in `src/styles/`.

Accessibility was treated as part of the design: every drag has a keyboard and a button alternative, status and urgency are never shown by color alone, focus is always visible, and all motion respects the reduced-motion setting.

## Decisions and trade-offs

Each decision below is explained in full in [`docs/decisions.md`](docs/decisions.md).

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

**Limits a user would notice**

- **A board lives with its browser session.** Clearing site data or switching device starts a new, empty board. Supabase supports linking an email to an anonymous user, which would be the first thing to add.
- **Some actions leave no history.** The timeline records new tasks, status changes, edits to the title, description, priority, and due date, assignees, labels, deleted members and labels, and adding, renaming, checking, and removing subtasks. It does not record reordering a card or subtask, comments (they have their own section), or renaming or recoloring a member or label.
- **A rejected stored session starts over.** If Supabase no longer accepts the session stored in the browser, the app starts a new guest with an empty board without asking.
- **No screen reader pass by a person yet.** The keyboard path, screen reader announcements, focus, contrast, and axe run in the end-to-end suite in an emulated browser. A check on a real phone with a hardware keyboard, and a full screen reader pass by a person, are still to do.
- **Phone performance is 86.** On a phone, the board's first content waits for the guest sign-up and then the first reads. The next step is to show a new guest's empty board without waiting for the reads, and to start the sign-up while the board's code is still loading.
- **The due timeline draws only the lanes that fit.** When more tasks are due than its lanes can show, it says how many are not drawn.
- **Team members are records, not accounts.** Real collaboration would need shared boards and membership-based policies.

**Limits in the engineering**

- **No CAPTCHA on guest sign-in.** A first visit stays one step, and Supabase's rate limit is the only guard against scripted sign-ups.
- **The request guard checks who, not whether the session is still live.** Every request is checked against the tab's guest, so a write can never land on another guest's board. A request whose token was read just before another tab ended the session can still go out afterward, into the old guest's own board.
- **Re-spacing a column is not atomic.** After many drops into the same gap, a column is renumbered with one update per card, sent together. If some fail, the column can be out of order until Retry sends the set again.
- **Paged reads assume Supabase's default row limit.** Lists are read 1,000 rows a page. If the project's maximum rows setting were lowered below 1,000, a read could stop early until the next refresh.
- **No per-guest quotas on rows.** Old guest accounts are cleaned up by hand with the commented query at the end of `0001_initial_schema.sql`.

**With more time**

- Email linking for guests
- Live sync between tabs through Supabase Realtime
- Shared boards
- Per-guest quotas
- History for the actions listed above
- Re-spacing a column in a single database function, so it is one statement

## How AI tools were used

<!-- FINALIZE: the author writes or confirms this section in their own words. Keep it factual. -->

This project was planned and built with Claude Code as a pair programmer. The design mockup, product decisions, and review of every change are mine. The database schema, the isolation test, and the test suite exist so that the result can be verified rather than trusted.

## More documentation

| Document | Read it when |
| --- | --- |
| [`docs/walkthrough.md`](docs/walkthrough.md) | Start here: the whole repository in plain language, with a flowchart for each flow, what was built and what is left |
| [`docs/architecture.md`](docs/architecture.md) | You need the details of how the app is put together, and what was considered and rejected |
| [`docs/data-model.md`](docs/data-model.md) | You are reading or changing tables, constraints, triggers or policies, or want to know how isolation is proven |
| [`docs/design-system.md`](docs/design-system.md) | You are changing how something looks or moves: tokens, components, motion, accessibility |
| [`docs/decisions.md`](docs/decisions.md) | You want the reason behind a trade-off, or where the app departs from the mockup |
| [`docs/build-plan.md`](docs/build-plan.md) | You want the milestones and what counted as done for each |
| [`supabase/README.md`](supabase/README.md) | You are applying the schema to a project or running the isolation test |
| [`design/README.md`](design/README.md) | You need the original mockup files and what they are for |
| [`CLAUDE.md`](CLAUDE.md) | You are about to change code: the rules every change follows and the commands to run |
