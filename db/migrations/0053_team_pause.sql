-- 0053 (A1.3; contract list 1 line 25, Muhammed's yes of 10 Dec 2026): Duraklat per team per Brain.
--
-- brain.team_pauses  the teams paused in this Brain, by team key: { "<team>": { first, reason, by, at } }.
--             first: the team's first step when it was paused (config/teams.yaml: a team is a file, not a table),
--             so the takes can read it in SQL; pausing again refreshes it. reason: the one line the person gave
--             (1 to 200 characters); by: the person; at: when. Resuming takes the key out.
--             While a team is there, no step of that team's jobs in this Brain is taken: a job is the team's when
--             its first task's worker is the team's first step (research-plan for Araştırma, parser for the Beyin
--             team). Only the first step: a worker that is a later step of several teams (checker, grader) starts jobs
--             of its own too, and those are no one team's. A step already running finishes; its follow-ups are made
--             and wait. Other Brains go on.
--
-- It lives on the Brain's own row, as hold_level3 and life do, so it is read and walled exactly as they are: every
-- take reads it across Brains with the brain row, and whatever holds a session to its own Brain's row holds this too.
-- The access service writes it (one audit line for each change). The record service never reads it: its take asks
-- team_held (below), which answers yes or no for one task, so it learns neither the reason nor who, and needs no
-- right on a research job's first task (it reads only parser and fetcher tasks).
--
-- The old one-agent switch (worker_switch) stays as it is, for engineers, with no screen. Either holds a task.

alter table brain add column team_pauses jsonb not null default '{}'::jsonb
  constraint brain_team_pauses check (jsonb_typeof(team_pauses) = 'object');
grant update (team_pauses) on brain to hq_app;

-- team_held(brain, root): true when a team is paused in `brain` whose first step is the worker of the job's first
-- task `root`, a task of that same Brain (a task of another Brain answers no, so it tells nothing about it). Read as
-- the owner (brain and task are not sealed), for the record service alone.
create function team_held(brain uuid, root uuid) returns boolean language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select exists (select from public.brain b
                   join public.task r on r.id = root and r.brain_id = b.id
                   cross join lateral jsonb_each(b.team_pauses) e
                  where b.id = brain and b.team_pauses <> '{}'::jsonb and e.value ->> 'first' = r.worker)
$$;
revoke execute on function team_held(uuid, uuid) from public;
grant execute on function team_held(uuid, uuid) to hq_ingest;

-- team_paused(brain, root): the same test for the access service, read with the caller's own rights (security
-- invoker), so every wall on brain and task holds as in any other query. Asked in its takes, the house check and the
-- funding of follow-ups (src/data/team-pause.ts). Its fixed search path keeps the planner from inlining it, so it is
-- one filter on the rows a take walks in order, and the take's plan stays as it was: written as a join, the check
-- turned the take's cached plan into a scan and sort of every due task.
create function team_paused(brain uuid, root uuid) returns boolean language sql stable security invoker
  set search_path = pg_catalog, public, pg_temp as $$
  select exists (select from public.brain b
                   join public.task r on r.id = root and r.brain_id = b.id
                   cross join lateral jsonb_each(b.team_pauses) e
                  where b.id = brain and b.team_pauses <> '{}'::jsonb and e.value ->> 'first' = r.worker)
$$;
revoke execute on function team_paused(uuid, uuid) from public;
grant execute on function team_paused(uuid, uuid) to hq_app;
