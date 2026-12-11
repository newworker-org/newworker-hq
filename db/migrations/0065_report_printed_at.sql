-- 0065 (plan 4, task P.3; his yes, 11 Dec 2026, "Yes, add the mark"): when a report's PDF was kept.
--
--   printed_at   null until the worker loop has kept the frozen report's PDF (ours, and for the guest edition and the
--                first report also the customer's), then the time it did. Set once: it goes from null to a time only
--                on a frozen whole-Brain report, and is never changed or cleared after. The screen shows
--                "PDF hazırlanıyor" for a frozen report while it is null, and "PDF" once it is set.
--
-- No row changes here: the new column starts null everywhere, and the loop fills it for the reports it prints. The
-- file names sealed tables, so it names every Brain for its own transaction, as the runner asks.
set local hq.all_brains = 'on';

alter table report add column printed_at timestamptz;

-- The guard of 0062, now also holding printed_at.
create or replace function report_guard() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  bad int;
begin
  if tg_op = 'INSERT' then
    if new.frozen then
      raise exception 'a report is written first and frozen after: it cannot be inserted frozen' using errcode = '23514';
    end if;
    if new.printed_at is not null then
      raise exception 'a report is printed after it is frozen: it cannot be inserted printed' using errcode = '23514';
    end if;
    return new;
  end if;
  if (new.brain_id, new.scope, new.scope_key, new.edition, new.room, new.number, new.kind)
     is distinct from (old.brain_id, old.scope, old.scope_key, old.edition, old.room, old.number, old.kind) then
    raise exception 'report %: its Brain, scope, edition, room, number and kind never change', old.id using errcode = '23514';
  end if;
  if old.frozen and (new.body, new.frozen, new.written_by, new.written_at)
     is distinct from (old.body, old.frozen, old.written_by, old.written_at) then
    raise exception 'report % is frozen: its body cannot change', old.id using errcode = '23514';
  end if;
  if new.printed_at is distinct from old.printed_at
     and (old.printed_at is not null or not new.frozen or new.scope <> 'brain') then
    raise exception 'report %: printed_at is set once, on a frozen report of the whole Brain, and never changed', old.id
      using errcode = '23514';
  end if;
  if new.frozen and not old.frozen and new.room then
    select count(*) into bad from public.report_claim l
     where l.report_id = new.id and not public.claim_room_ok(l.brain_id, l.claim_id);
    if bad > 0 then
      raise exception 'report %: a room edition may be frozen only when every claim it links can be read through a share link today (% cannot)', new.id, bad
        using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
