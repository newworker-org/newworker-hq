set local hq.all_brains = 'on';
-- 0115: the customer's workspace: its door and its tables (docs/contracts/data.md, "The workspace").
--
-- The workspace is where a customer runs its agent teams. It reads the cases, runs and scores that are here already
-- (0093, 0100, 0101) and adds what a person does with them: a right to come in with a role, a pause at a gate, a draft
-- of the team's settings, what the teams may believe, the steps of the first set-up, and the logo of a company.
--
-- The wall. A request brings a sign-in session. work_door() says whose it is, from the person's open row in
-- customer_access and never from an address. The work itself then runs as hq_app inside that one customer
-- (current_customer(), 0093), with 'theirs:<person>' as the one who writes. hq_hub gets no right here.

-- ---------- who may come in ----------
alter table customer_access
  add column work_role text constraint customer_access_work_role check (work_role in ('manager', 'decider', 'viewer')),        -- empty: the workspace is not open to them
  drop constraint customer_access_opens,
  add constraint customer_access_opens check (hub or panel or work_role is not null);
alter table hub_invitation
  add column work_role text constraint hub_invitation_work_role check (work_role in ('manager', 'decider', 'viewer')),
  drop constraint hub_invitation_opens,
  add constraint hub_invitation_opens check (hub or panel or work_role is not null);

-- The named session's customer, its person there and their role in the workspace. No row where customer_door() has none,
-- and none for a sign-in without that right.
create function work_door() returns table (customer_id uuid, their_person uuid, work_role text)
  language plpgsql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  return query select a.customer_id, a.their_person, a.work_role
    from public.customer_access a
    join public.customer c on c.id = a.customer_id
    join public.customer_person p on p.customer_id = a.customer_id and p.id = a.their_person
   where a.person_id = public.member_person() and a.until is null and a.work_role is not null and p.erased_at is null
     and p.active_from <= public.customer_day(c.time_zone) and coalesce(p.active_until >= public.customer_day(c.time_zone), true);
  perform set_config('hq.all_brains', before, true);
end $$;

-- 0108's, for a person who has the workspace and not the hub. hq_hub never asks the workspace's door.
create or replace function hub_who() returns text language plpgsql stable
  set search_path = pg_catalog, public, pg_temp as $$
declare
  said text := nullif(current_setting('hq.customer_who', true), '');
begin
  if public.session_named() then
    said := 'theirs:' || public.hub_person()::text;
    if said is null and current_user <> 'hq_hub' then
      said := 'theirs:' || (select d.their_person from public.work_door() d)::text;
    end if;
    if said is null then
      raise exception 'this sign-in has no hub' using errcode = '42501';
    end if;
  elsif said is null then
    raise exception 'this transaction did not say who writes (hq.customer_who)' using errcode = '23502';
  elsif said like 'theirs:%' then
    raise exception 'only a customer''s own sign-in writes in its name' using errcode = '42501';
  end if;
  return said;
end $$;

-- 0110's, with the role in the line of an access.
create or replace function hub_log_line() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  r jsonb := to_jsonb(new);
  o jsonb := case tg_op when 'UPDATE' then to_jsonb(old) else '{}' end;
  said text := coalesce(current_setting('hq.customer_who', true), '');
  before text := coalesce(current_setting('hq.all_brains', true), '');
  is_change boolean := tg_op = 'UPDATE';
  word text;
begin
  word := case
    when tg_argv[0] = 'access' then case when r ->> 'until' is not null then 'ended'
      else concat_ws('_', case when (r ->> 'hub')::boolean then 'hub' end, case when (r ->> 'panel')::boolean then 'panel' end, 'work_' || (r ->> 'work_role')) end
    when tg_argv[0] = 'invitation' then case when r ->> 'used_at' is not null then 'used' when r ->> 'revoked_at' is not null then 'revoked' else 'open' end
    when tg_argv[0] = 'test_result' then case when (r ->> 'passed')::boolean then 'passed' else 'failed' end
    when tg_argv[0] = 'request_line' then split_part(r ->> 'who', ':', 1)
    when is_change and r ->> 'removed_at' is not null and o ->> 'removed_at' is null then 'removed'
    when tg_argv[0] = 'file' then case when (r ->> 'shown')::boolean is distinct from coalesce((o ->> 'shown')::boolean, false) then case when (r ->> 'shown')::boolean then 'shown' else 'hidden' end end
    when tg_argv[0] = 'task' then case when r -> 'done_at' is distinct from coalesce(o -> 'done_at', 'null') then case when r ->> 'done_at' is null then 'open' else 'done' end end
    when tg_argv[0] = 'meeting' and is_change and r -> 'note_state' is distinct from o -> 'note_state' then 'notes_' || (r ->> 'note_state')
    when tg_argv[0] = 'meeting' and is_change and r -> 'starts_at' is distinct from o -> 'starts_at' then 'moved'
    when is_change and (r -> 'state', r -> 'answer') is not distinct from (o -> 'state', o -> 'answer') then null
    else coalesce(r ->> 'answer', r ->> 'state') end;
  perform set_config('hq.customer_who', public.hub_who(), true), set_config('hq.customer_read_back', '', true);
  perform set_config('hq.all_brains', 'on', true);
  insert into public.customer_log (customer_id, act, object, object_id, result)
    values ((r ->> 'customer_id')::uuid, case tg_op when 'INSERT' then 'added' else 'changed' end, tg_argv[0], (r ->> 'id')::uuid, word);
  perform set_config('hq.customer_who', said, true);
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;

-- 0108's, with two changes: an invitation names the role it gives, and a manager of the workspace may invite into it.
-- Into the workspace only: the hub and the panel stay a founder's to open.
create or replace function hub_invitation_rules() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  if tg_op = 'UPDATE' then
    if old.used_at is not null or old.revoked_at is not null then
      raise exception 'an invitation that was used or taken back stays so' using errcode = '23514';
    end if;
    if new.used_at is not null and (old.expires_at <= clock_timestamp()
        or not exists (select from public.customer_access a join public.person p on p.id = a.person_id
                        where a.id = new.access_id and a.customer_id = new.customer_id and a.their_person = new.their_person
                          and a.hub = new.hub and a.panel = new.panel and a.work_role is not distinct from new.work_role
                          and a.until is null and p.email = new.email)) then
      raise exception 'an invitation in time makes the access it names: its person, its sides, its address' using errcode = '23514';
    end if;
    perform set_config('hq.all_brains', before, true);
    return new;
  end if;
  if new.used_at is not null or new.revoked_at is not null then
    raise exception 'an invitation starts open' using errcode = '23514';
  end if;
  -- A founder's own press, in an open session of theirs, or a manager's into their own workspace. An agent or a key has none.
  if not exists (select from public.session s join public.person p on p.id = s.person_id
                  where s.id = new.session_id and s.ended_at is null and s.expires_at > clock_timestamp()
                    and p.role = 'founder' and p.disabled_at is null and new.who = 'ours:' || p.id::text)
     and not (public.session_named() and new.session_id = public.named_session() and not new.hub and not new.panel
              and exists (select from public.work_door() d where d.customer_id = new.customer_id and d.work_role = 'manager'
                             and new.who = 'theirs:' || d.their_person::text)) then
    raise exception 'an invitation is a founder''s own press, in an open session' using errcode = '42501';
  end if;
  if not exists (select from public.customer_person p where p.customer_id = new.customer_id and p.id = new.their_person
                    and p.erased_at is null and p.email = new.email) then
    raise exception 'an invitation goes to the address of its person' using errcode = '23514', constraint = 'hub_invitation_address';
  end if;
  if exists (select from public.person p where p.email = new.email and p.role <> 'customer') then
    raise exception 'one of us or a guest is never invited as a customer' using errcode = '23514', constraint = 'hub_invitation_not_customer';
  end if;
  if exists (select from public.customer_access a join public.person p on p.id = a.person_id where p.email = new.email and a.until is null) then
    raise exception 'one address, one company: it can sign in already' using errcode = '23514', constraint = 'hub_invitation_one_company';
  end if;
  -- One that only ran out is closed now, so that it blocks nothing.
  update public.hub_invitation i set revoked_at = clock_timestamp()
   where i.customer_id = new.customer_id and i.their_person = new.their_person and i.used_at is null and i.revoked_at is null
     and i.expires_at <= clock_timestamp();
  perform set_config('hq.all_brains', before, true);
  return new;
end $$;

-- 0108's, which now also says what the invitation opens in the workspace and who sent it.
drop function hub_invitation_find(text);
create function hub_invitation_find(p_token_sha256 text)
  returns table (id uuid, customer_id uuid, customer text, their_person uuid, hub boolean, panel boolean, state text, work_role text, invited_by text)
  language plpgsql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  if public.session_named() then
    raise exception 'a customer''s session opens no invitation' using errcode = '42501';
  end if;
  perform set_config('hq.all_brains', 'on', true);
  return query select i.id, i.customer_id, c.name, i.their_person, i.hub, i.panel,
      case when i.used_at is not null then 'used' when i.revoked_at is not null or i.expires_at <= clock_timestamp() then 'closed' else 'open' end,
      i.work_role,
      case split_part(i.who, ':', 1)
        when 'theirs' then (select p.name from public.customer_person p where p.customer_id = i.customer_id and p.id = split_part(i.who, ':', 2)::uuid)
        when 'ours' then (select o.name from public.our_card o where o.person_id = split_part(i.who, ':', 2)::uuid) end
    from public.hub_invitation i join public.customer c on c.id = i.customer_id where i.token_sha256 = p_token_sha256;
  perform set_config('hq.all_brains', before, true);
end $$;

-- A manager's two acts on people. Each runs with the manager's own session named, and as the owner of these tables,
-- because hq_app may not touch a customer's rows while a session is named. A refusal is 42501, or a rule's name.
create function work_manager() returns table (customer_id uuid, their_person uuid) language plpgsql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  return query select d.customer_id, d.their_person from public.work_door() d where d.work_role = 'manager';
  if not found then
    raise exception 'only a manager of this workspace may do this' using errcode = '42501';
  end if;
end $$;

-- An invitation into the workspace. A person whose address nobody here has yet is written first.
create function work_invite(p_name text, p_email text, p_role text, p_token_sha256 text)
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
  select p.id into whom from public.customer_person p
   where p.customer_id = me.customer_id and p.email = p_email and p.erased_at is null order by p.active_from limit 1;
  if whom is null then
    insert into public.customer_person (customer_id, name, email) values (me.customer_id, p_name, p_email) returning customer_person.id into whom;
  end if;
  return query with made as (
      insert into public.hub_invitation (customer_id, their_person, email, hub, panel, work_role, token_sha256, session_id)
        values (me.customer_id, whom, p_email, false, false, p_role, p_token_sha256, public.named_session())
        returning hub_invitation.id, hub_invitation.expires_at, hub_invitation.customer_id)
    select m.id, m.expires_at, c.name from made m join public.customer c on c.id = m.customer_id;
  perform set_config('hq.all_brains', before, true), set_config('hq.customer_who', said, true);
end $$;

-- Another role for a person who can sign in. The old access ends and a new one starts, so they sign in again. Nobody changes
-- their own: then a workspace always keeps the manager who pressed. False: nobody here with an open access is this person.
create function work_role_change(p_their_person uuid, p_role text) returns boolean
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

-- 0113's: a person of the workspace writes into that one company too, and no other.
create or replace function hub_own_company(p_customer uuid) returns void language plpgsql stable
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if public.session_named() and p_customer is distinct from public.hub_customer() then
    if current_user <> 'hq_hub' and exists (select from public.work_door() d where d.customer_id = p_customer) then
      return;
    end if;
    raise exception 'a customer writes into its own hub only' using errcode = '42501';
  end if;
end $$;

-- 0110's, for a person who has the workspace and not the hub: a request is theirs too.
create or replace function hub_request_rules() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if new.state <> old.state and new.state = 'sent' then
      raise exception 'a request that was read is not unread again' using errcode = '23514';
    end if;
    return new;
  end if;
  if public.session_named() then
    new.from_person := public.hub_person();
    -- hq_hub never asks the workspace's door, and may not.
    if new.from_person is null and current_user <> 'hq_hub' then
      new.from_person := (select d.their_person from public.work_door() d);
    end if;
  end if;
  new.state := 'sent';
  new.first_answer_at := null;
  new.answer_due := public.hub_answer_due(new.customer_id, new.kind, new.at);
  if new.instead_of is not null and (select m.state from public.hub_meeting m where m.id = new.instead_of) is distinct from 'planned' then
    raise exception 'the meeting is over' using errcode = '23514', constraint = 'hub_meeting_over';
  end if;
  -- No key can hold a list to its rows, so this does: people of this customer, or of ours that it can see.
  if exists (select from unnest(new.people) x(id)
              where not exists (select from public.customer_person p where p.customer_id = new.customer_id and p.id = x.id)
                and not exists (select from public.our_card o where o.person_id = x.id)) then
    raise exception 'the request names somebody this customer does not know' using errcode = '23503', constraint = 'hub_request_people_known';
  end if;
  return new;
end $$;

-- A wish from the workspace ("Görüşme iste"), as a request in the hub. The same page asks once while its request is open.
-- True: it was written now.
create function work_ask(p_title text, p_text text, p_page text) returns boolean
  language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  me record;
  made boolean := false;
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  select d.customer_id, d.their_person into me from public.work_door() d where d.work_role in ('manager', 'decider');
  if not found then
    raise exception 'a viewer of this workspace asks for nothing' using errcode = '42501';
  end if;
  perform set_config('hq.all_brains', 'on', true);
  perform 1 from public.customer c where c.id = me.customer_id for no key update;
  if not exists (select from public.hub_request r where r.customer_id = me.customer_id and r.page = p_page and r.state <> 'done') then
    insert into public.hub_request (customer_id, kind, title, text, page, from_person) values (me.customer_id, 'ask', p_title, p_text, p_page, me.their_person);
    made := true;
  end if;
  perform set_config('hq.all_brains', before, true);
  return made;
end $$;

-- ---------- the logo of a company ----------
-- Of a case, or with none the customer's own. The newest one counts. A picture that may carry a script (SVG) is not taken.
create table company_logo (
  id              uuid primary key default gen_random_uuid(),
  customer_id     uuid not null references customer (id),
  case_id         uuid,
  type            text not null constraint company_logo_type check (type in ('image/png', 'image/webp')),
  bytes           bytea not null constraint company_logo_bytes check (octet_length(bytes) between 1 and 204800),
  sha256          text not null constraint company_logo_sha256 check (sha256 ~ '^[0-9a-f]{64}$'),
  source_address  text constraint company_logo_source_address check (source_address ~ '^https?://' and char_length(source_address) <= 2000),
  who             text not null,
  at              timestamptz not null,
  unique (customer_id, id),
  constraint company_logo_case_same_customer foreign key (customer_id, case_id) references customer_case (customer_id, id)
);
create index company_logo_newest on company_logo (customer_id, case_id, at desc);
alter table company_logo alter column bytes set statistics 0;
comment on table company_logo is 'The stored logo of a case''s company, or of the customer itself (0115).';

-- ---------- a version made from another ----------
-- "patch" is what changed against "made_from". A version "for_run" is one start's own settings: it carries the number of
-- the version it was made from, and it is never the one in use.
alter table team_version
  add column made_from uuid,
  add column patch jsonb constraint team_version_patch check (jsonb_typeof(patch) = 'object'),
  add column note text constraint team_version_note check (char_length(note) between 1 and 300),
  add column for_run boolean not null default false,
  add constraint team_version_made check ((made_from is null) = (patch is null) and (made_from is not null or not for_run)),
  add constraint team_version_made_from_same_product foreign key (customer_id, product_id, made_from) references team_version (customer_id, product_id, id),
  drop constraint team_version_product_id_n_key,
  drop constraint team_version_product_id_sha256_key;
create unique index team_version_n_once on team_version (product_id, n) where not for_run;
-- The same file loaded twice is one version. A person who goes back to old settings makes a new one with the same content.
create unique index team_version_file_once on team_version (product_id, sha256) where made_from is null;

-- What somebody is changing and has not published: one for each product. A dropped one keeps its row without a patch, so
-- "rev" goes on counting and whoever still has the old one open is told.
create table team_draft (
  product_id   uuid primary key,
  customer_id  uuid not null references customer (id),
  patch        jsonb constraint team_draft_patch check (jsonb_typeof(patch) = 'object'),
  rev          int not null constraint team_draft_rev check (rev > 0),   -- the database counts
  who          text not null,                                            -- who wrote it last
  at           timestamptz not null,
  constraint team_draft_product_same_customer foreign key (customer_id, product_id) references customer_product (customer_id, id)
);
comment on table team_draft is 'The open draft of a team''s settings (0115). Without a patch: none is open.';

create function team_draft_counts() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if not public.customer_read_back() then
    new.rev := case tg_op when 'INSERT' then 1 else old.rev + 1 end;
  end if;
  return new;
end $$;

-- ---------- a run's number, and its pause at a gate ----------
alter table case_run add column no int constraint case_run_no check (no > 0);
update case_run r set no = x.no from (select id, row_number() over (partition by customer_id order by at, id) as no from case_run) x where x.id = r.id;
insert into hub_count (customer_id, kind, last) select customer_id, 'run', max(no) from case_run group by customer_id;
alter table case_run alter column no set not null, add constraint case_run_number unique (customer_id, no);
create trigger a_number before insert on case_run for each row when (not customer_read_back() or new.no is null) execute function hub_number('run');
create trigger a_number_kept before insert on case_run for each row when (customer_read_back() and new.no is not null) execute function hub_number_kept('run');
create index case_run_newest on case_run (customer_id, at desc);

-- The reasons so far, and "gate": the run stands at a gate that asks a person (its open row in work_gate), or was refused there.
alter table case_run drop constraint case_run_reason_fits;
alter table case_run add constraint case_run_reason_fits check (
  case state when 'stopped' then coalesce(reason in ('rule', 'below_line', 'money', 'person', 'case_closed', 'words_gone', 'waited', 'gate'), false)
             when 'failed' then coalesce(reason in ('refused_twice', 'declined', 'not_recorded', 'broken'), false)
             when 'waiting' then reason is null or reason in ('model_down', 'search_down', 'cut_off')
             else reason is null end);

create table work_gate (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null,
  case_id      uuid not null,
  run_id       uuid not null,
  gate         text not null constraint work_gate_gate check (gate ~ '^[a-z][a-z0-9_]{0,59}$'),          -- the gate's key in the version's file
  ask          text not null constraint work_gate_ask check (char_length(ask) between 1 and 1000),
  facts        jsonb not null default '[]' constraint work_gate_facts check (jsonb_typeof(facts) = 'array' and jsonb_array_length(facts) <= 6),   -- [{"label", "value"}]
  state        text not null default 'open' constraint work_gate_state check (state in ('open', 'passed', 'refused', 'withdrawn')),
  answer       text constraint work_gate_answer check (answer ~ '^[a-z][a-z0-9_]{0,59}$'),               -- the option that was pressed
  reason       text constraint work_gate_reason check (char_length(reason) between 1 and 1000),
  who          text not null,
  at           timestamptz not null,                                                                     -- since when it asks
  answered_by  text,
  answered_at  timestamptz,
  unique (customer_id, id),
  constraint work_gate_answered check ((state = 'open') = (answered_at is null) and (answered_at is null) = (answered_by is null)
                                       and (answer is not null) = (state in ('passed', 'refused')) and (reason is null or state <> 'open')),
  constraint work_gate_case_same_customer foreign key (customer_id, case_id) references customer_case (customer_id, id),
  constraint work_gate_run_same_customer foreign key (customer_id, run_id) references case_run (customer_id, id)
);
create unique index work_gate_one_open on work_gate (run_id) where state = 'open';
create index work_gate_case on work_gate (case_id, at);
create index work_gate_asks on work_gate (customer_id, at) where state = 'open';
comment on table work_gate is 'A gate at which a run stopped to ask a person, and what they said (0115).';

-- An answer is given once. Who and when are the database's.
create function work_gate_answers() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if old.state <> new.state and old.state <> 'open' then
    raise exception 'this gate was answered already' using errcode = '23514', constraint = 'work_gate_once';
  end if;
  if old.state <> new.state and not public.customer_read_back() then
    new.answered_at := clock_timestamp();
    new.answered_by := nullif(current_setting('hq.customer_who', true), '');
  end if;
  return new;
end $$;

-- ---------- what the teams may believe ----------
create table work_memory (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  kind         text not null constraint work_memory_kind check (kind in ('rule', 'assumption', 'preference', 'learned')),
  text         text constraint work_memory_text check (char_length(text) between 1 and 500),
  state        text not null constraint work_memory_state check (state in ('proposed', 'active', 'retired')),
  product_id   uuid,                                            -- empty: every team reads it
  case_id      uuid,                                            -- the company it is about
  why          text constraint work_memory_why check (char_length(why) between 1 and 300),
  run_id       uuid,                                            -- where it was learned
  who          text not null,
  at           timestamptz not null,
  erased_at    timestamptz,
  unique (customer_id, id),
  constraint work_memory_erased check ((erased_at is null) = (text is not null) and (erased_at is null or why is null)),
  constraint work_memory_product_same_customer foreign key (customer_id, product_id) references customer_product (customer_id, id),
  constraint work_memory_case_same_customer foreign key (customer_id, case_id) references customer_case (customer_id, id),
  constraint work_memory_run_same_customer foreign key (customer_id, run_id) references case_run (customer_id, id)
);
create index work_memory_newest on work_memory (customer_id, at desc);
comment on table work_memory is 'What the teams of a workspace know and follow (0115). Which runs were given it stands in case_run.setup, "memory".';

-- Every state it ever had, whole: what it said, and who said so.
create table work_memory_change (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null,
  memory_id    uuid not null,
  state        text not null constraint work_memory_change_state check (state in ('proposed', 'active', 'retired')),
  text         text constraint work_memory_change_text check (char_length(text) between 1 and 500),
  why          text constraint work_memory_change_why check (char_length(why) between 1 and 300),
  who          text not null,
  at           timestamptz not null,
  erased_at    timestamptz,
  constraint work_memory_change_erased check ((erased_at is null) = (text is not null) and (erased_at is null or why is null)),
  constraint work_memory_change_same_customer foreign key (customer_id, memory_id) references work_memory (customer_id, id)
);
create index work_memory_change_memory on work_memory_change (memory_id, at);

create function work_memory_kept() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  -- An erase takes a name out of the words of both tables itself.
  if not public.customer_read_back() and current_user <> 'hq_maint' then
    insert into public.work_memory_change (customer_id, memory_id, state, text, why) values (new.customer_id, new.id, new.state, new.text, new.why);
  end if;
  return null;
end $$;

-- ---------- the first set-up ----------
create table work_setup (
  customer_id  uuid not null references customer (id),
  step         text not null constraint work_setup_step check (step ~ '^[a-z][a-z0-9_]{0,59}$'),
  done_at      timestamptz not null,
  who          text not null,
  primary key (customer_id, step)
);
comment on table work_setup is 'The steps of the first set-up that are done (0115). Which steps there are is the program''s.';

create function work_setup_stamp() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if not public.customer_read_back() then
    new.done_at := clock_timestamp();
    new.who := nullif(current_setting('hq.customer_who', true), '');
    if new.who is null then
      raise exception 'this transaction did not say who writes (hq.customer_who)' using errcode = '23502';
    end if;
  end if;
  return new;
end $$;

-- ---------- the log ----------
alter table customer_log drop constraint customer_log_object;
alter table customer_log add constraint customer_log_object check (object in
  ('customer', 'short_name', 'person', 'duty', 'product', 'version', 'case', 'state', 'claim', 'tie', 'check', 'score', 'work', 'answer', 'page', 'run',
   'access', 'invitation', 'settings',
   'file', 'stage', 'stage_date', 'approval', 'delivery', 'test', 'test_result', 'draft', 'private_note',
   'meeting', 'meeting_person', 'point', 'note', 'decision', 'task', 'request', 'request_line',
   'document', 'measure', 'measure_value', 'system_access', 'letter', 'calendar',
   'gate', 'memory', 'team_draft', 'logo', 'setup'));
-- The lines a workspace shows, in the order it shows them. The query names the same objects (data/work/log.ts).
create index customer_log_work on customer_log (customer_id, at desc, seq desc)
  where object in ('run', 'gate', 'state', 'case', 'version', 'team_draft', 'memory', 'access', 'invitation', 'setup');

-- 0101's line of each row, with the words of the new ones.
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
    case tg_argv[0] when 'team_draft' then (r ->> 'product_id')::uuid else (r ->> 'id')::uuid end,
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
      when 'gate' then concat_ws('/', r ->> 'state', r ->> 'gate')
      when 'memory' then concat_ws('/', r ->> 'state', r ->> 'kind')
      when 'team_draft' then case when r ->> 'patch' is null then 'dropped' else 'open' end
      when 'logo' then r ->> 'type'
      when 'setup' then r ->> 'step'
      when 'short_name' then null
      when 'person' then null
      else r ->> 'state' end,
    case tg_argv[0] when 'claim' then (r ->> 'id')::uuid else (r ->> 'claim_id')::uuid end,
    case tg_argv[0] when 'version' then (r ->> 'id')::uuid else (r ->> 'version_id')::uuid end,
    case tg_argv[0] when 'run' then (r ->> 'id')::uuid else (r ->> 'run_id')::uuid end,
    coalesce((r ->> 'test')::boolean, false));
  return null;
end $$;

-- ---------- triggers ----------
create trigger a_stamp before insert on company_logo for each row execute function customer_stamp();
create trigger a_stamp before insert or update of patch on team_draft for each row execute function customer_stamp();
create trigger b_counts before insert or update of patch on team_draft for each row execute function team_draft_counts();
create trigger a_stamp before insert on work_gate for each row execute function customer_stamp();
create trigger b_answers before update of state on work_gate for each row execute function work_gate_answers();
create trigger b_keeps before update on work_gate for each row execute function hub_keeps('state', 'answer', 'reason', 'answered_by', 'answered_at');
create trigger a_stamp before insert on work_memory for each row execute function customer_stamp();
create trigger b_keeps before update on work_memory for each row execute function hub_keeps('kind', 'text', 'state', 'product_id', 'why');
create trigger d_kept after insert or update of kind, text, state, product_id, why on work_memory for each row when (new.erased_at is null) execute function work_memory_kept();
create trigger a_stamp before insert on work_memory_change for each row execute function customer_stamp();
create trigger a_stamp before insert on work_setup for each row execute function work_setup_stamp();
do $$
declare
  t text;
  word text;
begin
  foreach t in array array['company_logo', 'work_memory_change', 'work_setup'] loop
    execute format('create trigger b_once before update or delete on %I for each row execute function customer_written_once()', t);
  end loop;
  foreach t in array array['team_draft', 'work_gate', 'work_memory'] loop
    execute format('create trigger b_once before delete on %I for each row execute function customer_written_once()', t);
  end loop;
  for t, word in values ('company_logo', 'logo'), ('team_draft', 'team_draft'), ('work_gate', 'gate'), ('work_memory', 'memory'), ('work_setup', 'setup') loop
    execute format('create trigger z_log after insert or update on %I for each row when (current_user <> ''hq_maint'') execute function customer_log_line(%L)', t, word);
  end loop;
end $$;
create trigger z_log_erase after update of erased_at on work_memory for each row execute function customer_log_line('memory');

-- ---------- the seal, as in 0093 ----------
do $$
declare
  t text;
begin
  foreach t in array array['company_logo', 'team_draft', 'work_gate', 'work_memory', 'work_memory_change', 'work_setup'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %I on %I for all to hq_app using (customer_id = (select public.current_customer())) with check (customer_id = (select public.current_customer()))', t || '_app', t);
    execute format('create policy %I on %I for all to hq_maint using (true) with check (true)', t || '_maint', t);
    execute format('create policy %I on %I for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', t || '_owner', t, current_user);
    execute format('create trigger c_never_emptied before truncate on %I for each statement execute function customer_written_once()', t);
    execute format('revoke all on %I from public', t);
    execute format('grant select, insert on %I to hq_app', t);
    execute format('grant select, delete on %I to hq_maint', t);
  end loop;
end $$;
grant update (patch) on team_draft to hq_app;
grant update (state, answer, reason) on work_gate to hq_app;
grant update (kind, text, state, product_id, why) on work_memory to hq_app;
-- An erase of a person empties words, or takes a name out of them, and keeps the rows.
grant update (ask, facts, reason) on work_gate to hq_maint;
grant update (text, why, erased_at) on work_memory, work_memory_change to hq_maint;

revoke execute on function work_door(), work_manager(), work_invite(text, text, text, text), work_role_change(uuid, text), work_ask(text, text, text), hub_invitation_find(text),
  team_draft_counts(), work_gate_answers(), work_memory_kept(), work_setup_stamp() from public;
grant execute on function work_door(), work_invite(text, text, text, text), work_role_change(uuid, text), work_ask(text, text, text), hub_invitation_find(text) to hq_app;
