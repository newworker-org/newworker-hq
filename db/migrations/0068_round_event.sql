set local hq.all_brains = 'on';
-- 0068 (contract list 5, lines L5 and L7, his yes of 11 Dec 11:10 AM; plan 1, task R2.1): a research round's events,
-- in the order they were written, for the live research screen (design 1, part 10).
--
-- One row is one thing a round did that the screen draws: a fact written, a topic made, a link written, a fact passed
-- or thrown out by the second reader. A row holds ids, a kind, a host and a time, never a name or a text: the screen's
-- read joins the fact's topic, area and question through the sealed module with the Brain named. The rows are written
-- by the access service in the same piece of work as what they record (src/data/round-events.ts), only for a task under
-- a research round (its root is worker research-plan, kind research), and never changed. root_id is the round's root
-- task; no key points at the task, the fact, the topic or the record, so a row never holds a removal or an erase back
-- (a read skips an id that is gone).
--
-- seq numbers the rows across every Brain, only upward; tx is the writing transaction. The screen asks every 2 s with
-- a cursor (src/data/round-live.ts): it is sent only rows of transactions that have ended for every reader
-- (tx below the snapshot's xmin), and the cursor keeps that xmin, so a row of a transaction that was still open at
-- the last read is sent once it ends, even when its seq is below rows already sent. The index (root_id, seq) serves
-- that read; task_root (0040) serves the round's tasks.
--
-- The seal, as for every Brain table, with the wall of 0052: a customer's session reads and writes none, also in its
-- own Brain (a round is ours; design 1, part 10). The record service and a share link have no right on it. The erase
-- right reads and deletes. No row of a sealed table changes here; the first line is there because the file names one.

create table round_event (
  seq        bigint generated always as identity primary key,
  brain_id   uuid not null references brain (id),
  root_id    uuid not null,
  task_id    uuid not null,
  at         timestamptz not null default clock_timestamp(),
  tx         xid8 not null default pg_current_xact_id(),
  kind       text not null constraint round_event_kind
               check (kind in ('fact', 'topic', 'link', 'passed', 'thrown')),
  claim_id   uuid,
  thing_id   uuid,
  record_id  uuid,
  host       text constraint round_event_host
               check (host is null or (char_length(host) between 1 and 253 and host ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$')),
  -- what each kind names: a fact, a link, a verdict name their fact; a topic names its thing
  constraint round_event_ids check (
    (kind = 'topic' and thing_id is not null and claim_id is null)
    or (kind <> 'topic' and claim_id is not null and thing_id is null))
);
create index round_event_root on round_event (root_id, seq);
comment on table round_event is
  'A research round''s events in the order written (0068): fact, topic, link, passed, thrown. Ids, a host, a time.';

alter table round_event enable row level security;
alter table round_event force row level security;
create policy round_event_app_read on round_event for select to hq_app
  using (brain_id = (select public.current_brain()));
create policy round_event_app_add on round_event for insert to hq_app
  with check (brain_id = (select public.current_brain()));
create policy round_event_maint on round_event for select to hq_maint using (true);
create policy round_event_maint_erase on round_event for delete to hq_maint using (true);
create policy round_event_member_wall on round_event as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()))
  with check (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()));
create policy round_event_member_none on round_event as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '')
  with check (coalesce(current_setting('hq.session', true), '') = '');
do $$
begin
  execute format('create policy round_event_owner on public.round_event for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;

grant select, insert (brain_id, root_id, task_id, kind, claim_id, thing_id, record_id, host) on round_event to hq_app;
grant select, delete on round_event to hq_maint;
