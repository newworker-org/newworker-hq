set local hq.all_brains = 'on';
-- 0043: a record that is read into text is seen before its first fact (thread M, ruled 10 Dec 2026).
--
-- Why: record_seen (0012) keeps a row only for a record that has a fact, so a new file could not be found by search
-- until the Reader had written its first fact: minutes after the upload, and never for a file with no fact in it.
--
-- The rule, added to 0012's: a record with no fact at all, whose text is read (state parsed, sorted, read or
-- needs_you), has an "early" row:
--   level = the record's own level (an upload starts at 3; its passages carry the same level, 0002)
--   areas = every area of the Brain's kind
-- A fact says which area a record belongs to. Before the first fact the area is not known, so the record counts
-- as belonging to every area: only an asker who may see every area of the Brain, at the record's level or above,
-- sees its passages. Nobody held to some areas sees a file early that its facts may later put outside them.
-- The search statement does not change: it still asks "level <= the asker's and areas within the asker's".
--
-- What holds:
-- - The first fact of a record replaces the early row by the row worked out from the facts (0012's rule), in the
--   same statement. An early row is never merged into: its areas are a stand-in, not found areas.
-- - A record whose last fact is erased has no fact again: it gets its early row back, under the same rule.
--   A record that has facts, one of them with no level or area, still keeps no row: hidden, as before.
-- - A record that leaves the four states (failed, skipped, needs_ocr, received) and has no fact loses its early row.
-- - A record's level that changes (sorting) moves its early row in the same statement.
-- - Only triggers write the table, as before. The new functions are for the owner alone.
-- - An area added to a Brain's kind later is not added to early rows already written: such a row then asks for
--   the areas of the day it was written. pnpm db:seen-drift shows it, and the next change of the record mends it.

alter table record_seen add column early boolean not null default false;

-- The early rows of these records, worked out again: written for each that has no fact and is read into text,
-- removed for each that has no fact and is not. Records with a fact are not touched. Takes the records' locks.
create function record_seen_early(of_brain uuid, recs uuid[]) returns void language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.record_seen_lock(recs);
  with bare as (
    select r.id, r.sensitivity, r.state,
           (select array_agg(s.code order by s.code) from public.section s where s.brain_kind = b.kind) as areas
      from public.record r join public.brain b on b.id = r.brain_id
     where r.brain_id = of_brain and r.id = any(recs)
       and not exists (select 1 from public.claim c where c.brain_id = r.brain_id and c.record_id = r.id)),
  kept as (
    insert into public.record_seen as s (brain_id, record_id, level, areas, early)
    select of_brain, x.id, x.sensitivity, x.areas, true from bare x
     where x.state in ('parsed', 'sorted', 'read', 'needs_you') and cardinality(x.areas) > 0
    on conflict (brain_id, record_id) do update set level = excluded.level, areas = excluded.areas, early = true
    returning s.record_id)
  delete from public.record_seen s
   where s.brain_id = of_brain and s.record_id in (select x.id from bare x)
     and s.record_id not in (select k.record_id from kept k);
end $$;

-- 0012's rebuild, with two changes: a row worked out from facts is never early, and a record with no fact at all
-- is handed to record_seen_early instead of losing its row.
create or replace function record_seen_rebuild(of_brain uuid, recs uuid[]) returns void language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.record_seen_lock(recs);
  with x as (
    select c.brain_id, c.record_id, max(f.level) as level, array_agg(distinct f.area order by f.area) as areas
      from public.claim c
      cross join lateral (
        select c.sensitivity as level, c.section_code as area
        union all
        select t.sensitivity, t.section_code from public.thing t
         where t.brain_id = c.brain_id and t.id in (c.about_id, c.to_id)) f
     where c.brain_id = of_brain and c.record_id = any(recs)
     group by c.brain_id, c.record_id
    having bool_and(f.level is not null and f.area is not null)),
  kept as (
    insert into public.record_seen as s (brain_id, record_id, level, areas, early)
    select x.brain_id, x.record_id, x.level, x.areas, false from x
    on conflict (brain_id, record_id) do update set level = excluded.level, areas = excluded.areas, early = false
    returning s.record_id)
  -- A record with a fact or a thing that has no level or area keeps no row: hidden.
  delete from public.record_seen s
   where s.brain_id = of_brain and s.record_id = any(recs)
     and s.record_id not in (select x.record_id from x);
  -- A record with no fact at all: its early row, when its text is read.
  perform public.record_seen_early(of_brain, recs);
end $$;

-- 0012's trigger for new facts, with one change: an early row is not merged into. Its record is worked out from
-- all its facts, like a record with no row.
create or replace function record_seen_facts_added() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  b uuid;
  recs uuid[];
begin
  perform set_config('hq.all_brains', 'on', true);
  for b, recs in select n.brain_id, array_agg(distinct n.record_id)
                   from record_seen_new_facts n where n.record_id is not null group by n.brain_id loop
    perform public.record_seen_lock(recs);
    update public.record_seen s
       set level = greatest(s.level, x.level),
           areas = array(select distinct a from unnest(s.areas || x.areas) a order by a)
      from (select n.record_id, max(f.level) as level, array_agg(distinct f.area) as areas
              from record_seen_new_facts n
              cross join lateral (
                select n.sensitivity as level, n.section_code as area
                union all
                select t.sensitivity, t.section_code from public.thing t
                 where t.brain_id = n.brain_id and t.id in (n.about_id, n.to_id)) f
             where n.brain_id = b and n.record_id is not null
             group by n.record_id
            having bool_and(f.level is not null and f.area is not null)) x
     where s.brain_id = b and s.record_id = x.record_id and not s.early;
    perform public.record_seen_rebuild(b, array(
      select r from unnest(recs) r
       where not exists (select 1 from public.record_seen s
                          where s.brain_id = b and s.record_id = r and not s.early)));
  end loop;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;

-- All facts emptied at once (truncate, the owner only): no record has a fact, so every record that is read into
-- text has its early row and no other row stays.
create or replace function record_seen_facts_emptied() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  b uuid;
  recs uuid[];
begin
  perform set_config('hq.all_brains', 'on', true);
  delete from public.record_seen;
  for b, recs in select r.brain_id, array_agg(r.id) from public.record r group by r.brain_id loop
    perform public.record_seen_early(b, recs);
  end loop;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;

-- Records that are new, or whose state or level changed: their early rows are worked out again. The record service
-- writes the state and cannot read facts, so this runs as the owner, like 0012's triggers. Once per statement, with
-- all its records: record_seen_early takes their locks together, in 0012's one order, so a statement that moves many
-- records cannot take them one by one against a rebuild that takes them sorted. Only records that are, or were,
-- read into text count: a record kept and not yet read (received) costs nothing.
create function record_seen_records_added() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  b uuid;
  recs uuid[];
begin
  perform set_config('hq.all_brains', 'on', true);
  for b, recs in select n.brain_id, array_agg(n.id) from record_seen_new_records n
                  where n.state in ('parsed', 'sorted', 'read', 'needs_you') group by n.brain_id loop
    perform public.record_seen_early(b, recs);
  end loop;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create function record_seen_records_changed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  b uuid;
  recs uuid[];
begin
  perform set_config('hq.all_brains', 'on', true);
  for b, recs in select n.brain_id, array_agg(n.id)
                   from record_seen_new_records n join record_seen_old_records o on o.id = n.id
                  where (o.state is distinct from n.state or o.sensitivity is distinct from n.sensitivity)
                    and (o.state in ('parsed', 'sorted', 'read', 'needs_you')
                         or n.state in ('parsed', 'sorted', 'read', 'needs_you'))
                  group by n.brain_id loop
    perform public.record_seen_early(b, recs);
  end loop;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
-- A trigger with transition tables cannot name columns, so the second one runs on every update of record and
-- keeps only the rows whose state or level changed.
create trigger record_seen_records_added after insert on record
  referencing new table as record_seen_new_records
  for each statement execute function record_seen_records_added();
create trigger record_seen_records_changed after update on record
  referencing old table as record_seen_old_records new table as record_seen_new_records
  for each statement execute function record_seen_records_changed();

revoke all on function record_seen_early(uuid, uuid[]) from public;
revoke all on function record_seen_records_added() from public;
revoke all on function record_seen_records_changed() from public;

-- The records already there: each with no fact that is read into text gets its early row.
do $$
declare
  b uuid;
  recs uuid[];
begin
  for b, recs in select r.brain_id, array_agg(r.id) from public.record r group by r.brain_id loop
    perform public.record_seen_early(b, recs);
  end loop;
end $$;
