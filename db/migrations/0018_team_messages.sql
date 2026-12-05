-- 0018: team messages (v1 contracts, C6; approved by esad on 5 Dec 2026, 7:39 PM Istanbul).
--
-- A team is a config file (config/teams.yaml, not part of this change), so there is no table for teams. What the
-- screen's "Sohbet" tab needs is the talk between a person and a team: team_message.
--
-- "team" is a team's key in config/teams.yaml. "person_id" is the person who wrote it; empty when the team speaks.
-- "task_id" is the task the message asked for or answers, when there is one. A person's message asks about the
-- team's work, or starts a task after a confirm that shows the depth.
--
-- Our house teams use our own Brain's id, so the seal holds as for every other table. A null brain_id never passes the
-- seal (0002), so brain_id is required.
--
-- Budgets: a budget scope may now be "team:<key>", dollars a month for one team. The budget table takes any text as
-- its scope and has no check on it, so nothing is widened here. No team budget is added: esad sets them. The money
-- wrapper checks a team's cap as a fourth cap, beside the worker's, the run's and the month's (docs/contracts/events.md).
--
-- A message is only ever added. The access service reads and adds; the erase rights read and delete.
--
-- This file names a sealed table. A migration that does must say so first.
set local hq.all_brains = 'on';

create table team_message (
  id          uuid primary key default gen_random_uuid(),
  brain_id    uuid not null references brain (id),
  team        text not null,
  person_id   uuid references person (id),
  body        text not null,
  task_id     uuid,
  created_at  timestamptz not null default now(),
  constraint team_message_brain_id_key unique (brain_id, id),
  constraint team_message_task_same_brain foreign key (brain_id, task_id) references task (brain_id, id),
  constraint team_message_words check (team <> '' and body <> '')
);
create index team_message_talk on team_message (brain_id, team, created_at);

alter table team_message enable row level security;
alter table team_message force row level security;
create policy team_message_app on team_message for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy team_message_maint on team_message for select to hq_maint using (true);
create policy team_message_maint_erase on team_message for delete to hq_maint using (true);
do $$ begin
  execute format('create policy team_message_owner on public.team_message for all to %I
                    using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
grant select, insert on team_message to hq_app;
grant select, delete on team_message to hq_maint;
