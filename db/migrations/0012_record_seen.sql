set local hq.all_brains = 'on';
-- 0012: what an asker needs to see a record's passages, stored once per record (task M12).
--
-- Why: the rule for who sees a passage (services/access/src/data/passages.ts) read every fact of the Brain
-- and every thing those facts name, for each search. At 109,000 passages that took 0.89 s (reports/b2.md).
--
-- The rule, as it stood: a passage is seen when its own level is at most the asker's, its record has at least
-- one fact, and every fact of that record (any state, any trust) and every thing those facts are about or point
-- to is at the asker's level or below and in one of the asker's areas. Said another way, for one record:
--   level = the highest level among its facts and the things they name
--   areas = every area of its facts and of the things they name
-- and the record's passages are seen when level <= the asker's level and every one of those areas is the
-- asker's. That is the same rule, not a close one. record_seen keeps these two values.
--
-- What holds:
-- - One row per record that has at least one fact. No row means hidden. A row never holds an empty list of
--   areas, so an empty value can never show a passage.
-- - Only the triggers below write it. No role is granted insert or update: the access service may read the
--   rows of the Brain it named, the erase rights may read and delete, the record service and a share link
--   get nothing. The owner passes only with hq.all_brains on, like every sealed table.
-- - The passage's own level is not stored: it is always its record's level (passage_inherit, 0002), and
--   the search still checks it on the passage.
-- - The triggers answer every change the rule reads: a fact added, changed (its id, Brain, record, level, area,
--   or the things it names), erased or emptied by a truncate, and a thing whose level or area changes. A record's level (sorting)
--   and a section's floor already rewrite the facts and things (0002), and so reach these triggers.
--   A new thing is named by no fact yet. A thing that a fact names cannot be deleted.
-- - They run once per statement (like 0010) and are "security definer": the record service and the erase
--   rights cannot read facts or things, so the work runs as the owner, switches hq.all_brains on for itself,
--   and puts it back. Each works only on the Brains and records named by the rows its statement changed.
-- - A new fact can only raise the level or add an area, so an insert merges into the record's row. Any other
--   change works the record's row out again from all its facts.
-- - Two writers at once: before it reads, each change takes a transaction lock for the records it works on
--   (one of 256 per record, in a fixed order, the two-number form so it never meets the one-number
--   locks of the access service). The statement after the lock sees every fact committed before it.
--   Two pieces of work that change facts of the same record (or of two records that share a lock) wait
--   for each other until the first one ends.
--
-- A drift check (pnpm db:seen-drift) compares every row with the rule worked out again. Run it after every
-- migration and every restore: a restore or a trigger switched off would leave the rows behind.

create table record_seen (
  brain_id  uuid not null,
  record_id uuid not null,
  level     smallint not null constraint record_seen_level check (level between 1 and 4),
  areas     text[] not null constraint record_seen_areas check (cardinality(areas) > 0),
  primary key (brain_id, record_id),
  constraint record_seen_record foreign key (brain_id, record_id) references record (brain_id, id) on delete cascade
);

-- The seal, as on the other knowledge tables. The access service reads only.
alter table record_seen enable row level security;
alter table record_seen force row level security;
create policy record_seen_app on record_seen for select to hq_app
  using (brain_id = (select public.current_brain()));
create policy record_seen_maint on record_seen for select to hq_maint using (true);
create policy record_seen_maint_erase on record_seen for delete to hq_maint using (true);
do $$ begin
  execute format('create policy record_seen_owner on public.record_seen for all to %I
                    using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
grant select on record_seen to hq_app;
grant select, delete on record_seen to hq_maint;

-- The locks of these records, for this transaction: one of 256 per record, taken in a fixed order.
create function record_seen_lock(recs uuid[]) returns void language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(12, k.bucket)
     from (select distinct abs(hashtext(r::text) % 256) as bucket from unnest(recs) r order by 1) k;
end $$;

-- Works the rows of these records out again from all their facts. Takes the records' locks first, so the
-- statement after it sees every fact committed before.
create function record_seen_rebuild(of_brain uuid, recs uuid[]) returns void language plpgsql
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
    insert into public.record_seen as s (brain_id, record_id, level, areas)
    select x.brain_id, x.record_id, x.level, x.areas from x
    on conflict (brain_id, record_id) do update set level = excluded.level, areas = excluded.areas
    returning s.record_id)
  -- A record with no fact left (or a fact or thing with no level or area) keeps no row: hidden.
  delete from public.record_seen s
   where s.brain_id = of_brain and s.record_id = any(recs)
     and s.record_id not in (select x.record_id from x);
end $$;

-- New facts. A record that has a row takes the new facts' levels and areas into it: a new fact can only
-- raise the level or add an area. A record with no row is worked out from all its facts (its first fact,
-- or a row that is missing for another reason: never merged into nothing).
create function record_seen_facts_added() returns trigger language plpgsql security definer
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
     where s.brain_id = b and s.record_id = x.record_id;
    perform public.record_seen_rebuild(b, array(
      select r from unnest(recs) r
       where not exists (select 1 from public.record_seen s where s.brain_id = b and s.record_id = r)));
  end loop;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger record_seen_facts_added after insert on claim
  referencing new table as record_seen_new_facts
  for each statement execute function record_seen_facts_added();

-- Changed facts: the record before and after of every fact whose id, Brain, record, level, area or things changed.
create function record_seen_facts_changed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  b uuid;
  recs uuid[];
begin
  perform set_config('hq.all_brains', 'on', true);
  for b, recs in
    select x.brain_id, array_agg(distinct x.record_id)
      -- A full join on the id: a fact whose id changed has a row before with no row after, and the other way
      -- round, so both of its records are worked out again.
      from (select o.brain_id, o.record_id, n.brain_id as brain_after, n.record_id as record_after
              from record_seen_old_facts o full join record_seen_new_facts n on n.id = o.id
             where o.id is null or n.id is null
                or (o.brain_id, o.record_id, o.sensitivity, o.section_code, o.about_id, o.to_id)
                   is distinct from (n.brain_id, n.record_id, n.sensitivity, n.section_code, n.about_id, n.to_id)) d
      cross join lateral (values (d.brain_id, d.record_id), (d.brain_after, d.record_after)) x(brain_id, record_id)
     where x.record_id is not null
     group by x.brain_id
  loop
    perform public.record_seen_rebuild(b, recs);
  end loop;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger record_seen_facts_changed after update on claim
  referencing old table as record_seen_old_facts new table as record_seen_new_facts
  for each statement execute function record_seen_facts_changed();

-- Erased facts (the erase rights, or the owner).
create function record_seen_facts_erased() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  b uuid;
  recs uuid[];
begin
  perform set_config('hq.all_brains', 'on', true);
  for b, recs in select o.brain_id, array_agg(distinct o.record_id)
                   from record_seen_old_facts o where o.record_id is not null group by o.brain_id loop
    perform public.record_seen_rebuild(b, recs);
  end loop;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger record_seen_facts_erased after delete on claim
  referencing old table as record_seen_old_facts
  for each statement execute function record_seen_facts_erased();

-- All facts emptied at once (truncate, the owner only; a truncate of thing, passage or record with "cascade"
-- empties claim too, and record_seen follows a record by its key). No fact is left, so no row may be left.
create function record_seen_facts_emptied() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  delete from public.record_seen;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger record_seen_facts_emptied after truncate on claim
  for each statement execute function record_seen_facts_emptied();

-- Things whose level or area changed (a stated level, a merge, a floor, a move): every record whose facts name them.
create function record_seen_things_changed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  b uuid;
  recs uuid[];
begin
  perform set_config('hq.all_brains', 'on', true);
  for b, recs in
    select c.brain_id, array_agg(distinct c.record_id)
      from (select n.brain_id, n.id
              from record_seen_old_things o join record_seen_new_things n on n.id = o.id
             where (o.brain_id, o.sensitivity, o.section_code) is distinct from (n.brain_id, n.sensitivity, n.section_code)) t
      join public.claim c on c.brain_id = t.brain_id and (c.about_id = t.id or c.to_id = t.id)
     where c.record_id is not null
     group by c.brain_id
  loop
    perform public.record_seen_rebuild(b, recs);
  end loop;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger record_seen_things_changed after update on thing
  referencing old table as record_seen_old_things new table as record_seen_new_things
  for each statement execute function record_seen_things_changed();

-- The fill: every record of every Brain that has a fact. The same expression as record_seen_rebuild.
insert into record_seen (brain_id, record_id, level, areas)
select c.brain_id, c.record_id, max(f.level), array_agg(distinct f.area order by f.area)
  from claim c
  cross join lateral (
    select c.sensitivity as level, c.section_code as area
    union all
    select t.sensitivity, t.section_code from thing t
     where t.brain_id = c.brain_id and t.id in (c.about_id, c.to_id)) f
 where c.record_id is not null
 group by c.brain_id, c.record_id
having bool_and(f.level is not null and f.area is not null);

-- The planner's numbers for the new table, now: without them it takes the filled table for empty and joins the
-- passages one record at a time (411 ms in place of 166 ms on the 142,562 passages of hq_5000, task M12).
analyze record_seen;
