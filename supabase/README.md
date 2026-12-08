# Database

Playbook's backend is a Supabase project: Postgres, anonymous Auth, and Row Level Security. There is no custom server.

| Path | What it is |
| --- | --- |
| `migrations/0001_initial_schema.sql` | The schema: tables, triggers, RLS policies, grants |
| `migrations/0002_tighten_grants_and_history.sql` | Column grants on subtasks and comments, history for subtask renames and member or label deletes, a 4000-character description cap, and a revoke on `rls_auto_enable()` |
| `tests/isolation.sql` | Twenty-five checks that one guest can never read or change another guest's data, and that the grants, triggers and cap behave |
| `tests/local_stub.sql` | A stand-in for Supabase's `auth` schema and its `rls_auto_enable()` function, so the files above can run on a plain local Postgres |

## Apply the schema to a Supabase project

1. In the Supabase dashboard, open Authentication, then Sign In / Providers, and turn on **Allow anonymous sign-ins**.
2. Open the SQL editor, paste the contents of `migrations/0001_initial_schema.sql`, and run it once. Then do the same with `migrations/0002_tighten_grants_and_history.sql`.

For a new project the Supabase CLI also works: `supabase link --project-ref <ref>` then `supabase db push`. Not for a project that already has 0001 from the SQL editor (below).

## Apply 0002 to a project that already has 0001

1. **Deploy the client first.** The deployed client works with or without 0002, but a client older than 0002 shows a subtask rename as "Updated the task", and loses the typed text of a description edit over 4000 characters when the database refuses it.
2. **Look at `rls_auto_enable` before applying.** In the SQL editor, run this read-only query:

   ```sql
   select p.oid::regprocedure as function, p.proowner::regrole as owner, current_user as applying_as,
          has_function_privilege('anon', p.oid, 'execute') as anon_can_call,
          has_function_privilege('authenticated', p.oid, 'execute') as authenticated_can_call
     from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname = 'rls_auto_enable';
   ```

   No rows means there is nothing to revoke. If `owner` is not `applying_as`, the revoke in 0002 may only warn: a role that is a member of the owner role can still revoke, so this query does not settle it. The warning in step 3 and check 21 in step 4 do. If the revoke did not take, apply it as the owner, or revoke as the owner afterwards.
3. **Apply.** Paste `migrations/0002_tighten_grants_and_history.sql` into the SQL editor and run it once. It is one transaction, so a failure changes nothing, and running it again changes nothing more. If the editor shows notices, read the output for a `WARNING` naming `rls_auto_enable`.
4. **Check.** Paste `tests/isolation.sql` and run it. It is required after applying 0002. A pass ends with one result row, `isolation: all 25 checks passed`; any failure stops the script with an error naming what failed. Check 21 names each function a client can still call: if it names `rls_auto_enable`, the revoke did not take; if it names another function, that is a separate problem to look at. Check 24 deletes the test's first guest from `auth.users`, inside the transaction that rolls back. If it fails with a permission error, the SQL editor's role may not delete from `auth.users`: that is a limit of the role running the test, not a gap in isolation, and the checks before it still hold. Run the test again after turning the project's automatic RLS setting off and on, which may create `rls_auto_enable` again with fresh grants.

The live project was updated this way on December 8, 2026: the client was deployed, then 0002 applied, then `isolation.sql` passed all twenty-five checks.

Do not use `supabase db push` for this. The project records 0001 under a timestamped name, not as `0001_initial_schema`, so the CLI would try to apply 0001 again and stop partway. To keep the CLI's history in step after applying 0002 by hand, `supabase migration repair --status applied 0002` records it without running it.

## Run the isolation test

Against a local Postgres 15 or newer (nothing is left behind, the test rolls back):

```bash
createdb playbook_test
psql playbook_test -v ON_ERROR_STOP=1 -f supabase/tests/local_stub.sql
psql playbook_test -v ON_ERROR_STOP=1 -f supabase/migrations/0001_initial_schema.sql
psql playbook_test -v ON_ERROR_STOP=1 -f supabase/migrations/0002_tighten_grants_and_history.sql
psql playbook_test -v ON_ERROR_STOP=1 -f supabase/tests/isolation.sql
```

A passing run prints twenty-five `ok` lines, then the row `isolation: all 25 checks passed`, and no error. Do not run `local_stub.sql` against a Supabase project.

Against the Supabase project itself: paste `tests/isolation.sql` into the SQL editor and run it. It runs in one transaction and rolls back. Its last check holds a lock on `tasks` until the rollback, so guests' task writes wait for the few moments the script takes.

## Keys

The frontend uses only the project URL and the **publishable** key. No secret or service-role key is used anywhere in this repository.
