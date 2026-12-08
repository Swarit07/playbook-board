# Data model and security

The schema is one file, [`supabase/migrations/0001_initial_schema.sql`](../supabase/migrations/0001_initial_schema.sql). This document explains it.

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
| `description` | `text` | Optional |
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

`id`, `task_id`, `user_id`, `title`, `is_done`, `position`, `created_at`.

### `comments`

`id`, `task_id`, `user_id`, `body` (1 to 4000 characters), `created_at`.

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

Names are copied into `detail` so the history still reads correctly after a member or label is deleted. Reordering a card within a column is deliberately not logged.

## 3. Why these choices

| Choice | Reason |
| --- | --- |
| `text` with `check` instead of Postgres enums | Adding a value is a one-line constraint change, and generated TypeScript types stay simple |
| Assignees in a join table instead of one `assignee_id` column | A task can have several people |
| Comments and activity as separate tables | Comments are written by people and the log is written by the system. Different rules, different queries |
| `position` as a float | A move writes one row |
| `due_date` as `date` | "Due Friday" should mean Friday everywhere |

## 4. Row Level Security

RLS is enabled on all eight tables. Each of the seven client-writable tables has four policies, one per operation, all for the `authenticated` role:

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

### Composite foreign keys

Child rows reference `tasks (id, user_id)`, `team_members (id, user_id)`, and `labels (id, user_id)` using both columns. A row that points at another guest's task with your own `user_id` fails the foreign key. A row that copies the other guest's `user_id` fails the policy. Either mechanism alone would be enough. Having both means one mistake does not open a hole.

## 5. Triggers

| Trigger function | Does |
| --- | --- |
| `assign_task_number` | Before insert on `tasks`: takes a per-guest advisory lock, then sets `number` to that guest's highest number plus one. The lock prevents two simultaneous inserts from getting the same number |
| `set_updated_at` | Before update on `tasks` |
| `log_task_change` | After insert or update on `tasks`: writes one activity row per changed field |
| `log_assignee_change`, `log_label_change`, `log_subtask_change` | After insert or delete (and update for subtasks) on the child tables |

The logging functions are `security definer` with an empty `search_path` and every object schema-qualified, because the client has no insert privilege on `task_activity`. `execute` on them is revoked from client roles. They cannot be called directly through the API. When a whole task is deleted, the child-table triggers detect that the parent is gone and write nothing.

## 6. How isolation is proven

[`supabase/tests/isolation.sql`](../supabase/tests/isolation.sql) creates two guests inside a transaction, switches to the `authenticated` role with each guest's identity in turn, and asserts twelve things:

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
12. Deleting a task removes its children and history without errors.

It then rolls back. It passes on Postgres 16 using the small stand-in for Supabase's `auth` schema in `supabase/tests/local_stub.sql`.

It was also run against the live Supabase project on December 8, 2026: all twelve checks passed, and the transaction rolled back, leaving nothing behind.

## 7. Operational notes

- **Keep-alive.** `public.ping()` returns a constant and is callable without a session. A daily scheduled request keeps the free project from pausing.
- **Guest cleanup.** Anonymous users accumulate. The migration ends with a commented query that deletes anonymous users older than 30 days, to be run by hand from the SQL editor. Cascades remove their data.
- **Abuse.** Anonymous sign-ins are rate limited by Supabase per IP. There is no CAPTCHA and no per-guest row quota. Both are listed as next steps.
