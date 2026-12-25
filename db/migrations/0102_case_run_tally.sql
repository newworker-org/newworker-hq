set local hq.all_brains = 'on';
-- 0102 (engine, group 2, 25 Dec 2026): what a run leaves when its words are gone, and how long it waits (docs/contracts/
-- data.md, "A run on a case").
-- A step's words go after some days, and with them how a search went and which question was left open. "tally" is written
-- when a runner lets go of a run: numbers, and keys of the team's own file. No address, no name and no word of a page.
alter table case_run add column tally jsonb constraint case_run_tally check (jsonb_typeof(tally) = 'object');

-- A run that waits for the search service says so, and no longer that the model is down. And no wait is for good: after
-- some hours without a single answer the run stops for a person ("waited", with what it waited for as its detail).
alter table case_run add column waits_since timestamptz;        -- the first time in a row that a service did not answer
alter table case_run drop constraint case_run_reason_fits;
alter table case_run add constraint case_run_reason_fits check (
  case state when 'stopped' then coalesce(reason in ('rule', 'below_line', 'money', 'person', 'case_closed', 'words_gone', 'waited'), false)
             when 'failed' then coalesce(reason in ('refused_twice', 'declined', 'not_recorded', 'broken'), false)
             when 'waiting' then reason is null or reason in ('model_down', 'search_down', 'cut_off')
             else reason is null end);
grant update (tally, waits_since) on case_run to hq_app;
