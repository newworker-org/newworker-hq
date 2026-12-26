-- 0116: what a run leaves beside its findings (docs/contracts/data.md, "What a run leaves beside its findings").
--   the opposite view, the ideas and those that try to bring them down are parts of a run
--   a check gives two grades: how good the source is, how sure the thing itself is
--   a point whose only ground is weak doesn't count, and says so
--   every place of the team's list ends a run with one state, a day and a reason
--   the ideas of a run stay with the case, also those that fell, with the reason
set local hq.all_brains = 'on';

alter table case_step drop constraint case_step_part;
alter table case_step add constraint case_step_part
  check (part in ('door', 'terms', 'quick', 'gather', 'check', 'repair', 'recheck', 'sceptic', 'ideas', 'attack', 'write', 'logo', 'file'));

alter table case_claim_check
  add column source_grade text constraint case_claim_check_source_grade check (source_grade in ('A', 'B', 'C', 'D', 'E', 'F')),
  add column fact_grade int constraint case_claim_check_fact_grade check (fact_grade between 1 and 6),
  add column same_text_as int[] constraint case_claim_check_same_text_as check (cardinality(same_text_as) between 1 and 100),   -- numbers of claims whose pages carry the same words
  add constraint case_claim_check_graded check (verdict = 'holds' or (source_grade is null and fact_grade is null));

alter table case_score_answer drop constraint case_score_answer_held_back;
alter table case_score_answer add constraint case_score_answer_held_back
  check (held_back in ('no_claim', 'guess', 'failed_check', 'cannot_open', 'too_old', 'replaced', 'not_yet', 'fell_with', 'weak_grade'));

-- What became of a place of the team's list in a run. Added each time work is handed in or the run ends; the newest row counts.
create table case_place (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null,
  case_id      uuid not null,
  run_id       uuid not null,
  place        text not null constraint case_place_place check (place ~ '^[a-z][a-z0-9_]{0,59}$'),      -- the place's key in the version's file
  state        text not null constraint case_place_state check (state in ('read', 'not_there', 'shut', 'did_not_open', 'person', 'not_needed', 'not_reached')),
  reason       text constraint case_place_reason check (char_length(reason) between 1 and 300),          -- none for a place that was read
  who          text not null,
  at           timestamptz not null,
  constraint case_place_has_reason check (state = 'read' or reason is not null),
  constraint case_place_case_same_customer foreign key (customer_id, case_id) references customer_case (customer_id, id),
  constraint case_place_run_same_customer foreign key (customer_id, run_id) references case_run (customer_id, id)
);
create index case_place_newest on case_place (case_id, place, at desc);
comment on table case_place is 'What became of each place of the team''s list in a run: one state, a day and a reason (0116).';

-- One idea of a run: kept, or refused with the reason. The words are the team's own, never a page's.
create table case_idea (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null,
  case_id      uuid not null,
  run_id       uuid not null,
  no           int not null constraint case_idea_no check (no between 1 and 20),
  service      text constraint case_idea_service check (service ~ '^[a-z][a-z0-9_]{0,59}$'),              -- the service's key in the version's file
  text         text not null constraint case_idea_text check (char_length(text) between 1 and 400),
  because      text not null constraint case_idea_because check (char_length(because) between 1 and 400),
  claims       int[] not null constraint case_idea_claims check (cardinality(claims) between 1 and 20),    -- the numbers of the claims it stands on
  state        text not null constraint case_idea_state check (state in ('kept', 'refused')),
  place        int constraint case_idea_place check (place between 1 and 5),                              -- of a kept one: first, second, third
  fell_at      text constraint case_idea_fell_at check (fell_at in ('service_off', 'no_ground', 'fits_anyone', 'exists_already', 'no_link', 'harms', 'vague', 'double', 'weaker')),
  why          text not null constraint case_idea_why check (char_length(why) between 1 and 300),         -- why it stays, or why it fell
  could_break  text constraint case_idea_could_break check (char_length(could_break) between 1 and 300),
  who          text not null,
  at           timestamptz not null,
  unique (run_id, no),
  constraint case_idea_said check ((state = 'kept') = (place is not null) and (state = 'refused') = (fell_at is not null) and (state = 'kept' or could_break is null)),
  constraint case_idea_case_same_customer foreign key (customer_id, case_id) references customer_case (customer_id, id),
  constraint case_idea_run_same_customer foreign key (customer_id, run_id) references case_run (customer_id, id)
);
create unique index case_idea_place_once on case_idea (run_id, place) where state = 'kept';
create index case_idea_newest on case_idea (case_id, at desc);
comment on table case_idea is 'The ideas of a run for a case, those that stayed and those that fell, each with its reason (0116).';

do $$
declare
  t text;
begin
  foreach t in array array['case_place', 'case_idea'] loop
    execute format('create trigger a_stamp before insert on %I for each row execute function customer_stamp()', t);
    execute format('create trigger b_once before update or delete on %I for each row execute function customer_written_once()', t);
    execute format('create trigger c_never_emptied before truncate on %I for each statement execute function customer_written_once()', t);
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
grant update (reason) on case_place to hq_maint;
grant update (text, because, why, could_break) on case_idea to hq_maint;

-- ---------- what an outside look at the workspace found ----------

-- A gate that asks says whether what it checks held, and why it asks: it was set to ask ("set"), what fell was done once
-- more and still does not hold ("repaired"), or there was nothing to measure ("unmeasured"). Null: a row from before.
alter table work_gate
  add column held boolean,
  add column because text constraint work_gate_because check (because in ('set', 'repaired', 'unmeasured'));

-- 0115's, with one customer's managers one after the other: two who take each other's role at the same moment left a
-- workspace without anybody. The second one waits, looks again, and is no manager any more.
create or replace function work_role_change(p_their_person uuid, p_role text) returns boolean
  language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  me record;
  had public.customer_access%rowtype;
  before text := coalesce(current_setting('hq.all_brains', true), '');
  said text := coalesce(current_setting('hq.customer_who', true), '');
begin
  select * into strict me from public.work_manager();
  if p_role is null or p_their_person = me.their_person then
    raise exception 'nobody changes their own role, and a role is one of three' using errcode = '23514', constraint = 'work_role_own';
  end if;
  perform set_config('hq.all_brains', 'on', true), set_config('hq.customer_who', 'theirs:' || me.their_person::text, true);
  perform 1 from public.customer c where c.id = me.customer_id for update;
  perform 1 from public.work_manager();
  select a.* into had from public.customer_access a
   where a.customer_id = me.customer_id and a.their_person = p_their_person and a.until is null for update;
  if found and had.work_role is distinct from p_role then
    update public.customer_access a set until = clock_timestamp() where a.id = had.id;
    insert into public.customer_access (customer_id, person_id, their_person, hub, panel, work_role)
      values (had.customer_id, had.person_id, had.their_person, had.hub, had.panel, p_role);
  end if;
  perform set_config('hq.all_brains', before, true), set_config('hq.customer_who', said, true);
  return had.id is not null;
end $$;

-- 0115's: a new invitation takes the place of the open one to the same address, and a workspace sends at most 20 a day.
create or replace function work_invite(p_name text, p_email text, p_role text, p_token_sha256 text)
  returns table (id uuid, expires_at timestamptz, company text)
  language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  me record;
  whom uuid;
  before text := coalesce(current_setting('hq.all_brains', true), '');
  said text := coalesce(current_setting('hq.customer_who', true), '');
begin
  select * into strict me from public.work_manager();
  perform set_config('hq.all_brains', 'on', true), set_config('hq.customer_who', 'theirs:' || me.their_person::text, true);
  perform 1 from public.customer c where c.id = me.customer_id for update;
  if (select count(*) from public.hub_invitation i where i.customer_id = me.customer_id and i.who like 'theirs:%'
        and i.at > clock_timestamp() - interval '24 hours') >= 20 then
    raise exception 'this workspace has sent its invitations of a day' using errcode = '23514', constraint = 'work_invite_day';
  end if;
  select p.id into whom from public.customer_person p
   where p.customer_id = me.customer_id and p.email = p_email and p.erased_at is null order by p.active_from limit 1;
  if whom is null then
    insert into public.customer_person (customer_id, name, email) values (me.customer_id, p_name, p_email) returning customer_person.id into whom;
  end if;
  update public.hub_invitation i set revoked_at = clock_timestamp()
   where i.customer_id = me.customer_id and i.their_person = whom and i.work_role is not null and not i.hub and not i.panel
     and i.used_at is null and i.revoked_at is null;
  return query with made as (
      insert into public.hub_invitation (customer_id, their_person, email, hub, panel, work_role, token_sha256, session_id)
        values (me.customer_id, whom, p_email, false, false, p_role, p_token_sha256, public.named_session())
        returning hub_invitation.id, hub_invitation.expires_at, hub_invitation.customer_id)
    select m.id, m.expires_at, c.name from made m join public.customer c on c.id = m.customer_id;
  perform set_config('hq.all_brains', before, true), set_config('hq.customer_who', said, true);
end $$;

-- A manager takes back an open invitation into the workspace alone. False: there is none here with this id.
create function work_invite_withdraw(p_id uuid) returns boolean
  language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  me record;
  n int;
  before text := coalesce(current_setting('hq.all_brains', true), '');
  said text := coalesce(current_setting('hq.customer_who', true), '');
begin
  select * into strict me from public.work_manager();
  perform set_config('hq.all_brains', 'on', true), set_config('hq.customer_who', 'theirs:' || me.their_person::text, true);
  update public.hub_invitation i set revoked_at = clock_timestamp()
   where i.customer_id = me.customer_id and i.id = p_id and i.work_role is not null and not i.hub and not i.panel
     and i.used_at is null and i.revoked_at is null;
  get diagnostics n = row_count;
  perform set_config('hq.all_brains', before, true), set_config('hq.customer_who', said, true);
  return n > 0;
end $$;

-- When each person of the workspace used it last. Our own sessions are no customer's to read, so only this says it.
-- Where a session is named, the company is the one that session opens, whatever else is named. Without one it is the
-- customer the transaction is sealed to, as for every table of a customer.
create function work_last_seen() returns table (their_person uuid, at timestamptz)
  language plpgsql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  mine uuid := case when coalesce(current_setting('hq.session', true), '') = '' then public.current_customer()
                    else (select d.customer_id from public.work_door() d) end;
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  return query select a.their_person, max(s.last_seen_at) from public.customer_access a join public.session s on s.person_id = a.person_id
    where a.customer_id = mine group by 1;
  perform set_config('hq.all_brains', before, true);
end $$;

revoke all on function work_invite_withdraw(uuid), work_last_seen() from public;
grant execute on function work_invite_withdraw(uuid), work_last_seen() to hq_app;

-- The log of the workspace also tells that a person called a finding wrong.
create index customer_log_refuted on customer_log (customer_id, at desc) where object = 'check' and starts_with(who, 'theirs:');
