# Build plan

Eight milestones, built in order. Each ends with a working, deployed app and a commit history that tells the story. Do not start a milestone until the one before it meets its definition of done.

After each milestone: update the Status column in the README's feature table, and tick the milestone here.

| # | Milestone | Status |
| --- | --- | --- |
| 0 | Foundation | Not started |
| 1 | The board | Not started |
| 2 | Tasks and states | Not started |
| 3 | Team and labels | Not started |
| 4 | Comments, activity, subtasks | Not started |
| 5 | Search, filters, summary, command menu | Not started |
| 6 | Insights and polish | Not started |
| 7 | Hardening and release | Not started |

Already in the repository: the schema, its isolation test, the design source, and the documentation.

## Milestone 0. Foundation

Goal: an empty, deployed shell that signs a guest in.

- Scaffold Vite, React, and TypeScript (strict) at the repository root. Keep the existing files.
- Add Tailwind 4, ESLint, Prettier, Vitest, Playwright, and the `npm` scripts listed in `CLAUDE.md`.
- `src/styles/tokens.css` with every token from `docs/design-system.md`. Self-host Geist and Geist Mono.
- `src/lib/supabase.ts` reading the two environment variables, failing with a clear on-screen message if either is missing.
- Generate `src/types/database.ts`.
- Session bootstrap as in `docs/architecture.md` section 2, including the failed-launch card.
- App shell: glyph field, sidebar, top bar, router with the three routes.
- GitHub Actions: `ci.yml` (typecheck, lint, unit tests, build) and `keep-alive.yml` (daily `ping`).
- Deploy to Vercel. Add `vercel.json` with the single-page rewrite.

**Done when:** the deployed URL shows the shell, a row appears in Supabase's Authentication users list marked anonymous, a refresh keeps the same user id, and CI is green.

## Milestone 1. The board

Goal: the core loop works and feels right.

- Load tasks. Four column wells with status square, name, and count.
- Task card as specified, with the fields that exist so far.
- Create a task from "New task" and from a column's "+": inserts "Untitled task", opens the drawer with the title selected.
- Drag and drop between and within columns with dnd kit: overlay, 40% source, column tint, accent drop line, neighbors slide.
- Fractional positions (`src/lib/position.ts`, unit tested).
- Optimistic move with rollback and a Retry toast.
- Keyboard dragging with custom announcements, and the arrow buttons on cards.
- Skeleton while loading. Empty-column text.

**Done when:** a task can be created, dragged to every column and reordered, and is in the same place after a refresh, on desktop and on a phone. A forced network failure visibly rolls the card back. A task can be moved with the keyboard alone.

## Milestone 2. Tasks and states

- Task drawer: title, Status menu, Priority control, Due date picker, Description. Autosave on blur with a quiet "Saved" indication.
- Due-date urgency on cards as in the design system.
- Delete with Undo.
- All states: first-visit empty board with "Load sample board", board load error with Reload, offline banner, route error boundary.
- The open task is in the URL. Back closes the drawer. Focus returns to the card.

**Done when:** every row of the "States" line in the README table can be demonstrated, and an overdue, a due-today, and a due-soon task each look different without relying on color.

## Milestone 3. Team and labels

- Team section in the sidebar: list, add member (name and color), rename, remove.
- Assignee multi-select in the drawer. Avatars on cards.
- Labels: create, rename, recolor, delete. Multi-select in the drawer with inline create. Up to two tags on a card then "+N".

**Done when:** a task can have several assignees and several labels, they show on the card, and removing a member or label updates every card.

## Milestone 4. Comments, activity, subtasks

- Comments: list in time order with timestamps, composer pinned to the drawer's bottom, Cmd or Ctrl + Enter to send, optimistic.
- Activity: read `task_activity`, render each kind as a sentence ("Moved from To Do to In Progress"), with relative time and the exact time on hover.
- Subtasks: add, check, rename, remove, reorder. Progress bar in the drawer and "3/5" on the card.

**Done when:** every change made in milestones 1 to 4 appears in the timeline without the client writing to `task_activity`.

## Milestone 5. Search, filters, summary, command menu

- "Filter by title" field, quick filters (All, Urgent and high, Due this week), assignee and label filters, Clear. All in the URL. "No tasks match these filters." state.
- Title-row summary: total, done, overdue, percent complete.
- Open tasks pane, Due ahead pane with the timeline, Work by label treemap (click to filter), Next up table.
- Command menu on Cmd or Ctrl + K: Actions, Quick answers (computed locally), Tasks, Go to.

**Done when:** each filter narrows the board and can be combined with the others, the numbers match the board at all times including after an optimistic move, and the whole command menu works from the keyboard.

## Milestone 6. Insights and polish

- Insights page: Flow, Completion, By label, Due next, Priority mix, Session. Widgets reorder by drag, order saved in `localStorage`, "Reset layout".
- Sign in page (reached after ending a session) and the confirmed "Start a new guest session".
- Motion pass against the design system: rim sweep, cursor edge light, drawer and popover timing, drop settle.
- Reduced-motion pass. `backdrop-filter` fallback.
- Phone pass at 390 px and tablet at 768 px.
- Compare each screen side by side with the mockup and close the gaps.

**Done when:** the app and the mockup are indistinguishable at a glance on the Board, drawer, and Insights, apart from the documented departures.

## Milestone 7. Hardening and release

- Accessibility: axe in Playwright with no serious violations, a full keyboard run-through, a screen reader run-through of create, move, and comment, contrast measured.
- End-to-end tests listed in `docs/architecture.md` section 8.
- Run `supabase/tests/isolation.sql` against the live project and record the result in `docs/data-model.md`.
- Two-browser check: two different guests see only their own boards.
- Lighthouse on the deployed URL. Fix anything under 90.
- Search the repository and its history for keys and secrets. Confirm `.env.local` was never committed.
- Remove unused code and dependencies.
- Screenshots into `docs/screenshots/`.
- Finalize the README: resolve and delete every `FINALIZE` comment, set every Status, regenerate the project tree, and rewrite "Known limits and next steps" from what is true.

**Done when:** a stranger can open the live link on a phone, use every feature in the README's table without instruction, and a reviewer can clone the repository and run it by following the README exactly.
