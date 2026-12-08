# Architecture

Playbook is a client-only React app that talks to Supabase directly. There is no custom server. This document explains how the pieces fit and why each was chosen.

## 1. The shape of the system

```
┌────────────────────────── Browser ──────────────────────────┐
│  React components                                            │
│      │ read                         │ write                  │
│      ▼                              ▼                        │
│  TanStack Query cache  ◄──── optimistic update / rollback    │
│      │                                                       │
│      ▼                                                       │
│  supabase-js client  (project URL + publishable key,         │
│                       session token kept in localStorage)    │
└──────┬───────────────────────────────────────────────────────┘
       │ HTTPS
       ▼
┌────────────────────────── Supabase ─────────────────────────┐
│  Auth      anonymous sign-in → a real user id, role           │
│            `authenticated`, JWT claim `is_anonymous: true`    │
│  PostgREST every query runs as that user                      │
│  Postgres  RLS policies decide which rows exist for them      │
│            triggers write task numbers and the activity log   │
└───────────────────────────────────────────────────────────────┘
```

Because every request runs as the guest and Postgres decides what that guest may touch, the browser can be given the database address safely. The publishable key identifies the project. It grants nothing on its own.

## 2. Session bootstrap

On load, before the board renders:

1. Ask supabase-js for an existing session (`getSession`).
2. If there is none, call `signInAnonymously()`, unless the last guest in this browser ended their session on purpose (the `playbook:session-ended` mark in localStorage). Then go to `/sign-in` and create nothing.
3. Render the board once a session exists. Show the skeleton while waiting.
4. If sign-in fails (offline, rate limited, anonymous sign-ins disabled), show a full-page error card with a Retry button, not a blank screen.

Guard step 2 so it runs once even under React's development double-invocation, otherwise two guests are created and the rate limit (30 anonymous sign-ins per hour per IP on Supabase's defaults) is reached quickly during development.

Steps 1 and 2 run under a Web Lock shared by every tab, and so does ending a session: signing out and writing the mark happen together, so no tab reads the session between them.

**Ending a session.** "Start a new guest session" (D14), at the foot of the sidebar, is behind a confirmation, because the old board cannot be reached afterwards. It is refused while offline. On confirm, in this order:

1. Writes stop for good. Deletes waiting on Undo are dropped, not sent, and so is every task write still queued, paused or sending; the query client is held offline, deaf to reconnects, so nothing that starts later can run either. A request already sent finishes with the token it carried, and quietly: its answer rolls nothing back, keeps no failure and raises no toast, though the write still releases what it held and refetches when it settles.
2. The board leaves the screen for a status, then the guest signs out (global scope) and the mark is written. If signing out fails, the writes dropped in step 1 stay dropped but nothing else is cleared: the board comes back, refetched from the server, with a toast that also says changes still saving may not have been saved when step 1 dropped any. A dropped write that was queued or paused never runs, so first each one gives back what it held (its in-flight count, its lists) once, when it is paused or when it pauses later; without that, every later write would skip its refetch.
3. Every store of the guest is cleared: the query and mutation caches, failed comment drafts, toasts, and every `playbook:` key in localStorage except the mark. Supabase removes its own session key.
4. The page is replaced by `/sign-in` (`location.replace`). The new document drops what has no clear function: failed saves, pending deletes, the write hooks' counters. A copy the browser kept for Back is reloaded instead of shown.

Sign in has one action: it creates the new guest, clears the mark and opens the empty board. With a live session, `/sign-in` goes to the board.

**Other tabs.** A tab leaves its board when another tab writes the mark (the `storage` event), when supabase-js reports a different stored guest, or when the request guard below refuses one of its requests. It also checks the stored session when its board mounts, in case the end came between the gate's read and the watch starting, and again when Back restores the page; either check counts the session as ended only when none is stored and the mark is there. It stops its writes as in step 1, so one still sending fails or succeeds quietly behind the card, forgets the board, and shows a card with Continue; the card names another tab only when the mark says the session was ended, and says changes still saving may not have been saved when it dropped any. From then on its caches stay empty: a write that was between its first steps cannot put a row back. A failure reported after that says nothing either: a Retry's read runs outside any write, so when it answers after the tab left (the guard refused it, say), no toast or drawer message appears over the card. A sign-out on its own is not a signal: a refresh the server rejects also signs out, and that path is unchanged.

**The request guard.** `src/lib/requestGuard.ts` is the Supabase client's `fetch`. The page's guest is claimed once, when the gate first has a session, and never changes; every switch of guest replaces or reloads the document. Each `/rest/v1` request is sent only when the bearer token actually attached names that guest. Anything else is answered in the browser, never sent: a token of another guest, the publishable key alone (no session), no token, or anything the guard cannot read. Auth requests are never held back, so first visit, token refresh and a stored session the server rejects work as before. A refusal is answered as the server answers a request with no user (401, code `42501`), so the data layer shows its usual "Your session has expired" copy. postgrest-js does not retry it; a refused read, like any failed read, is retried once by its query and refused again, unless the tab has left and cancelled it. Before that answer arrives the tab is told: another guest's token makes it leave with the "Guest session changed" card; no token after a deliberate end, with the "ended" card. This closes the frozen-tab case: a tab that wakes and starts a write before hearing of a new guest cannot send it as that guest. The token is decoded, not verified. That is safe because the guard only ever withholds: the server still verifies every request it sends, and acts as exactly the user the guard compared. The guard never logs or keeps the token or the user. One copy changes: with the network down while the browser reports online, and the access token truly expired, a request now shows the session-expired copy instead of the connection copy; reloading once the network is back keeps the guest.

## 3. Data flow

**Reads.** Load everything the board needs on entry: tasks, team members, labels, and the three join and child tables needed for cards (assignees, task labels, subtask counts). A guest's board is small, so it is loaded whole and filtered in the browser, which makes search and filters instant. Comments and activity are loaded per task when its drawer opens. Every list is read through one reader, `src/features/board/data/readAll.ts`, in pages ordered by a key that never changes, each after the key of the last row of the one before, so the API's row cap never cuts a list short and a row deleted meanwhile cannot make a later page skip one: tasks, members, labels, subtasks, comments and activity by id, and the two join tables by their primary key (task, then member or label). Tasks are then put in column order (position, then id), and members and labels oldest first (then id). A failed page, or more than 20 pages, fails the read with fixed copy and no partial list. Each page carries the 15-second deadline and the query's abort signal, so a page that never answers fails the read with the connection copy and a cancelled fetch stops its request. Past the row cap a list takes several requests, so another tab's write between two pages can show a mix of before and after until the next refetch; this tab's own writes hold reads back.

**Query keys.** One factory in `src/lib/queryKeys.ts`, for example `['tasks']`, `['task', id, 'comments']`, `['task', id, 'activity']`.

**Writes.** One pattern for every mutation:

| Step | What happens |
| --- | --- |
| `onMutate` | Cancel in-flight fetches for the affected keys, snapshot the cache, write the new state into the cache |
| request | Send the change through supabase-js |
| `onError` | Restore the snapshot, report the failure through `reportSaveFailure` (below) |
| `onSettled` | Invalidate the affected keys. Also invalidate the task's activity, since triggers add rows the client did not write (no trigger records a comment, so sending one does not) |

**Write deadline.** Task writes are sent one after another, so a request that never answers would hold back every write behind it. Each task write request (create, its read-back, a move and each re-space update) carries an `AbortSignal` that fires after `WRITE_TIMEOUT_MS` (15 seconds, in `src/lib/withDeadline.ts`, the one deadline every data layer uses); the timer is cleared however the request ends. supabase-js reports the abort as status 0 with no code, so it takes the offline path: rollback, the connection toast with Retry, and the next queued write is sent. A write that timed out may still have been saved; Retry copes, since a move re-plans absolute positions and a create reads its id back on a duplicate. Reads carry the same deadline, per page (see Reads).

**Delete with Undo.** Delete departs from the `onMutate` step above (decision D19). Deleting hides the task from the board at once and shows a toast with Undo, but leaves the row in the cache, so Undo shows it again exactly where it was and a refetch during the wait cannot bring it back. The delete is sent, through the task write key, scope and deadline, when the toast goes without Undo: it expires, is dismissed, or is pushed out by newer toasts. Leaving the board within the app sends every waiting delete at once. A delete that matches no row counts as done, and only then are the task's unsent comments let go; a failed one shows the card again with Retry, its unsent comments still with it. A write for the same task still in the queue runs first; if it fails while the task is waiting to be deleted, it is quiet, like a stale write. A `?task=` naming a task waiting to be deleted counts as not found. Reloading or closing the tab during the wait keeps the task, the safe direction, and the leave-page prompt counts waiting deletes as unsaved.

**Sample board.** "Load sample board" (D15) is one task write: every sample row is shown at once and all are inserted in one request with ids chosen in the browser, so a Retry after a lost answer reads them back instead of adding them twice. It does nothing while a load is under way or once the board has a task (tasks waiting to be deleted count as gone), and its Retry goes through the same checks. Before inserting it asks the server whether the guest has any task, so a board filled in another tab is refetched rather than loaded twice. Which tasks came from the sample is kept in `localStorage`, per guest, as a short list of ids (no database column); the "Demo data" tag shows while one of them is on the board, and the list shrinks as they are deleted. Without storage there is simply no tag.

**Leaving with unsaved writes.** While any task write is unfinished (sending, waiting its turn, or paused offline), the app asks before the tab is closed or reloaded, on every route, through a `beforeunload` handler (`useUnsavedWritesWarning`, called once in the root layout beside the query client). It calls `preventDefault()` and sets `returnValue` for older browsers. The browser shows its own wording. The handler is removed as soon as no task write is pending.

New rows get their `id` from `crypto.randomUUID()` in the browser, so an optimistic row and the saved row share an id and there is nothing to reconcile.

**Validation.** Zod schemas validate form input before a request and mirror the database's `check` constraints (title 1 to 200 characters, the status and priority sets). The database remains the authority. Text the database cannot store at all (U+0000, or a lone surrogate) is refused the same way in every field that takes text: task titles and descriptions, member and label names, subtask titles and comments. The field keeps the text, nothing is sent, and the field says "This text has a character that can't be saved. Remove it, then try again." (`src/lib/storable.ts`; `checkName` applies it to names, and the write schemas refuse it again).

**Types.** `src/types/database.ts` is generated from the schema with the Supabase CLI and passed to `createClient<Database>()`. Never hand-edit it.

## 4. Ordering and drag and drop

Each task has a `position` (double precision). Within a column, cards sort by `position` ascending.

| Drop | New position |
| --- | --- |
| Into an empty column | `1000` |
| At the top | first card's position minus `1000` |
| At the bottom | last card's position plus `1000` |
| Between two cards | the midpoint of the two |

A move therefore writes one row: `status` and `position` together. If the gap between two neighbors becomes smaller than `1e-6`, re-space that column in steps of `1000`: one position update per card whose position changes, sent together, with the moved card's update first. If any of them fails, the cache is restored and the board refetches at once to show what the server holds; Retry sends the same set again, so the column converges. The functions that compute this live in `src/lib/position.ts` and are unit tested.

Drag and drop uses dnd kit's `@dnd-kit/core` and `@dnd-kit/sortable`: one `DndContext`, one `SortableContext` per column, a `DragOverlay` for the lifted card, pointer, touch (with a press delay so scrolling still works), and keyboard sensors, and live-region announcements written for this board ("Moved Fix login bug to In Review, position 2 of 4"). The arrow buttons on each card and the Status menu in the drawer are the non-drag paths.

## 5. Routing and URL state

Three routes: `/` (Board), `/insights`, and `/sign-in` (only reached after ending a session). Search text, filters, and the open task are kept in the URL query string, so a refresh or a shared link restores the same view and the browser's Back button closes the drawer. Typing in the title filter replaces the history entry; a quick filter or Clear pushes one, so Back undoes it. `useBoardFilters` writes with `flushSync`, so the title field never waits on a deferred router update. The command menu is mounted once inside the chrome after the guest session exists; it acts on the board through the same URL, going to the board first from another page.

## 6. Errors and offline

| Failure | Response |
| --- | --- |
| Session cannot be created | Full-page card with the reason and Retry |
| Board fails to load | Inline error inside the board pane with Reload |
| A save fails | Roll back, toast with Retry |
| Typed text is refused (empty, too long, a character that can't be saved) | Nothing is sent and the text stays. The reason shows under the field, tied to it by `aria-describedby` and `aria-invalid`, and `FieldError` says it once through an always-mounted polite region |
| A failure the open drawer already says in its own words (its inline alert, the comment composer) | The toast still shows, with Retry, but without a live role, so it is heard once |
| Offline | A persistent banner. Writes are paused by TanStack Query and resume on reconnect |
| A render error | An error boundary per route with a reload action |

Errors are never swallowed and never shown as raw database messages.

**One failure path.** Every write reports a failure through `reportSaveFailure` (`src/features/board/data/saveFailures.ts`): field saves, moves, creates, deletes, the sample board, member, label and join writes, subtask writes and comments. It shows the toast with the failure's fixed copy and, for a write made from a task's drawer, the same message in the drawer, where the toast cannot be reached. One Retry serves both and runs once, so a double click, or the toast and the drawer together, never sends twice. It is announced once: while the drawer shows the task's failure, the toast is shown but not announced, since the drawer's alert says it; it stays up for when the drawer closes. A failure that leaves the drawer's words as they were (the same copy again, or a notice behind a failure with Retry) is announced by its toast. A failure Retry cannot fix (the task is gone, a name is taken) is a notice with no Retry; in the drawer it closes with the drawer. A comment's failure is said in the toast and, with its text, at the composer, not as a second alert. A write that fails while its card is waiting to be deleted says nothing then; Undo says it was not saved.

**Retry checks the server first.** A field write's Retry, from the toast or the drawer, first reads the row by id (`retryAfterCheck`, `src/features/board/data/retryCheck.ts`), so a Retry pressed long after its failure cannot put an old value over one saved since. Field by field: where it already holds the value the change was sending (a save that timed out but landed), that value is shown and nothing is sent; where it still holds a value the change was made from, the change is sent again. "Made from" covers this tab's own chain of edits: an edit made while an earlier edit of the same field was still out started from that edit's unsaved value, so it also counts every value the edits still out when it started were made from (`editChains`), and two quick picks that both fail are not mistaken for a change elsewhere. An earlier edit that saved ends that: the server then held its value, so the values before it no longer count, and another tab putting one of them back is a change elsewhere; anything else was changed elsewhere, so it is shown, nothing is sent for it, and a notice says "This was changed elsewhere, so your change was not saved.", with no Retry. A row gone takes the write's "no longer exists" path; a read that fails sends nothing and says the usual connection copy with its Retry. A field edited again in this tab while the read is out belongs to that edit: it is neither sent nor said. This covers task fields, subtask titles, check marks and moves, and member and label names and colors. A subtask move compares the row's place rather than its number: it is still where it was if it has the same number, or the same two neighbours among the rows both sides know (a re-space elsewhere keeps the order, not the numbers); it counts as saved only with the move's neighbours, since its own number can land while the rest of a re-space failed; and a Retry places it among the rows as just read and plans its write from them too: their numbers replace this tab's, except for rows another of this tab's moves is still placing, so a stale number here can't call for a re-space. Adds, removes and assignments are not checked: a row or a link is either there or not, so the server can only hold the state the change was made from or the one it was sending, and sending one again changes nothing. A board move's Retry lives only in its short-lived toast and is not checked either. The read sends only the id and column names. The read and the write are two requests, so a change saved elsewhere between them is still overwritten.

## 7. Performance

- Fonts are self-hosted and preloaded. No layout shift on load.
- The glyph background is one canvas with `pointer-events: none`, paused when the tab is hidden, and a single static frame under reduced motion. If dragging drops below 60 frames per second, lower the background's frame rate first.
- `backdrop-filter` is limited to panes and floating layers. Cards are solid.
- Routes are code-split, so the Insights page does not weigh on the board. React, the router, Supabase and zod each have their own chunk (`vite.config.ts`), which keeps the entry near 230 kB and lets them stay cached across releases. The build fails if any JavaScript chunk passes 500 kB. Known limit: the Supabase client brings its realtime and storage code (about 80 kB) though the app uses neither; dropping it means building the client from its auth and database parts instead of `createClient`.
- The board is the first page of every first visit, so the built `index.html` fetches its chunk, the chunks only it needs and its CSS with the entry (`modulepreload` and style `preload` hints written by `vite.config.ts`), instead of after the entry has run. They stay separate chunks, the CSS is applied only when the board loads, and the Insights and Sign in pages are not preloaded. The same build adds a `preconnect` to the database's origin, taken from `VITE_SUPABASE_URL`, so the first sign-in request does not also open the connection; without a valid URL there is no hint. Until the first page's chunk has loaded the page is blank, as the router renders nothing before its lazy route resolves; the root route names that blank as its `hydrateFallbackElement`.

## 8. Testing strategy

| Layer | Tool | What it proves |
| --- | --- | --- |
| Database | `supabase/tests/isolation.sql`, twenty-five checks | Guests cannot read or change each other's data, the activity log cannot be written by a client, anonymous-key requests with no session get nothing; since 0002 also that subtasks and comments accept only the columns the app writes, the history triggers record subtask renames and named removals, the description cap holds, no function but `ping` is callable by a client, and deleting a guest removes everything they own |
| Logic | Vitest | Position math, due-date urgency, filter predicates, quick answers |
| App | Playwright, on desktop, phone (Pixel 7) and tablet (768 × 1024 with touch) | First visit creates a session and shows the board, create, drag, refresh and the change persisted, keyboard move, a failed save rolls back, touch targets, no sideways scrolling, reduced motion, the mockup's measured values |
| Keyboard | Playwright, `keyboard.spec.ts` | The whole app from a first visit to a new guest by keys alone, with focus checked after every step: where it is, that it is drawn, and that nothing covers it |
| Screen reader | Playwright, `screenReader.spec.ts` | In create, move and comment, every control has a role and a name, dialogs are named, nothing hidden is focusable, and each result is announced once, a failed save or comment and a refused field included |
| Contrast | Playwright, `contrast.spec.ts` | Every text and essential-icon colour clears 4.5:1 or 3:1 over the darkest and lightest backdrop (design system section 9) |
| Accessibility | axe via Playwright, `axe.spec.ts`, on all three sizes | No serious or critical WCAG 2.2 A or AA violation on the board (with tasks, empty, loading, load error, no results, offline, reduced motion), the drawer (every section, a save error, a failed comment with a field error, the status menu, date popover, assignee picker and label editor), the command menu, the sidebar with Team (expanded, collapsed, phone drawer, a refused name), the session confirmation, Insights, Sign in and its failure, both second-tab cards and the Undo toast. It reads each state once animations finish. Lesser findings are attached to the report. The one exception, a contrast misread of stacked glass, is commented in the spec |

CI runs typecheck, lint, the unit tests, the build and the whole end-to-end suite on Chromium, and keeps the report when a run fails. The end-to-end suite needs no Supabase project and no network. Playwright builds the app with fake settings (a reserved `.test` domain and a fake publishable key), and `tests/e2e/fixtures.ts` answers the Supabase endpoints the tests use. Any request it does not answer fails the test.

## 9. Deployment

Vercel builds the static app from `main`. The two environment variables are set in the Vercel project. A `vercel.json` rewrite sends every path to `index.html` so deep links work. Supabase pauses free projects after about a week without activity, so a scheduled GitHub Action calls the `public.ping()` function once a day to keep the demo awake. The URL and publishable key it needs are stored as repository secrets only to keep configuration in one place. Neither is confidential.

## 10. Options considered and rejected

| Option | Why not |
| --- | --- |
| Next.js | Every screen depends on a browser-held session, so server rendering would add a second auth path and no benefit |
| A custom API server | It would duplicate what RLS already enforces and add a secret to protect |
| `@dnd-kit/react` (the newer package) | Still pre-1.0 at the time of writing. The classic packages are stable and well documented |
| Native HTML drag and drop | No touch or keyboard support and no control over the animation |
| Redux or Zustand for server data | TanStack Query already owns caching, staleness, and rollback. Local UI state stays in React |
| Supabase Realtime | One guest per board means there is nobody to sync with. Noted as a next step |
| Integer `position` with renumbering | A move would rewrite many rows instead of one |
