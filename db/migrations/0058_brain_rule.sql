set local hq.all_brains = 'on';
-- 0058 (contract yes of 10 Dec, list 1 item 17; plan 4, task K.1): a Brain's own rules, where it differs from Kurallar.
--
-- The house rules live in config/ (config/rules.yaml and the files beside it) and change only by a pull request. A
-- Brain keeps only what differs, one row per rule: the rule's key (as Kurallar's read names it, like
-- "upkeep.proposals_a_morning"), its own value (a number or a short text), who set it and when. Going back to the
-- house value is deleting the row. Which keys a Brain may set, and what value each takes, is the access service's
-- (src/rules/house.ts); the database holds the shape. Ayarlar (plan 6) and Bakım (plan 3) write here too.
--
-- Every set and every take-back writes one line in Geçmiş (until history_line lands, an audit line with the key and
-- both values, no content). The access service reads, adds, changes and deletes the rows of the Brain it names.
-- The erase right reads and deletes. A share link and the record service have no right on it.
-- No row of a sealed table changes here; the first line is there because the file names a sealed table.

create table brain_rule (
  brain_id  uuid not null references brain (id),
  key       text not null constraint brain_rule_key
              check (key ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' and char_length(key) <= 80),
  value     jsonb not null constraint brain_rule_value
              check (jsonb_typeof(value) = 'number'
                     or (jsonb_typeof(value) = 'string' and char_length(value #>> '{}') between 1 and 40)),
  set_by    uuid not null references person (id),
  set_at    timestamptz not null default now(),
  primary key (brain_id, key)
);

-- The seal, as for every Brain table since 0006.
alter table brain_rule enable row level security;
alter table brain_rule force row level security;
create policy brain_rule_app on brain_rule for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy brain_rule_maint on brain_rule for select to hq_maint using (true);
create policy brain_rule_maint_erase on brain_rule for delete to hq_maint using (true);
do $$
begin
  execute format('create policy brain_rule_owner on public.brain_rule for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
-- The wall of 0052: a customer's session reads only its own Brain's rules (it never writes them: the service refuses).
create policy brain_rule_member_wall on brain_rule as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()))
  with check (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()));
grant select, insert, update, delete on brain_rule to hq_app;
grant select, delete on brain_rule to hq_maint;

-- Each change of a Brain's own rule writes its Geçmiş line (0057), from the access service: source 'brain_rule'.
-- The check is set again with one more word; no line changes.
alter table history_line drop constraint history_line_source;
alter table history_line add constraint history_line_source check (source in (
  'run_step', 'queue_item', 'change_set', 'claim_act', 'claim_act_undo', 'danger_act', 'package_lift',
  'brain', 'brain_section', 'brain_rule'));
