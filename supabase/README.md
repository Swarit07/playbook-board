# Database

Playbook's backend is a Supabase project: Postgres, anonymous Auth, and Row Level Security. There is no custom server.

| Path | What it is |
| --- | --- |
| `migrations/0001_initial_schema.sql` | The whole schema: tables, triggers, RLS policies, grants |
| `tests/isolation.sql` | Twelve checks that one guest can never read or change another guest's data |
| `tests/local_stub.sql` | A stand-in for Supabase's `auth` schema, so the two files above can run on a plain local Postgres |

## Apply the schema to a Supabase project

1. In the Supabase dashboard, open Authentication, then Sign In / Providers, and turn on **Allow anonymous sign-ins**.
2. Open the SQL editor, paste the contents of `migrations/0001_initial_schema.sql`, and run it once.

With the Supabase CLI instead: `supabase link --project-ref <ref>` then `supabase db push`.

## Run the isolation test

Against a local Postgres 15 or newer (nothing is left behind, the test rolls back):

```bash
createdb playbook_test
psql playbook_test -v ON_ERROR_STOP=1 -f supabase/tests/local_stub.sql
psql playbook_test -v ON_ERROR_STOP=1 -f supabase/migrations/0001_initial_schema.sql
psql playbook_test -v ON_ERROR_STOP=1 -f supabase/tests/isolation.sql
```

A passing run prints twelve `ok` lines and no error. Do not run `local_stub.sql` against a Supabase project.

Against the Supabase project itself: paste `tests/isolation.sql` into the SQL editor and run it. It runs in one transaction and rolls back.

## Keys

The frontend uses only the project URL and the **publishable** key. No secret or service-role key is used anywhere in this repository.
