-- 0057: one log line for every act (plan 4, task G.1; his yes of 11 Dec 2026, 11:42 AM, "Yes, add the history table").
--
-- There was no one log: steps live in run_step, undo in change_set, fact acts in claim_act, danger in danger_act, limit
-- lifts in package_lift, and audit has no Brain. Step logs are removed after 90 days (plan 3, U3.3), but a Geçmiş line
-- must outlive them (page 7). So every act writes one line here, at the moment it happens: who (a person or an agent),
-- did what (kind and act), on what (target), where (brain_id; empty for a house line), when (at), the result, and the
-- cost (ours only: the screens show it only to a role that sees money).
--
-- Who writes it:
--   - The database, for every act whose own row says who did it (triggers below, as the owner, like the tally's):
--       run_step         a step ended (every step row is written once, when the step ends), both services
--       queue_item       a person's decision: open to done or dismissed. An item dismissed as 'superseded' was put
--                        aside by another decision and writes no line of its own.
--       change_set       a change applied (kind 'change'), a change undone (kind 'undo')
--       claim_act        a person's act on a fact (kind 'fact'); claim_act_undo its undo (kind 'undo')
--       danger_act       a danger act (kind 'danger'). Pause, resume, archive and unarchive write no line here: the
--                        life move itself writes its line (kind 'switch'), so one act is one line.
--       package_lift     a limit lifted (kind 'lift')
--   - The access service, for the acts whose rows do not say who (data/history.ts): a Brain's life move (kind
--     'switch') and a section changed or put back to its kind (kind 'setting'). Writers built later (plans 2, 3, 5)
--     write their line from their first day, the same way.
--
-- No key points at the act's own row, the step or the task: removing a step log, or a task, leaves its line. The line
-- keeps the job (task.root_id), the task and the step number as plain values. A Brain's lines go with the Brain when it
-- is erased (the key to brain deletes them, as for member in 0052).
--
-- Sealed by its Brain like the knowledge tables. A house line (no Brain) is ours: hq_app reads and adds it in any
-- work that names no customer session; a customer's session reads none (the wall of 0052, added below). The access
-- service reads and adds, never changes or deletes. The erase right reads and deletes. The record service and a share
-- link get nothing (the record service's steps write their line through the trigger).
--
-- The file names sealed tables, so it says so first. No row of a sealed table changes.
set local hq.all_brains = 'on';

create table history_line (
  id          uuid primary key default gen_random_uuid(),
  brain_id    uuid references brain (id) on delete cascade,  -- empty: a house line. The erase takes a Brain's lines
  at          timestamptz not null default now(),
  kind        text not null constraint history_line_kind check (kind in (
                'step', 'decision', 'fact', 'change', 'undo', 'setting', 'switch', 'danger', 'lift', 'night')),
  act         text not null constraint history_line_act check (char_length(act) between 1 and 60),
  person_id   uuid references person (id),              -- who, when a person did it
  worker      text,                                     -- who, when an agent did it
  target      text constraint history_line_target check (char_length(target) <= 500),
  result      text not null default 'ok' constraint history_line_result check (result in ('ok', 'failed', 'skipped', 'blocked')),
  cost_usd    numeric not null default 0 constraint history_line_cost check (cost_usd >= 0 and cost_usd < 'Infinity'),
  job_id      uuid,                                     -- the job's first task; no key, the line outlives it
  task_id     uuid,                                     -- no key either
  step_n      int,
  source      text not null constraint history_line_source check (source in (
                'run_step', 'queue_item', 'change_set', 'claim_act', 'claim_act_undo', 'danger_act', 'package_lift',
                'brain', 'brain_section')),
  source_id   uuid,                                     -- the act's own row, for opening it and for Geri al
  detail      jsonb not null default '{}' constraint history_line_detail check (jsonb_typeof(detail) = 'object'),
  constraint history_line_one_who check (person_id is null or worker is null),
  constraint history_line_step_whole check ((source = 'run_step') = (step_n is not null and task_id is not null))
);
create index history_line_brain_at on history_line (brain_id, at desc, id desc);
create index history_line_at on history_line (at desc, id desc);
create index history_line_job on history_line (brain_id, job_id, at) where job_id is not null;
create index history_line_source on history_line (source, source_id) where source_id is not null;
comment on table history_line is
  'One Geçmiş line for every act (0057). Written once, never changed; outlives the step logs. Empty brain_id: a house line.';

-- ---------- the seal ----------
alter table history_line enable row level security;
alter table history_line force row level security;
create policy history_line_app on history_line for all to hq_app
  using (brain_id = (select public.current_brain()) or brain_id is null)
  with check (brain_id = (select public.current_brain()) or brain_id is null);
create policy history_line_maint on history_line for select to hq_maint using (true);
create policy history_line_maint_erase on history_line for delete to hq_maint using (true);
do $$
begin
  execute format('create policy history_line_owner on public.history_line for all to %I '
                 'using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;
-- The wall of 0052: a customer's session reads and adds only its own Brain's lines, never a house line.
create policy history_line_member_wall on history_line as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()))
  with check (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()));

revoke all on history_line from public;
grant select, insert on history_line to hq_app;
grant select, delete on history_line to hq_maint;

-- ---------- the writers in the database ----------
-- One insert as the owner, with hq.all_brains on for that statement only and put back after, as the tally does (0021).
create function history_write(
  p_brain uuid, p_kind text, p_act text, p_person uuid, p_worker text, p_target text, p_result text, p_cost numeric,
  p_task uuid, p_step int, p_source text, p_source_id uuid, p_detail jsonb, p_at timestamptz
) returns void language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  insert into public.history_line (brain_id, at, kind, act, person_id, worker, target, result, cost_usd, job_id, task_id,
                                   step_n, source, source_id, detail)
  values (p_brain, coalesce(p_at, now()), p_kind, left(p_act, 60), p_person, p_worker, left(p_target, 500),
          coalesce(p_result, 'ok'), coalesce(p_cost, 0),
          (select t.root_id from public.task t where t.id = p_task and t.brain_id is not distinct from p_brain), p_task, p_step, p_source, p_source_id,
          coalesce(jsonb_strip_nulls(p_detail), '{}'));
  perform set_config('hq.all_brains', before, true);
end $$;
revoke execute on function history_write(uuid, text, text, uuid, text, text, text, numeric, uuid, int, text, uuid, jsonb,
                                         timestamptz) from public;

create function history_from_step() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.history_write(new.brain_id, 'step', coalesce(nullif(new.verb, ''), new.kind), null, new.worker, new.target, new.state, new.cost_usd,
    new.task_id, new.n, 'run_step', null,
    jsonb_build_object('step_kind', new.kind, 'model', new.model, 'ms', new.ms, 'claims', new.claims,
                       'reason', new.reason),
    new.at);
  return null;
end $$;
revoke execute on function history_from_step() from public;
create trigger history_from_step after insert on run_step
  for each row execute function history_from_step();

create function history_from_queue() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text;
  seen boolean;
begin
  -- Only a person's decision. An item closed by the engine (a wait that ran out, the Matcher's merge, one put aside)
  -- has no decided_by: its step line already says what happened.
  if old.state = 'open' and new.state in ('done', 'dismissed') and new.decision is distinct from 'superseded'
     and new.decided_by is not null then
    -- One act is one line: a decision that closes many items at once (a clash group and its twins) writes one line,
    -- the first item's; detail.group names the group.
    before := coalesce(current_setting('hq.all_brains', true), '');
    perform set_config('hq.all_brains', 'on', true);
    seen := exists (select from public.history_line h
                     where h.brain_id = new.brain_id and h.source = 'queue_item' and h.person_id = new.decided_by
                       and h.at = coalesce(new.decided_at, now()) and h.act = left(coalesce(new.decision, new.state), 60));
    perform set_config('hq.all_brains', before, true);
    if not seen then
      perform public.history_write(new.brain_id, 'decision', coalesce(new.decision, new.state), new.decided_by, null,
        new.title, 'ok', 0, new.task_id, null, 'queue_item', new.id,
        jsonb_build_object('item_kind', new.kind, 'state', new.state, 'reason', new.reason, 'group', new.group_id),
        new.decided_at);
    end if;
  end if;
  return null;
end $$;
revoke execute on function history_from_queue() from public;
create trigger history_from_queue after update of state on queue_item
  for each row execute function history_from_queue();

create function history_from_change() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and old.state is not distinct from new.state then
    return null;
  end if;
  if new.state = 'applied' then
    perform public.history_write(new.brain_id, 'change', new.kind, coalesce(new.decided_by, new.made_by), null, null,
      'ok', 0, new.task_id, null, 'change_set', new.id, jsonb_build_object('lines', new.lines), new.applied_at);
  elsif new.state = 'undone' then
    perform public.history_write(new.brain_id, 'undo', new.kind, new.undone_by, null, null,
      'ok', 0, new.task_id, null, 'change_set', new.id, jsonb_build_object('lines', new.lines), new.undone_at);
  end if;
  return null;
end $$;
revoke execute on function history_from_change() from public;
create trigger history_from_change after insert or update of state on change_set
  for each row execute function history_from_change();

create function history_from_claim_act() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  short text;
begin
  -- The owner reads the fact's short words only with hq.all_brains on, put back right after.
  perform set_config('hq.all_brains', 'on', true);
  select c.short into short from public.claim c where c.brain_id = new.brain_id and c.id = new.claim_id;
  perform set_config('hq.all_brains', before, true);
  perform public.history_write(new.brain_id, 'fact', new.act, new.by_person, null, short,
    'ok', 0, null, null, 'claim_act', new.id,
    jsonb_build_object('claim_id', new.claim_id, 'reason', new.reason, 'true_to', new.true_to, 'to_thing', new.to_thing),
    new.at);
  return null;
end $$;
revoke execute on function history_from_claim_act() from public;
create trigger history_from_claim_act after insert on claim_act
  for each row execute function history_from_claim_act();

create function history_from_claim_act_undo() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  act_word text;
  claim_id uuid;
  short text;
begin
  perform set_config('hq.all_brains', 'on', true);
  select x.act, x.claim_id into act_word, claim_id
    from public.claim_act x where x.brain_id = new.brain_id and x.id = new.act_id;
  select c.short into short from public.claim c where c.brain_id = new.brain_id and c.id = claim_id;
  perform set_config('hq.all_brains', before, true);
  perform public.history_write(new.brain_id, 'undo', act_word, new.by_person, null, short,
    'ok', 0, null, null, 'claim_act_undo', new.act_id, jsonb_build_object('claim_id', claim_id), new.at);
  return null;
end $$;
revoke execute on function history_from_claim_act_undo() from public;
create trigger history_from_claim_act_undo after insert on claim_act_undo
  for each row execute function history_from_claim_act_undo();

create function history_from_danger() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.action not in ('pause', 'resume', 'archive', 'unarchive') then
    -- The Brain may be erased already ('erased' outlives it): then the line is a house line that names it in detail.
    perform public.history_write(
      case when exists (select from public.brain b where b.id = new.brain_id) then new.brain_id end,
      'danger', new.action, new.done_by, null, null, 'ok', 0, null, null, 'danger_act', new.id,
      jsonb_build_object('brain', new.brain_id, 'confirmed_by', new.confirmed_by, 'counts', new.counts), new.at);
  end if;
  return null;
end $$;
revoke execute on function history_from_danger() from public;
create trigger history_from_danger after insert on danger_act
  for each row execute function history_from_danger();

create function history_from_lift() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.history_write(new.brain_id, 'lift', 'package_lift', new.created_by, null, new.reason, 'ok', 0,
    null, null, 'package_lift', new.id,
    jsonb_build_object('month', new.month, 'amount_usd', new.amount_usd), new.created_at);
  return null;
end $$;
revoke execute on function history_from_lift() from public;
create trigger history_from_lift after insert on package_lift
  for each row execute function history_from_lift();
