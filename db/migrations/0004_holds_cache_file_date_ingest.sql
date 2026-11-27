-- 0004: money held apart, cache writes by how long they last, the file's own date, and what the
-- record service may do so that its runner honours a pause, starts follow-up tasks and numbers
-- its steps.
--
-- Why: the second review of pull request 8 (a hold sits inside spent_usd, so "spent" means
-- "spent plus held") and the gaps the P1b runner found (no column for the file's date, no way to
-- read a pause, to start the next worker or to find the next step number).
-- What each column means, and who may do what: docs/contracts/data.md and events.md.

-- This file names a sealed table (record). A migration that does must say so first.
set local hq.all_brains = 'on';

-- ---------- 1. money held apart ----------
-- spent_usd is money spent: the cost of the steps written. held_usd is the worst case of calls on
-- their way, held from just before a call is sent until its step is written. A cap counts both.
-- The access service has select, insert and update on all of "task" (0002), as for spent_usd.
-- The record service may change neither (it updates only the columns 0002 lists).
alter table task add column held_usd numeric not null default 0
  constraint task_held check (held_usd >= 0 and held_usd < 'Infinity');   -- a real number, never below nothing (NaN sorts above Infinity)

-- ---------- 2. cache writes stored apart ----------
-- tokens_cache_write is now the 5-minute writes, tokens_cache_write_1h the 1-hour writes.
-- Both are empty for a tool. Both services may already insert every column of run_step.
alter table run_step add column tokens_cache_write_1h int;

-- ---------- 3. the file's own date ----------
-- The original modification time of a dropped file, given at the Keep step. It is the date a
-- document with no date of its own takes (doc_date_basis 'file', data.md rule 11). Never the
-- date of the copy on disk. The access service writes it (it may insert and update every column
-- of "record"). The record service reads it and may not write it: the file's own date comes from
-- the sender, at the Keep step, not from the file the record service reads (what the file says of
-- itself goes into doc_date, which the record service does write). So its rights on "record" become
-- lists of columns: every
-- column it had before, but not this one. A share link cannot read it.
alter table record add column file_date timestamptz;
revoke insert, update on record from hq_ingest;
grant insert (id, brain_id, kind, origin, title, url, path, mime, bytes, pages, sha256, storage_key, text_key, lang,
              doc_kind, sensitivity, state, batch_id, sorted_by, sort_conf, created_by, fetched_at, meta, doc_date, doc_date_basis)
  on record to hq_ingest;
grant update (id, brain_id, kind, origin, title, url, path, mime, bytes, pages, sha256, storage_key, text_key, lang,
              doc_kind, sensitivity, state, batch_id, sorted_by, sort_conf, created_by, fetched_at, meta, doc_date, doc_date_basis)
  on record to hq_ingest;

-- ---------- 4. what the record service may do ----------
-- 4a. Read the pause switch and the current card of its own two workers, "parser" and "fetcher".
-- Turning row rules on here hides every row from a role without a rule of its own, so the access
-- service gets one that lets it do what it did before.
alter table worker_switch enable row level security;
create policy worker_switch_app    on worker_switch for all    to hq_app    using (true) with check (true);
create policy worker_switch_ingest on worker_switch for select to hq_ingest using (worker in ('parser', 'fetcher'));
grant select on worker_switch to hq_ingest;

alter table worker_card enable row level security;
create policy worker_card_app    on worker_card for all    to hq_app    using (true) with check (true);
create policy worker_card_ingest on worker_card for select to hq_ingest
  using (worker in ('parser', 'fetcher') and status = 'current');
grant select (worker, n, card, status) on worker_card to hq_ingest;   -- not created_by: that names a person

-- 4b. Read the number of each step of its own workers' tasks, in the Brain it named, so the next
-- number needs no guessing. Only task_id and n: not what a step did, cost or said.
-- The same two columns let "insert ... on conflict (task_id, n) do nothing" work.
create policy run_step_ingest_read on run_step for select to hq_ingest
  using (brain_id = (select public.current_brain())
         and exists (select 1 from public.task t
                      where t.id = run_step.task_id and t.worker in ('parser', 'fetcher')));
grant select (task_id, n) on run_step to hq_ingest;

-- 4c. Start a follow-up task, the way a card's starts_on says (worker.md, loop step 7):
--   * for a worker whose current card has a starts_on list that names an event of the record
--     service: 'record.parsed'. Never for "parser" or "fetcher": the record service may queue and
--     take their tasks itself, so a follow-up for them would skip A2 and could chain without end
--   * after a task of its own workers ("parent_id") in the Brain it named, and the new task is in
--     that Brain too
--   * of kind 'intake': a record event starts intake work
--   * its input is {"record_id": "<id>"} and nothing else, and that record is in the same Brain
--   * at most one per parent task and worker (the index below)
--   * with no money: budget, spent and held are 0, and it cannot write them
--   * 'waiting', by an event, asked by nobody, not a dry run, not taken, with no handover. The
--     access service's worker loop gives it its card's budget and starts it (task A2)
-- The function reads the cards of other workers and the parent task, which the record service
-- cannot, so it runs as its owner. It returns yes or no, never a row. It asks for the Brain this
-- piece of work named, not for one given to it.
create function follow_up_allowed(of_parent uuid, of_worker text) returns boolean
  language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select of_worker not in ('parser', 'fetcher')
     and exists (select 1 from public.task p
                  where p.id = of_parent and p.brain_id = public.current_brain() and p.worker in ('parser', 'fetcher'))
     and exists (select 1 from public.worker_card w
                  where w.worker = of_worker and w.status = 'current'
                    and jsonb_typeof(w.card -> 'starts_on') = 'array'
                    and (w.card -> 'starts_on') ?| array['record.parsed'])
$$;
grant execute on function follow_up_allowed(uuid, text) to hq_ingest;

-- The record is looked for as the record service, so its own rule on "record" holds the Brain too.
-- A record_id that is not a uuid in small letters matches nothing: it is cast only after the pattern
-- said yes, so it cannot raise an error, and the lookup uses the record's key.
create policy task_ingest_follow_up on task for insert to hq_ingest
  with check (brain_id = (select public.current_brain())
              and public.follow_up_allowed(parent_id, worker)
              and worker not in ('parser', 'fetcher')
              and kind = 'intake'
              and jsonb_typeof(input) = 'object' and (input - 'record_id') = '{}'::jsonb
              and jsonb_typeof(input -> 'record_id') = 'string'
              and exists (select 1 from public.record r
                           where r.brain_id = task.brain_id and r.id = case when (task.input ->> 'record_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                                                    then (task.input ->> 'record_id')::uuid end)
              and budget_usd = 0 and spent_usd = 0 and held_usd = 0
              and trigger = 'event' and state = 'waiting' and asked_by is null and not dry_run
              and attempts = 0 and lease_until is null and handover is null and dedupe is null);
-- Only these columns. Every other one takes its default: no budget, no money, now. Not "dedupe":
-- that list is shared by every task, and the record service could take a text another task needs.
grant insert (brain_id, worker, kind, trigger, state, input, parent_id) on task to hq_ingest;

-- A database that already holds two such tasks for one parent and worker stops here. No code
-- wrote such rows before 0004.
-- One follow-up per parent task and worker, for every writer. A second one is refused
-- (or skipped with "on conflict do nothing"), so a loop cannot fill the Queue.
create unique index task_one_follow_up on task (parent_id, worker) where trigger = 'event' and parent_id is not null;
