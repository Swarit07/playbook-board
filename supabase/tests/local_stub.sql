-- Minimal stand-in for the parts of Supabase that the schema depends on, so the
-- migration and isolation test can run against a plain local Postgres.
-- Never run this against a Supabase project: it already has all of this.
create schema if not exists auth;

create table if not exists auth.users (
  id           uuid primary key default gen_random_uuid(),
  is_anonymous boolean not null default false,
  created_at   timestamptz not null default now()
);

create or replace function auth.uid() returns uuid
language sql stable
as $$ select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid $$;

do $$
begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;

grant usage on schema public, auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

-- Stand-in for public.rls_auto_enable(), which the platform may create as a
-- SECURITY DEFINER event-trigger function executable by anon and authenticated,
-- so the isolation test can prove 0002 revokes it. Created only where absent,
-- never replaced: run by mistake on a project, it must not overwrite the real
-- one. Here the superuser owns it, so it cannot show the case where the role
-- applying 0002 does not own the function (see supabase/README.md).
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is null then
    create function public.rls_auto_enable() returns event_trigger
    language plpgsql security definer set search_path = ''
    as $f$ begin end $f$;
    grant execute on function public.rls_auto_enable() to anon, authenticated;
  end if;
end $$;
