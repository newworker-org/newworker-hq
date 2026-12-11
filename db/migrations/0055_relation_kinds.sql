set local hq.all_brains = 'on';

-- 0055: links and who made a thing (page 8 of the plan, task T8-2). Muhammed's yes: his card tap of 11 Dec 2026,
-- 12:31 PM, "Yes to all three" (ledger line "T8-2 contract approved"). No row of a sealed table changes here; the file
-- names sealed tables, so it says so first.
--
--   thing.made_by        the person who made the thing by hand. Null: the engine made it. Set when the thing is
--                        written and never changed or cleared after (as thing.listed_from, 0050).
--   relation_kind        the link words: a shared list (rows with no Brain: core, or a sector pack) and a Brain's own
--                        words (rows with a Brain, sealed like every knowledge table). Every Brain starts with the
--                        14 words of page 8, seeded from config/relations.yaml. A Brain's own word is one the link
--                        step heard that fits none of the list ("taught"): it waits for a person (the Teach card,
--                        T8-4) until approved_by names one.
--   claim_relation_listed   a claim of kind relation names a word of its Brain's list (its own rows, its pack's or
--                        core's). Checked on insert and when the word, the kind or the Brain is written, so a stored
--                        row is never refused for a later change of something else.
--
-- One shared word is for code only: "replaced_by" (task P9, a paper replaced by a newer paper). The link step never
-- writes it, and a Brain never owns a code-only word. The lead's ruling, 11 Dec 2026.

-- ---------- 1. who made a thing ----------
alter table thing add column made_by uuid references person (id);

create function thing_made_by_rule() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.made_by is distinct from old.made_by then
    raise exception 'who made a thing is set when it is written and never changed' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function thing_made_by_rule() from public;
create trigger thing_made_by_rule before update of made_by on thing
  for each row execute function thing_made_by_rule();

-- ---------- 2. the link words ----------
create table relation_kind (
  id           uuid primary key default gen_random_uuid(),
  brain_id     uuid references brain (id),   -- null: a shared word (core or a pack)
  pack         text,                         -- a shared word's pack: 'core' or a sector's name. Null for a Brain's own
  key          text not null,                -- what a claim's "relation" holds
  label        text not null,                -- the Turkish word on screen
  words        text[] not null default '{}', -- the plain English words the link step writes that mean it
  code_only    boolean not null default false, -- written by code only, never by the link step
  proposed_by  text,                         -- a Brain's own word: the worker that heard it, or empty for a person's
  approved_by  uuid references person (id),  -- a Brain's own word: the person who kept it. Empty: a Teach card waits
  created_at   timestamptz not null default now(),
  constraint relation_kind_owner check ((brain_id is null) <> (pack is null)),
  constraint relation_kind_words check (key <> '' and key = btrim(key) and label <> '' and pack <> ''
                                        and array_position(words, null) is null and array_position(words, '') is null),
  constraint relation_kind_code_only_shared check (not code_only or brain_id is null),
  constraint relation_kind_people_only_own check (brain_id is not null or (proposed_by is null and approved_by is null))
);
create unique index relation_kind_shared_key on relation_kind (pack, key) where brain_id is null;
create unique index relation_kind_own_key on relation_kind (brain_id, key) where brain_id is not null;

alter table relation_kind enable row level security;
alter table relation_kind force row level security;
-- The access service reads the shared words and its Brain's own, adds and changes only its Brain's own.
create policy relation_kind_app_read on relation_kind for select to hq_app
  using (brain_id is null or brain_id = (select public.current_brain()));
create policy relation_kind_app_add on relation_kind for insert to hq_app
  with check (brain_id = (select public.current_brain()));
create policy relation_kind_app_change on relation_kind for update to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy relation_kind_maint on relation_kind for select to hq_maint using (true);
create policy relation_kind_maint_erase on relation_kind for delete to hq_maint using (brain_id is not null);
-- The wall for a customer's session (0052): it sees the shared words and its own Brain's, and writes only its own.
create policy relation_kind_member_wall on relation_kind as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' or brain_id is null
         or brain_id = (select public.member_brain()))
  with check (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()));
do $$ begin
  execute format('create policy relation_kind_owner on public.relation_kind for all to %I
                    using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
-- Never deleted by the access service. The erase right reads and deletes a Brain's own. The record service and a
-- share link get nothing.
grant select, insert, update on relation_kind to hq_app;
grant select, delete on relation_kind to hq_maint;

-- A word's key, its Brain and its pack never change once written; a new word of a Brain may not take a key of core or
-- of its pack (checked when it is added only, so a word kept before a shared word took its key can still be approved:
-- the seed refuses such a shared word anyway, and the check below prefers the shared row). Runs as the writer.
create function relation_kind_fixed() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and (old.key, old.brain_id, old.pack, old.code_only)
                          is distinct from (new.key, new.brain_id, new.pack, new.code_only) then
    raise exception 'a link word''s key, owner and use never change' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' and new.brain_id is not null and exists (
       select from public.relation_kind r
        where r.brain_id is null and r.key = new.key
          and (r.pack = 'core' or r.pack = (select b.pack from public.brain b where b.id = new.brain_id))) then
    raise exception 'the link word "%": a Brain''s own word may not take a key of core or of its pack', new.key
      using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function relation_kind_fixed() from public;
create trigger relation_kind_fixed before insert or update on relation_kind
  for each row execute function relation_kind_fixed();

-- ---------- 3. a link names a word of its Brain's list ----------
-- Runs as the writer: the access service sees the shared words and its own Brain's, the owner (with hq.all_brains
-- on) every row; it picks the claim's Brain's either way.
create function claim_relation_listed() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  only_code boolean;
begin
  if new.kind <> 'relation' then return new; end if;
  if tg_op = 'UPDATE' and old.kind = 'relation' and old.relation is not distinct from new.relation
     and old.brain_id = new.brain_id then
    return new;
  end if;
  select r.code_only into only_code from public.relation_kind r
   where r.key = new.relation
     and (r.brain_id = new.brain_id
          or (r.brain_id is null
              and (r.pack = 'core' or r.pack = (select b.pack from public.brain b where b.id = new.brain_id))))
   order by r.brain_id is null desc
   limit 1;
  if not found then
    raise exception 'the link word "%" is not on this Brain''s list', new.relation using errcode = '23514';
  end if;
  if only_code and new.worker = 'linker' then
    raise exception 'the link word "%" is written by code only, never by the link step', new.relation
      using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function claim_relation_listed() from public;
create trigger claim_relation_listed before insert or update of kind, relation, brain_id on claim
  for each row execute function claim_relation_listed();

-- ---------- 4. a pack change never takes a Brain's link words from under it ----------
-- The rule 0016 holds for types, for link words: a Brain's pack changes only if no word the Brain owns takes a key of
-- the new pack, and no live link of the Brain names a word only the old pack gave. Runs as its owner (it reads the
-- Brain's own rows whoever changes the pack), switching hq.all_brains on for its reads only, as thing_type_fixed does.
create function brain_pack_keeps_links() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  clash  text;
begin
  if new.pack is not distinct from old.pack then return new; end if;
  perform set_config('hq.all_brains', 'on', true);
  select string_agg(o.key, ', ') into clash from public.relation_kind o
   where o.brain_id = new.id
     and exists (select from public.relation_kind p where p.brain_id is null and p.pack = new.pack and p.key = o.key);
  if clash is null then
    select string_agg(distinct c.relation, ', ') into clash from public.claim c
     where c.brain_id = new.id and c.kind = 'relation' and c.state = 'live'
       and exists (select from public.relation_kind p where p.brain_id is null and p.pack = old.pack and p.key = c.relation)
       and not exists (select from public.relation_kind q where q.key = c.relation
                         and (q.brain_id = new.id or (q.brain_id is null and (q.pack = 'core' or q.pack = new.pack))));
  end if;
  perform set_config('hq.all_brains', before, true);
  if clash is not null then
    raise exception 'the pack cannot change: link words % would leave this Brain''s list or clash with it', clash
      using errcode = 'HQ003';
  end if;
  return new;
end $$;
revoke execute on function brain_pack_keeps_links() from public;
create trigger brain_pack_keeps_links before update of pack on brain
  for each row execute function brain_pack_keeps_links();

comment on column claim.relation is 'only for kind relation: a key of relation_kind for this Brain (0055)';
