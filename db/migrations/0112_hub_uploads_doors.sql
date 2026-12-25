set local hq.all_brains = 'on';

-- Two things the hub's server needs: a customer's file in two calls, and an access that ends and never opens anything.

-- ---------- a file in two calls ----------
-- A customer's file comes in two calls. The first says what is coming and gets its id. The bytes follow, and when they are
-- stored whole the server calls hub_upload_done(), which makes the row in hub_file with the same id. Until then nobody sees
-- a file, so none is ever shown that never arrived.
-- An announcement counts once, for the sign-in that made it, for an hour. It is no record: it is deleted when it is used,
-- when its session ends, and at the latest by the next announcement after a day.

create table hub_upload (
  id           uuid primary key default gen_random_uuid(),       -- the file's id later
  customer_id  uuid not null references customer (id),
  session_id   uuid not null references session (id),            -- the database writes it, and the time
  name         text not null constraint hub_upload_name check (char_length(name) between 1 and 300),
  type         text not null constraint hub_upload_type check (type ~ '^[a-z0-9.+-]+/[a-z0-9.+-]+$' and char_length(type) <= 100),
  bytes        int not null constraint hub_upload_bytes check (bytes between 1 and 104857600),
  sha256       text not null constraint hub_upload_sha256 check (sha256 ~ '^[0-9a-f]{64}$'),
  stage_id     uuid,
  meeting_id   uuid,
  request_id   uuid,
  at           timestamptz not null default clock_timestamp(),
  constraint hub_upload_one_place check (num_nonnulls(stage_id, meeting_id, request_id) <= 1),
  constraint hub_upload_stage_same_customer foreign key (customer_id, stage_id) references hub_stage (customer_id, id),
  constraint hub_upload_meeting_same_customer foreign key (customer_id, meeting_id) references hub_meeting (customer_id, id),
  constraint hub_upload_request_same_customer foreign key (customer_id, request_id) references hub_request (customer_id, id)
);
create index hub_upload_session on hub_upload (session_id);
create index hub_upload_at on hub_upload (at);

-- The seal of every table of the hub (0108). No line in the log: the file writes one when it is there. A row never changes,
-- but unlike a record it may go: only the owner's functions below and the erase right can delete one.
call hub_table('hub_upload', null, null);
drop trigger b_once on hub_upload;
create trigger b_once before update on hub_upload for each row execute function customer_written_once();

create policy hub_upload_hub on hub_upload for select to hq_hub using (customer_id = (select hub_customer()) and session_id = (select named_session()));
create policy hub_upload_hub_add on hub_upload for insert to hq_hub with check (customer_id = (select hub_customer()) and session_id = (select named_session()));
grant select, insert (customer_id, name, type, bytes, sha256, stage_id, meeting_id, request_id) on hub_upload to hq_hub;
grant execute on function named_session() to hq_hub;

-- The one way for a customer's file now.
drop policy hub_file_hub_send on hub_file;
revoke insert on hub_file from hq_hub;

create function hub_upload_rules() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  -- What another transaction is using or deleting right now is left to it.
  delete from public.hub_upload where id in
    (select u.id from public.hub_upload u where u.at < clock_timestamp() - interval '1 day' for update skip locked);
  if public.session_named() then
    new.session_id := public.named_session();
    new.at := clock_timestamp();
  end if;
  if new.meeting_id is not null
     and (select m.state from public.hub_meeting m where m.customer_id = new.customer_id and m.id = new.meeting_id) is distinct from 'planned' then
    raise exception 'the meeting is over' using errcode = '23514', constraint = 'hub_meeting_over';
  end if;
  perform set_config('hq.all_brains', before, true);
  return new;
end $$;
create trigger c_rules before insert on hub_upload for each row execute function hub_upload_rules();

-- The bytes are stored whole under this key: the file is there from now on. It answers the file's number. Empty for an
-- announcement that is unknown, used, older than an hour or another sign-in's, and for one to a meeting that is over by
-- now: then nothing is written, and nobody learns which it was. Of two calls at once the second waits and finds it used.
create function hub_upload_done(p_upload uuid, p_storage_key text) returns int language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  c uuid := public.hub_customer();
  u public.hub_upload;
  n int;
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  if c is null then
    raise exception 'this sign-in has no hub' using errcode = '42501';
  end if;
  perform set_config('hq.all_brains', 'on', true), set_config('hq.customer_read_back', '', true);
  delete from public.hub_upload x
   where x.id = p_upload and x.customer_id = c and x.session_id = public.named_session() and x.at > clock_timestamp() - interval '1 hour'
     and (x.meeting_id is null or exists (select from public.hub_meeting m where m.customer_id = c and m.id = x.meeting_id and m.state = 'planned'))
  returning * into u;
  if found then
    insert into public.hub_file (id, customer_id, name, type, bytes, sha256, storage_key, stage_id, meeting_id, request_id)
      values (u.id, c, u.name, u.type, u.bytes, u.sha256, p_storage_key, u.stage_id, u.meeting_id, u.request_id)
      returning no into n;
  end if;
  perform set_config('hq.all_brains', before, true);
  return n;
end $$;

-- A sign-in that ends takes what it announced along.
create function hub_upload_ends() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  delete from public.hub_upload where session_id = new.id;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger d_uploads after update of ended_at on session for each row
  when (old.ended_at is null and new.ended_at is not null) execute function hub_upload_ends();

revoke execute on function hub_upload_rules(), hub_upload_done(uuid, text), hub_upload_ends() from public;
grant execute on function hub_upload_done(uuid, text) to hq_hub;

-- ---------- an end never opens anything ----------
-- A customer of before the hub has a membership of a Brain and no row in customer_access: its panel is open as it was. From
-- the first row on, the access alone says so. Before this, a sign-in whose access ended looked like one that never had any.

-- This person had an access, and none that can be used now: it ended, or the person left, is not there yet or was erased.
create function customer_access_shut(p_person uuid) returns boolean language plpgsql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  shut boolean;
begin
  perform set_config('hq.all_brains', 'on', true);
  shut := exists (select from public.customer_access a where a.person_id = p_person)
    and not exists (select from public.customer_access a where a.person_id = p_person and a.until is null and public.customer_access_live(a.id));
  perform set_config('hq.all_brains', before, true);
  return shut;
end $$;

-- Whether the named session may open the panel. False for a session that is not open itself.
create function customer_panel_open() returns boolean language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select coalesce((select d.panel from public.customer_door() d),
                  public.member_person() is not null and not public.customer_access_shut(public.member_person()))
$$;

-- The erase of a customer deletes the rows that say an access ended, so it switches their sign-ins off. A founder who adds
-- the person again switches it on. A sign-in that is open at another customer stays.
create function customer_access_erased() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  update public.person p set disabled_at = clock_timestamp() where p.id = old.person_id and p.disabled_at is null
    and not exists (select from public.customer_access a where a.person_id = p.id and a.until is null);
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger d_erased after delete on customer_access for each row execute function customer_access_erased();

-- 0108's, word for word but for one condition: no code through the membership for somebody whose access is shut.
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
     where p.email = p_email and m.removed_at is null and b.life in ('active', 'paused') and not public.customer_access_shut(p.id);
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

-- 0108's, with the same condition: the access may end between the code and its use.
create or replace function sign_in_code_try(p_email text, p_code_sha256 text)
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
             and b.life in ('active', 'paused') and not public.customer_access_shut(p.id))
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

revoke execute on function customer_access_shut(uuid), customer_panel_open(), customer_access_erased() from public;
grant execute on function customer_panel_open() to hq_app;
