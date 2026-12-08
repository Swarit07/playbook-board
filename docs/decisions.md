# Decisions

Each entry gives the context, the decision, and what it costs. Add a new entry whenever a choice is made that a reviewer might question.

<!-- FINALIZE: add entries for decisions made during the build, and correct any entry the build proved wrong. -->

## Architecture

### D1. The browser talks to Supabase directly

**Context.** A task board is create, read, update, and delete on rows a single user owns.
**Decision.** No custom API. The client uses supabase-js, and Postgres Row Level Security decides access.
**Cost.** Rules that must not be trusted to the client cannot live in application code. They are in policies, constraints, and triggers, which are harder to unit test than a function. The isolation test exists for that reason.

### D2. A client-only Vite app

**Context.** The session lives in the browser. Nothing can be rendered for a guest before the browser has signed in.
**Decision.** Vite with React, deployed as static files.
**Cost.** No server rendering and a brief skeleton on first load. Acceptable for an app behind a session.

### D3. TanStack Query owns server data

**Decision.** All remote data is read and written through TanStack Query, with one optimistic-update pattern. Local UI state (open menus, drag state) stays in React state. Filters live in the URL.
**Cost.** Optimistic code is written per mutation. The shared pattern keeps that small.

### D4. dnd kit classic packages

**Context.** Drag and drop must work with pointer, touch, and keyboard, and animate neighbors.
**Decision.** `@dnd-kit/core` and `@dnd-kit/sortable`. The newer `@dnd-kit/react` was pre-1.0 when this was built.
**Cost.** A migration later if the newer package becomes the standard.

### D5. Base UI primitives with custom styling

**Decision.** Dialogs, menus, popovers, and tooltips come from Base UI for focus management and semantics. Every visual is written for this design.
**Cost.** More styling work than a pre-styled kit, which is the point: the interface should not look like a kit.

### D21. React Router in data mode

**Context.** Three routes, all rendered in the browser (D2). Each page should load as its own chunk and fail on its own without taking the chrome down.
**Decision.** React Router with `createBrowserRouter` and `RouterProvider` (data mode). Route `lazy` splits each page into its own chunk, and a route `ErrorBoundary` gives every page its own error card with Reload. Framework mode was rejected because it brings server rendering and file-based routes the app does not use. Declarative mode was rejected because it has neither route-level lazy loading nor error boundaries. TanStack Router was rejected: its typed routes and search params are attractive, but for three routes it adds a second router API to learn. Wouter was rejected for having no lazy routes or error boundaries.
**Cost.** Search params are untyped strings, so the filter code parses and validates them itself.

## Data

### D6. The activity log is written by database triggers

**Context.** A history is only useful if it is complete and cannot be faked.
**Decision.** Triggers on `tasks` and its child tables write `task_activity`. The client has `select` only.
**Cost.** More SQL, and `security definer` functions that must be written carefully (empty `search_path`, execute revoked).

### D7. Many assignees per task

**Decision.** A `task_assignees` join table rather than one `assignee_id` column.
**Cost.** One more table, set of policies, and query.

### D8. Composite foreign keys as a second lock

**Decision.** Child rows reference `(task_id, user_id)` together, so cross-guest links are impossible even if a policy were wrong.
**Cost.** `user_id` is repeated on every child row.

### D9. Fractional positions

**Decision.** `position` is a float. A dropped card takes the midpoint of its neighbors.
**Cost.** After many moves into the same gap the column needs re-spacing. The client does this in one batch when a gap gets too small.

### D10. Four priorities, stored as `low`, `normal`, `high`, `urgent`

**Context.** The design uses a fourth level, Urgent, and shows the second as "Medium".
**Decision.** Store `normal` and display "Medium". Add `urgent`.
**Cost.** A stored value and its label differ by one word. The mapping is in one place.

### D11. Per-guest task numbers

**Decision.** A trigger assigns `number` under a per-guest advisory lock, giving keys such as PB-14.
**Cost.** A lock per insert, scoped to one guest, so it never blocks anyone else. Numbers are not reused after a delete.

### D12. Load the whole board, filter in the browser

**Context.** One guest's board is tens or hundreds of tasks.
**Decision.** Fetch all tasks once. Search and filters run locally and feel instant.
**Cost.** This would not scale to very large boards. Pagination or server-side search would be the change.
**Filters.** The filters live in the URL beside the open task, so a reload or a shared link restores the view. The two quick filters leave Done tasks out, as the mockup does: they point at work still to do. "Due this week" runs from today to Saturday, since weeks run Sunday to Saturday, as the date picker shows them. The summary line and the panes describe the whole board, not the filtered view, as the mockup's counts do; only the columns follow the filters. Each quick filter's count is that filter alone over the whole board, so the numbers hold still while the search or another filter changes. A drop while filtered lands directly below the card it was dropped under in the full column, and a new task the filters would hide stays on the board until its drawer closes.

### D25. Descriptions capped at 4000 characters by a trigger

**Context.** Descriptions had no length limit in the database or the app. Guests may already have longer ones saved.
**Decision.** 4000 characters, the same as a comment body, the longest prose the app accepts. A `before insert or update of description` trigger refuses only a description that is new or changed and over the cap, rather than a check constraint, which Postgres re-checks on every update of the row even when added `not valid`. The browser counts the same way, code points of the text as sent, untrimmed, and keeps an over-long edit in the field with the reason under it. A description saved before the cap shows in full and stays editable.
**Cost.** A rule that lives in a function rather than in the table's definition, and older rows that may stay longer than the cap until their description is next changed.

### D26. What the activity timeline records

**Context.** Every change to a task should show in its history, without noise.
**Decision.** Recorded: changes to a task's fields, its assignees and labels (including a member or label deleted from the board, by name), and adding, renaming, checking and removing subtasks. Not recorded: reordering a card within its column or a subtask within its task, comments, which already show in the timeline, and adding, renaming or recoloring a member or label, which changes no task. A client shows a kind it does not know as "Updated the task", so the database can add a kind before the client that names it is deployed.
**Cost.** Reorders leave no trace in a task's history.

## Product

### D13. No sign-in gate

**Decision.** The first visit creates a guest session automatically and opens the board. The Sign in screen appears only after a guest ends their session.
**Cost.** A guest who clears their browser data loses access to their board. Linking an email is the first next step.

### D14. "Start a new guest session" instead of "Sign out"

**Context.** Signing out of an anonymous account abandons its data for good.
**Decision.** Name the action for what it does and confirm it. Changes still saving are dropped rather than waited for: the board they belong to is being left, and waiting would trap a guest who wants out. The confirmation says so.

### D15. Start empty, offer a sample board

**Decision.** A new guest sees an empty board with "Add your first task" and "Load sample board". A "Demo data" tag is shown only while sample tasks are present.
**Cost.** The first impression depends on one click. The empty state is designed to make that click obvious.
**Two tabs.** Before loading, the server is asked whether the guest already has tasks, so a board filled in another tab is left alone. Two tabs clicking "Load sample board" in the same moment can still both load it; that is tolerated, since nothing is lost and the extra tasks can be deleted.

### D16. Quick answers are computed locally

**Context.** The command menu can answer questions such as "What is overdue?".
**Decision.** Answers are computed from the board data in the browser. There is no AI model, no API key, and no cost. The interface does not suggest otherwise.
**Cost.** Only a fixed set of questions can be answered.

### D17. Subtasks and an Insights page beyond the core board

**Decision.** Both are built because the design depends on them: subtask progress is on every card, and Insights gives the summary numbers room. Insights widget order is saved in `localStorage`, not the database.
**Cost.** More surface to finish. They are scheduled after the core board and the team, label, comment, and activity features.

### D18. Dark theme only

**Decision.** One finished theme.
**Cost.** No light option for people who prefer it. Contrast is checked against WCAG AA so the dark theme is readable for everyone.

### D19. Delete without a confirmation dialog

**Decision.** Deleting a task removes it at once and shows a toast with Undo. The delete request is sent when the toast expires.
**Cost.** Closing the tab before the toast expires leaves the task in place, which is the safe direction.

**Undo by keyboard.** The Undo toast stays 10 seconds, not the 4.5 of other toasts, and Ctrl or ⌘+Z runs it while it shows, unless the keys are going into a text field, where they undo typing. Reaching the toast by Tab took 11 presses from where focus lands after a delete, too many for 4.5 seconds (WCAG 2.2.1). The shortcut is named on the Undo button and shown as a key beside it where there is a keyboard. Hover and focus still pause it, and the delete is still sent when the toast goes, so a longer toast only delays that request.

### D20. No CAPTCHA and no quotas

**Decision.** Rely on Supabase's rate limit for anonymous sign-ins.
**Cost.** A script could create guests up to that limit. CAPTCHA (Turnstile) and per-guest row limits are next steps.

### D22. Unknown paths go to the board

**Context.** The app has three routes and nothing worth a "not found" page.
**Decision.** Any other path redirects to `/`, replacing the history entry so Back does not return to it.
**Cost.** A mistyped link loses its path without saying so.

### D23. Lit glyphs capped at 0.55, below the mockup's 0.75

**Context.** In the mockup, glyphs lit by a glow, the pointer trail, a ripple, or a sparkle reach 0.75 opacity where those lights overlap. The page title is the one piece of text that sits on the bare canvas. Over a glyph lit to 0.75 it falls to 2.15:1, under the 3:1 that large text needs.
**Decision.** The resting field stays at 3 to 6%. Lit glyphs may be brighter but never above `--glyph-lit-max`, set to 0.55. At that cap the title keeps 3.7:1 over a lit glyph and 3.1:1 over a sparkle. Each light peaks at or below 0.55 on its own, so the cap only clips overlapping lights. An end-to-end test reads the real tokens and fails if the title drops below 3:1.
**Cost.** Where lights overlap, the field is a little dimmer than in the mockup. Raising the cap means fixing the title's contrast some other way.

### D24. Phone performance of 86 accepted

**Context.** The build plan asks for 90 or more in every Lighthouse category. On the deployed app (Lighthouse 13.7.0, Dec 8, 2026) every category scores 100 on phone and desktop except performance: 99 on desktop, 86 on phone. The largest text on a first visit paints only after the guest sign-up and the board's first reads, so the phone's largest contentful paint is 4.1 to 4.3 s even with the board's code and the database connection requested with the page.
**Decision.** Accept 86 and record it, rather than change the session start or the data layer late in the build.
**Cost.** A first visit on a slow phone waits a few seconds for board content. Showing a new guest's empty board without the reads, and starting sign-up while the board's code loads, are the next steps.

## Departures from the mockup

The mockup in `design/` decides how the app looks. In these places the app intentionally behaves differently.

| Mockup | App | Why |
| --- | --- | --- |
| First column is "Backlog" | "To Do" | The board's stages are To Do, In Progress, In Review, Done |
| A sign-in screen before the board | Automatic guest session (D13) | Nobody should have to do anything to start |
| "Sign out" | "Start a new guest session", confirmed (D14) | Honest about the consequence |
| "Send magic link" by email | Not in the first version | Listed as a next step |
| One label per task | Several. Cards show two tags then "+N" | Tasks often belong to more than one category |
| No people | Team section in the sidebar, Assignees in the drawer, avatars on cards | Work needs owners |
| The collapsed sidebar is a rail of icons | The Team section shows in the expanded sidebar and the phone drawer, not on the collapsed rail | The rail has no room for names or the add form |
| No comments | Comments section in the drawer with a pinned composer | |
| No comments | A comment that failed to send stays above the composer, with Retry and Discard, through closing and reopening the drawer; new typing in the composer is left alone | Nothing typed is lost to a failed save |
| Due dates only turn amber | Overdue, today, and soon each have a color, an icon, and a word | Urgency must not rely on color alone |
| Due date typed as text | A date picker storing a real date | |
| No error or offline states | Designed for launch, load, save, and offline | |
| Browser-native drag | dnd kit, with the same visuals (D4) | Touch and keyboard support |
| "Ask Playbook" with a thinking animation | "Quick answers", shown immediately (D16) | Does not imply an AI model |
| Sample tasks always present | Empty start with "Load sample board" (D15) | Each guest's board is really theirs |
| A "Boards" list | A "Boards" heading with one row, "My board", and its open count; no "new board" | One board per guest |
| The board is named "Take-home sprint" | "My board", one name kept in one place, in the top bar, the sidebar and over the Insights title | A guest's own board, not a sample project |
| Insights has its own top bar with pill links | Insights uses the same sidebar and top bar as the board | One navigation model on every page, and the same drawer on phones |
| The drawer's property labels are 80px wide | 64px | Leaves room for the four priority choices on one line |
| Due ahead marks sit on one line; Next up's Due column is 64px | Marks stack in lanes when dates are close, as many lanes as the well has room for, then "and N more" in the legend; the Due column is 80px | Close dates stay readable, no mark is cut by the well's edge, and "Today" and "Overdue" fit without clipping |
| Due next lists as many rows as fit | Five rows, then "and N more" | The widget keeps one height whatever the board holds |
| Insights widgets are dragged freely with mixed widths | A fixed grid; widgets reorder by keyboard or pointer, with Reset layout | Every layout stays aligned on every screen size, and reordering works without a pointer |
| "Plan my next 3 tasks" | "What should I do next?" | It lists the next tasks; it does not plan anything (D16) |
| Toasts fade and rise in and out (design system section 6) | Toasts fade and rise in, and fade out in 150 ms without the rise; while leaving a toast is silent and inert | Leaving no longer snaps, and a leaving toast can't be pressed, so its Undo or Retry never runs after it has gone |
| The command menu fades in with a rim sweep | It appears and closes at once, with no sweep | A surface opened many times a day, mostly by ⌘K, does not animate |
| Popovers fade in with a 6 px rise | They fade in and grow from 0.96 out of their trigger | A fixed rise moves a popover below its trigger away from it; growing from the trigger is right on every side |
| The sidebar collapses over 200 ms | It collapses at once on desktop | Animating its width reflows the whole board on every frame |
| Insights widgets enter over 500 ms and bars grow over 900 ms | 300 ms with a 30 ms stagger, and 600 ms | A page people return to should not make its numbers wait |
| Card moves animate | Pointer and touch drags animate; keyboard moves land at once | Keyboard moves are repeated step by step, and a glide per press makes them feel slow |
| Title row summary: tasks, done, "need attention" | Total, done, overdue, percent complete | The build plan's summary. Overdue is a fact the board can show; "need attention" is a judgement |
| Quick filters "Urgent & high" and "Due by Dec 11" | "Urgent and high" and "Due this week" | Plain sentence case, and the name says what the filter does ("Filters" above) |
| The active quick filter shows a tint and ring | The same, plus a check icon | The active choice is not shown by colour alone |
| The drawer's priority choices are text only, padding 9 | A priority meter before each word, padding 6 | Priority reads by shape as it does on the card, and all four still fit on one line beside the 64px labels |
| Subtask rows start with the checkbox | A reorder grip comes first | Subtasks reorder by pointer and keyboard, and the grip is the keyboard path |
| Sign in has a footer note on anonymous auth and row-level security | No note | It is a statement about privacy, and no privacy text goes in without the owner |
| The sidebar has a "Search ⌘K" row | The same on wider screens; on a phone, search is the top bar's icon only | On a phone the row would sit in the navigation drawer, which closes as the menu opens and would take focus with it |

The sample board's task wording in the mockup is placeholder text. The shipped sample board uses neutral product-team tasks.
