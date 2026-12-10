-- 0040 (contract yes of 10 Dec, lines 22 and 23; page 4 "the agent area", step 4b "the life of a job"):
-- every job has an id, and a task can wait for a person.
--
-- A job (iş) is one run of a team on one thing a person could accept or reject as a whole. It is a tree of tasks: the
-- first task (the root, parent_id null) and every task below it. Each task is one step (adım) of the job. Until now
-- a job had no id of its own: the screens walked parent_id up and down. Now every task carries root_id, the id of
-- its job's first task. A root's root_id is its own id. The database writes it on insert from the parent's, so no
-- writer can name a wrong job. It changes only when a step with no steps below it is moved to another parent; a
-- first task stays a first task. The record service writes follow-up tasks under a task it may
-- not read (a fetcher's parent is a research round), so the function runs as the owner; it only reads the parent's
-- root_id and gives the record service no other right. Tasks made before 0040 get theirs here, from their parents.
--
-- "Sizi bekliyor": a task waits for a person. One state, `person`, with one of three reasons:
--   approve    an approval at a gate (onay)
--   question   a question the agent asks (soru)
--   cap        a cap was reached; a person raises it or ends the job (sınır)
-- What waits is kept here, not in a running process: `wait_reason`, `wait_since`, `wait_until` (the code sets it,
-- 7 days by default; after it the job is ended with stop_reason 'wait_expired') and `wait_item`, the Bekleyen item
-- that carries the question, the approval or the cap card, when there is one. A waiting task holds no lease and is
-- never taken. After the answer the access service puts it back to `queued`, clears the four fields, and the step
-- goes on: it reads the Brain again and repeats nothing it already wrote (a model call keeps its call_id, 0005).
-- `waiting` keeps its old meaning: a record-service follow-up waiting for the loop to give it money. It is not a
-- person.
--
-- Why a task stopped: `stop_reason`, only on a `stopped` task:
--   ended         a person pressed "İşi bitir" on the job's page (`ended_by` names the person)
--   cap           a cap was reached and not raised
--   wait_expired  a person did not answer by `wait_until`
--   brain         the Brain was paused, archived or erased
-- Stops made before 0040, and stops the code does not name yet, keep a null reason; their handover says why.
--
-- job_note: a person's note to a running job ("only 2025 figures"). The next step starts with the job's notes on top.
-- It names the job (its root task), the person and the words. Words a person typed in the HQ, like team_message:
-- sealed by its Brain, only ever added. The access service reads and adds; the erase right reads and deletes.
--
-- Indexes: a job's tasks by root (the job page); the tasks that wait for a person, by the end of their wait (Bugün and
-- the sweep that ends a wait that ran out).
--
-- This file names a sealed table (job_note) and changes rows of task, which is not sealed. A migration that names a
-- sealed table must say so first.
set local hq.all_brains = 'on';
-- The first change below locks task until the end. Rather than queue every loop behind an open transaction, give up.
set local lock_timeout = '10s';

-- ---------- 1. the job: root_id ----------
alter table task add column root_id uuid;

with recursive chain (id, root_id) as (
  select id, id from task where parent_id is null
  union all
  select t.id, c.root_id from task t join chain c on t.parent_id = c.id
)
update task t set root_id = c.root_id from chain c where t.id = c.id;

-- A task whose parent chain does not end in a root cannot exist (parent_id is a key and nothing makes a loop), so
-- every row has its root now; set not null proves it.
alter table task alter column root_id set not null;
alter table task add constraint task_root_is_task foreign key (root_id) references task (id);
create index task_root on task (root_id, created_at);

create function task_root() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.parent_id is null then
      new.root_id := new.id;
    else
      select p.root_id into new.root_id from public.task p where p.id = new.parent_id;
      -- no parent row: the key on parent_id refuses the row with its own error
    end if;
  elsif new.parent_id is distinct from old.parent_id then
    -- Moved under another parent (no code does this; the owner may, in a repair): it takes the new parent's job.
    -- A task with steps below it keeps its parent, or their job would be wrong. A first task stays a first task (its
    -- notes name it as a job), and no task is its own parent.
    if exists (select from public.task c where c.parent_id = old.id) then
      raise exception 'task % has steps below it and keeps its parent', old.id using errcode = '23514';
    end if;
    if old.parent_id is null or new.parent_id = new.id then
      raise exception 'task % stays a first task, and is never its own parent', old.id using errcode = '23514';
    end if;
    if new.parent_id is null then
      new.root_id := new.id;
    else
      select p.root_id into new.root_id from public.task p where p.id = new.parent_id;
    end if;
  else
    new.root_id := old.root_id;
  end if;
  return new;
end $$;
revoke execute on function task_root() from public;
create trigger task_root before insert or update on task for each row execute function task_root();

-- ---------- 2. waiting for a person ----------
alter table task drop constraint task_state_check;
alter table task add constraint task_state_check check (state in ('queued', 'running', 'done', 'failed', 'stopped', 'waiting', 'person'));

alter table task add column wait_reason text check (wait_reason in ('approve', 'question', 'cap'));
alter table task add column wait_since  timestamptz;
alter table task add column wait_until  timestamptz;
alter table task add column wait_item   uuid references queue_item (id);
alter table task add constraint task_person_wait check (
  (state = 'person') = (wait_reason is not null)
  and (state = 'person') = (wait_since is not null)
  and (state = 'person') = (wait_until is not null)
  and (state = 'person' or wait_item is null)
  and (state <> 'person' or (wait_until > wait_since and lease_until is null)));
create index task_person on task (wait_until, id) where state = 'person';

-- ---------- 3. why a task stopped ----------
alter table task add column stop_reason text check (stop_reason in ('ended', 'cap', 'wait_expired', 'brain'));
alter table task add column ended_by uuid references person (id);
alter table task add constraint task_stop_reason check (
  (stop_reason is null or state = 'stopped')
  and (ended_by is not null) = (coalesce(stop_reason, '') = 'ended'));

-- ---------- 4. a person's note to a job ----------
create table job_note (
  id          uuid primary key default gen_random_uuid(),
  brain_id    uuid not null references brain (id),
  job_id      uuid not null,                      -- the job's root task
  person_id   uuid not null references person (id),
  body        text not null,
  created_at  timestamptz not null default now(),
  constraint job_note_brain_id_key unique (brain_id, id),
  constraint job_note_task_same_brain foreign key (brain_id, job_id) references task (brain_id, id),
  constraint job_note_words check (body <> '' and char_length(body) <= 2000)
);
create index job_note_job on job_note (brain_id, job_id, created_at);

-- A note names a job, that is a root task, never a step inside one. Read as the owner: the access service reads every
-- task anyway, the erase right deletes and never inserts.
create function job_note_on_root() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if not exists (select from public.task t where t.id = new.job_id and t.parent_id is null) then
    raise exception 'a note names a job''s first task' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function job_note_on_root() from public;
create trigger job_note_on_root before insert or update on job_note for each row execute function job_note_on_root();

alter table job_note enable row level security;
alter table job_note force row level security;
create policy job_note_app on job_note for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy job_note_maint on job_note for select to hq_maint using (true);
create policy job_note_maint_erase on job_note for delete to hq_maint using (true);
do $$ begin
  execute format('create policy job_note_owner on public.job_note for all to %I
                    using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
grant select, insert on job_note to hq_app;
grant select, delete on job_note to hq_maint;
