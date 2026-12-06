-- =============================================================================
-- Playbook: initial schema
--
-- One guest (an anonymous Supabase Auth user) owns one private board.
-- Every table carries user_id and has Row Level Security enabled, so a guest
-- can only ever read or write their own rows.
--
-- Apply with the Supabase SQL editor (paste and run) or `supabase db push`.
-- Verified by supabase/tests/isolation.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

-- Tasks: the cards on the board.
create table public.tasks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid()
                references auth.users (id) on delete cascade,
  number      integer not null,          -- per-guest running number, shown as PB-<number>
  title       text not null
                check (char_length(btrim(title)) between 1 and 200),
  description text,
  status      text not null default 'todo'
                check (status in ('todo', 'in_progress', 'in_review', 'done')),
  priority    text not null default 'normal'
                check (priority in ('low', 'normal', 'high', 'urgent')),
  due_date    date,
  position    double precision not null default 0,   -- order within a column
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, user_id),        -- target for composite foreign keys below
  unique (user_id, number)
);

create index tasks_user_board_idx on public.tasks (user_id, status, position);

-- Team members: people work can be assigned to. They are records, not accounts.
create table public.team_members (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid()
               references auth.users (id) on delete cascade,
  name       text not null
               check (char_length(btrim(name)) between 1 and 60),
  color      text not null default 'blue'
               check (color in ('violet', 'gray', 'orange', 'green', 'amber', 'blue')),
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create index team_members_user_idx on public.team_members (user_id);

-- Labels: custom tags such as Bug, Feature, Design.
create table public.labels (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid()
               references auth.users (id) on delete cascade,
  name       text not null
               check (char_length(btrim(name)) between 1 and 40),
  color      text not null default 'violet'
               check (color in ('violet', 'gray', 'orange', 'green', 'amber', 'blue')),
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create unique index labels_user_name_idx on public.labels (user_id, lower(name));

-- Task assignees (many to many).
-- The composite foreign keys mean the database itself refuses a row that links
-- one guest's member to another guest's task, independently of RLS.
create table public.task_assignees (
  task_id    uuid not null,
  member_id  uuid not null,
  user_id    uuid not null default auth.uid()
               references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id, member_id),
  foreign key (task_id, user_id)
    references public.tasks (id, user_id) on delete cascade,
  foreign key (member_id, user_id)
    references public.team_members (id, user_id) on delete cascade
);

create index task_assignees_user_idx   on public.task_assignees (user_id);
create index task_assignees_member_idx on public.task_assignees (member_id);

-- Task labels (many to many).
create table public.task_labels (
  task_id    uuid not null,
  label_id   uuid not null,
  user_id    uuid not null default auth.uid()
               references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id, label_id),
  foreign key (task_id, user_id)
    references public.tasks (id, user_id) on delete cascade,
  foreign key (label_id, user_id)
    references public.labels (id, user_id) on delete cascade
);

create index task_labels_user_idx  on public.task_labels (user_id);
create index task_labels_label_idx on public.task_labels (label_id);

-- Subtasks: a checklist inside a task.
create table public.subtasks (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null,
  user_id    uuid not null default auth.uid()
               references auth.users (id) on delete cascade,
  title      text not null
               check (char_length(btrim(title)) between 1 and 200),
  is_done    boolean not null default false,
  position   double precision not null default 0,
  created_at timestamptz not null default now(),
  foreign key (task_id, user_id)
    references public.tasks (id, user_id) on delete cascade
);

create index subtasks_task_idx on public.subtasks (task_id, position);
create index subtasks_user_idx on public.subtasks (user_id);

-- Comments on a task.
create table public.comments (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null,
  user_id    uuid not null default auth.uid()
               references auth.users (id) on delete cascade,
  body       text not null
               check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  foreign key (task_id, user_id)
    references public.tasks (id, user_id) on delete cascade
);

create index comments_task_idx on public.comments (task_id, created_at);
create index comments_user_idx on public.comments (user_id);

-- Task activity: an append-only history of changes.
-- Rows are written only by the triggers in section 2. The client can read its
-- own history but has no insert, update or delete permission (section 3).
create table public.task_activity (
  id         bigint generated always as identity primary key,
  task_id    uuid not null,
  user_id    uuid not null
               references auth.users (id) on delete cascade,
  kind       text not null,
  detail     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (task_id, user_id)
    references public.tasks (id, user_id) on delete cascade
);

create index task_activity_task_idx on public.task_activity (task_id, created_at);
create index task_activity_user_idx on public.task_activity (user_id);

-- -----------------------------------------------------------------------------
-- 2. Triggers
-- -----------------------------------------------------------------------------

-- 2.1 Per-guest task number (PB-1, PB-2, ...).
-- The advisory lock serialises inserts for one guest so two tabs creating a
-- task at the same moment cannot be given the same number.
create function public.assign_task_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  select coalesce(max(t.number), 0) + 1
    into new.number
    from public.tasks t
   where t.user_id = new.user_id;
  return new;
end;
$$;

create trigger tasks_assign_number
  before insert on public.tasks
  for each row execute function public.assign_task_number();

-- 2.2 Keep updated_at current.
create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger tasks_set_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

-- 2.3 Activity log: task creation and field changes.
-- A change of position alone writes nothing, so reordering does not flood the
-- history.
create function public.log_task_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.task_activity (task_id, user_id, kind)
    values (new.id, new.user_id, 'created');
    return new;
  end if;

  if new.status is distinct from old.status then
    insert into public.task_activity (task_id, user_id, kind, detail)
    values (new.id, new.user_id, 'status_changed',
            jsonb_build_object('from', old.status, 'to', new.status));
  end if;

  if new.title is distinct from old.title then
    insert into public.task_activity (task_id, user_id, kind, detail)
    values (new.id, new.user_id, 'title_changed',
            jsonb_build_object('from', old.title, 'to', new.title));
  end if;

  if new.description is distinct from old.description then
    insert into public.task_activity (task_id, user_id, kind)
    values (new.id, new.user_id, 'description_changed');
  end if;

  if new.priority is distinct from old.priority then
    insert into public.task_activity (task_id, user_id, kind, detail)
    values (new.id, new.user_id, 'priority_changed',
            jsonb_build_object('from', old.priority, 'to', new.priority));
  end if;

  if new.due_date is distinct from old.due_date then
    insert into public.task_activity (task_id, user_id, kind, detail)
    values (new.id, new.user_id, 'due_date_changed',
            jsonb_build_object('from', old.due_date, 'to', new.due_date));
  end if;

  return new;
end;
$$;

create trigger tasks_log_change
  after insert or update on public.tasks
  for each row execute function public.log_task_change();

-- 2.4 Activity log: assignees, labels and subtasks.
-- The name is copied into detail at the time of the change, so history still
-- reads correctly after a member or label is renamed or removed.
-- On delete, each function first checks that the parent task still exists:
-- when a task is deleted its child rows are removed by cascade, and there is
-- no task left to attach history to.
create function public.log_assignee_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  member_name text;
begin
  if tg_op = 'INSERT' then r := new; else r := old; end if;

  if tg_op = 'DELETE'
     and not exists (select 1 from public.tasks t where t.id = r.task_id) then
    return null;
  end if;

  select m.name into member_name from public.team_members m where m.id = r.member_id;

  insert into public.task_activity (task_id, user_id, kind, detail)
  values (r.task_id, r.user_id,
          case tg_op when 'INSERT' then 'assignee_added' else 'assignee_removed' end,
          jsonb_build_object('member_id', r.member_id, 'name', member_name));
  return null;
end;
$$;

create trigger task_assignees_log_change
  after insert or delete on public.task_assignees
  for each row execute function public.log_assignee_change();

create function public.log_label_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  label_name text;
begin
  if tg_op = 'INSERT' then r := new; else r := old; end if;

  if tg_op = 'DELETE'
     and not exists (select 1 from public.tasks t where t.id = r.task_id) then
    return null;
  end if;

  select l.name into label_name from public.labels l where l.id = r.label_id;

  insert into public.task_activity (task_id, user_id, kind, detail)
  values (r.task_id, r.user_id,
          case tg_op when 'INSERT' then 'label_added' else 'label_removed' end,
          jsonb_build_object('label_id', r.label_id, 'name', label_name));
  return null;
end;
$$;

create trigger task_labels_log_change
  after insert or delete on public.task_labels
  for each row execute function public.log_label_change();

create function public.log_subtask_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.task_activity (task_id, user_id, kind, detail)
    values (new.task_id, new.user_id, 'subtask_added',
            jsonb_build_object('title', new.title));
    return null;
  end if;

  if tg_op = 'UPDATE' then
    if new.is_done is distinct from old.is_done then
      insert into public.task_activity (task_id, user_id, kind, detail)
      values (new.task_id, new.user_id,
              case when new.is_done then 'subtask_checked' else 'subtask_unchecked' end,
              jsonb_build_object('title', new.title));
    end if;
    return null;
  end if;

  -- DELETE
  if exists (select 1 from public.tasks t where t.id = old.task_id) then
    insert into public.task_activity (task_id, user_id, kind, detail)
    values (old.task_id, old.user_id, 'subtask_removed',
            jsonb_build_object('title', old.title));
  end if;
  return null;
end;
$$;

create trigger subtasks_log_change
  after insert or update or delete on public.subtasks
  for each row execute function public.log_subtask_change();

-- Trigger functions are only ever called by triggers, never through the API.
revoke execute on function public.assign_task_number()  from public, anon, authenticated;
revoke execute on function public.set_updated_at()      from public, anon, authenticated;
revoke execute on function public.log_task_change()     from public, anon, authenticated;
revoke execute on function public.log_assignee_change() from public, anon, authenticated;
revoke execute on function public.log_label_change()    from public, anon, authenticated;
revoke execute on function public.log_subtask_change()  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Row Level Security
--
-- Anonymous (guest) users sign in through Supabase Auth and therefore use the
-- `authenticated` Postgres role. The `anon` role is a request with no user at
-- all, and gets nothing.
--
-- Policies follow Supabase's performance guidance: name the role with
-- `to authenticated`, and wrap auth.uid() in a select so it is evaluated once
-- per statement instead of once per row.
-- -----------------------------------------------------------------------------

alter table public.tasks          enable row level security;
alter table public.team_members   enable row level security;
alter table public.labels         enable row level security;
alter table public.task_assignees enable row level security;
alter table public.task_labels    enable row level security;
alter table public.subtasks       enable row level security;
alter table public.comments       enable row level security;
alter table public.task_activity  enable row level security;

revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;

grant select, insert, update, delete on
  public.tasks, public.team_members, public.labels, public.task_assignees,
  public.task_labels, public.subtasks, public.comments
to authenticated;

-- History is read-only to the client.
grant select on public.task_activity to authenticated;

-- tasks
create policy "tasks: read own"   on public.tasks for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "tasks: insert own" on public.tasks for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "tasks: update own" on public.tasks for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "tasks: delete own" on public.tasks for delete to authenticated
  using ((select auth.uid()) = user_id);

-- team members
create policy "team_members: read own"   on public.team_members for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "team_members: insert own" on public.team_members for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "team_members: update own" on public.team_members for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "team_members: delete own" on public.team_members for delete to authenticated
  using ((select auth.uid()) = user_id);

-- labels
create policy "labels: read own"   on public.labels for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "labels: insert own" on public.labels for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "labels: update own" on public.labels for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "labels: delete own" on public.labels for delete to authenticated
  using ((select auth.uid()) = user_id);

-- task assignees
create policy "task_assignees: read own"   on public.task_assignees for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "task_assignees: insert own" on public.task_assignees for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "task_assignees: update own" on public.task_assignees for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "task_assignees: delete own" on public.task_assignees for delete to authenticated
  using ((select auth.uid()) = user_id);

-- task labels
create policy "task_labels: read own"   on public.task_labels for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "task_labels: insert own" on public.task_labels for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "task_labels: update own" on public.task_labels for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "task_labels: delete own" on public.task_labels for delete to authenticated
  using ((select auth.uid()) = user_id);

-- subtasks
create policy "subtasks: read own"   on public.subtasks for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "subtasks: insert own" on public.subtasks for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "subtasks: update own" on public.subtasks for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "subtasks: delete own" on public.subtasks for delete to authenticated
  using ((select auth.uid()) = user_id);

-- comments
create policy "comments: read own"   on public.comments for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "comments: insert own" on public.comments for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "comments: update own" on public.comments for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "comments: delete own" on public.comments for delete to authenticated
  using ((select auth.uid()) = user_id);

-- task activity: select only
create policy "task_activity: read own" on public.task_activity for select to authenticated
  using ((select auth.uid()) = user_id);

-- -----------------------------------------------------------------------------
-- 4. Operations
-- -----------------------------------------------------------------------------

-- A harmless function for the daily keep-alive request (free Supabase projects
-- pause after about a week without activity). It reads no table.
create function public.ping()
returns boolean
language sql
stable
set search_path = ''
as $$ select true $$;

grant execute on function public.ping() to anon, authenticated;

-- Housekeeping, run by hand when needed. Deleting a guest removes everything
-- they own through the cascading foreign keys above.
--
--   delete from auth.users
--   where is_anonymous is true
--     and created_at < now() - interval '30 days';
