set local hq.all_brains = 'on';
-- 0082 (contract line F5.8, esad's yes of 13 Dec 2026, 9:27 PM): a person's own edits of a Brain's company card
-- (Şirket kartı), with their history.
--
-- The card itself stays where it is, in brain.card (0015), written by the access service under the card's row lock
-- (select card from brain where id = $1 for update), the same lock a research round's close takes, so an edit and a
-- close never lose each other. A field a person writes has the state "ours" or "confirmed", which the close's merge
-- keeps (work/close-rules.ts mergeFound).
--
-- card_edit  one row for each edit, written in the same piece of work as the card: who, when, the group, the field's
--            label, and the field before and after (a card field as JSON, or null: added or removed). Never changed:
--            the history is what was done. No key points at the card; a removed field's row stays.
--
-- The seal, as for every Brain table, with the wall of 0052: a customer's session reads and writes none, also in its
-- own Brain (a customer's own edits are a later line). The record service and a share link have no right on it. The
-- erase right reads and deletes. No row of a sealed table changes here; the first line is there because the file
-- names one.

create table card_edit (
  id         uuid primary key default gen_random_uuid(),
  brain_id   uuid not null references brain (id),
  at         timestamptz not null default clock_timestamp(),
  person_id  uuid not null references person (id),
  group_key  text not null constraint card_edit_group
               check (group_key in ('who', 'shape', 'what', 'run', 'voice', 'for_us')),
  label      text not null constraint card_edit_label
               check (label = btrim(label) and char_length(label) between 1 and 80 and label !~ '[\x01-\x1f\x7f]'),
  before     jsonb constraint card_edit_before check (before is null or jsonb_typeof(before) = 'object'),
  after      jsonb constraint card_edit_after check (after is null or jsonb_typeof(after) = 'object'),
  -- An edit adds, changes or removes a field: never nothing on both sides.
  constraint card_edit_some check (before is not null or after is not null)
);
create index card_edit_brain on card_edit (brain_id, at desc, id desc);
comment on table card_edit is
  'A person''s own edits of a Brain''s company card (0082, F5.8): who, when, group, label, the field before and after.';

alter table card_edit enable row level security;
alter table card_edit force row level security;
create policy card_edit_app_read on card_edit for select to hq_app
  using (brain_id = (select public.current_brain()));
create policy card_edit_app_add on card_edit for insert to hq_app
  with check (brain_id = (select public.current_brain()));
create policy card_edit_maint on card_edit for select to hq_maint using (true);
create policy card_edit_maint_erase on card_edit for delete to hq_maint using (true);
create policy card_edit_member_wall on card_edit as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()))
  with check (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()));
create policy card_edit_member_none on card_edit as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '')
  with check (coalesce(current_setting('hq.session', true), '') = '');
do $$
begin
  execute format('create policy card_edit_owner on public.card_edit for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;

-- Only added: the database writes the id and the moment; no update and no delete for the access service.
grant select, insert (brain_id, person_id, group_key, label, before, after) on card_edit to hq_app;
grant select, delete on card_edit to hq_maint;
