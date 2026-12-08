# Walkthrough

A plain-language tour of the whole repository: what Playbook is, where everything lives, how each part works from the click to the database and back, what was built, and what is left. It is written for someone who has never seen the code. The other documents go deeper on one subject each; this one connects them.

## Contents

1. [What the app is](#1-what-the-app-is)
2. [Map of the repository](#2-map-of-the-repository)
3. [How it works](#3-how-it-works)
4. [What was built](#4-what-was-built)
5. [Security](#5-security)
6. [What is left](#6-what-is-left)
7. [Glossary](#7-glossary)

## 1. What the app is

Playbook is a Kanban task board. A visitor lands straight on their own board, with no sign-up, and moves tasks through four columns: To Do, In Progress, In Review and Done. Each task opens into a drawer with its details, a checklist, comments and a history of every change. A second page, Insights, shows charts about the board.

**Architecture in one paragraph.** Playbook is a browser app written in React and TypeScript, built by Vite into static files and served by a static host. There is no server of its own. The browser talks directly to Supabase, which provides three things: Postgres (the database), Auth (which gives each visitor an anonymous guest account) and a REST API in front of the database. Security does not rely on the browser behaving. Every request runs inside Postgres as the guest who sent it, and Row Level Security policies decide which rows exist for that guest. Database triggers write the things a client must not be trusted with: task numbers, the activity history and the description length check.

## 2. Map of the repository

| Path | What lives there, and why |
| --- | --- |
| `src/main.tsx`, `src/App.tsx` | The entry point: mounts the app and the router |
| `src/app/` | The chrome shared by every page: router and routes (`router.ts`, `routes.tsx`), layouts, sidebar, top bar, the command menu host (`CommandHost.tsx`) and the error boundary shown when a page fails to render |
| `src/features/auth/` | The guest session: starting one on first visit (`ensureSession.ts`, `SessionGate.tsx`), noticing a change in another tab (`useSessionWatch.ts`), ending one on purpose (`endSession.ts`, `GuestSessionControl.tsx`) and the Sign in page |
| `src/features/board/` | The board page (`BoardPage.tsx`), columns, cards, drag and drop (`components/useBoardDrag.ts`), the filter bar, the sample board, and the data layer for tasks (`data/`): reads, the create, edit, move and delete hooks, Undo, Retry |
| `src/features/task/` | The task drawer (`components/TaskDrawer.tsx`) and everything in it: fields, subtasks, comments and the activity timeline, with their reads and writes in `data/` |
| `src/features/team/` | Team members: the sidebar section, and the shared writes for members, labels and their links to tasks (`data/namedRowWrites.ts`, `data/joinWrites.ts`) |
| `src/features/labels/` | Labels: the picker, the label editor and their reads |
| `src/features/summary/` | The panes above the board: tasks on the board over time, the due-date timeline, work by label and Next up |
| `src/features/command/` | The command menu (Cmd or Ctrl K), its search, and the quick answers computed from the board |
| `src/features/insights/` | The Insights page and its six widgets, with an order the guest can change |
| `src/components/` | Shared interface pieces: toasts, pickers, the calendar, avatars, field errors, icons, the animated glyph background |
| `src/lib/` | Logic shared by features, kept pure where possible and unit tested: the Supabase client and request guard, the query client and keys, dates, positions, filters, the write deadline |
| `src/styles/` | Design tokens (`tokens.css`), global CSS and fonts. Components take every color, size and duration from the tokens |
| `src/types/database.ts` | TypeScript types generated from the database schema |
| `supabase/migrations/` | The schema as SQL: `0001_initial_schema.sql` and `0002_tighten_grants_and_history.sql` |
| `supabase/tests/` | `isolation.sql`, the test that proves guests are kept apart, and `local_stub.sql`, which lets it run on a plain local Postgres |
| `tests/unit/` | Vitest tests for logic, hooks and components |
| `tests/e2e/` | Playwright tests that drive the built app in a browser against a fake Supabase (`tasksBackend.ts`, `fixtures.ts`) |
| `scripts/` | Checks run by lint and build: every design token used exists, only a publishable key is bundled, no JavaScript chunk passes 500 kB |
| `docs/` | Architecture, data model, design system, decisions, build plan, screenshots and this walkthrough |
| `design/` | The original design mockup source, kept as the reference for layout and copy |
| `public/fonts/` | Self-hosted Geist and Geist Mono |
| `.github/workflows/` | `ci.yml` runs every check on each push and pull request; `keep-alive.yml` calls the database once a day so the free project does not pause |
| `vercel.json` | One rewrite that sends every path to `index.html`, so links into the app work |
| `.env.example` | The two settings the app reads, with placeholders |

## 3. How it works

### 3.1 System overview

```mermaid
flowchart LR
  subgraph Browser
    UI["React components"] --> Cache["TanStack Query cache"]
    Cache --> Client["supabase-js client with request guard"]
  end
  Host["Static host"] -- "HTML, JS, CSS" --> Browser
  Client -- "sign-in, token refresh" --> Auth["Supabase Auth"]
  Client -- "reads and writes with the guest token" --> REST["Supabase REST API"]
  REST --> PG["Postgres"]
  PG --> RLS["Row Level Security policies"]
  PG --> Trg["Triggers: numbers, history, description cap"]
```

1. The static host serves the built files. Nothing else runs on it.
2. Components never call the network directly. They read from the TanStack Query cache, and data hooks fill it through the supabase-js client (`src/features/board/data/client.ts`, created in `src/lib/supabase.ts`).
3. The client's `fetch` is the request guard (`src/lib/requestGuard.ts`): it sends a data request only when the token attached belongs to this page's guest.
4. Supabase Auth issues the guest's token. The REST API turns each request into SQL that runs as that guest, so RLS policies apply to every row.
5. Triggers inside Postgres assign task numbers, write the activity history and check description length.

### 3.2 First visit: starting a guest session

```mermaid
sequenceDiagram
  participant App as App start
  participant Gate as SessionGate
  participant Lock as Web Lock shared by tabs
  participant Auth as Supabase Auth
  App->>Gate: render the session gate
  Gate->>Lock: run the session check under the lock
  Lock->>Auth: getSession
  alt a stored session exists
    Auth-->>Gate: the same guest as before
  else none, and no "session ended" mark
    Lock->>Auth: signInAnonymously
    Auth-->>Gate: a new guest
  else none, and the mark is set
    Gate-->>App: go to Sign in, create nothing
  end
  Gate-->>App: render the board
```

1. `SessionGate.tsx` wraps every page. Until a session exists it shows the loading state; if sign-in fails it shows a full-page card with Retry (`LaunchFailedCard.tsx`).
2. `ensureSession.ts` asks for the stored session and only signs in anonymously when there is none. It runs under a Web Lock named `playbook-guest-bootstrap`, so two tabs opened together share one guest instead of creating two.
3. If the guest here ended their session on purpose, a mark in `localStorage` (`sessionMark.ts`) says so, and the app goes to Sign in instead of quietly creating someone new.
4. **Starting a new guest session** (the control at the foot of the sidebar, `GuestSessionControl.tsx`) asks first, because the old board cannot be reached again. It stops every write, signs out, writes the mark, clears every store of the old guest and replaces the page with Sign in (`endSession.ts`).
5. **Other tabs.** `useSessionWatch.ts` listens for the mark (the browser's `storage` event) and for a different stored guest. A tab that notices stops its writes, forgets the board and shows a card with Continue. The request guard is the last line: a tab that wakes up late cannot send a request as the wrong guest.

### 3.3 Loading the board

```mermaid
sequenceDiagram
  participant Page as BoardPage
  participant Hook as useTasks and other read hooks
  participant Read as readAll
  participant API as REST API
  Page->>Hook: mount
  Hook->>Read: read tasks, members, labels, links, subtasks
  loop one page at a time, up to 20 pages
    Read->>API: next 1000 rows after the last key, with a 15 second deadline
    API-->>Read: rows this guest may see
  end
  Read-->>Hook: the whole list, or one failure
  Hook-->>Page: tasks, isPending, error
  Page-->>Page: skeleton, empty board, error card or the columns
```

1. The board loads everything it needs when it opens: tasks, team members, labels, the assignee and label links, and subtasks (for the counts on cards). Comments and activity load per task when its drawer opens.
2. Every list goes through one reader, `src/features/board/data/readAll.ts`. It asks for pages of 1000 rows ordered by a key that never changes, each page starting after the last row of the one before, so nothing is cut short and nothing is skipped. More than 20 pages, or any failed page, fails the read with fixed copy rather than showing half a list.
3. Each page carries the 15-second deadline from `src/lib/withDeadline.ts`, so a request that never answers fails with the connection message.
4. `BoardPage.tsx` turns the result into a state: a shimmering skeleton while loading, `EmptyBoard.tsx` (add a task or load the sample board) when there are none, `BoardLoadErrorCard.tsx` with Reload when the load failed, and the columns otherwise. When the browser is offline a banner says so, and writes wait (`useOnline.ts`).

### 3.4 A change: optimistic, with rollback

```mermaid
sequenceDiagram
  participant UI as Card or drawer
  participant Hook as Mutation hook
  participant Cache as Query cache
  participant API as REST API
  UI->>Hook: create, edit or move
  Hook->>Cache: cancel reads, keep a snapshot, write the new state
  Cache-->>UI: the change shows at once
  Hook->>API: send the change, one write at a time, with a deadline
  alt saved
    API-->>Hook: ok
    Hook->>Cache: refetch the affected lists and the task's activity
  else failed
    API-->>Hook: error
    Hook->>Cache: restore the snapshot
    Hook-->>UI: toast with Retry, and the same message in the open drawer
  end
```

1. Every write in the app follows this one pattern. The hooks are in `src/features/board/data/` (`useCreateTask.ts`, `useUpdateTask.ts`, `useMoveTask.ts`, `useDeleteTask.ts`) and in the task, team and label `data/` folders.
2. New rows get their id from the browser (`crypto.randomUUID()`), so the row shown at once and the row saved are the same row.
3. Task writes share one queue (`mutationSupport.ts`), so they reach the server in the order they were made. Each carries the 15-second deadline.
4. A failure goes through one path, `reportSaveFailure` (`saveFailures.ts`): the cache goes back to how it was, and a toast offers Retry. When the drawer is open, it shows the same message; one Retry serves both and runs once.
5. A Retry of a field edit first reads the row again (`retryCheck.ts`). If the value was saved after all, or was changed elsewhere, nothing old is written over something newer.
6. **Delete** is the one exception: the card hides at once and the toast offers Undo; the delete is only sent when the toast goes (`pendingDeletes.ts`).
7. The request guard sits under all of this: a write is never sent with another guest's token.

### 3.5 Drag and drop, and card order

```mermaid
flowchart TD
  Pointer["Mouse: drag past a small distance"] --> Drag
  Touch["Touch: press and hold, so scrolling still works"] --> Drag
  Keys["Keyboard: Space lifts, arrows move, Space drops"] --> Drag
  Buttons["Move buttons on the card, Status menu in the drawer"] --> Move
  Drag["dnd kit drag in useBoardDrag"] --> Drop["dropToMove: new column and neighbours"]
  Drop --> Pos{"Gap between neighbours below 1e-6?"}
  Pos -- "no" --> Mid["positionBetween: midpoint, or 1000 past an end"]
  Pos -- "yes" --> Respace["respace: renumber the column 1000, 2000, 3000"]
  Mid --> Move["useMoveTask: one row, status and position"]
  Respace --> Move
```

1. Each task has a `position`, a decimal number. A column shows its cards from smallest to largest.
2. `src/lib/position.ts` computes the new number: an empty column starts at 1000, the top is 1000 below the first card, the bottom 1000 above the last, and anything else is the midpoint of its neighbours. A move therefore writes one row.
3. After many drops into the same gap, the numbers get too close to tell apart. Then the column is renumbered in steps of 1000, all updates sent together with the moved card first.
4. `useBoardDrag.ts` sets up the three ways to drag (mouse, touch with a press delay, keyboard) and announces each move to screen readers. While filters hide some cards, `filteredDrop.ts` places a drop correctly in the full column.

### 3.6 Data isolation

```mermaid
flowchart TD
  Req["Request from guest B for guest A's task"] --> Guard{"Request guard: token is this page's guest?"}
  Guard -- "no" --> Local["Answered in the browser, never sent"]
  Guard -- "yes" --> API["REST API runs the query as guest B"]
  API --> Policy{"RLS policy: auth.uid equals user_id?"}
  Policy -- "no, A's row" --> None["The row does not exist for B: empty result, 0 rows changed"]
  Policy -- "yes, B's own row" --> FK{"Composite key: linked task has the same user_id?"}
  FK -- "no" --> Refused["Refused by the foreign key"]
  FK -- "yes" --> Ok["Read or written"]
```

1. Every table has a `user_id` that defaults to the signed-in guest. The browser never sends it.
2. Each table has policies for the `authenticated` role that compare `auth.uid()` with `user_id`. For guest B, guest A's rows simply are not there: a read returns nothing, an update or delete changes 0 rows, and an insert claiming A's `user_id` is refused.
3. Child rows (assignees, labels on tasks, subtasks, comments, history) reference their task by `(task_id, user_id)` together. Linking your own row to someone else's task fails even if a policy were wrong.
4. Requests without a session use the `anon` role, which has no access to any table.
5. `supabase/tests/isolation.sql` proves all of this, with two real guests inside one transaction that rolls back (section 5).

### 3.7 Data model and triggers

```mermaid
erDiagram
  AUTH_USERS ||--o{ TASKS : owns
  AUTH_USERS ||--o{ TEAM_MEMBERS : owns
  AUTH_USERS ||--o{ LABELS : owns
  TASKS ||--o{ TASK_ASSIGNEES : has
  TEAM_MEMBERS ||--o{ TASK_ASSIGNEES : "assigned in"
  TASKS ||--o{ TASK_LABELS : has
  LABELS ||--o{ TASK_LABELS : "applied in"
  TASKS ||--o{ SUBTASKS : has
  TASKS ||--o{ COMMENTS : has
  TASKS ||--o{ TASK_ACTIVITY : "history of"
  TASKS {
    uuid id PK
    uuid user_id FK
    int number
    text title
    text description
    text status
    text priority
    date due_date
    float position
  }
  TEAM_MEMBERS {
    uuid id PK
    text name
    text color
  }
  LABELS {
    uuid id PK
    text name
    text color
  }
  SUBTASKS {
    uuid id PK
    uuid task_id FK
    text title
    bool is_done
    float position
  }
  COMMENTS {
    uuid id PK
    uuid task_id FK
    text body
  }
  TASK_ACTIVITY {
    bigint id PK
    uuid task_id FK
    text kind
    jsonb detail
  }
```

Every table also has `user_id` and `created_at`; only `tasks.user_id` is drawn. `docs/data-model.md` has every column and check.

```mermaid
flowchart LR
  Ins["Insert a task"] --> Num["assign_task_number: next PB number for this guest"]
  Upd["Update a task"] --> Stamp["set_updated_at"]
  Ins --> Log["log_task_change: created"]
  Upd --> Log2["log_task_change: one row per changed field"]
  Desc["Insert, or change the description"] --> Cap["check_task_description: at most 4000 characters"]
  Child["Assignee, label or subtask added, changed or removed"] --> Log3["log_assignee_change, log_label_change, log_subtask_change"]
  Del["Member or label deleted"] --> Log4["log_member_deleted, log_label_deleted: removal by name on each task"]
  Log --> Act[("task_activity")]
  Log2 --> Act
  Log3 --> Act
  Log4 --> Act
```

1. **Numbering.** `assign_task_number` gives each guest's tasks PB-1, PB-2 and so on, under a per-guest lock so two tabs cannot get the same number.
2. **History.** The `log_` functions write `task_activity`. The browser can only read it. A name or title is copied into the row at the time, so history still reads correctly after a rename or delete.
3. **What migration 0002 changed.** It records subtask renames and, when a member or label is deleted, its removal by name from every task it was on. It lets subtasks and comments accept only the columns the app sends, so a request cannot move one to another task or backdate it, and comments can no longer be edited or deleted. It caps a new or changed description at 4000 characters, while a longer one saved before stays and its task still saves. It takes away a client's ability to call the platform's `rls_auto_enable()` function. 0002 was applied to the live project on December 8, 2026, after the client that knows it was deployed.

### 3.8 The task drawer: subtasks, comments and activity

```mermaid
flowchart TD
  Open["Open a task: ?task= in the URL"] --> Drawer["TaskDrawer"]
  Drawer --> Fields["Title, status, priority, due date, assignees, labels, description"]
  Drawer --> Subs["Subtasks: from the board's subtask list"]
  Drawer --> Com["Comments: useComments reads this task's comments"]
  Drawer --> Act["Activity: useActivity reads this task's task_activity rows"]
  Subs -- "add, rename, check, reorder, remove" --> W1["useSubtaskWrites"]
  Com -- "send" --> W2["useCommentWrites: one insert"]
  W1 -- "then refetch" --> Act
  Fields -- "save" --> W3["useUpdateTask and the join writes"]
  W3 -- "then refetch" --> Act
```

1. Opening a card puts `?task=<id>` in the URL (`useOpenTask.ts`), so a reload or a shared link reopens it and Back closes it.
2. **Subtasks** are loaded with the board, so each card can show "2 of 5 subtasks done". In the drawer they can be added, renamed, checked, reordered (drag, touch or keyboard) and removed.
3. **Comments** load when the drawer opens and are shown oldest first, with the composer pinned at the bottom. A comment that fails to send keeps its text above the composer with Retry and Discard, through closing and reopening the drawer (`failedDrafts.ts`, memory only).
4. **Activity** is its own section, built only from `task_activity`. `src/features/task/activity.ts` turns each row into a sentence ("Moved from To Do to In Progress"), newest first, with a relative time and the exact time on hover. Comments are not part of it; they have their own section. Because triggers write the history, every write that can add a row refetches the activity when it settles. A kind the app does not know reads "Updated the task".

### 3.9 Filters, search, command menu and quick answers

```mermaid
flowchart LR
  URL["URL query string"] <--> Filters["useBoardFilters"]
  Filters --> Match["matchesFilters in src/lib/filters.ts"]
  Board["Board data in the cache"] --> Match
  Match --> Cols["Columns show matching cards"]
  Board --> Menu["Command menu: search tasks, actions"]
  Board --> QA["quickAnswers: summary, waiting on review, what next, overdue"]
  QA --> Menu
```

1. Search by title, the quick filters ("Urgent and high", "Due this week") and the assignee and label filters live in the URL (`useBoardFilters.ts`), so a reload or a link keeps the view and Back undoes a filter.
2. Filtering runs in the browser over the board already loaded (`matchesFilters`), which is why it is instant. The summary numbers always describe the whole board.
3. The command menu (`src/features/command/`) opens with Cmd or Ctrl K on every page. It searches tasks, runs actions such as New task, and offers four **quick answers**: summarize the board, what is waiting on review, what to do next, and what is overdue. They are computed from board data in the browser (`quickAnswers.ts`). No AI model is called.

### 3.10 Insights

1. `/insights` is a separate page, loaded only when visited. It reads the same cached board data as the board, so nothing extra is fetched.
2. Six widgets (`src/features/insights/components/widgets.tsx`): Flow (tasks per column), Completion, By label, Due next, Priority mix, and Session (about this guest session).
3. The widgets sit in a fixed grid and can be reordered by pointer or keyboard, with Reset layout. The order is kept per guest in `localStorage` (`widgetOrder.ts`).

### 3.11 Build, test and deploy

```mermaid
flowchart LR
  Commit["Push or pull request"] --> CI["CI on GitHub Actions"]
  CI --> TC["typecheck"] --> Lint["lint: ESLint, Prettier, design tokens"] --> Unit["unit tests: Vitest"] --> Build["build: Vite, with the publishable-key and chunk-size guards"] --> E2E["end to end: Playwright on desktop, phone, tablet against a fake Supabase"]
  Main["Push to main"] --> Deploy["Static host builds and deploys"]
  Iso["isolation.sql: run by hand, locally or in the SQL editor"] -.-> DB[("Supabase project")]
  Keep["keep-alive.yml: daily ping"] --> DB
```

1. `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` and `npm run test:e2e` are the full check, run by CI (`.github/workflows/ci.yml`) on every push and pull request.
2. The build refuses to bundle anything but a publishable key (`scripts/publishable-key-guard.ts`) and fails if a JavaScript chunk passes 500 kB (`scripts/chunk-size-guard.ts`).
3. The end-to-end tests build the app with fake settings and answer every Supabase request from an in-memory fake (`tests/e2e/tasksBackend.ts`). Any request that would leave the machine fails the test.
4. The static host builds from `main` and serves the files, with one rewrite to `index.html` (`vercel.json`).
5. The isolation test is not part of CI, because it needs a database. It runs by hand on a local Postgres or in the Supabase SQL editor.
6. A scheduled workflow calls the database's `ping()` function once a day, so the free project does not pause.

## 4. What was built

| Feature | Where | How it works |
| --- | --- | --- |
| Guest session | `src/features/auth/` | The first visit creates an anonymous Supabase user and keeps the session in the browser, so a reload shows the same board. Ending a session is deliberate and confirmed (3.2) |
| Board with four columns | `src/features/board/` | Fixed columns with counts. Cards show the key, title, priority, due date, labels, assignees and subtask progress |
| Drag and drop | `src/features/board/components/`, `src/lib/position.ts` | Mouse, touch and keyboard, plus move buttons and the Status menu. A move writes one row (3.5) |
| Optimistic updates | every `data/` folder | The change shows at once, rolls back on failure and offers Retry (3.4) |
| Create, edit, delete with Undo | `src/features/board/data/`, `src/features/task/` | New task inserts "Untitled task" and opens the drawer. Delete waits for the Undo toast to go before it is sent |
| Every state designed | `src/features/board/`, `src/components/` | Loading skeleton, empty board, empty column, no results, load error, save error and offline each have their own screen or message |
| Team members and assignees | `src/features/team/`, `src/components/MultiPicker.tsx` | Members are records with a name and color, listed in the sidebar. A task can have several, shown as avatars on the card |
| Labels | `src/features/labels/` | Custom labels with six colors, several per task, editable in a label editor, usable as a filter |
| Comments | `src/features/task/components/Comments.tsx` | Up to 4000 characters, oldest first, sent with Cmd or Ctrl Enter; a failed send keeps its text with Retry |
| Activity log | `src/features/task/activity.ts`, the migrations | Written by database triggers, read-only to the browser, shown as sentences, newest first (3.7, 3.8) |
| Subtasks | `src/features/task/` | A checklist inside the task, reorderable, with progress on the card |
| Due-date indicators | `src/features/board/components/DueDate.tsx`, `src/lib/dates.ts` | Overdue, today and soon each have a color, an icon and a word, so urgency never relies on color alone. Dates are calendar days, so they never shift with time zones |
| Search and filtering | `src/lib/filters.ts`, `src/features/board/components/FilterBar.tsx` | Title search, quick filters, assignee and label filters, all in the URL and computed in the browser (3.9) |
| Board summary | `src/features/summary/`, `src/lib/summary.ts` | Total, done, overdue and percent complete, plus panes for tasks over time, a due-date timeline, work by label and Next up |
| Command menu and quick answers | `src/features/command/` | Search and actions with four computed answers (3.9) |
| Insights | `src/features/insights/` | Six reorderable widgets about the board (3.10) |
| Responsive layout | `src/app/` | From phone to desktop; on a phone the sidebar becomes a drawer |
| Accessibility | throughout | The whole app works by keyboard, focus is always visible, results are announced to screen readers, and reduced motion is respected |

## 5. Security

- **Keys.** The browser holds only the project URL and the publishable key, both public by design. They come from `.env.local`, which is never committed. No secret or service-role key is used anywhere, and the build refuses to bundle a secret key.
- **Row Level Security.** Every table has RLS and a policy per operation the app uses, all comparing the signed-in guest with `user_id` (3.6). Comments allow only reading and adding, because the app never edits or deletes one. Subtasks and comments accept only the columns the app sends.
- **A history that cannot be forged.** The browser can read the activity log but cannot write it. Only triggers can.
- **The request guard.** A data request is sent only with this page's own guest token, so a tab that missed a session change cannot write as someone else.
- **What the isolation test proves.** `supabase/tests/isolation.sql` signs in two guests and checks twenty-five things: that neither can read, change, delete or link to the other's rows, that the history cannot be written by hand, that requests without a session get nothing, that subtasks and comments refuse every column the app never sends, that the history triggers record what they should, that the description cap holds, that no function but `ping` can be called by a client, and that deleting a guest removes everything they own. It runs in one transaction and rolls back. It passed all twenty-five checks on the live project on December 8, 2026, after 0002 was applied.

## 6. What is left

| Limit | Why | Next step |
| --- | --- | --- |
| A board lives with its browser session | Guests are anonymous, so clearing site data or changing device starts an empty board | Let a guest link an email, which Supabase supports for anonymous users |
| Some actions leave no history | Reordering a card or subtask, comments (they have their own section), and renaming or recoloring a member or label are left out on purpose, as noise or as no change to a task | Add any of them if a real need appears |
| No CAPTCHA and no per-guest quotas | A first visit stays one step; Supabase's rate limit on anonymous sign-ins is the only guard | Add a CAPTCHA and row quotas |
| A rejected stored session starts over | If Supabase no longer accepts the stored session, a new empty guest is created without asking | Explain it on screen first |
| The request guard checks who, not whether the session is still live | A request whose token was read just before another tab ended the session can still go out, as the old guest, into that guest's own board | Check the session's end time too |
| Paged reads assume the default row limit | If the project's maximum rows were lowered below 1000, a read could stop early | Read the limit, or page by the rows returned |
| Re-spacing a column is several requests | A failure partway leaves a mix until the board refetches; Retry converges | A database function that re-spaces in one statement |
| Phone performance scores 86 | The first content waits for the guest sign-up and the first reads | Show a new guest's empty board without waiting for reads |
| Team members are records, not accounts | Each board has one guest | Shared boards with membership-based policies |
| Old guest accounts are cleaned up by hand | No scheduled job | Schedule the query at the end of the first migration |
| Live sync between tabs | Each tab refetches after its own writes only | Supabase Realtime |

**Checks only a person can do.** The keyboard path, screen reader announcements, focus, contrast and axe all run in the end-to-end suite in an emulated browser. A pass on a real phone with a hardware keyboard, and a full screen reader pass by a person, are still to do.

## 7. Glossary

| Term | Meaning |
| --- | --- |
| RLS (Row Level Security) | A Postgres feature: rules on a table that decide, for each request, which rows exist for the user making it |
| Anonymous sign-in | A Supabase Auth feature that creates a real user with no email or password, so a visitor gets their own account without signing up |
| Optimistic update | Showing a change on screen before the server confirms it, so the app feels instant |
| Rollback | Putting the screen back to how it was when the server refuses or does not answer a change |
| Migration | A numbered SQL file that changes the database schema; they are applied in order and never edited once applied |
| Trigger | A function Postgres runs by itself when a row is inserted, changed or deleted |
| Publishable key | Supabase's public key for a browser app. It identifies the project and grants nothing beyond what RLS allows |
