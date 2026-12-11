set local hq.all_brains = 'on';
-- 0061 (plan 2, task A3.2; contract list 1 item 24, a team's records owned by a Brain): a team's cases.
--
-- A person answers a team's gate (the team runner, src/work/team-step.ts) with Reddet and one of the five reasons of a
-- "no" (REJECT_REASONS). The step's draft and the reason become one case of that team in that Brain: what the team
-- made and why it was wrong. The team's next test run reads its open cases. Written once by the access service, in the
-- same piece of work as the decision; never changed by it. A case may later be put aside (`retired`) by the owner.
--
-- It names the team and the step by the keys of config/teams.yaml, the worker that made the draft and its card
-- version, the Bekleyen item that was answered (once), the job (its first task), the reason, the draft, the person's
-- note, who and when.
--
-- Sealed by its Brain, with the customer-session wall of 0052. The access service reads and adds; the erase right
-- reads and deletes. A share link and the record service have no right on it. No row of a sealed table changes here;
-- the first line is there because the file names a sealed table.

create table team_case (
  id             uuid primary key default gen_random_uuid(),
  brain_id       uuid not null references brain (id),
  team           text not null constraint team_case_team check (team ~ '^[a-z][a-z0-9-]{0,23}$'),
  step           text not null constraint team_case_step check (step ~ '^[a-z][a-z0-9-]{0,31}$'),
  worker         text not null,
  card_n         int not null,
  queue_item_id  uuid not null references queue_item (id),
  job_id         uuid not null,
  reason         text not null constraint team_case_reason
                   check (reason in ('misread', 'outdated', 'wrong_thing', 'keep_private', 'not_needed')),
  draft          text not null constraint team_case_draft check (char_length(draft) between 1 and 8000),
  note           text constraint team_case_note check (note is null or char_length(note) between 1 and 2000),
  made_by        uuid not null references person (id),
  made_at        timestamptz not null default now(),
  state          text not null default 'active' constraint team_case_state check (state in ('active', 'retired')),
  constraint team_case_item_once unique (queue_item_id),
  constraint team_case_brain_id_key unique (brain_id, id),
  constraint team_case_job_same_brain foreign key (brain_id, job_id) references task (brain_id, id)
);
-- A team's open cases in a Brain, newest first: what its test run reads.
create index team_case_team on team_case (brain_id, team, made_at desc) where state = 'active';

-- The seal, as for every Brain table since 0006.
alter table team_case enable row level security;
alter table team_case force row level security;
create policy team_case_app on team_case for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy team_case_maint on team_case for select to hq_maint using (true);
create policy team_case_maint_erase on team_case for delete to hq_maint using (true);
do $$
begin
  execute format('create policy team_case_owner on public.team_case for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
-- The wall of 0052: a customer's session reaches only its own Brain's cases.
create policy team_case_member_wall on team_case as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()))
  with check (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()));
grant select, insert on team_case to hq_app;
grant select, delete on team_case to hq_maint;
