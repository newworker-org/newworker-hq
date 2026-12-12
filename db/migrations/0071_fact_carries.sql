set local hq.all_brains = 'on';
-- 0071 (plan 1, task R4.2; contract list 3, lines 3, 4, 5 and 8, approved by Muhammed on 10 Dec 2026, 10:07 PM): what
-- a fact carries, and the record of a question looked for and not found, or blocked.
--
-- On claim (no row changes: every column starts empty, and an empty one means "not said"):
--   scope        whom a fact is about (line 3): company (this company), group (the group around it), sister (a sister
--                brand), sector, world (worldwide), abroad (this company, outside Türkiye). A number on the company
--                card shows only with its scope and its date.
--   kind target  a target, a goal or a forecast is its own kind, never a fact (line 4).
--   rule_status  a rule's state (line 4): planned, in_force, withdrawn.
--   time_kind    an old measure told apart from an old event (line 5): measure (a count or an amount true on a date,
--                which a newer one replaces), event (a thing that happened on a date, and stays so).
--
-- looked (line 8), a sealed table: one row per question of a round that ended without an answer. state none: looked,
-- not there ("bakıldı, yok"); blocked: a place we looked refused us ("engellendi"), never "not public". `places` are
-- the hosts looked at (at most 20, host names only, never an address with its path). `question` is the question's
-- code ("I3") or its gap's claim id. Ids, codes and hosts only. The access service reads and adds rows of the Brain it
-- named; nobody changes a row; the erase right reads and deletes. A customer's session reaches none (the wall of
-- 0052). The record service and a share link read none.

-- ---------- 1. what a fact carries ----------
alter table claim drop constraint claim_kind_check;
alter table claim add constraint claim_kind_check check (kind in ('fact', 'quote', 'signal', 'guess', 'idea', 'gap',
  'need', 'ask', 'promise', 'objection', 'decision', 'lesson', 'wish', 'relation', 'target'));
alter table claim add column scope text
  constraint claim_scope check (scope in ('company', 'group', 'sister', 'sector', 'world', 'abroad'));
alter table claim add column rule_status text
  constraint claim_rule_status check (rule_status in ('planned', 'in_force', 'withdrawn'));
alter table claim add column time_kind text
  constraint claim_time_kind check (time_kind in ('measure', 'event'));

-- ---------- 2. looked, not there; blocked ----------
create table looked (
  id          uuid primary key default gen_random_uuid(),
  brain_id    uuid not null references brain (id),
  task_id     uuid not null,
  question    text not null constraint looked_question
                check (question ~ '^[A-Za-z0-9._-]{1,40}$'),
  state       text not null constraint looked_state check (state in ('none', 'blocked')),
  places      text[] not null default '{}' constraint looked_places
                check (cardinality(places) <= 20
                       and array_to_string(places, ' ') ~ '^([a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?( |$))*$'),
  at          timestamptz not null default now(),
  constraint looked_task_same_brain foreign key (brain_id, task_id) references task (brain_id, id),
  constraint looked_once unique (brain_id, task_id, question)
);
create index looked_brain on looked (brain_id, question, at desc);
comment on table looked is
  'A question a round looked for and did not find, or was blocked from (0071): its code or gap id, the hosts looked at.';

alter table looked enable row level security;
alter table looked force row level security;
create policy looked_app_read on looked for select to hq_app
  using (brain_id = (select public.current_brain()));
create policy looked_app_add on looked for insert to hq_app
  with check (brain_id = (select public.current_brain()));
create policy looked_maint on looked for select to hq_maint using (true);
create policy looked_maint_erase on looked for delete to hq_maint using (true);
-- The wall of 0052: with a customer's session named, nothing but that Brain; and below, nothing at all.
create policy looked_member_wall on looked as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()))
  with check (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()));
create policy looked_member_none on looked as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '')
  with check (coalesce(current_setting('hq.session', true), '') = '');

do $$
begin
  execute format('create policy looked_owner on public.looked for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;

grant select, insert (brain_id, task_id, question, state, places) on looked to hq_app;
grant select, delete on looked to hq_maint;
