-- 0019: a reason code on steps, phase ticks and moves, and the indexes for rounds, the queue, Sırada and the Sorter
-- (contract PR 2, part 2, task G5; approved by esad on 6 Dec 2026).
--
-- 1. run_step.reason: one code of REASON_CODES (packages/contracts/src/values.ts) for a step that failed, was skipped
--    or was blocked. Whoever writes such a step writes it. The record service's right on run_step is a list of columns, so
--    it is widened by this column. The share account has no right on run_step at all. "error" stays a text for a person and never holds a
--    fact's words (docs/contracts/events.md).
-- 2. phase_event: ticks on a phase gate, ticks taken back, and moves of a company Brain's phase. Sealed, only added.
--    Our own Brain has no phase: a row for it is refused (23514).
-- 3. Indexes for the reads this contract adds: a round's tasks, an address already kept, the queue of one Brain, tasks
--    that wait (Sırada), the open item of a fact or of a file, and the spot checks of a batch.
--
-- This file names a sealed table. A migration that does must say so first.
set local hq.all_brains = 'on';

-- ---------- 1. a reason on a step ----------
alter table run_step add column reason text;
alter table run_step add constraint run_step_reason_check check (reason in (
  'cap', 'no_room', 'paused', 'brain_archived',
  'model_down', 'provider_refused', 'maybe_billed', 'timeout', 'bad_reply', 'tool_errors',
  'robots', 'never_listed', 'never_load', 'refused_address', 'credentials_in_address', 'network_error', 'http_error',
  'too_many_redirects', 'not_text_or_pdf', 'encoded', 'too_large', 'duplicate',
  'seen', 'no_text', 'needs_ocr', 'password', 'damaged', 'unsupported', 'hash_mismatch', 'moved', 'other'));

-- The record service's right on run_step is a list of columns (0005, 0006): it may write the reason of its own steps too.
grant insert (reason) on run_step to hq_ingest;

-- ---------- 2. phase ticks and moves ----------
create table phase_event (
  id          uuid primary key default gen_random_uuid(),
  brain_id    uuid not null references brain (id),
  at          timestamptz not null default now(),
  kind        text not null check (kind in ('tick', 'untick', 'move')),
  item        text,
  from_phase  text check (from_phase in ('P0', 'P1', 'P2', 'P3', 'P4', 'P5')),
  to_phase    text check (to_phase in ('P0', 'P1', 'P2', 'P3', 'P4', 'P5')),
  missing     text[] not null default '{}',
  person_id   uuid references person (id),
  source      jsonb,
  note        text,
  constraint phase_event_brain_id_key unique (brain_id, id),
  constraint phase_event_note check (char_length(note) <= 500),
  -- A tick or an untick names its item and no phases. A move names both phases (two different ones) and no item.
  constraint phase_event_fields check (
    (kind = 'move' and item is null and from_phase is not null and to_phase is not null and from_phase <> to_phase)
    or (kind <> 'move' and item is not null and from_phase is null and to_phase is null and cardinality(missing) = 0))
);
create index phase_event_item on phase_event (brain_id, item, at desc) where kind <> 'move';
create index phase_event_moves on phase_event (brain_id, at desc) where kind = 'move';

-- Our own Brain has no phase (0015), so it has no ticks and no moves.
create function phase_event_brain() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if exists (select from public.brain b where b.id = new.brain_id and b.kind = 'own') then
    raise exception 'our own Brain has no phase' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger phase_event_brain before insert on phase_event
  for each row execute function phase_event_brain();

alter table phase_event enable row level security;
alter table phase_event force row level security;
create policy phase_event_app on phase_event for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy phase_event_maint on phase_event for select to hq_maint using (true);
create policy phase_event_maint_erase on phase_event for delete to hq_maint using (true);
do $$ begin
  execute format('create policy phase_event_owner on public.phase_event for all to %I
                    using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
-- Only added: no update and no delete for the access service.
grant select, insert on phase_event to hq_app;
grant select, delete on phase_event to hq_maint;

-- ---------- 3. indexes ----------
-- A round's tasks by parent (W4). The placeholder record of an address already kept (W4).
create index task_parent on task (parent_id) where parent_id is not null;
-- GET research: the newest rounds of a Brain. A round is a root task of the worker research-plan; without this index the read
-- would walk every fetcher, reader and sorter task of a busy Brain to find 20 rounds.
create index task_round on task (brain_id, created_at desc) where worker = 'research-plan' and parent_id is null;
create index record_url on record (brain_id, url) where url is not null;
-- GET /api/queue for one Brain (the Onlar view): the open items of a Brain, newest first by (created_at, id), so a page never
-- skips items that share a millisecond (queue_open serves all Brains; its ties are put in order by id).
create index queue_open_brain on queue_item (brain_id, created_at desc, id desc) where state = 'open';
-- GET /api/tasks?state=waiting (Sırada). state=queued is served by task_due (0001).
create index task_waiting on task (wake_at, id) where state = 'waiting';
-- The Sorter (B3): the open item of a fact, the open items that wait on a file (needs_you), the spot checks of a batch.
create index queue_open_claim on queue_item (claim_id) where state = 'open';
create index queue_open_record on queue_item (record_id) where state = 'open';
create index queue_score_batch on queue_item ((payload ->> 'batch_id')) where kind = 'score';
