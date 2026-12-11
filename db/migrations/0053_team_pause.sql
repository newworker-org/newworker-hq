-- 0053 (A1.3; contract list 1 line 25, Muhammed's yes of 10 Dec 2026): Duraklat per team per Brain.
--
-- team_pause  one row a paused team in a Brain. While it is there, no step of that team's jobs in that Brain is
--             taken: a job is the team's when its first task's worker is the team's first step (research-plan for
--             Araştırma, parser for the Beyin team; config/teams.yaml). Only the first step: a worker that is a later
--             step of several teams (checker, grader) starts jobs of its own too, and those are no one team's.
--             A step already running finishes; its follow-ups are made and wait. Other Brains go on. Resuming
--             deletes the row.
--             first_worker: the team's first step when it was paused (a team is a file, not a table), so the loop,
--             the house check and the record service read it in SQL. Pausing again refreshes it.
--             reason: the one line the person gave. The access service writes one audit line for each change.
--
-- The old one-agent switch (worker_switch) stays as it is, for engineers, with no screen. The two add up: a task
-- is held when either holds it.
--
-- Not a knowledge table, so not sealed (db/probes/seal.sql p72 lists it with task): no Brain words, only a team's
-- name, a worker's name and a person's short reason, and every take reads it across Brains. The access service reads
-- and writes it; the erase right reads and deletes a Brain's rows. The record service never reads it: its take asks team_held (below), which answers
-- yes or no for one job, so it learns neither the reason nor who, and needs no right on the job's first task (it
-- may read only parser and fetcher tasks; a fetcher's job starts with research-plan).

create table team_pause (
  brain_id   uuid not null references brain (id),
  team       text not null constraint team_pause_team check (team ~ '^[a-z][a-z0-9_-]{0,39}$'),
  first_worker text not null constraint team_pause_first_worker check (first_worker ~ '^[a-z][a-z0-9-]{0,47}$'),
  reason     text not null constraint team_pause_reason check (reason <> '' and char_length(reason) <= 200),
  paused_by  uuid not null references person (id),
  paused_at  timestamptz not null default now(),
  primary key (brain_id, team)
);

grant select, insert, update, delete on team_pause to hq_app;
grant select, delete on team_pause to hq_maint;

-- team_held(brain, root): true when a team is paused in `brain` whose first step is the worker of the job's first
-- task `root`. The record service's take asks it, read as the owner, so it needs no right on a research job's first
-- task (it reads only parser and fetcher tasks) and learns neither the reason nor who. The pause is looked up by the
-- Brain first (the key's start), so a Brain with nothing paused costs one empty index read. The access service writes
-- the same test in its own SQL (src/data/team-pause.ts), where the planner can see it.
create function team_held(brain uuid, root uuid) returns boolean language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select exists (select from public.team_pause p
                  where p.brain_id = brain
                    and p.first_worker = (select r.worker from public.task r where r.id = root))
$$;
revoke execute on function team_held(uuid, uuid) from public;
grant execute on function team_held(uuid, uuid) to hq_ingest;
