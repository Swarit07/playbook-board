-- =============================================================================
-- Isolation test: guest B must never read or change guest A's data.
--
-- Runs inside one transaction and rolls back, so it leaves nothing behind.
-- Any failed expectation raises an exception and stops the script.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/isolation.sql
--
-- It can also be pasted into the Supabase SQL editor. Its last result is one
-- row, "isolation: all 25 checks passed", for an editor that shows no notices.
-- =============================================================================
begin;

-- Most checks are plpgsql asserts: make sure they are not switched off.
set local plpgsql.check_asserts = on;

-- Two guests.
insert into auth.users (id, is_anonymous) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true);

-- ---------- Guest A creates a small board ----------
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated","is_anonymous":true}';

insert into public.tasks (id, title) values
  ('a0000000-0000-4000-8000-000000000001', 'A first task'),
  ('a0000000-0000-4000-8000-000000000002', 'A second task');
insert into public.team_members (id, name) values ('a0000000-0000-4000-8000-0000000000aa', 'Maya');
insert into public.labels (id, name) values ('a0000000-0000-4000-8000-0000000000bb', 'Bug');
insert into public.task_assignees (task_id, member_id)
  values ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000aa');
insert into public.task_labels (task_id, label_id)
  values ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-0000000000bb');
insert into public.subtasks (id, task_id, title)
  values ('a0000000-0000-4000-8000-0000000000cc', 'a0000000-0000-4000-8000-000000000001', 'First step');
insert into public.comments (task_id, body)
  values ('a0000000-0000-4000-8000-000000000001', 'Looks good');
update public.tasks set status = 'in_progress', priority = 'urgent'
  where id = 'a0000000-0000-4000-8000-000000000001';
update public.subtasks set is_done = true where id = 'a0000000-0000-4000-8000-0000000000cc';

do $$
declare nums int[]; kinds text[];
begin
  select array_agg(number order by number) into nums from public.tasks;
  assert nums = array[1, 2], 'task numbers should be 1 and 2, got ' || nums::text;

  select array_agg(kind order by id) into kinds
    from public.task_activity where task_id = 'a0000000-0000-4000-8000-000000000001';
  assert kinds = array['created','assignee_added','label_added','subtask_added',
                       'status_changed','priority_changed','subtask_checked'],
         'unexpected activity: ' || kinds::text;

  assert (select detail ->> 'name' from public.task_activity where kind = 'assignee_added') = 'Maya',
         'assignee name should be copied into activity';
  raise notice 'ok  1  guest A: numbering and activity triggers';
end $$;

-- A cannot write history by hand.
do $$
begin
  insert into public.task_activity (task_id, user_id, kind)
  values ('a0000000-0000-4000-8000-000000000001', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'forged');
  raise exception 'FAIL: client inserted into task_activity';
exception when insufficient_privilege then
  raise notice 'ok  2  activity log is read-only to the client';
end $$;

-- ---------- Guest B ----------
set local request.jwt.claims = '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated","is_anonymous":true}';

do $$
declare n int;
begin
  assert (select count(*) from public.tasks) = 0,          'B can see tasks';
  assert (select count(*) from public.team_members) = 0,   'B can see team members';
  assert (select count(*) from public.labels) = 0,         'B can see labels';
  assert (select count(*) from public.task_assignees) = 0, 'B can see assignees';
  assert (select count(*) from public.task_labels) = 0,    'B can see task labels';
  assert (select count(*) from public.subtasks) = 0,       'B can see subtasks';
  assert (select count(*) from public.comments) = 0,       'B can see comments';
  assert (select count(*) from public.task_activity) = 0,  'B can see activity';
  assert (select count(*) from public.tasks where id = 'a0000000-0000-4000-8000-000000000001') = 0,
         'B can read A''s task by id';
  raise notice 'ok  3  guest B sees none of A''s rows in any table';

  update public.tasks set title = 'hijacked' where id = 'a0000000-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  assert n = 0, 'B updated A''s task';
  delete from public.tasks where id = 'a0000000-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  assert n = 0, 'B deleted A''s task';
  raise notice 'ok  4  guest B cannot update or delete A''s task';
end $$;

do $$
begin
  insert into public.tasks (title, user_id) values ('planted', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  raise exception 'FAIL: B inserted a task owned by A';
exception when insufficient_privilege then
  raise notice 'ok  5  guest B cannot insert a row owned by A';
end $$;

do $$
begin
  insert into public.comments (task_id, body) values ('a0000000-0000-4000-8000-000000000001', 'hello');
  raise exception 'FAIL: B commented on A''s task';
exception when foreign_key_violation or insufficient_privilege then
  raise notice 'ok  6  guest B cannot comment on A''s task';
end $$;

insert into public.labels (id, name) values ('b0000000-0000-4000-8000-0000000000bb', 'Bug');

do $$
begin
  insert into public.task_labels (task_id, label_id)
  values ('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-0000000000bb');
  raise exception 'FAIL: B attached a label to A''s task';
exception when foreign_key_violation or insufficient_privilege then
  raise notice 'ok  7  guest B cannot attach their label to A''s task';
end $$;

-- B's own numbering starts at 1, independent of A.
insert into public.tasks (title) values ('B first task');
do $$
begin
  assert (select number from public.tasks) = 1, 'B''s first task should be number 1';
  raise notice 'ok  8  task numbers are per guest';
end $$;

-- ---------- No user at all ----------
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';

do $$
begin
  perform count(*) from public.tasks;
  raise exception 'FAIL: anon role can read tasks';
exception when insufficient_privilege then
  raise notice 'ok  9  a request with no session has no table access';
end $$;

do $$
begin
  assert public.ping(), 'ping should return true';
  raise notice 'ok 10  keep-alive ping works without a session';
end $$;

-- ---------- Back to guest A: nothing changed, and deletes are clean ----------
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated","is_anonymous":true}';

do $$
begin
  assert (select count(*) from public.tasks) = 2, 'A should still have two tasks';
  assert (select title from public.tasks where id = 'a0000000-0000-4000-8000-000000000001') = 'A first task',
         'A''s task was changed';
  raise notice 'ok 11  guest A''s data is untouched';

  -- Removing a label from a task is logged; deleting the task cascades cleanly.
  delete from public.task_labels where task_id = 'a0000000-0000-4000-8000-000000000001';
  assert exists (select 1 from public.task_activity where kind = 'label_removed'), 'label removal not logged';
  delete from public.tasks where id = 'a0000000-0000-4000-8000-000000000001';
  assert (select count(*) from public.task_activity where task_id = 'a0000000-0000-4000-8000-000000000001') = 0,
         'activity should be removed with its task';
  assert (select count(*) from public.subtasks) = 0, 'subtasks should be removed with their task';
  assert (select count(*) from public.comments) = 0, 'comments should be removed with their task';
  raise notice 'ok 12  deleting a task removes its children and history without errors';
end $$;

-- ---------- 0002: every write the app makes still works ----------
-- Guest A, a fresh pair of tasks with a member and a label on both.
insert into public.tasks (id, title) values
  ('a0000000-0000-4000-8000-000000000003', 'A third task'),
  ('a0000000-0000-4000-8000-000000000004', 'A fourth task');
insert into public.team_members (id, name) values ('a0000000-0000-4000-8000-0000000000a2', 'Noor');
insert into public.labels (id, name) values ('a0000000-0000-4000-8000-0000000000b2', 'Design');
insert into public.task_assignees (task_id, member_id) values
  ('a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000a2'),
  ('a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-0000000000a2');
insert into public.task_labels (task_id, label_id) values
  ('a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-0000000000b2'),
  ('a0000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-0000000000b2');

do $$
begin
  -- The columns the app sends, exactly as it sends them.
  insert into public.subtasks (id, task_id, title, position)
    values ('a0000000-0000-4000-8000-0000000000c3', 'a0000000-0000-4000-8000-000000000003', 'Draft', 1);
  update public.subtasks set title = 'Draft v2' where id = 'a0000000-0000-4000-8000-0000000000c3';
  update public.subtasks set is_done = true    where id = 'a0000000-0000-4000-8000-0000000000c3';
  update public.subtasks set position = 2      where id = 'a0000000-0000-4000-8000-0000000000c3';
  insert into public.comments (id, task_id, body)
    values ('a0000000-0000-4000-8000-0000000000d3', 'a0000000-0000-4000-8000-000000000003', 'On it');
  assert (select count(*) from public.comments where id = 'a0000000-0000-4000-8000-0000000000d3') = 1,
         'the comment should be saved';
  raise notice 'ok 13  every subtask and comment write the app makes still works';

  assert (select detail from public.task_activity where kind = 'subtask_renamed'
           and task_id = 'a0000000-0000-4000-8000-000000000003')
         = '{"from": "Draft", "to": "Draft v2"}'::jsonb,
         'a subtask rename should be logged with from and to';
  assert (select count(*) from public.task_activity where kind = 'subtask_renamed') = 1,
         'one rename should log one row';
  raise notice 'ok 14  renaming a subtask is recorded';
end $$;

-- ---------- 0002: columns the app never writes are refused ----------
do $$
declare
  attempt text;
  attempts text[] := array[
    $q$update public.subtasks set task_id = 'a0000000-0000-4000-8000-000000000004' where id = 'a0000000-0000-4000-8000-0000000000c3'$q$,
    $q$update public.subtasks set user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' where id = 'a0000000-0000-4000-8000-0000000000c3'$q$,
    $q$update public.subtasks set created_at = '2000-01-01' where id = 'a0000000-0000-4000-8000-0000000000c3'$q$,
    $q$insert into public.subtasks (task_id, title, is_done) values ('a0000000-0000-4000-8000-000000000003', 'x', true)$q$,
    $q$insert into public.subtasks (task_id, title, created_at) values ('a0000000-0000-4000-8000-000000000003', 'x', '2000-01-01')$q$,
    $q$insert into public.subtasks (task_id, title, user_id) values ('a0000000-0000-4000-8000-000000000003', 'x', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$q$,
    $q$insert into public.comments (task_id, body, created_at) values ('a0000000-0000-4000-8000-000000000003', 'x', '2000-01-01')$q$,
    $q$insert into public.comments (task_id, body, user_id) values ('a0000000-0000-4000-8000-000000000003', 'x', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$q$,
    $q$update public.comments set body = 'edited' where id = 'a0000000-0000-4000-8000-0000000000d3'$q$,
    $q$update public.comments set task_id = 'a0000000-0000-4000-8000-000000000004' where id = 'a0000000-0000-4000-8000-0000000000d3'$q$,
    $q$delete from public.comments where id = 'a0000000-0000-4000-8000-0000000000d3'$q$,
    $q$delete from public.comments where id = 'a0000000-0000-4000-8000-0000000000ff'$q$
  ];
begin
  foreach attempt in array attempts loop
    begin
      execute attempt;
      raise exception 'FAIL: allowed: %', attempt;
    exception when insufficient_privilege then
      null;
    end;
  end loop;
  raise notice 'ok 15  subtasks and comments refuse every column the app never writes';
end $$;

-- ---------- 0002: guest B cannot touch A's history through the new triggers ----------
set local request.jwt.claims = '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated","is_anonymous":true}';

do $$
declare n int;
begin
  delete from public.team_members where id = 'a0000000-0000-4000-8000-0000000000a2';
  get diagnostics n = row_count;
  assert n = 0, 'B deleted A''s member';
  delete from public.labels where id = 'a0000000-0000-4000-8000-0000000000b2';
  get diagnostics n = row_count;
  assert n = 0, 'B deleted A''s label';
  update public.subtasks set title = 'hijacked' where id = 'a0000000-0000-4000-8000-0000000000c3';
  get diagnostics n = row_count;
  assert n = 0, 'B renamed A''s subtask';
  raise notice 'ok 16  guest B cannot delete A''s member or label or rename A''s subtask';
end $$;

set local request.jwt.claims = '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated","is_anonymous":true}';

do $$
declare n int;
begin
  -- B's attempts above left no trace.
  assert (select count(*) from public.task_activity
           where kind in ('assignee_removed', 'label_removed', 'subtask_renamed')
             and task_id in ('a0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000004')) = 1,
         'B''s attempts changed A''s history';

  -- A direct unassign, member still present: logged once, by name.
  delete from public.task_assignees
   where task_id = 'a0000000-0000-4000-8000-000000000004' and member_id = 'a0000000-0000-4000-8000-0000000000a2';
  assert (select count(*) from public.task_activity
           where kind = 'assignee_removed' and task_id = 'a0000000-0000-4000-8000-000000000004'
             and detail ->> 'name' = 'Noor') = 1,
         'a direct unassign should log once, by name';
  raise notice 'ok 17  a direct unassign is logged once';

  -- Deleting the member: the delete goes through (1 row, row gone), and the
  -- task it was still on records the removal by name, with no nameless copy.
  delete from public.team_members where id = 'a0000000-0000-4000-8000-0000000000a2';
  get diagnostics n = row_count;
  assert n = 1, 'deleting a member should delete 1 row, got ' || n;
  assert not exists (select 1 from public.team_members where id = 'a0000000-0000-4000-8000-0000000000a2'),
         'the member should be gone';
  assert (select count(*) from public.task_activity
           where kind = 'assignee_removed' and task_id = 'a0000000-0000-4000-8000-000000000003') = 1,
         'deleting a member should log one removal on its task';
  assert (select detail ->> 'name' from public.task_activity
           where kind = 'assignee_removed' and task_id = 'a0000000-0000-4000-8000-000000000003') = 'Noor',
         'the removal should carry the member''s name';
  assert (select count(*) from public.task_activity
           where kind = 'assignee_removed' and task_id = 'a0000000-0000-4000-8000-000000000004') = 1,
         'a task already unassigned should get no second removal';
  raise notice 'ok 18  deleting a member deletes it and records its name on each task';

  delete from public.labels where id = 'a0000000-0000-4000-8000-0000000000b2';
  get diagnostics n = row_count;
  assert n = 1, 'deleting a label should delete 1 row, got ' || n;
  assert not exists (select 1 from public.labels where id = 'a0000000-0000-4000-8000-0000000000b2'),
         'the label should be gone';
  assert (select count(*) from public.task_activity
           where kind = 'label_removed' and detail ->> 'name' = 'Design') = 2,
         'deleting a label should log one named removal per task';
  assert not exists (select 1 from public.task_activity
           where kind in ('assignee_removed', 'label_removed') and detail ->> 'name' is null),
         'no removal should be recorded without a name';
  raise notice 'ok 19  deleting a label deletes it and records its name on each task';
end $$;

-- ---------- 0002: the description cap ----------
do $$
begin
  insert into public.tasks (id, title, description)
    values ('a0000000-0000-4000-8000-000000000005', 'Capped', repeat('a', 4000));
  update public.tasks set description = repeat('😀', 4000) where id = 'a0000000-0000-4000-8000-000000000005';
  update public.tasks set description = null where id = 'a0000000-0000-4000-8000-000000000005';

  begin
    insert into public.tasks (title, description) values ('Too long', repeat('a', 4001));
    raise exception 'FAIL: a 4001-character description was inserted';
  exception when check_violation then null;
  end;
  begin
    update public.tasks set description = repeat('a', 4001) where id = 'a0000000-0000-4000-8000-000000000005';
    raise exception 'FAIL: a description was changed to 4001 characters';
  exception when check_violation then null;
  end;
  raise notice 'ok 20  descriptions are capped at 4000 characters, counted as code points';
end $$;

-- ---------- 0002: catalog, as the owner ----------
reset role;

do $$
declare
  f text;
  grant_set text[];
begin
  -- No function in public but ping is callable by a client: every trigger
  -- function, and every version of rls_auto_enable, whatever its signature.
  select string_agg(p.oid::regprocedure::text, ', ') into f
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname <> 'ping'
     and not exists (select 1 from pg_depend d
                      where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
     and (has_function_privilege('anon', p.oid, 'execute')
          or has_function_privilege('authenticated', p.oid, 'execute'));
  assert f is null, 'callable by a client: ' || coalesce(f, '');
  if exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'rls_auto_enable') then
    raise notice 'ok 21  no function but ping is callable by a client (rls_auto_enable present, revoked)';
  else
    raise notice 'ok 21  no function but ping is callable by a client (rls_auto_enable absent)';
  end if;

  -- The exact column grants.
  select array_agg(column_name::text order by column_name) into grant_set
    from information_schema.column_privileges
   where table_schema = 'public' and table_name = 'subtasks'
     and grantee = 'authenticated' and privilege_type = 'INSERT';
  assert grant_set = array['id', 'position', 'task_id', 'title'], 'subtasks insert: ' || grant_set::text;
  select array_agg(column_name::text order by column_name) into grant_set
    from information_schema.column_privileges
   where table_schema = 'public' and table_name = 'subtasks'
     and grantee = 'authenticated' and privilege_type = 'UPDATE';
  assert grant_set = array['is_done', 'position', 'title'], 'subtasks update: ' || grant_set::text;
  select array_agg(column_name::text order by column_name) into grant_set
    from information_schema.column_privileges
   where table_schema = 'public' and table_name = 'comments'
     and grantee = 'authenticated' and privilege_type = 'INSERT';
  assert grant_set = array['body', 'id', 'task_id'], 'comments insert: ' || grant_set::text;
  assert not has_any_column_privilege('authenticated', 'public.comments', 'UPDATE'), 'comments can be updated';
  assert not has_table_privilege('authenticated', 'public.comments', 'DELETE'), 'comments can be deleted';
  assert not exists (select 1 from pg_policies
                      where schemaname = 'public' and tablename = 'comments' and cmd in ('UPDATE', 'DELETE', 'ALL')),
         'comments keep an update or delete policy';
  assert not has_any_column_privilege('anon', 'public.subtasks', 'SELECT, INSERT, UPDATE')
     and not has_any_column_privilege('anon', 'public.comments', 'SELECT, INSERT, UPDATE')
     and not has_table_privilege('anon', 'public.subtasks', 'DELETE')
     and not has_table_privilege('anon', 'public.comments', 'DELETE'),
         'anon has a privilege on subtasks or comments';
  raise notice 'ok 22  subtasks and comments grant exactly the columns the app writes';

  select string_agg(c.relname, ', ') into f
    from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity;
  assert f is null, 'tables without RLS: ' || coalesce(f, '');
  raise notice 'ok 23  every table in public has Row Level Security';
end $$;

-- Deleting a guest removes everything they own, through the new triggers too.
do $$
begin
  delete from auth.users where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  assert not exists (select 1 from public.tasks          where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
     and not exists (select 1 from public.team_members   where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
     and not exists (select 1 from public.labels         where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
     and not exists (select 1 from public.subtasks       where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
     and not exists (select 1 from public.comments       where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
     and not exists (select 1 from public.task_activity  where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
         'deleting a guest left rows behind';
  raise notice 'ok 24  deleting a guest removes everything they own';
end $$;

-- ---------- 0002: a description saved before the cap (keep this check last) ----------
-- Disabling the trigger locks the tasks table until the rollback below, so
-- nothing may come after it.
alter table public.tasks disable trigger tasks_check_description;
insert into public.tasks (id, user_id, title, description)
  values ('b0000000-0000-4000-8000-000000000009', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Long before', repeat('a', 5000));
alter table public.tasks enable trigger tasks_check_description;

set local role authenticated;
set local request.jwt.claims = '{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated","is_anonymous":true}';

do $$
begin
  update public.tasks set status = 'done', title = 'Still long', priority = 'high', position = 9
   where id = 'b0000000-0000-4000-8000-000000000009';
  assert (select char_length(description) from public.tasks
           where id = 'b0000000-0000-4000-8000-000000000009') = 5000,
         'the long description should be kept';
  -- Sending the same long description again is not a change, so it passes.
  update public.tasks set description = description where id = 'b0000000-0000-4000-8000-000000000009';
  assert (select char_length(description) from public.tasks
           where id = 'b0000000-0000-4000-8000-000000000009') = 5000,
         'resending the long description unchanged should keep it';
  begin
    update public.tasks set description = repeat('a', 4500) where id = 'b0000000-0000-4000-8000-000000000009';
    raise exception 'FAIL: a description was changed to 4500 characters';
  exception when check_violation then null;
  end;
  update public.tasks set description = repeat('a', 4000) where id = 'b0000000-0000-4000-8000-000000000009';
  raise notice 'ok 25  a description saved before the cap is kept, and its task still saves';
end $$;

-- Reached only if every check above passed.
select 'isolation: all 25 checks passed' as result;

rollback;
