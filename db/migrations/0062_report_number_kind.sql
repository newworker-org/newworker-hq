-- 0062 (plan 4, task P.1; contract list 1 line 6 "A report ID per Brain (R-0001)" and list 3 line 11 "A kind on a
-- report: guest edition, first report, our view"): every report of the whole Brain gets a number and a kind.
--
--   number   1, 2, 3 … per Brain, shown R-0001. Given by the database in the same statement as the insert, in the
--            order the reports are written; a number a writer sends is ignored. Never changed, never reused (a
--            report is deleted only with its whole Brain).
--   kind     'guest' (the room edition, Misafir sürümü), 'first' (the Brain's first report of its own, at most one)
--            or 'our_view' (every later one: Bizim görüşümüz, never shown to a customer). The database works it
--            out when the writer sends none. Never changed.
--
-- Only a report of the whole Brain (scope 'brain') has them. A report of a group, a thing or a drop has neither: it
-- opens from inside a numbered report, never from the Raporlar list.
--
-- The old rows are filled here: in each Brain, its whole-Brain reports are numbered by when they were written; the
-- room editions are 'guest', the earliest other one is 'first', the rest 'our_view'. `report` is sealed, so this file
-- names every Brain for its own transaction.
set local hq.all_brains = 'on';

alter table report add column number int;
alter table report add column kind text;

with ordered as (
  select id,
         row_number() over (partition by brain_id order by written_at, id) as n,
         room,
         row_number() over (partition by brain_id, room order by written_at, id) as nth_of_its_room
    from report
   where scope = 'brain'
)
update report r
   set number = o.n,
       kind = case when o.room then 'guest' when o.nth_of_its_room = 1 then 'first' else 'our_view' end
  from ordered o
 where o.id = r.id;

alter table report add constraint report_kind check (kind in ('guest', 'first', 'our_view'));
alter table report add constraint report_number_from_one check (number >= 1);
alter table report add constraint report_numbered_whole_brain
  check ((scope = 'brain') = (number is not null) and (scope = 'brain') = (kind is not null));
alter table report add constraint report_guest_is_room check (kind is null or (kind = 'guest') = room);
alter table report add constraint report_number_per_brain unique (brain_id, number);
create unique index report_one_first on report (brain_id) where kind = 'first';

-- The number and, when none was sent, the kind. One writer at a time per Brain (a lock held to the end of the
-- transaction), so two reports written at once never take the same number.
create function report_number() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.scope <> 'brain' then
    new.number := null;
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('report_number:' || new.brain_id::text, 0));
  select coalesce(max(r.number), 0) + 1 into new.number from public.report r where r.brain_id = new.brain_id;
  if new.kind is null then
    new.kind := case
      when new.room then 'guest'
      when exists (select from public.report r where r.brain_id = new.brain_id and r.kind = 'first') then 'our_view'
      else 'first'
    end;
  end if;
  return new;
end $$;
create trigger report_number before insert on report
  for each row execute function report_number();

-- The guard of 0017, now also holding the number and the kind.
create or replace function report_guard() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  bad int;
begin
  if tg_op = 'INSERT' then
    if new.frozen then
      raise exception 'a report is written first and frozen after: it cannot be inserted frozen' using errcode = '23514';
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
