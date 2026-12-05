-- 0016: areas and types (v1 contracts, C1; approved by esad on 5 Dec 2026, 7:39 PM Istanbul).
--
-- The rule is three layers, each with one owner:
--   Area   the Map's colour and who may see it. Same for every company. Decided by config/sections.yaml.
--   Group  a kind of thing: Projeler, Makineler, Hatlar. Decided by types: core, a sector pack, the company's own.
--   Thing  one project, one machine, one line. Decided by the Brain, as it finds them.
--
-- What this file does:
--   1. Makes the sales areas H and F ours only. (Areas N and Y are added by "pnpm db:seed", from config/sections.yaml.
--      No row moves: every area keeps its letter, because the letter is stored in questions, share links,
--      answers and frozen exam questions. A thing in an area that its kind of Brain does not have is
--      refused by section_floor (0002), so nothing can use N or Y before the seed has made them.)
--   2. thing_type: the groups every company and every sector share. Not sealed. Only the seed writes it.
--   3. brain_type: a company's own groups. Sealed like every knowledge table.
--   4. brain.pack: the sector pack a company uses. Null for our own Brain.
--   5. thing.type_key and a trigger that finds the type and SETS the thing's area and kind from it. So a person-type
--      thing is kind "role" and level 3 by the rules of 0002, and an area can never disagree with its type.
--   6. A type's area and kind never change once a thing uses it.
--
-- Errors named here: HQ003, a type rule was broken (an unknown type, a type changed that things use, an example
-- that is not a thing of this Brain, a pack that does not exist).
--
-- This file names a sealed table (thing) and reads others. A migration that does must say so first.
set local hq.all_brains = 'on';

-- ---------- 1. the sales areas are ours only ----------
-- Only tightens what a share link reads (a link that listed them already lost them). The seed says the same.
update section set us_only = true where brain_kind = 'company' and code in ('H', 'F');

-- ---------- 2. the types every company shares ----------
-- "pack" is 'core' or a sector's name. "area" is a section letter of a company Brain. "base" is one of the
-- thing kinds. Seeded by "pnpm db:seed" from config/types/core.yaml and config/types/packs/*.yaml.
-- The services read it. A share link reads nothing of it. Nothing is deleted.
create table thing_type (
  pack    text not null,
  key     text not null,
  label   text not null,
  plural  text not null,
  area    text not null,
  base    text not null check (base in
    ('org', 'role', 'project', 'system', 'place', 'topic', 'offer', 'build', 'worker', 'money', 'company', 'product', 'brand', 'other')),
  primary key (pack, key),
  constraint thing_type_words check (pack <> '' and key <> '' and label <> '' and plural <> '' and area <> '')
);
grant select on thing_type to hq_app, hq_ingest, hq_maint;

-- ---------- 3. a company's own types ----------
-- Sealed. A proposal is a queue_item of kind 'proposal'; a person approves it. Nothing is deleted: a type that is
-- no longer wanted is 'retired', and the things that carry it keep it.
-- "proposed_by" is the worker that proposed it (or empty for a person's own). "approved_by" is always a person.
-- There is no "pack" here: the Brain is the owner. "examples" are things of this Brain that show what the type means.
create table brain_type (
  brain_id     uuid not null references brain (id),
  key          text not null,
  label        text not null,
  plural       text not null,
  area         text not null,
  base         text not null check (base in
    ('org', 'role', 'project', 'system', 'place', 'topic', 'offer', 'build', 'worker', 'money', 'company', 'product', 'brand', 'other')),
  state        text not null default 'proposed' check (state in ('proposed', 'approved', 'retired')),
  proposed_by  text,
  approved_by  uuid references person (id),
  examples     uuid[] not null default '{}',
  created_at   timestamptz not null default now(),
  primary key (brain_id, key),
  constraint brain_type_words check (key <> '' and label <> '' and plural <> '' and area <> ''),
  constraint brain_type_approved_by_person check (state <> 'approved' or approved_by is not null)
);

alter table brain_type enable row level security;
alter table brain_type force row level security;
create policy brain_type_app on brain_type for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy brain_type_maint on brain_type for select to hq_maint using (true);
create policy brain_type_maint_erase on brain_type for delete to hq_maint using (true);
do $$ begin
  execute format('create policy brain_type_owner on public.brain_type for all to %I
                    using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
-- The access service reads, adds and changes them in the Brain it named. It never deletes.
-- The erase rights read and delete them. The record service and a share link get nothing.
grant select, insert, update on brain_type to hq_app;
grant select, delete on brain_type to hq_maint;

-- ---------- 4. the sector pack of a company ----------
alter table brain add column pack text;
alter table brain add constraint brain_own_has_no_pack check (kind <> 'own' or pack is null);
grant update (pack) on brain to hq_app;

-- A pack must exist: it has at least one type in thing_type. "core" is not a sector pack.
-- A pack may change, but never so that a thing is left with a type the Brain can no longer reach, and never so that
-- one of the Brain's own types (in any state) takes the key of a type of the new pack (an own type may not shadow
-- core or its pack: brain_type_fixed). It reads the Brain's things and own types, which a writer in another Brain's
-- name cannot, so it runs as its owner, switches hq.all_brains on for its own reads (as thing_type_fixed does), puts
-- it back, and looks at new.id only. The access service changes pack through its column right; the trigger runs the
-- same for it.
create function brain_pack_known() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  lost   text;
  taken  text;
begin
  if new.pack is not null and (new.pack = 'core'
      or not exists (select from public.thing_type t where t.pack = new.pack)) then
    raise exception 'the pack "%" does not exist: a pack is a file in config/types/packs/', new.pack using errcode = 'HQ003';
  end if;
  if tg_op = 'UPDATE' and new.pack is distinct from old.pack then
    perform set_config('hq.all_brains', 'on', true);
    if old.pack is not null then
      select string_agg(distinct x.type_key, ', ') into lost from public.thing x
       where x.brain_id = new.id
         and exists (select from public.thing_type t where t.pack = old.pack and t.key = x.type_key)
         and not exists (select from public.thing_type c where c.pack = 'core' and c.key = x.type_key)
         and not exists (select from public.brain_type o where o.brain_id = new.id and o.key = x.type_key
                            and o.state in ('approved', 'retired'));
    end if;
    if new.pack is not null then
      select string_agg(o.key, ', ') into taken from public.brain_type o
       where o.brain_id = new.id and exists (select from public.thing_type t where t.pack = new.pack and t.key = o.key);
    end if;
    perform set_config('hq.all_brains', before, true);
    if lost is not null then
      raise exception 'the pack cannot change: things have types of the old pack that nothing else gives them (%)', lost
        using errcode = 'HQ003';
    end if;
    if taken is not null then
      raise exception 'the pack cannot change: the Brain''s own types take keys of the new pack (%)', taken
        using errcode = 'HQ003';
    end if;
  end if;
  return new;
end $$;
create trigger brain_pack_known before insert or update of pack on brain
  for each row execute function brain_pack_known();

-- ---------- 5. a thing's type sets its area and its kind ----------
alter table thing add column type_key text;
create index thing_type_key on thing (brain_id, type_key) where type_key is not null;

-- On insert, and when type_key changes: the type is the Brain's own approved one first, then its pack's, then core.
-- An unknown key is refused. Then section_code is the type's area and kind is the type's base, whatever the writer said.
-- Types are for company Brains: the areas of our own Brain are other sections that share some letters.
-- When kind or section_code is changed on a thing that already has a type, the type sets them again, so they
-- cannot drift apart. That time a type that has been retired still counts (the thing was typed before). A type that
-- is only proposed never counts, at any time.
-- Named "thing_a_type" so that it runs before thing_level and thing_merged_level, which read kind and section_code
-- (triggers of one kind run in the order of their names).
create function thing_type_apply() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  of_kind  text;
  of_pack  text;
  to_area  text;
  to_base  text;
  settled  boolean := false;
begin
  if tg_op = 'UPDATE' then settled := new.type_key is not distinct from old.type_key; end if;
  if new.type_key is null then
    return new;
  end if;
  select b.kind, b.pack into of_kind, of_pack from public.brain b where b.id = new.brain_id;
  if of_kind is distinct from 'company' then
    raise exception 'a thing has a type only in a company Brain' using errcode = 'HQ003';
  end if;

  select t.area, t.base into to_area, to_base from public.brain_type t
   where t.brain_id = new.brain_id and t.key = new.type_key and (t.state = 'approved' or (settled and t.state = 'retired'));
  if not found and of_pack is not null then
    select t.area, t.base into to_area, to_base from public.thing_type t where t.pack = of_pack and t.key = new.type_key;
  end if;
  if not found then
    select t.area, t.base into to_area, to_base from public.thing_type t where t.pack = 'core' and t.key = new.type_key;
  end if;
  if not found then
    raise exception 'the type "%" is not a type of this Brain: not its own approved type, not in its pack, not core', new.type_key
      using errcode = 'HQ003';
  end if;
  new.section_code := to_area;
  new.kind := to_base;
  return new;
end $$;
create trigger thing_a_type before insert or update of type_key, kind, section_code on thing
  for each row execute function thing_type_apply();

-- ---------- 6. a type's area and kind never change once a thing uses it ----------
-- thing_type: written by the seed only. It reads thing in every Brain to know whether a type is used, which the
-- owner may only do with hq.all_brains on, so this runs as the owner, switches it on for its own read and puts it back
-- (as record_level_changed does). A type counts as used when a company Brain that can reach it (core, or its pack)
-- has a thing with that key.
create function thing_type_fixed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  used   boolean;
begin
  if not exists (select from public.section s where s.brain_kind = 'company' and s.code = new.area) then
    raise exception 'the type %/%: "%" is not an area of a company Brain', new.pack, new.key, new.area using errcode = 'HQ003';
  end if;
  if tg_op = 'UPDATE' then
   if (old.pack, old.key, old.area, old.base) is distinct from (new.pack, new.key, new.area, new.base) then
    perform set_config('hq.all_brains', 'on', true);
    select exists (select from public.thing t join public.brain b on b.id = t.brain_id
                    where t.type_key = old.key and b.kind = 'company' and (old.pack = 'core' or b.pack = old.pack))
      into used;
    perform set_config('hq.all_brains', before, true);
    if used then
      raise exception 'the type %/% is used by things: its key, area and kind can no longer change', old.pack, old.key
        using errcode = 'HQ003';
    end if;
   end if;
  end if;
  return new;
end $$;
create trigger thing_type_fixed before insert or update on thing_type
  for each row execute function thing_type_fixed();

-- brain_type: runs as the writer, inside its Brain, so it sees the Brain's things and no others.
-- Every example must be a thing of this Brain (an array cannot carry a key, so the trigger holds it: the same
-- Brain, by the thing_brain_id_key of 0002, is what it checks).
create function brain_type_fixed() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  named   int;
  present int;
begin
  if not exists (select from public.section s where s.brain_kind = 'company' and s.code = new.area) then
    raise exception 'the type "%": "%" is not an area of a company Brain', new.key, new.area using errcode = 'HQ003';
  end if;
  -- A Brain's own type may not shadow a key of core or of its own pack (the rule scripts/lib/config.ts holds for packs).
  if exists (select from public.thing_type t where t.key = new.key
              and (t.pack = 'core' or t.pack = (select b.pack from public.brain b where b.id = new.brain_id))) then
    raise exception 'the type "%": a Brain''s own type may not take a key of core or of its pack', new.key using errcode = 'HQ003';
  end if;
  if tg_op = 'UPDATE' then
    if (old.key, old.area, old.base) is distinct from (new.key, new.area, new.base)
       and exists (select from public.thing t where t.brain_id = old.brain_id and t.type_key = old.key) then
      raise exception 'the type "%" is used by things: its key, area and kind can no longer change', old.key using errcode = 'HQ003';
    end if;
  end if;
  if cardinality(new.examples) > 0 then
    if array_position(new.examples, null) is not null then
      raise exception 'an example of the type "%" is empty', new.key using errcode = 'HQ003';
    end if;
    select count(distinct e) into named from unnest(new.examples) e;
    select count(*) into present from public.thing t where t.brain_id = new.brain_id and t.id = any (new.examples);
    if present <> named then
      raise exception 'every example of the type "%" must be a thing of this Brain', new.key using errcode = 'HQ003';
    end if;
  end if;
  return new;
end $$;
create trigger brain_type_fixed before insert or update on brain_type
  for each row execute function brain_type_fixed();
