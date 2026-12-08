# Data model and security

The schema is two files, applied in order: [`0001_initial_schema.sql`](../supabase/migrations/0001_initial_schema.sql) creates everything, and [`0002_tighten_grants_and_history.sql`](../supabase/migrations/0002_tighten_grants_and_history.sql) narrows the subtask and comment grants, fills two gaps in the history, and caps descriptions. This document describes the schema with both applied.

## 1. Who a "user" is

Supabase anonymous sign-in creates a real row in `auth.users` and issues a normal session. The guest uses the Postgres role `authenticated`, and their token carries `is_anonymous: true`. Requests without a session use the role `anon`, which is granted nothing on these tables.

Every table has `user_id uuid not null default auth.uid() references auth.users (id) on delete cascade`. The client never sends `user_id`. Deleting a guest removes everything they own.

## 2. Tables

### `tasks`

| Column | Type | Notes |
| --- | --- | --- |
| `id` | `uuid` | Primary key, `gen_random_uuid()` default. The client may supply it for optimistic inserts |
| `user_id` | `uuid` | Owner |
| `number` | `integer` | Per-guest running number for keys such as PB-14. Set by trigger. Unique with `user_id` |
| `title` | `text` | Trimmed length 1 to 200 |
| `description` | `text` | Optional. A new or changed description is at most 4000 characters (section 5) |
| `status` | `text` | `todo`, `in_progress`, `in_review`, `done`. Default `todo` |
| `priority` | `text` | `low`, `normal`, `high`, `urgent`. Default `normal`. Shown as Low, Medium, High, Urgent |
| `due_date` | `date` | Optional. A calendar date, not a moment, so it never shifts with time zones |
| `position` | `double precision` | Order within a column |
| `created_at`, `updated_at` | `timestamptz` | `updated_at` is maintained by trigger |

`unique (id, user_id)` exists so child tables can reference both columns together (section 4).

### `team_members`

`id`, `user_id`, `name` (1 to 60 characters), `color`, `created_at`. Members are records a guest creates to assign work to. They are not accounts.

### `labels`

`id`, `user_id`, `name` (1 to 40 characters), `color` (one of `violet`, `gray`, `orange`, `green`, `amber`, `blue`), `created_at`. A unique index on `(user_id, lower(name))` stops "Bug" and "bug" from both existing.

### `task_assignees` and `task_labels`

Join tables. Primary key `(task_id, member_id)` and `(task_id, label_id)`. Both carry `user_id`.

### `subtasks`

`id`, `task_id`, `user_id`, `title` (1 to 200 characters), `is_done`, `position`, `created_at`. A guest may insert only `id`, `task_id`, `title` and `position`, and update only `title`, `is_done` and `position` (section 4).

### `comments`

`id`, `task_id`, `user_id`, `body` (1 to 4000 characters), `created_at`. A guest may insert only `id`, `task_id` and `body`. Comments are never edited or deleted, except with their task.

### `task_activity`

`id` (`bigint` identity, so ordering is exact), `task_id`, `user_id`, `kind`, `detail` (`jsonb`), `created_at`.

| `kind` | `detail` |
| --- | --- |
| `created` | |
| `status_changed`, `priority_changed`, `due_date_changed`, `title_changed` | `{ "from", "to" }` |
| `description_changed` | |
| `assignee_added`, `assignee_removed` | `{ "member_id", "name" }` |
| `label_added`, `label_removed` | `{ "label_id", "name" }` |
| `subtask_added`, `subtask_removed`, `subtask_checked`, `subtask_unchecked` | `{ "title" }` |
| `subtask_renamed` | `{ "from", "to" }` (since 0002) |

Names are copied into `detail` so the history still reads correctly after a member or label is renamed or deleted. Deleting a member or label records `assignee_removed` or `label_removed`, with its name, on every task it was on (since 0002; rows written before 0002 for such a delete have no name, and the timeline says "a team member" or "a label").

Not logged, deliberately: reordering a card within its column or a subtask within its task (noise), comments (they have their own section in the drawer, beside the activity), and adding, renaming or recoloring a member or label (it is not a change to any task). A client that meets a kind it does not know shows "Updated the task".

## 3. Why these choices

| Choice | Reason |
| --- | --- |
| `text` with `check` instead of Postgres enums | Adding a value is a one-line constraint change, and generated TypeScript types stay simple |
| Assignees in a join table instead of one `assignee_id` column | A task can have several people |
| Comments and activity as separate tables | Comments are written by people and the log is written by the system. Different rules, different queries |
| `position` as a float | A move writes one row |
| `due_date` as `date` | "Due Friday" should mean Friday everywhere |

## 4. Row Level Security

RLS is enabled on all eight tables. Each of the six client-writable tables other than `comments` has four policies, one per operation, all for the `authenticated` role. `comments` has two, read and insert:

```sql
create policy "tasks: read own" on public.tasks
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "tasks: insert own" on public.tasks
  for insert to authenticated
  with check ((select auth.uid()) = user_id);
-- update: both `using` and `with check`. delete: `using`.
```

Details that matter:

- **`(select auth.uid())`** rather than a bare call lets Postgres evaluate it once per statement instead of once per row.
- **`to authenticated`** means the policies are not even considered for requests without a session.
- **An index on `user_id`** on every table keeps the policy check cheap.
- **Update policies have `with check`**, so a guest cannot reassign a row to someone else.
- **Grants are explicit.** All privileges are revoked from `anon` and `authenticated`, then only what is needed is granted back. `task_activity` gets `select` only.
- **Column grants on subtasks and comments** (since 0002). `subtasks`: insert `(id, task_id, title, position)`, update `(title, is_done, position)`, select and delete. `comments`: insert `(id, task_id, body)` and select. A guest cannot move a subtask or comment to another of their tasks or set `created_at`; defaults fill `user_id`, `created_at` and `is_done`. Deleting a task still removes its subtasks and comments, because a cascade runs as the table's owner.
- **No callable function but `ping`.** Every trigger function has `execute` revoked from client roles. Supabase may also create `public.rls_auto_enable()`, a `security definer` function executable by both client roles; 0002 revokes that, for every version of it, and warns, naming the owner, if a revoke did not take. Its event trigger still fires.

### Composite foreign keys

Child rows reference `tasks (id, user_id)`, `team_members (id, user_id)`, and `labels (id, user_id)` using both columns. A row that points at another guest's task with your own `user_id` fails the foreign key. A row that copies the other guest's `user_id` fails the policy. Either mechanism alone would be enough. Having both means one mistake does not open a hole.

## 5. Triggers

| Trigger function | Does |
| --- | --- |
| `assign_task_number` | Before insert on `tasks`: takes a per-guest advisory lock, then sets `number` to that guest's highest number plus one. The lock prevents two simultaneous inserts from getting the same number |
| `set_updated_at` | Before update on `tasks` |
| `log_task_change` | After insert or update on `tasks`: writes one activity row per changed field |
| `log_assignee_change`, `log_label_change`, `log_subtask_change` | After insert or delete (and update for subtasks) on the child tables. A removal whose member or label is already gone writes nothing: the trigger below recorded it |
| `log_member_deleted`, `log_label_deleted` | Before delete on `team_members` and `labels`: record the removal from every task while the name still exists. They return the row, so the delete goes ahead |
| `check_task_description` | Before insert, or update of `description`, on `tasks`: refuses (`23514`) a new or changed description over 4000 characters, counted as code points |

The logging functions are `security definer` with an empty `search_path` and every object schema-qualified, because the client has no insert privilege on `task_activity`. `execute` on them is revoked from client roles. They cannot be called directly through the API. When a whole task is deleted, the child-table triggers detect that the parent is gone and write nothing. `check_task_description` reads no table, so it runs with the caller's rights, also with an empty `search_path` and `execute` revoked.

**The description cap is a trigger, not a check constraint.** A check constraint is re-checked on every update of a row, even one added `not valid`, so a task saved before 0002 with a longer description could no longer be moved or retitled. The trigger checks only a description that is new or changed. Such a task keeps its text, every other field still saves, and a change to its description must end at 4000 characters or fewer. The browser applies the same cap, counting code points of the text as sent, untrimmed.

## 6. How isolation is proven

[`supabase/tests/isolation.sql`](../supabase/tests/isolation.sql) creates two guests inside a transaction, switches to the `authenticated` role with each guest's identity in turn, and asserts twenty-five things:

1. Creating tasks assigns per-guest numbers and writes activity rows.
2. A guest cannot write to the activity log.
3. The second guest sees none of the first guest's rows in any table.
4. The second guest's update or delete of the first guest's task changes nothing.
5. The second guest cannot insert a row owned by the first.
6. Cannot comment on the first guest's task.
7. Cannot attach their own label to the first guest's task.
8. Task numbers are per guest: the second guest's first task is also number 1.
9. A request with no session has no table access.
10. The keep-alive `ping()` works without a session.
11. After all of that, the first guest's data is untouched.
12. Deleting a task removes its children, comments included, and its history without errors.
13. Every subtask and comment write the app makes still works under the column grants.
14. Renaming a subtask is recorded once, with the old and new title.
15. Every column the app never writes is refused: a subtask's `task_id`, `user_id` or `created_at`, inserting `is_done`, `created_at` or `user_id`, and any comment update or delete.
16. The second guest cannot delete the first guest's member or label or rename their subtask, and none of it reaches the first guest's history.
17. A direct unassign is logged once.
18. Deleting a member deletes it (one row, then gone) and records its name on each task it was still on.
19. The same for a label.
20. A description of 4001 characters is refused on insert and update; 4000, 4000 emoji, and none are accepted.
21. No function in `public` but `ping` is callable by a client, including every version of `rls_auto_enable`.
22. Subtasks and comments grant exactly the columns above, comments have no update or delete privilege or policy, and `anon` has nothing.
23. Every table in `public` has Row Level Security.
24. Deleting a guest removes everything they own.
25. A description saved before the cap is kept, its task still saves, and changing it to more than 4000 characters is refused. This check disables the cap's trigger to plant such a row, which locks `tasks` until the rollback, so it runs last.

It then rolls back. It passes on Postgres 16 using the small stand-in for Supabase's `auth` schema and `rls_auto_enable` in `supabase/tests/local_stub.sql`.

It was run against the live Supabase project on December 8, 2026, after 0002 was applied: all twenty-five checks passed, and the transaction rolled back, leaving nothing behind.

## 7. Operational notes

- **Keep-alive.** `public.ping()` returns a constant and is callable without a session. A daily scheduled request keeps the free project from pausing.
- **Guest cleanup.** Anonymous users accumulate. The migration ends with a commented query that deletes anonymous users older than 30 days, to be run by hand from the SQL editor. Cascades remove their data.
- **Abuse.** Anonymous sign-ins are rate limited by Supabase per IP. There is no CAPTCHA and no per-guest row quota. Both are listed as next steps.
