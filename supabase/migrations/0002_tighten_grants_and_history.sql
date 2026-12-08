-- =============================================================================
-- Playbook: tighter grants, fuller history, a description cap
--
-- Applies on top of 0001_initial_schema.sql. One transaction: if any statement
-- fails, nothing changes. Safe to run more than once.
--
-- Nothing here rewrites or deletes existing rows. Apply it after the client
-- that knows these changes is deployed (see supabase/README.md).
-- Verified by supabase/tests/isolation.sql.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. public.rls_auto_enable()
--
-- A SECURITY DEFINER function the platform may create, executable by anon and
-- authenticated. Clients never need to call it. Revoking EXECUTE closes the
-- API path; an event trigger that uses it still fires.
-- A revoke by a role that does not own the function only warns, so each
-- version is checked again afterwards and a warning names the owner.
-- -----------------------------------------------------------------------------

do $$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as signature, p.oid, p.proowner::regrole as owner
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname = 'rls_auto_enable'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.signature);
    if has_function_privilege('anon', f.oid, 'execute')
       or has_function_privilege('authenticated', f.oid, 'execute') then
      raise warning '% is still executable by anon or authenticated: run the revoke as its owner, %',
        f.signature, f.owner;
    end if;
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 2. Activity log
-- -----------------------------------------------------------------------------

-- 2.1 Subtasks: a rename is now recorded, as subtask_renamed {from, to}.
create or replace function public.log_subtask_change()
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
    if new.title is distinct from old.title then
      insert into public.task_activity (task_id, user_id, kind, detail)
      values (new.task_id, new.user_id, 'subtask_renamed',
              jsonb_build_object('from', old.title, 'to', new.title));
    end if;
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

-- 2.2 Deleting a member or label: the cascade removes its links after the
-- member or label is gone, too late to read its name. These BEFORE DELETE
-- triggers record the removal from every task while the name still exists.
-- They must return old: a BEFORE trigger that returns null cancels the delete.
create or replace function public.log_member_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.task_activity (task_id, user_id, kind, detail)
  select ta.task_id, ta.user_id, 'assignee_removed',
         jsonb_build_object('member_id', old.id, 'name', old.name)
    from public.task_assignees ta
   where ta.member_id = old.id
     and exists (select 1 from public.tasks t where t.id = ta.task_id);
  return old;
end;
$$;

drop trigger if exists team_members_log_delete on public.team_members;
create trigger team_members_log_delete
  before delete on public.team_members
  for each row execute function public.log_member_deleted();

create or replace function public.log_label_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.task_activity (task_id, user_id, kind, detail)
  select tl.task_id, tl.user_id, 'label_removed',
         jsonb_build_object('label_id', old.id, 'name', old.name)
    from public.task_labels tl
   where tl.label_id = old.id
     and exists (select 1 from public.tasks t where t.id = tl.task_id);
  return old;
end;
$$;

drop trigger if exists labels_log_delete on public.labels;
create trigger labels_log_delete
  before delete on public.labels
  for each row execute function public.log_label_deleted();

-- 2.3 The link triggers skip a removal whose member or label is already gone:
-- the BEFORE DELETE trigger above recorded it, with the name.
create or replace function public.log_assignee_change()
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

  if tg_op = 'DELETE' and member_name is null then
    return null;
  end if;

  insert into public.task_activity (task_id, user_id, kind, detail)
  values (r.task_id, r.user_id,
          case tg_op when 'INSERT' then 'assignee_added' else 'assignee_removed' end,
          jsonb_build_object('member_id', r.member_id, 'name', member_name));
  return null;
end;
$$;

create or replace function public.log_label_change()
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

  if tg_op = 'DELETE' and label_name is null then
    return null;
  end if;

  insert into public.task_activity (task_id, user_id, kind, detail)
  values (r.task_id, r.user_id,
          case tg_op when 'INSERT' then 'label_added' else 'label_removed' end,
          jsonb_build_object('label_id', r.label_id, 'name', label_name));
  return null;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Column grants
--
-- Subtasks and comments accept only the columns the app writes. A request can
-- no longer move a subtask or comment to another task, backdate created_at, or
-- edit or delete a comment (the app never does). Defaults fill user_id,
-- created_at and is_done. Deleting a task still removes its subtasks and
-- comments: the cascade runs as the table owner.
-- -----------------------------------------------------------------------------

revoke insert, update on public.subtasks from authenticated;
grant insert (id, task_id, title, position) on public.subtasks to authenticated;
grant update (title, is_done, position)     on public.subtasks to authenticated;

revoke insert, update, delete on public.comments from authenticated;
grant insert (id, task_id, body) on public.comments to authenticated;
drop policy if exists "comments: update own" on public.comments;
drop policy if exists "comments: delete own" on public.comments;

-- -----------------------------------------------------------------------------
-- 4. Description cap: 4000 characters, as for a comment
--
-- Checked only when a description is set or changed, so a task saved before
-- this migration with a longer description keeps it and still saves every
-- other field. A changed description must end at 4000 characters or fewer.
-- (A CHECK constraint, even NOT VALID, would re-check the whole row on every
-- update and refuse moving such a card.)
-- -----------------------------------------------------------------------------

create or replace function public.check_task_description()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if char_length(new.description) > 4000
     and (tg_op = 'INSERT' or new.description is distinct from old.description) then
    raise exception 'description is longer than 4000 characters'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists tasks_check_description on public.tasks;
create trigger tasks_check_description
  before insert or update of description on public.tasks
  for each row execute function public.check_task_description();

-- Trigger functions are only ever called by triggers, never through the API.
revoke execute on function public.log_subtask_change()     from public, anon, authenticated;
revoke execute on function public.log_member_deleted()     from public, anon, authenticated;
revoke execute on function public.log_label_deleted()      from public, anon, authenticated;
revoke execute on function public.log_assignee_change()    from public, anon, authenticated;
revoke execute on function public.log_label_change()       from public, anon, authenticated;
revoke execute on function public.check_task_description() from public, anon, authenticated;

commit;
