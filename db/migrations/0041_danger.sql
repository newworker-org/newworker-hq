set local hq.all_brains = 'on';
-- 0041 (contract yes of 10 Dec, lines 19 and 20; sitting 3, task S3-16): the danger zone's two tables and the erase.
--
-- `danger_request` is one Yok et action a founder asked for on one Brain: Boşalt (flush), Yeniden kur (rebuild),
-- Geri yükle (restore) or Kalıcı sil (erase). It keeps the numbers the screen showed (`counts`, numbers only), the
-- copy made first (`snapshot_key`, empty until it is made), and who asked, who confirmed and who cancelled.
-- The database refuses:
--   - a confirmer who is the asker (a founder never confirms their own request)
--   - an asker, confirmer or canceller who is not a founder, or whose sign-in is switched off
--   - a request that is both confirmed and cancelled; a confirm or a cancel given twice; a copy named twice
--   - a change of the Brain, the action, the asker, the numbers or the time after the request is made
--   - Boşalt or Kalıcı sil on our own Brain
-- The access service reads, adds and confirms or cancels the requests of the Brain it named. It deletes none.
-- The erase right reads and deletes. Nobody else has a right on it.
--
-- `danger_act` is the log of every danger act, kept three years with no content: which Brain (a bare id with no key,
-- so the line outlives the Brain), which act, who did it, who confirmed it, when, and the numbers. No name, no
-- reason, no text. The access service reads every line and adds lines; the erase right adds only its `erased` line
-- and reads. Nobody changes a line. The erase right deletes a line only after its `keep_until` day has passed.
--
-- The erase (C7). The erase right (`hq_maint`) could delete knowledge rows only. From here it may also delete a
-- Brain's tasks (their steps and worker beats go with them, by the key), Queue items, share links and their opens,
-- its danger requests, and the `brain` row itself, but only a Brain whose life is `to_be_deleted`. With the 0038 and 0039
-- rights (package, package_lift, brain_section) that is every table with a `brain_id`. Two keys to `brain` from
-- elsewhere:
--   - our own Brain's dot that opens a company Brain (`thing.opens_brain`) loses its link when that Brain goes
--     (on delete set null), so the dot never blocks the erase.
--   - a copy (`brain.copy_of`) still blocks the erase of the Brain it was copied from. Erase the copy first.
-- The access service still deletes no Brain.
--
-- The erase day. When a Brain moves to `to_be_deleted`, or its erase day changes while it is, `delete_after` must
-- be tomorrow or later (23514). How many days (1 or 14) is the access service's choice, from config/danger.yaml.
-- Rows of the sealed table `thing` may change at an erase (the key above), none change here.

-- 1. A Brain's danger requests.
create table danger_request (
  id            uuid primary key default gen_random_uuid(),
  brain_id      uuid not null references brain (id),
  action        text not null constraint danger_request_action check (action in ('flush', 'rebuild', 'restore', 'erase')),
  asked_by      uuid not null references person (id),
  confirmed_by  uuid references person (id),
  confirmed_at  timestamptz,
  cancelled_by  uuid references person (id),
  cancelled_at  timestamptz,
  counts        jsonb not null default '{}'
    constraint danger_request_counts check (jsonb_typeof(counts) = 'object'
      and not jsonb_path_exists(counts, '$.* ? (@.type() != "number" || @ < 0)')),
  snapshot_key  text constraint danger_request_snapshot check (char_length(snapshot_key) between 1 and 500),
  created_at    timestamptz not null default now(),
  constraint danger_request_not_self check (confirmed_by <> asked_by),
  constraint danger_request_confirm_both check ((confirmed_by is null) = (confirmed_at is null)),
  constraint danger_request_cancel_both check ((cancelled_by is null) = (cancelled_at is null)),
  constraint danger_request_one_end check (confirmed_by is null or cancelled_by is null)
);
create index danger_request_brain on danger_request (brain_id, created_at desc);

create function danger_request_guard() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if new.brain_id is distinct from old.brain_id or new.action is distinct from old.action
       or new.asked_by is distinct from old.asked_by or new.counts is distinct from old.counts
       or new.created_at is distinct from old.created_at then
      raise exception 'a danger request keeps its Brain, action, asker, numbers and time' using errcode = '23514';
    end if;
    if old.confirmed_by is not null and (new.confirmed_by, new.confirmed_at) is distinct from (old.confirmed_by, old.confirmed_at) then
      raise exception 'danger request % is confirmed already', old.id using errcode = '23514';
    end if;
    if old.cancelled_by is not null and (new.cancelled_by, new.cancelled_at) is distinct from (old.cancelled_by, old.cancelled_at) then
      raise exception 'danger request % is cancelled already', old.id using errcode = '23514';
    end if;
    if old.snapshot_key is not null and new.snapshot_key is distinct from old.snapshot_key then
      raise exception 'danger request % names its copy already', old.id using errcode = '23514';
    end if;
  else
    if new.action in ('flush', 'erase') and exists (select from public.brain b where b.id = new.brain_id and b.kind = 'own') then
      raise exception 'our own Brain is never emptied or deleted' using errcode = '23514';
    end if;
  end if;
  -- Only the person who acts now is checked: an asker switched off later does not lock the request, so another
  -- founder can still confirm or cancel it. The time of a confirm or a cancel is the database's.
  if exists (select from unnest(array[
                case when tg_op = 'INSERT' then new.asked_by end,
                case when new.confirmed_by is distinct from (case when tg_op = 'UPDATE' then old.confirmed_by end) then new.confirmed_by end,
                case when new.cancelled_by is distinct from (case when tg_op = 'UPDATE' then old.cancelled_by end) then new.cancelled_by end
              ]) as w(p)
              where w.p is not null
                and not exists (select from public.person x where x.id = w.p and x.role = 'founder' and x.disabled_at is null)) then
    raise exception 'only a founder asks, confirms or cancels a danger request' using errcode = '23514';
  end if;
  if new.confirmed_by is not null and (tg_op = 'INSERT' or old.confirmed_by is null) then
    new.confirmed_at := clock_timestamp();
  end if;
  if new.cancelled_by is not null and (tg_op = 'INSERT' or old.cancelled_by is null) then
    new.cancelled_at := clock_timestamp();
  end if;
  return new;
end $$;
revoke execute on function danger_request_guard() from public;
create trigger danger_request_guard before insert or update on danger_request
  for each row execute function danger_request_guard();

alter table danger_request enable row level security;
alter table danger_request force row level security;
create policy danger_request_app_read on danger_request for select to hq_app
  using (brain_id = (select public.current_brain()));
create policy danger_request_app_add on danger_request for insert to hq_app
  with check (brain_id = (select public.current_brain()));
create policy danger_request_app_end on danger_request for update to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy danger_request_maint on danger_request for select to hq_maint using (true);
create policy danger_request_maint_erase on danger_request for delete to hq_maint using (true);

-- 2. The log of danger acts, with no content.
create table danger_act (
  id            uuid primary key default gen_random_uuid(),
  brain_id      uuid not null,   -- no key: the line outlives the Brain
  action        text not null constraint danger_act_action check (action in (
                  'flush', 'rebuild', 'restore', 'erase', 'archive', 'unarchive', 'pause', 'resume',
                  'to_be_deleted', 'cancel_delete', 'export', 'copy', 'erased')),
  done_by       uuid not null references person (id),
  confirmed_by  uuid references person (id),
  at            timestamptz not null default now(),
  counts        jsonb not null default '{}'
    constraint danger_act_counts check (jsonb_typeof(counts) = 'object'
      and not jsonb_path_exists(counts, '$.* ? (@.type() != "number" || @ < 0)')),
  keep_until    date not null default (current_date + interval '3 years')::date,
  constraint danger_act_not_self check (confirmed_by <> done_by)
);
create index danger_act_brain on danger_act (brain_id, at desc);

-- Who may sign a line: a founder for every act, an engineer too for the Durdur level (pause, resume, archive,
-- unarchive). A confirmer is a founder. Both signed in (not switched off).
create function danger_act_signed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if not exists (select from public.person x where x.id = new.done_by and x.disabled_at is null
                   and (x.role = 'founder'
                        or (x.role = 'engineer' and new.action in ('pause', 'resume', 'archive', 'unarchive')))) then
    raise exception 'this person may not sign the danger act %', new.action using errcode = '23514';
  end if;
  if new.confirmed_by is not null and not exists (
       select from public.person x where x.id = new.confirmed_by and x.role = 'founder' and x.disabled_at is null) then
    raise exception 'only a founder confirms a danger act' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function danger_act_signed() from public;
create trigger danger_act_signed before insert on danger_act
  for each row execute function danger_act_signed();
create index danger_act_keep on danger_act (keep_until);

-- Not held to one Brain: founders read the whole log. Row rules still say who may do what.
alter table danger_act enable row level security;
alter table danger_act force row level security;
create policy danger_act_app_read on danger_act for select to hq_app using (true);
create policy danger_act_app_add on danger_act for insert to hq_app with check (action <> 'erased');
create policy danger_act_maint_read on danger_act for select to hq_maint using (true);
create policy danger_act_maint_add on danger_act for insert to hq_maint with check (action = 'erased');
create policy danger_act_maint_expire on danger_act for delete to hq_maint using (keep_until < current_date);

do $$
begin
  execute format('create policy danger_request_owner on public.danger_request for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
  execute format('create policy danger_act_owner on public.danger_act for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;

grant select, insert (id, brain_id, action, asked_by, counts) on danger_request to hq_app;
grant update (confirmed_by, confirmed_at, cancelled_by, cancelled_at, snapshot_key) on danger_request to hq_app;
grant select, delete on danger_request to hq_maint;
-- The time and the keep day are the database's: no account writes them.
grant select, insert (id, brain_id, action, done_by, confirmed_by, counts) on danger_act to hq_app, hq_maint;
grant delete on danger_act to hq_maint;

-- 3. The erase right reaches every table with a brain_id, and the Brain row last.
create policy task_maint on task for select to hq_maint using (brain_id is not null);
create policy task_maint_erase on task for delete to hq_maint using (brain_id is not null);
create policy queue_item_maint on queue_item for select to hq_maint using (brain_id is not null);
create policy queue_item_maint_erase on queue_item for delete to hq_maint using (brain_id is not null);
create policy share_open_maint on share_open for select to hq_maint using (true);
create policy share_open_maint_erase on share_open for delete to hq_maint using (true);
-- share_link has no row rules (0002, 10): the grant alone is the right.
create policy brain_maint_erase on brain for delete to hq_maint using (life = 'to_be_deleted');

grant select, delete on task, queue_item, share_link, share_open to hq_maint;
grant delete on brain to hq_maint;

-- A task's steps and its worker beats go with the task. The erase right never reads a step (0005, probes 109 and
-- 114: a step holds the call id), so it cannot name them; the key deletes them when it deletes the task.
-- The keys are added "not valid": every row there already holds them (they were the same keys without the cascade),
-- and so the migration does not read the big tables while it holds their locks. New rows are checked as always.
alter table run_step drop constraint run_step_task_id_fkey;
alter table run_step add constraint run_step_task_id_fkey foreign key (task_id) references task (id) on delete cascade not valid;
alter table worker_beat drop constraint worker_beat_task_id_fkey;
alter table worker_beat add constraint worker_beat_task_id_fkey foreign key (task_id) references task (id) on delete cascade not valid;
-- Our own Brain's dot that opens an erased Brain loses its link.
alter table thing drop constraint thing_opens_brain_fkey;
alter table thing add constraint thing_opens_brain_fkey foreign key (opens_brain) references brain (id) on delete set null not valid;

-- The money an erased Brain spent stays in its month. A step that goes leaves its cost and its time in
-- `spend_kept`: no Brain, no task, no content. The month's money (the caps and the top bar) adds it.
create table spend_kept (
  id        bigint generated always as identity primary key,
  at        timestamptz not null,
  cost_usd  numeric not null constraint spend_kept_cost check (cost_usd > 0 and cost_usd < 'Infinity')
);
create index spend_kept_at on spend_kept (at);
create function run_step_keep_spend() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if old.cost_usd > 0 then
    insert into public.spend_kept (at, cost_usd) values (old.at, old.cost_usd);
  end if;
  return old;
end $$;
revoke execute on function run_step_keep_spend() from public;
create trigger run_step_keep_spend before delete on run_step
  for each row execute function run_step_keep_spend();
grant select on spend_kept to hq_app;

-- 4. The erase day is tomorrow or later.
create function brain_erase_day() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.life = 'to_be_deleted'
     and (old.life is distinct from 'to_be_deleted' or new.delete_after is distinct from old.delete_after)
     -- Tomorrow on both clocks: the server's (UTC) and Istanbul's, where our founders and customers are (the zone
     -- of config/packages.yaml). Between 00:00 and 03:00 in Istanbul the UTC date is still yesterday's.
     and new.delete_after < greatest(current_date, (now() at time zone 'Europe/Istanbul')::date) + 1 then
    raise exception 'the erase day is tomorrow or later, not %', new.delete_after using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function brain_erase_day() from public;
create trigger brain_erase_day before update of life, delete_after on brain
  for each row execute function brain_erase_day();
