set local hq.all_brains = 'on';
-- 0108: the customer's hub, part one: its role, its people and their sign-in (docs/contracts/data.md, "The hub").
--
-- The hub is the page where a customer and we work together, above all products. Everything in it hangs on the customer
-- of 0093, so a customer without a Brain has one too.
--
-- The wall. A request of a customer's person works as hq_hub, a role of its own. Its transaction names one thing: the
-- sign-in session (hq.session). Which company that is, the database reads from the person's open row in customer_access,
-- never from an address or from the program. hq_hub has rights on named tables and columns only, so what is ours (a draft,
-- a private note, a cost, a case, the log) stays out of reach whatever the code asks for. current_customer() (0093) stays
-- empty while a session is named: that door is ours.
--
-- Who did it. With a session named the database writes 'theirs:<that person>', whatever the program says. With none, it is
-- hq.customer_who as in 0093, and that may not be a person of theirs: only a customer's own sign-in speaks for a customer.
-- (The first line is the runner's rule for a file that names sealed tables.)

-- ---------- the role ----------
-- As in 0002: roles belong to the whole server, so this must be safe to run again and beside another migration.
do $$
begin
  begin
    if not exists (select from pg_catalog.pg_roles where rolname = 'hq_hub') then
      create role hq_hub nologin;
    end if;
  exception when duplicate_object or unique_violation then null;
  end;
  begin
    if not exists (select from pg_catalog.pg_auth_members m
                    where m.roleid = 'hq_hub'::regrole and m.member = (select oid from pg_catalog.pg_roles where rolname = current_user) and m.set_option) then
      grant hq_hub to current_user with inherit false, set true;
    end if;
  exception when others then
    if not exists (select from pg_catalog.pg_auth_members m
                    where m.roleid = 'hq_hub'::regrole and m.member = (select oid from pg_catalog.pg_roles where rolname = current_user) and m.set_option) then
      raise;
    end if;
  end;
end $$;

-- ---------- how a person can be reached ----------
alter table customer_person
  add column email        text constraint customer_person_email check (email <> '' and char_length(email) <= 320 and email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \t\n\r\f\v]'),
  add column phone        text constraint customer_person_phone check (phone ~ '^\+?[0-9 ()-]{5,30}$'),
  add column reach_from   text constraint customer_person_reach_from check (reach_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),    -- "09:00", in the customer's time zone
  add column reach_until  text constraint customer_person_reach_until check (reach_until ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  add column prefers      text constraint customer_person_prefers check (prefers in ('email', 'phone', 'hub')),
  add column about        text constraint customer_person_about check (char_length(about) between 1 and 300),   -- what they answer for, one free line
  add constraint customer_person_reach check ((reach_from is null) = (reach_until is null) and (reach_until is null or reach_until > reach_from));
alter table customer_person drop constraint customer_person_erased;
alter table customer_person add constraint customer_person_erased check (
  (erased_at is null) = (name is not null)
  and (erased_at is null or num_nonnulls(address_as, job_title, email, phone, reach_from, reach_until, prefers, about) = 0));
grant update (email, phone, reach_from, reach_until, prefers, about) on customer_person to hq_app, hq_maint;

-- How one of us is shown to customers. Not a customer's row: one card for all of them.
create table our_card (
  person_id    uuid primary key references person (id),
  name         text not null constraint our_card_name check (char_length(name) between 1 and 200),
  title        text constraint our_card_title check (char_length(title) between 1 and 200),
  about        text constraint our_card_about check (char_length(about) between 1 and 300),
  email        text constraint our_card_email check (email <> '' and char_length(email) <= 320 and email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \t\n\r\f\v]'),
  phone        text constraint our_card_phone check (phone ~ '^\+?[0-9 ()-]{5,30}$'),
  reach_from   text constraint our_card_reach_from check (reach_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  reach_until  text constraint our_card_reach_until check (reach_until ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  prefers      text constraint our_card_prefers check (prefers in ('email', 'phone', 'hub')),
  who          text not null,                                   -- who wrote it last
  at           timestamptz not null,
  constraint our_card_reach check ((reach_from is null) = (reach_until is null) and (reach_until is null or reach_until > reach_from))
);
comment on table our_card is 'How one of us is shown to customers (0108). A customer sees the cards of people who hold or held a duty for it.';

-- ---------- the sign-in ----------
-- Which sign-in (person, role "customer") is which of the customer's people, and which sides it may open. This row is what
-- names the company. A change ends it and writes a new one.
create table customer_access (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references customer (id),
  person_id     uuid not null references person (id),
  their_person  uuid not null,
  hub           boolean not null,
  panel         boolean not null,
  since         timestamptz not null default now(),
  until         timestamptz constraint customer_access_until check (until >= since),
  who           text not null,
  at            timestamptz not null,
  constraint customer_access_opens check (hub or panel),
  unique (customer_id, id),
  constraint customer_access_person_same_customer foreign key (customer_id, their_person) references customer_person (customer_id, id)
);
create unique index customer_access_open on customer_access (person_id) where until is null;                 -- one company for each sign-in
create unique index customer_access_open_person on customer_access (customer_id, their_person) where until is null;

-- An invitation by e-mail to a customer's person, for a customer with or without a Brain. 0063's invitation is a Brain's.
create table hub_invitation (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references customer (id),
  their_person  uuid not null,
  email         text constraint hub_invitation_email check (email <> '' and email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \t\n\r\f\v]'),   -- empty after an erase
  hub           boolean not null,
  panel         boolean not null,
  token_sha256  text not null unique constraint hub_invitation_token check (token_sha256 ~ '^[0-9a-f]{64}$'),   -- the mail holds the token
  session_id    uuid not null references session (id),          -- the founder's sign-in it was sent from
  expires_at    timestamptz not null default now() + interval '7 days',
  used_at       timestamptz,
  access_id     uuid,                                           -- the sign-in it made
  revoked_at    timestamptz,
  who           text not null,
  at            timestamptz not null,
  constraint hub_invitation_opens check (hub or panel),
  constraint hub_invitation_days check (expires_at > at and expires_at <= at + interval '30 days'),
  constraint hub_invitation_used check ((used_at is null) = (access_id is null) and (used_at is null or revoked_at is null)),
  unique (customer_id, id),
  constraint hub_invitation_person_same_customer foreign key (customer_id, their_person) references customer_person (customer_id, id),
  constraint hub_invitation_access_same_customer foreign key (customer_id, access_id) references customer_access (customer_id, id)
);
create unique index hub_invitation_open on hub_invitation (customer_id, their_person) where used_at is null and revoked_at is null;

-- What we promise this customer, and how its hub looks.
create table hub_settings (
  customer_id        uuid primary key references customer (id),
  ask_minutes        int not null default 540 constraint hub_settings_ask_minutes check (ask_minutes between 1 and 10000),              -- to a first answer, in working minutes
  problem_minutes    int not null default 60 constraint hub_settings_problem_minutes check (problem_minutes between 1 and 10000),
  complaint_minutes  int not null default 270 constraint hub_settings_complaint_minutes check (complaint_minutes between 1 and 10000),
  day_from           text not null default '09:00' constraint hub_settings_day_from check (day_from ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  day_until          text not null default '18:00' constraint hub_settings_day_until check (day_until ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  mark               text constraint hub_settings_mark check (mark ~ '^[MmLlHhVvCcSsQqTtAaZz0-9 ,.+-]+$' and char_length(mark) <= 4000),                      -- the company's mark, one path in a box of 24 by 24
  opened_on          date,
  constraint hub_settings_day check (day_until > day_from)
);

-- The last number given out, for each kind of thing a customer sees. Only hub_number() writes here.
create table hub_count (
  customer_id  uuid not null references customer (id),
  kind         text not null constraint hub_count_kind check (kind ~ '^[a-z_]{1,40}$'),
  last         int not null constraint hub_count_last check (last > 0),
  primary key (customer_id, kind)
);

-- ---------- who is asking ----------
-- The named session's customer, its person there, and the sides it may open. No row for a session that ended, ran out or is
-- unknown, for a person switched off, erased or no longer active, and for a sign-in whose access ended.
create function customer_door() returns table (customer_id uuid, their_person uuid, hub boolean, panel boolean)
  language plpgsql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  return query select a.customer_id, a.their_person, a.hub, a.panel
    from public.customer_access a
    join public.customer_person p on p.customer_id = a.customer_id and p.id = a.their_person
   where a.person_id = public.member_person() and a.until is null
     and p.erased_at is null and p.active_from <= current_date and coalesce(p.active_until >= current_date, true);
  perform set_config('hq.all_brains', before, true);
end $$;
-- The two answers the row rules of hq_hub ask for. Nothing without the right to the hub.
create function hub_customer() returns uuid language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select d.customer_id from public.customer_door() d where d.hub
$$;
create function hub_person() returns uuid language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select d.their_person from public.customer_door() d where d.hub
$$;

-- ---------- the triggers every table of the hub shares ----------
-- Who and when are the database's. With a customer's session named it is that person, whatever the writer said.
create function hub_who() returns text language plpgsql stable
  set search_path = pg_catalog, public, pg_temp as $$
declare
  said text := nullif(current_setting('hq.customer_who', true), '');
begin
  if public.session_named() then
    said := 'theirs:' || public.hub_person()::text;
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
create function hub_stamp() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if not public.customer_read_back() then
    new.at := clock_timestamp();
    new.who := public.hub_who();
  end if;
  return new;
end $$;

-- The line of each row, as 0093's customer_log_line, for a role that has no right on the log. It runs as the owner, so it
-- asks nobody whether to write: the trigger's own condition leaves out a read back. TG_ARGV: the object's word.
-- "result" is the state a row came to. Empty for a change that is not one of state.
create function hub_log_line() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  r jsonb := to_jsonb(new);
  o jsonb := case tg_op when 'UPDATE' then to_jsonb(old) else '{}' end;
  said text := coalesce(current_setting('hq.customer_who', true), '');
  before text := coalesce(current_setting('hq.all_brains', true), '');
  word text;
begin
  word := case
    when tg_argv[0] = 'access' then case when r ->> 'until' is not null then 'ended'
      else concat_ws('_', case when (r ->> 'hub')::boolean then 'hub' end, case when (r ->> 'panel')::boolean then 'panel' end) end
    when tg_argv[0] = 'invitation' then case when r ->> 'used_at' is not null then 'used' when r ->> 'revoked_at' is not null then 'revoked' else 'open' end
    when tg_argv[0] = 'test_result' then case when (r ->> 'passed')::boolean then 'passed' else 'failed' end
    when tg_op = 'UPDATE' and r ->> 'removed_at' is not null and o ->> 'removed_at' is null then 'removed'
    when tg_op = 'UPDATE' and (r -> 'state', r -> 'answer') is not distinct from (o -> 'state', o -> 'answer') then null
    else coalesce(r ->> 'answer', r ->> 'state') end;
  perform set_config('hq.customer_who', public.hub_who(), true), set_config('hq.customer_read_back', '', true);
  perform set_config('hq.all_brains', 'on', true);
  insert into public.customer_log (customer_id, act, object, object_id, result)
    values ((r ->> 'customer_id')::uuid, case tg_op when 'INSERT' then 'added' else 'changed' end, tg_argv[0], (r ->> 'id')::uuid, word);
  perform set_config('hq.customer_who', said, true);
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;

-- Only the named columns of a row may change (TG_ARGV), for the owner too. The erase right gets past, as in 0093.
create function hub_keeps() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if current_user <> 'hq_maint' and to_jsonb(new) - tg_argv::text[] is distinct from to_jsonb(old) - tg_argv::text[] then
    raise exception 'a row of % keeps what it was written with', tg_table_name using errcode = '42501';
  end if;
  return new;
end $$;

-- The next number of a kind (TG_ARGV) inside the customer. The writer never chooses it.
create function hub_number() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  insert into public.hub_count as c (customer_id, kind, last) values (new.customer_id, tg_argv[0], 1)
    on conflict (customer_id, kind) do update set last = c.last + 1
    returning c.last into new.no;
  perform set_config('hq.all_brains', before, true);
  return new;
end $$;
-- Rows read back keep their numbers, and the count goes on after them.
create function hub_number_kept() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  insert into public.hub_count as c (customer_id, kind, last) values (new.customer_id, tg_argv[0], new.no)
    on conflict (customer_id, kind) do update set last = greatest(c.last, excluded.last);
  perform set_config('hq.all_brains', before, true);
  return new;
end $$;

-- What every table of the hub gets: the seal of 0093, the erase right, no delete, and a line in the log for each change.
-- word: the object's word in the log. keeps: the columns that may change, or null for a row that is written once.
create procedure hub_table(t text, word text, may_change text[]) language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  execute format('alter table %I enable row level security', t);
  execute format('alter table %I force row level security', t);
  execute format('create policy %I on %I for all to hq_app using (customer_id = (select public.current_customer())) with check (customer_id = (select public.current_customer()))', t || '_app', t);
  execute format('create policy %I on %I for all to hq_maint using (true) with check (true)', t || '_maint', t);
  execute format('create policy %I on %I for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', t || '_owner', t, current_user);
  execute format('revoke all on %I from public', t);
  execute format('grant select on %I to hq_app', t);
  execute format('grant select, delete on %I to hq_maint', t);
  execute format('create trigger c_never_emptied before truncate on %I for each statement execute function public.customer_written_once()', t);
  if may_change is null then
    execute format('create trigger b_once before update or delete on %I for each row execute function public.customer_written_once()', t);
  else
    execute format('create trigger b_once before delete on %I for each row execute function public.customer_written_once()', t);
    execute format('create trigger b_keeps before update on %I for each row execute function public.hub_keeps(%s)', t,
                   (select string_agg(quote_literal(c), ', ') from unnest(may_change) c));
    execute format('grant update (%s) on %I to hq_app', (select string_agg(quote_ident(c), ', ') from unnest(may_change) c), t);
  end if;
  if word is not null then
    execute format('grant insert on %I to hq_app', t);
    execute format('create trigger z_log after insert or update on %I for each row when (not public.customer_read_back()) execute function public.hub_log_line(%L)', t, word);
  end if;
end $$;
revoke execute on procedure hub_table(text, text, text[]) from public;

alter table customer_log drop constraint customer_log_object;
alter table customer_log add constraint customer_log_object check (object in
  ('customer', 'short_name', 'person', 'duty', 'product', 'version', 'case', 'state', 'claim', 'tie', 'check', 'score', 'work', 'answer', 'page', 'run',
   'access', 'invitation', 'settings'));

call hub_table('customer_access', 'access', array['until']);
call hub_table('hub_invitation', 'invitation', array['used_at', 'access_id', 'revoked_at']);
call hub_table('hub_settings', 'settings', array['ask_minutes', 'problem_minutes', 'complaint_minutes', 'day_from', 'day_until', 'mark', 'opened_on']);
call hub_table('hub_count', null, array['last']);
revoke update on hub_count from hq_app;                          -- hub_number() alone counts
grant update (email) on hub_invitation to hq_maint;
create trigger a_stamp before insert on customer_access for each row execute function hub_stamp();
create trigger a_stamp before insert on hub_invitation for each row execute function hub_stamp();
create trigger a_stamp before insert or update on our_card for each row execute function hub_stamp();

alter table our_card enable row level security;
alter table our_card force row level security;
create policy our_card_app on our_card for all to hq_app using (not (select public.session_named())) with check (not (select public.session_named()));
create policy our_card_maint on our_card for all to hq_maint using (true) with check (true);
do $$ begin execute format('create policy our_card_owner on our_card for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user); end $$;
revoke all on our_card from public;
grant select, insert, update (name, title, about, email, phone, reach_from, reach_until, prefers) on our_card to hq_app;
grant select, delete on our_card to hq_maint;

-- ---------- the rules of a sign-in ----------
create function customer_access_rules() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.until is null and not exists (select from public.person p where p.id = new.person_id and p.role = 'customer') then
      raise exception 'only a customer''s sign-in opens a customer''s side' using errcode = '23514', constraint = 'customer_access_customer';
    end if;
  elsif old.until is not null then
    raise exception 'an access that ended stays ended' using errcode = '23514';
  elsif new.until is not null then
    -- The end shuts every open session in the same statement. What was open under the old rights is not open under new ones.
    update public.session s set ended_at = clock_timestamp() where s.person_id = new.person_id and s.ended_at is null;
  end if;
  return new;
end $$;
create trigger c_rules before insert or update on customer_access for each row execute function customer_access_rules();

-- As its owner, so it judges the session, the person and the access as they are.
create function hub_invitation_rules() returns trigger language plpgsql security definer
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
                          and a.hub = new.hub and a.panel = new.panel and a.until is null and p.email = new.email)) then
      raise exception 'an invitation in time makes the access it names: its person, its sides, its address' using errcode = '23514';
    end if;
    perform set_config('hq.all_brains', before, true);
    return new;
  end if;
  if new.used_at is not null or new.revoked_at is not null then
    raise exception 'an invitation starts open' using errcode = '23514';
  end if;
  -- A founder's own press, in an open session of theirs. An agent or a key has none.
  if not exists (select from public.session s join public.person p on p.id = s.person_id
                  where s.id = new.session_id and s.ended_at is null and s.expires_at > clock_timestamp()
                    and p.role = 'founder' and p.disabled_at is null and new.who = 'ours:' || p.id::text) then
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
create trigger c_rules before insert or update of used_at, access_id, revoked_at on hub_invitation for each row
  when (not customer_read_back()) execute function hub_invitation_rules();

-- What stands behind an invitation's link, before anybody has signed in: enough to greet, and not the address.
create function hub_invitation_find(p_token_sha256 text)
  returns table (id uuid, customer_id uuid, customer text, their_person uuid, hub boolean, panel boolean, state text)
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
      case when i.used_at is not null then 'used' when i.revoked_at is not null or i.expires_at <= clock_timestamp() then 'closed' else 'open' end
    from public.hub_invitation i join public.customer c on c.id = i.customer_id where i.token_sha256 = p_token_sha256;
  perform set_config('hq.all_brains', before, true);
end $$;

-- ---------- a code for a sign-in without a Brain ----------
-- 0063's codes, for two more doors: an open access and an open hub invitation. A code still stands for exactly one door.
alter table sign_in_code
  add column hub_invitation_id  uuid constraint sign_in_code_hub_invitation references hub_invitation (id) on delete cascade,
  add column access_id          uuid constraint sign_in_code_access references customer_access (id) on delete cascade,
  drop constraint sign_in_code_for_one,
  add constraint sign_in_code_for_one check (num_nonnulls(invitation_id, member_id, hub_invitation_id, access_id) = 1);

create or replace function sign_in_code_once() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if to_jsonb(new) - array['used_at', 'tries'] is distinct from to_jsonb(old) - array['used_at', 'tries'] or new.tries < old.tries then
    raise exception 'a code keeps what it was made with, and its wrong tries only count up' using errcode = '23514';
  end if;
  if old.used_at is not null and new.used_at is distinct from old.used_at then
    raise exception 'a code works once' using errcode = '23514';
  end if;
  if old.used_at is null and new.used_at is not null and old.expires_at <= clock_timestamp() then
    raise exception 'a code that ran out is not used' using errcode = '23514';
  end if;
  return new;
end $$;

-- An access that can be used: open, its person not switched off, the customer's person still there.
create function customer_access_live(p_access uuid) returns boolean language plpgsql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  live boolean;
begin
  perform set_config('hq.all_brains', 'on', true);
  live := exists (select from public.customer_access a
                   join public.person s on s.id = a.person_id and s.role = 'customer' and s.disabled_at is null
                   join public.customer_person p on p.customer_id = a.customer_id and p.id = a.their_person
                  where a.id = p_access and a.until is null and p.erased_at is null
                    and p.active_from <= current_date and coalesce(p.active_until >= current_date, true));
  perform set_config('hq.all_brains', before, true);
  return live;
end $$;

-- 0066's, with the two new doors. The invitation to the hub that the person holds comes first: signing in uses it up. Then a
-- membership of a Brain, then an access, then an invitation to a Brain. For an address without any, the same silence.
create or replace function sign_in_code_new(p_email text, p_code_sha256 text, p_invitation_sha256 text) returns uuid
  language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  open_hub_invitation uuid;
  open_invitation uuid;
  open_member uuid;
  open_access uuid;
  made uuid;
  now_is timestamptz := clock_timestamp();
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  if public.session_named() then
    raise exception 'a customer''s session asks for no code' using errcode = '42501';
  end if;
  if coalesce(p_email, '') = '' or p_email ~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \t\n\r\f\v]' or coalesce(p_code_sha256, '') = '' then
    return null;
  end if;
  if exists (select from public.sign_in_lock l where l.email = p_email and l.locked_until > now_is) then
    return null;
  end if;
  if exists (select from public.sign_in_code c where c.email = p_email and c.created_at > now_is - interval '1 minute') then
    return null;
  end if;
  if exists (select from public.person p where p.email = p_email and (p.role <> 'customer' or p.disabled_at is not null)) then
    return null;
  end if;
  perform set_config('hq.all_brains', 'on', true);
  select i.id into open_hub_invitation from public.hub_invitation i
   where i.token_sha256 = p_invitation_sha256 and i.email = p_email and i.used_at is null and i.revoked_at is null and i.expires_at > now_is;
  if open_hub_invitation is null then
    select m.id into open_member from public.member m join public.person p on p.id = m.person_id
      join public.brain b on b.id = m.brain_id
     where p.email = p_email and m.removed_at is null and b.life in ('active', 'paused');
    if open_member is null then
      select a.id into open_access from public.customer_access a join public.person p on p.id = a.person_id
       where p.email = p_email and a.until is null and public.customer_access_live(a.id);
    end if;
    if open_member is null and open_access is null and p_invitation_sha256 is not null
       and not exists (select from public.member m join public.person p on p.id = m.person_id
                        where p.email = p_email and m.removed_at is null) then
      select i.id into open_invitation from public.invitation i join public.brain b on b.id = i.brain_id
       where i.token_sha256 = p_invitation_sha256 and i.email = p_email and not i.held and i.used_at is null and i.revoked_at is null
         and i.expires_at > now_is and b.kind = 'company' and b.life in ('active', 'paused');
    end if;
  end if;
  perform set_config('hq.all_brains', before, true);
  if num_nonnulls(open_hub_invitation, open_member, open_access, open_invitation) = 0 then
    return null;
  end if;
  insert into public.sign_in_code (email, code_sha256, invitation_id, member_id, hub_invitation_id, access_id, created_at, expires_at)
    values (p_email, p_code_sha256, open_invitation, open_member, open_hub_invitation, open_access, now_is, now_is + interval '10 minutes')
    returning id into made;
  return made;
end $$;

-- 0063's, which now also says when the door is an access or an invitation to the hub. The columns it had keep their names.
drop function sign_in_code_try(text, text);
create function sign_in_code_try(p_email text, p_code_sha256 text)
  returns table (answer text, invitation_id uuid, member_id uuid, locked_until timestamptz, hub_invitation_id uuid, access_id uuid)
  language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  held public.sign_in_lock%rowtype;
  code public.sign_in_code%rowtype;
  now_is timestamptz := clock_timestamp();
  open boolean;
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  if public.session_named() then
    raise exception 'a customer''s session tries no code' using errcode = '42501';
  end if;
  insert into public.sign_in_lock as l (email) values (p_email) on conflict (email) do nothing;
  select l.* into held from public.sign_in_lock l where l.email = p_email for update;
  if held.locked_until > now_is then
    return query select 'locked'::text, null::uuid, null::uuid, held.locked_until, null::uuid, null::uuid;
    return;
  end if;
  select c.* into code from public.sign_in_code c
   where c.email = p_email and c.used_at is null and c.expires_at > now_is
   order by c.created_at desc limit 1 for update;
  if found and code.code_sha256 = p_code_sha256 then
    -- The right code ends every open code of the address, not only this one: an older code never works again once a
    -- newer one was used.
    update public.sign_in_code c set used_at = now_is
     where c.email = p_email and c.used_at is null and c.expires_at > now_is;
    update public.sign_in_lock l set wrong = 0, locked_until = null, changed_at = now_is where l.email = p_email;
    -- The right code, for a door that closed since it was sent: an invitation that ran out or was revoked, a person
    -- removed or switched off, a Brain no longer open, an access that ended. Only the holder of the code learns it.
    perform set_config('hq.all_brains', 'on', true);
    open := case
      when code.invitation_id is not null then exists (
          select from public.invitation i join public.brain b on b.id = i.brain_id
           where i.id = code.invitation_id and i.used_at is null and i.revoked_at is null and i.expires_at > now_is
             and b.life in ('active', 'paused'))
      when code.member_id is not null then exists (
          select from public.member m join public.person p on p.id = m.person_id join public.brain b on b.id = m.brain_id
           where m.id = code.member_id and m.removed_at is null and p.role = 'customer' and p.disabled_at is null
             and b.life in ('active', 'paused'))
      when code.hub_invitation_id is not null then exists (
          select from public.hub_invitation i
           where i.id = code.hub_invitation_id and i.used_at is null and i.revoked_at is null and i.expires_at > now_is)
      else public.customer_access_live(code.access_id) end;
    perform set_config('hq.all_brains', before, true);
    return query select case when open then 'ok' else 'closed' end, code.invitation_id, code.member_id, null::timestamptz,
      code.hub_invitation_id, code.access_id;
    return;
  end if;
  if code.id is not null then
    update public.sign_in_code c set tries = least(c.tries + 1, 5) where c.id = code.id;
  end if;
  update public.sign_in_lock l
     set wrong = case when l.wrong + 1 >= 5 then 0 else l.wrong + 1 end,
         locked_until = case when l.wrong + 1 >= 5 then now_is + interval '15 minutes' else l.locked_until end,
         changed_at = now_is
   where l.email = p_email
   returning l.* into held;
  return query select (case when held.locked_until > now_is then 'locked' else 'wrong' end)::text, null::uuid, null::uuid,
    (case when held.locked_until > now_is then held.locked_until end), null::uuid, null::uuid;
end $$;

-- ---------- what a customer's request may read ----------
create policy customer_hub on customer for select to hq_hub using (id = (select public.hub_customer()));
create policy customer_person_hub on customer_person for select to hq_hub using (customer_id = (select public.hub_customer()));
create policy customer_duty_hub on customer_duty for select to hq_hub using (customer_id = (select public.hub_customer()));
create policy customer_product_hub on customer_product for select to hq_hub using (customer_id = (select public.hub_customer()));
create policy hub_settings_hub on hub_settings for select to hq_hub using (customer_id = (select public.hub_customer()));
-- customer_duty answers under its own rule, so the duty is one for this customer. Past ones too: their names stand in what was done.
create policy our_card_hub on our_card for select to hq_hub using (exists (
  select from public.customer_duty d where d.side = 'ours' and our_card.person_id in (d.our_person, d.our_deputy)));
grant select on customer_duty, hub_settings to hq_hub;
grant select (id, name, state, language, time_zone, first_day) on customer to hq_hub;
grant select (id, customer_id, name, address_as, job_title, active_from, active_until, email, phone, reach_from, reach_until, prefers, about) on customer_person to hq_hub;
grant select (id, customer_id, product, line, state, since, until) on customer_product to hq_hub;    -- not month_usd
grant select (person_id, name, title, about, email, phone, reach_from, reach_until, prefers) on our_card to hq_hub;

revoke execute on function customer_door(), hub_customer(), hub_person(), hub_who(), hub_stamp(), hub_log_line(), hub_keeps(), hub_number(), hub_number_kept(),
  customer_access_rules(), hub_invitation_rules(), hub_invitation_find(text), customer_access_live(uuid), sign_in_code_once(),
  sign_in_code_new(text, text, text), sign_in_code_try(text, text) from public;
grant execute on function customer_door() to hq_app, hq_hub;
grant execute on function session_named(), hub_customer(), hub_person(), hub_who(), customer_read_back() to hq_hub;
grant execute on function hub_who(), hub_invitation_find(text), sign_in_code_try(text, text) to hq_app;
