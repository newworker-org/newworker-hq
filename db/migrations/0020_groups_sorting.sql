-- 0020: group hints and reads, dismissed proposals, a reason on every rejection, the kind of change on a fact, clash
-- groups decided once (contract PR 2, part 3, task G5; approved by esad on 6 Dec 2026).
--
-- 1. thing_type_name: the things of one group, by name, for GET groups/:key/things.
-- 2. group_hint (sealed): where the Reader writes the group it guessed for a thing it could not type, and the Matcher
--    reads to propose a new group. One hint per thing; a later hint replaces it.
-- 3. brain_type.state gains "dismissed": a type nobody wants. It never types a thing (thing_type_apply counts only
--    "approved", and "retired" for a thing typed before: nothing to change there), and its key stays taken in
--    (brain_id, key), so it is never proposed again.
-- 4. queue_item.reason: one code of REJECT_REASONS for a decided item. queue_decided serves the weekly count.
--    queue_item.decision has no check on purpose: rows written before this file may hold other words.
-- 5. claim.change_kind: what the batch did to the fact, written once by the Sorter and never rewritten.
-- 6. claim_tie.tie gains "settled": a clash between two facts that a person decided is no longer "in clash".
-- 7. clash_group (sealed): the clashes between the same pair of files, decided once. queue_item.group_id names it.
--
-- This file names a sealed table. A migration that does must say so first.
set local hq.all_brains = 'on';

-- ---------- 1. the things of a group ----------
create index thing_type_name on thing (brain_id, type_key, name, id) where type_key is not null and merged_into is null;

-- ---------- 2. group hints ----------
create table group_hint (
  brain_id    uuid not null references brain (id),
  thing_id    uuid not null,
  label       text not null check (char_length(label) between 1 and 60),
  label_key   text not null check (label_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  plural      text check (char_length(plural) <= 60),
  task_id     uuid,
  created_at  timestamptz not null default now(),
  primary key (brain_id, thing_id),
  constraint group_hint_thing_same_brain foreign key (brain_id, thing_id) references thing (brain_id, id),
  constraint group_hint_task_same_brain foreign key (brain_id, task_id) references task (brain_id, id)
);
create index group_hint_key on group_hint (brain_id, label_key);

alter table group_hint enable row level security;
alter table group_hint force row level security;
create policy group_hint_app on group_hint for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy group_hint_maint on group_hint for select to hq_maint using (true);
create policy group_hint_maint_erase on group_hint for delete to hq_maint using (true);
do $$ begin
  execute format('create policy group_hint_owner on public.group_hint for all to %I
                    using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
-- A hint is written, and a later hint for the same thing replaces it (an update). Never deleted by the access service.
grant select, insert, update on group_hint to hq_app;
grant select, delete on group_hint to hq_maint;

-- ---------- 3. a dismissed proposal ----------
alter table brain_type drop constraint brain_type_state_check;
alter table brain_type add constraint brain_type_state_check check (state in ('proposed', 'approved', 'retired', 'dismissed'));

-- ---------- 4. a reason on a rejection ----------
alter table queue_item add column reason text;
alter table queue_item add constraint queue_item_reason_check
  check (reason in ('misread', 'outdated', 'wrong_thing', 'keep_private', 'not_needed'));
create index queue_decided on queue_item (decided_at) where decided_at is not null;

-- ---------- 5. the kind of change on a fact ----------
alter table claim add column change_kind text;
alter table claim add constraint claim_change_kind_check check (change_kind in (
  'clash', 'touches_confirmed', 'risky_area', 'low_confidence', 'updated', 'confirms', 'closes_gap', 'new_thing', 'new_fact'));

-- Once set, a later write may only repeat the same value, so a run that happens twice writes nothing new and nobody
-- rewrites what a batch did. A fact written before this file keeps null and counts under no kind.
create function claim_change_kind_once() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  raise exception 'the kind of change of a fact is written once (%)', old.change_kind using errcode = '23514';
end $$;
create trigger claim_change_kind_once before update of change_kind on claim
  for each row when (old.change_kind is not null and new.change_kind is distinct from old.change_kind)
  execute function claim_change_kind_once();

-- ---------- 6. a settled clash ----------
alter table claim_tie drop constraint claim_tie_tie_check;
alter table claim_tie add constraint claim_tie_tie_check
  check (tie in ('closes', 'scores_right', 'scores_wrong', 'clashes', 'rests_on', 'settled'));

-- ---------- 7. clash groups ----------
create table clash_group (
  id          uuid primary key default gen_random_uuid(),
  brain_id    uuid not null references brain (id),
  record_a    uuid not null,
  record_b    uuid not null,
  state       text not null default 'open' check (state in ('open', 'decided')),
  decision    text check (decision in ('keep_old', 'take_new', 'both_true')),
  decided_by  uuid references person (id),
  decided_at  timestamptz,
  note        text,
  created_at  timestamptz not null default now(),
  constraint clash_group_brain_id_key unique (brain_id, id),
  constraint clash_group_record_a_same_brain foreign key (brain_id, record_a) references record (brain_id, id),
  constraint clash_group_record_b_same_brain foreign key (brain_id, record_b) references record (brain_id, id),
  -- The pair is kept in one order, so a pair is one pair.
  constraint clash_group_pair check (record_a < record_b),
  constraint clash_group_note check (char_length(note) <= 2000),
  -- Decided if and only if the decision, the person and the time are all set.
  constraint clash_group_decided check (
    (state = 'decided' and decision is not null and decided_by is not null and decided_at is not null)
    or (state = 'open' and decision is null and decided_by is null and decided_at is null))
);
-- One open group for a pair of files.
create unique index clash_group_open on clash_group (brain_id, record_a, record_b) where state = 'open';
create index clash_group_brain on clash_group (brain_id, created_at desc);

alter table clash_group enable row level security;
alter table clash_group force row level security;
create policy clash_group_app on clash_group for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy clash_group_maint on clash_group for select to hq_maint using (true);
create policy clash_group_maint_erase on clash_group for delete to hq_maint using (true);
do $$ begin
  execute format('create policy clash_group_owner on public.clash_group for all to %I
                    using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
grant select, insert, update on clash_group to hq_app;
grant select, delete on clash_group to hq_maint;

-- A clash item belongs to the group of its pair of files. The queue is not sealed by Brain, so the key to the group is
-- also held to the item's own Brain (when it has one).
alter table queue_item add column group_id uuid references clash_group (id);
alter table queue_item add constraint queue_item_group_same_brain
  foreign key (brain_id, group_id) references clash_group (brain_id, id);
create index queue_open_group on queue_item (group_id) where state = 'open';
-- GET clash-groups/:id/items reads a group's items open or decided, keyed; and the key to the group is scanned on every delete
-- of a clash_group, so it needs an index of its own.
create index queue_group_items on queue_item (group_id, created_at, id) where group_id is not null;
-- The Sorter (B3) compares a new fact with the live facts of the same thing in the same area.
create index claim_sorter on claim (brain_id, about_id, section_code, created_at desc);
