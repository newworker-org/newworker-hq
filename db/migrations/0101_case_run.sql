set local hq.all_brains = 'on';
-- 0101 (engine, group 2, 25 Dec 2026): a run of a customer's team on one case (docs/contracts/data.md, "A run on a case").
-- "case_run": one order, one run. "case_step": every call, search and page of it, with its time and cost.
-- They are the customer's own tables and not `task` and `run_step`, because most of HQ reads those two without naming
-- anybody. So a customer's run can't stand in HQ's live view, jobs, queue or history. Of its money HQ sees amounts only.

-- ---------- what a product may spend in a month ----------
alter table customer_product add column month_usd numeric
  constraint customer_product_month check (month_usd > 0 and month_usd < 'Infinity');       -- empty: no run may start
grant update (month_usd) on customer_product to hq_app;

-- ---------- the run ----------
-- A batch of brands and a schedule will stand above it: a table of their own, and a column here that names it. So
-- nothing here says what the work is about, and the case is all that a run hangs on.
create table case_run (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null,
  case_id      uuid not null,
  version_id   uuid not null,                                   -- the team's version, the same from start to end
  goal         text not null constraint case_run_goal check (goal in ('card', 'file')),
  setup        jsonb not null constraint case_run_setup check (jsonb_typeof(setup) = 'object'),  -- the models and how deep, as ordered
  limit_usd    numeric not null constraint case_run_limit check (limit_usd > 0 and limit_usd < 'Infinity'),
  state        text not null default 'waiting' constraint case_run_state check (state in ('waiting', 'running', 'done', 'stopped', 'failed')),
  reason       text,
  detail       text constraint case_run_detail check (detail ~ '^[a-z][a-z0-9_]{0,59}$'),   -- which rule, which limit, which fault
  tries        int not null default 0 constraint case_run_tries check (tries >= 0),         -- one more each time a runner takes it. One that took it before may then do nothing more
  lapses       int not null default 0 constraint case_run_lapses check (lapses >= 0),       -- how often its runner died, since somebody last looked
  lease_until  timestamptz,
  wake_at      timestamptz not null default clock_timestamp(),
  started_at   timestamptz,
  ended_at     timestamptz,
  has_words    boolean not null default true,                   -- its steps still hold what was said. Without that it can't go on
  who          text not null,
  at           timestamptz not null,
  unique (customer_id, id),
  constraint case_run_reason_fits check (
    case state when 'stopped' then coalesce(reason in ('rule', 'below_line', 'money', 'person', 'case_closed', 'words_gone'), false)
               when 'failed' then coalesce(reason in ('refused_twice', 'declined', 'not_recorded', 'broken'), false)
               when 'waiting' then reason is null or reason in ('model_down', 'cut_off')
               else reason is null end),
  constraint case_run_leased check ((state = 'running') = (lease_until is not null)),
  constraint case_run_ended check ((state in ('done', 'stopped', 'failed')) = (ended_at is not null)),
  constraint case_run_open_has_words check (has_words or state not in ('waiting', 'running')),
  constraint case_run_case_same_customer foreign key (customer_id, case_id) references customer_case (customer_id, id),
  constraint case_run_version_same_customer foreign key (customer_id, version_id) references team_version (customer_id, id)
);
create unique index case_run_one_open on case_run (case_id) where state in ('waiting', 'running');
create index case_run_case on case_run (case_id, at);
create index case_run_due on case_run (customer_id, wake_at) where state in ('waiting', 'running');
comment on table case_run is 'One order for one case, and how far it came (0101). A stopped or failed run may go on, a done one never.';

create function case_run_moves() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.state <> old.state
     and not (case old.state when 'waiting' then new.state in ('running', 'stopped')
                             when 'running' then true
                             when 'done' then false
                             else new.state = 'waiting' end) then
    raise exception 'a run can''t go from % to %', old.state, new.state using errcode = '23514';
  end if;
  return new;
end $$;

-- ---------- its steps ----------
-- "message" is what was said in this step: an order, a model's answer, a search with its results. Of a page it is empty,
-- because the page is kept once, in case_page. Like a page's words it goes after some days, and with an erase of a person.
create table case_step (
  run_id       uuid not null,
  n            int not null constraint case_step_n check (n > 0),
  customer_id  uuid not null,
  part         text not null constraint case_step_part check (part in ('door', 'quick', 'gather', 'check', 'repair', 'recheck', 'write', 'file')),
  talk         int constraint case_step_talk check (talk > 0),  -- which conversation of the run. Empty for a step of code
  kind         text not null constraint case_step_kind check (kind in ('order', 'model', 'search', 'page', 'picture', 'hand_in', 'note')),
  state        text not null default 'ok' constraint case_step_state check (state in ('ok', 'failed', 'skipped')),
  page_id      uuid,
  model        text constraint case_step_model check (char_length(model) between 1 and 100),
  tokens_in             int,
  tokens_out            int,
  tokens_cache_read     int,
  tokens_cache_write    int,
  tokens_cache_write_1h int,
  cost_usd     numeric not null default 0 constraint case_step_cost check (cost_usd >= 0 and cost_usd < 'Infinity'),
  ms           int constraint case_step_ms check (ms >= 0),
  error        text constraint case_step_error check (char_length(error) between 1 and 1000),   -- our own words, or the provider's error
  message      jsonb,
  call_id      uuid,
  who          text not null,
  at           timestamptz not null,
  primary key (run_id, n),
  unique (run_id, call_id),
  constraint case_step_page_fits check ((page_id is not null) = (kind in ('page', 'picture') and state = 'ok')),
  constraint case_step_run_same_customer foreign key (customer_id, run_id) references case_run (customer_id, id),
  constraint case_step_page_same_customer foreign key (customer_id, page_id) references case_page (customer_id, id)
);
create index case_step_at on case_step (customer_id, at);
create index case_step_with_words on case_step (customer_id, at) where message is not null;
create index case_step_page on case_step (page_id) where page_id is not null;
alter table case_step alter column message set statistics 0;
comment on table case_step is 'Every step of a run: its time, its cost, and for some days its words (0101).';

create function case_step_words_go() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.message is not null or to_jsonb(new) - 'message' <> to_jsonb(old) - 'message' then
    raise exception 'case_step is written once: only its words go' using errcode = '42501';
  end if;
  return new;
end $$;

-- ---------- the money. HQ's month and its total count a customer's run too, by amount and time, without a name ----------
-- What is spent goes into spend_kept, which both already add up. It stays there when the customer is erased.
create function case_step_spent() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.cost_usd > 0 and not public.customer_read_back() then
    insert into public.spend_kept (at, cost_usd) values (new.at, new.cost_usd);
  end if;
  return null;
end $$;

-- What a call on its way may cost at most. Its step takes the row away.
create table spend_held (
  id      uuid primary key default gen_random_uuid(),
  run_id  uuid not null,                                        -- no key, and no customer
  usd     numeric not null constraint spend_held_usd check (usd > 0 and usd < 'Infinity'),
  at      timestamptz not null default clock_timestamp()
);
create index spend_held_run on spend_held (run_id);
comment on table spend_held is 'What the calls on their way in customers'' runs may cost at most (0101). Names no customer.';
-- One of HQ's own tables for money, like spend_kept: a sign-in session of a customer reads and writes none of it (0052).
alter table spend_held enable row level security;
create policy spend_held_app on spend_held for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '') with check (coalesce(current_setting('hq.session', true), '') = '');
revoke all on spend_held from public;
grant select, insert, delete on spend_held to hq_app;

-- A run that is erased while a call is on its way: the call may be billed, so what it held stays in the total.
create function case_run_held_stays() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  with gone as (delete from public.spend_held where run_id = old.id returning at, usd)
  insert into public.spend_kept (at, cost_usd) select at, usd from gone;
  return old;
end $$;

-- ---------- the log ----------
alter table customer_log drop constraint customer_log_object;
alter table customer_log add constraint customer_log_object check (object in
  ('customer', 'short_name', 'person', 'duty', 'product', 'version', 'case', 'state', 'claim', 'tie', 'check', 'score', 'work', 'answer', 'page', 'run'));

-- 0100's line of each row. New here is the word for a run: where it stands, and why.
create or replace function customer_log_line() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  r jsonb := to_jsonb(new);
begin
  if public.customer_read_back() then return null; end if;
  insert into public.customer_log (customer_id, act, object, object_id, case_id, result, source, version_id, run_id, test)
  values (
    case tg_argv[0] when 'customer' then (r ->> 'id')::uuid else (r ->> 'customer_id')::uuid end,
    case tg_op when 'INSERT' then 'added' else case when r ->> 'erased_at' is null then 'changed' else 'erased' end end,
    tg_argv[0],
    (r ->> 'id')::uuid,
    case tg_argv[0] when 'case' then (r ->> 'id')::uuid else (r ->> 'case_id')::uuid end,
    case tg_argv[0]
      when 'state' then concat_ws('/', r ->> 'state', r ->> 'result')
      when 'claim' then r ->> 'mark'
      when 'tie' then r ->> 'kind'
      when 'check' then r ->> 'verdict'
      when 'score' then concat(r ->> 'proven', '-', r ->> 'possible', '/', r ->> 'outcome')
      when 'duty' then concat(r ->> 'side', '/', r ->> 'topic')
      when 'version' then r ->> 'folder'
      when 'page' then concat_ws('/', r ->> 'opened', r ->> 'why')
      when 'run' then concat_ws('/', r ->> 'state', r ->> 'reason', r ->> 'detail')
      when 'short_name' then null
      when 'person' then null
      else r ->> 'state' end,
    case tg_argv[0] when 'claim' then (r ->> 'id')::uuid else (r ->> 'claim_id')::uuid end,
    case tg_argv[0] when 'version' then (r ->> 'id')::uuid else (r ->> 'version_id')::uuid end,
    case tg_argv[0] when 'run' then (r ->> 'id')::uuid else (r ->> 'run_id')::uuid end,
    coalesce((r ->> 'test')::boolean, false));
  return null;
end $$;

create trigger a_stamp before insert on case_run for each row execute function customer_stamp();
create trigger a_stamp before insert on case_step for each row execute function customer_stamp();
create trigger b_moves before update of state on case_run for each row execute function case_run_moves();
create trigger b_once before delete on case_run for each row execute function customer_written_once();
create trigger d_held before delete on case_run for each row execute function case_run_held_stays();
create trigger b_once before delete on case_step for each row execute function customer_written_once();
create trigger b_words before update on case_step for each row execute function case_step_words_go();
create trigger c_never_emptied before truncate on case_run for each statement execute function customer_written_once();
create trigger c_never_emptied before truncate on case_step for each statement execute function customer_written_once();
create trigger d_spent after insert on case_step for each row execute function case_step_spent();
create trigger z_log after insert on case_run for each row execute function customer_log_line('run');
create trigger z_log_state after update of state on case_run for each row when (old.state <> new.state) execute function customer_log_line('run');

-- ---------- the seal, as in 0093 ----------
do $$
declare
  t text;
begin
  foreach t in array array['case_run', 'case_step'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %I on %I for all to hq_app using (customer_id = (select public.current_customer())) with check (customer_id = (select public.current_customer()))', t || '_app', t);
    execute format('create policy %I on %I for all to hq_maint using (true) with check (true)', t || '_maint', t);
    execute format('create policy %I on %I for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', t || '_owner', t, current_user);
    execute format('revoke all on %I from public', t);
    execute format('grant select, insert on %I to hq_app', t);
    execute format('grant select, delete on %I to hq_maint', t);
  end loop;
end $$;
grant update (limit_usd, state, reason, detail, tries, lapses, lease_until, wake_at, started_at, ended_at, has_words) on case_run to hq_app;
-- An erase of a person takes the words of every step of the case, and ends a run that would need them.
grant update (state, reason, detail, lease_until, ended_at, has_words) on case_run to hq_maint;
grant update (message) on case_step to hq_app, hq_maint;

revoke execute on function case_run_moves(), case_step_words_go(), case_step_spent(), case_run_held_stays() from public;
