-- =============================================================================
-- Isolation test: guest B must never read or change guest A's data.
--
-- Runs inside one transaction and rolls back, so it leaves nothing behind.
-- Any failed expectation raises an exception and stops the script.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/isolation.sql
--
-- It can also be pasted into the Supabase SQL editor.
-- =============================================================================
begin;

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
  raise notice 'ok 12  deleting a task removes its children and history without errors';
end $$;

rollback;
