-- 0036 (contract yes of 10 Dec, lines 39 and 46; page 7 "upkeep and order", step 4d): the house beat and the alarm log.
--
-- house_beat: one row for each part of the house that must keep running: the worker loop ('loop', the access
-- service) and the file reader ('reader', the record service). The part rewrites its row on every round of its
-- loop, also when it has nothing to do. `at` is the last round. `took_at` is the last time the part took a task:
-- a part that beats but takes nothing while work is due is stuck too (10 Dec: the live loop ran for an hour and
-- took no task, because no worker card was current, and nobody was told). worker_beat stays as it is: it says
-- which task a worker works on, and it is empty while nothing runs.
--
-- alarm: the log of the six "Şimdi" alarms of page 7. One row from the moment an alarm is seen until it is seen
-- to be over: `opened_at`, `last_seen_at` and `seen` (how many checks saw it), `closed_at` when a check finds it
-- over. At most one open row for each code. A row is never deleted and never opened again: a new opening is a new
-- row. The code says which of the six it is:
--   1  loop_silent      the worker loop wrote no beat for 15 minutes while it should be awake
--      work_untaken     work is due and nothing took a task for 15 minutes (also: the work has no current card)
--      reader_silent    the file reader wrote no beat for 15 minutes while it should be awake
--   2  (the HQ or its database does not answer: only the outside watcher can tell, so it is in the watcher's log)
--   3  copy_failed, night_missed      4  restore_failed      5  money_cap      6  seal_failed
-- The codes for 3 to 6 are here so the list is whole; nothing writes them yet. A row holds no Brain, no name and
-- no text: what goes out of the house carries no content (page 7, step 4d).
--
-- Not sealed: neither table names a Brain. The access service reads both, writes only the loop's beat, and opens,
-- sees and closes alarms (never deletes). The record service reads and writes only the reader's beat. A share link
-- and the erase right have no right on either.
-- No row of a sealed table changes here.

create table house_beat (
  part     text primary key check (part in ('loop', 'reader')),
  at       timestamptz not null default now(),
  took_at  timestamptz
);

alter table house_beat enable row level security;
create policy house_beat_app_read   on house_beat for select to hq_app using (true);
create policy house_beat_app_add    on house_beat for insert to hq_app with check (part = 'loop');
create policy house_beat_app_write  on house_beat for update to hq_app using (part = 'loop') with check (part = 'loop');
create policy house_beat_ingest     on house_beat for all to hq_ingest using (part = 'reader') with check (part = 'reader');
grant select, insert, update on house_beat to hq_app;
grant select, insert, update on house_beat to hq_ingest;

create table alarm (
  id            uuid primary key default gen_random_uuid(),
  code          text not null check (code in ('loop_silent', 'work_untaken', 'reader_silent', 'copy_failed', 'night_missed',
                                              'restore_failed', 'money_cap', 'seal_failed')),
  opened_at     timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  seen          int not null default 1 constraint alarm_seen check (seen >= 1),
  closed_at     timestamptz,
  constraint alarm_seen_after_open check (last_seen_at >= opened_at),
  constraint alarm_closed_after_seen check (closed_at is null or closed_at >= last_seen_at)
);
create unique index alarm_one_open on alarm (code) where closed_at is null;
create index alarm_opened on alarm (opened_at desc);

-- An alarm that is closed stays closed, and what it says never changes: only an open row is seen again (its count and
-- its last time only go forward) or closed.
create function alarm_closed_stays() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if old.closed_at is not null then
    raise exception 'alarm % is closed', old.id using errcode = '23514';
  end if;
  if new.code <> old.code or new.opened_at <> old.opened_at or new.id <> old.id then
    raise exception 'alarm % keeps its code and its opening', old.id using errcode = '23514';
  end if;
  if new.seen < old.seen or new.last_seen_at < old.last_seen_at then
    raise exception 'alarm % is seen forward only', old.id using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function alarm_closed_stays() from public;
create trigger alarm_closed_stays before update on alarm for each row execute function alarm_closed_stays();

alter table alarm enable row level security;
create policy alarm_app on alarm for all to hq_app using (true) with check (true);
grant select, insert, update on alarm to hq_app;
