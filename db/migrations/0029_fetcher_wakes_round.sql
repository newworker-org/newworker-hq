-- 0029 (contract PR 4, C13): the end of a page read wakes its round at once.
--
-- A round's root (worker research-plan, no parent) waits with wake_at in the future while its pages are read. The
-- access service wakes it when a task of its own ends (PR 218), but the fetcher runs in the record service, and hq_ingest
-- may update only parser and fetcher tasks (task_ingest_lease, 0002). So after the last read failed the round slept up
-- to 90 s. Now the database does it: when a fetcher task leaves running for done, failed or stopped, the queued
-- research-plan roots of its Brain whose wake_at is still ahead are set to wake now. Nothing else of them changes.
--
-- It runs as the owner (security definer): the record service gains no right on any other task, and cannot choose
-- which task is woken. task is not sealed, so no line of hq.all_brains is needed. No row that exists is changed.

create function fetcher_wakes_round() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  update public.task t set wake_at = now()
   where t.brain_id = new.brain_id and t.worker = 'research-plan' and t.parent_id is null
     and t.state = 'queued' and t.wake_at > now();
  return null;
end $$;
revoke all on function fetcher_wakes_round() from public;

create trigger fetcher_wakes_round after update of state on task
  for each row when (new.worker = 'fetcher' and old.state = 'running' and new.state in ('done', 'failed', 'stopped')
                     and new.brain_id is not null)
  execute function fetcher_wakes_round();
