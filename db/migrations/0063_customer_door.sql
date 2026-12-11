-- 0063: the customer's door: an invitation, a sign-in code, a lock per address (contract list 1, line 31; plan 5,
-- task C2.2; design page 5, section 6).
--
--   invitation     one invitation by e-mail to one company Brain, as Sahip (owner) or Üye (member). The mail holds a
--                  link with a random token; the table keeps only its SHA-256. It lives 7 days (at most 30: the days are
--                  a founder's setting), works once (used_at, and the member it made), and may be revoked.
--                  Who invites: a person's own press in an open session (session_id), as 0047 asks of a confirm. The
--                  person is a founder, or the Brain's Sahip inviting an Üye from their own customer session. No agent
--                  and no key: neither has a session row. One of us or a guest is never invited as a customer.
--   sign_in_code   a six-digit code sent to an address: only its SHA-256, the address, the open invitation or the open
--                  membership it signs in to, 10 minutes, used once, a count of wrong tries.
--   member.role    a role changes only by a founder's own press in an open session (hq.role_by_session): no agent, no
--                  key, no customer.
--   sign_in_lock   per address: five wrong codes in a row lock the address for 15 minutes. A wrong code counts for any
--                  address, known or not, so a lock says nothing about whether the address is ours.
--
-- The two code tables are reached only through two functions that run as their owner (sign_in_code_new,
-- sign_in_code_try), and never in a transaction that names a customer's session (0052): no role reads a code's hash or
-- a lock, or writes one, by itself.
--
-- The wall of 0052, for a customer's session: invitations of its own Brain only, read only by its Sahip, added only by
-- its Sahip (as Üye, in their own name and session), changed never. Codes and locks: nothing.
--
-- Geçmiş (0057) gains the kind 'access' (an invitation sent, an invitation taken, a sign-in) and the sources
-- 'invitation' and 'session'. The access service writes those lines (data/history.ts).
--
-- The file names a sealed table (history_line: its checks change), so it says so first. No row of a sealed table
-- changes.
set local hq.all_brains = 'on';

-- ---------- 1. invitations ----------
create table invitation (
  id            uuid primary key default gen_random_uuid(),
  brain_id      uuid not null references brain (id) on delete cascade,   -- the erase of a Brain takes its invitations
  email         text not null constraint invitation_email_normal
                  check (email <> '' and email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \t\n\r\f\v]'),
  role          text not null check (role in ('owner', 'member')),
  token_sha256  text not null unique constraint invitation_token_hex     -- the mail holds the token, the table its hash
                  check (token_sha256 ~ '^[0-9a-f]{64}$'),
  invited_by    uuid not null references person (id),
  session_id    uuid not null references session (id),                   -- the press came through this sign-in
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  used_at       timestamptz,
  member_id     uuid references member (id),                             -- the membership it made
  revoked_at    timestamptz,
  revoked_by    uuid references person (id),
  constraint invitation_days check (expires_at > created_at and expires_at <= created_at + interval '30 days'),
  constraint invitation_used_whole check ((used_at is null) = (member_id is null)),
  constraint invitation_revoked_whole check ((revoked_at is null) = (revoked_by is null))
);
create index invitation_brain on invitation (brain_id, created_at desc);
create index invitation_email on invitation (email) where used_at is null and revoked_at is null;
comment on table invitation is
  'An invitation by e-mail to one customer Brain (0063): 7 days, once, only the token''s hash. A person''s own press.';

-- Who may invite, and what an invitation may become. Runs as its owner, so it judges the session, the person, the
-- membership and the Brain as they are, not as a customer's session may see them.
create function invitation_shape() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  inviter text;
begin
  if tg_op = 'UPDATE' then
    if new.id <> old.id or new.brain_id <> old.brain_id or new.email <> old.email or new.role <> old.role
       or new.token_sha256 <> old.token_sha256 or new.invited_by <> old.invited_by or new.session_id <> old.session_id
       or new.created_at <> old.created_at or new.expires_at <> old.expires_at then
      raise exception 'an invitation keeps what it was sent with' using errcode = '23514';
    end if;
    if old.used_at is not null and (new.used_at is distinct from old.used_at or new.member_id is distinct from old.member_id) then
      raise exception 'an invitation works once' using errcode = '23514';
    end if;
    if old.revoked_at is not null and (new.revoked_at is distinct from old.revoked_at or new.revoked_by is distinct from old.revoked_by) then
      raise exception 'a revoked invitation stays revoked' using errcode = '23514';
    end if;
    if old.used_at is null and new.used_at is not null then
      if old.revoked_at is not null or old.expires_at <= clock_timestamp() then
        raise exception 'an invitation that ran out or was revoked is not used' using errcode = '23514';
      end if;
      if not exists (select from public.member m join public.person p on p.id = m.person_id
                      where m.id = new.member_id and m.brain_id = new.brain_id and m.role = new.role
                        and p.email = new.email and m.removed_at is null) then
        raise exception 'an invitation makes the membership it names: its Brain, its role, its address' using errcode = '23514';
      end if;
    end if;
    return new;
  end if;

  if new.used_at is not null or new.member_id is not null or new.revoked_at is not null then
    raise exception 'an invitation starts open' using errcode = '23514';
  end if;
  if not exists (select from public.brain b where b.id = new.brain_id and b.kind = 'company' and b.life in ('active', 'paused')) then
    raise exception 'an invitation is to an open company Brain' using errcode = '23514';
  end if;
  -- The two refusals that depend on who the address belongs to carry a name of their own, so that a customer's door
  -- can answer them exactly as a success (the Sahip must not learn whose the address is).
  if exists (select from public.person p where p.email = new.email and p.role <> 'customer') then
    raise exception 'one of us or a guest is never invited as a customer'
      using errcode = '23514', constraint = 'invitation_not_customer';
  end if;
  if exists (select from public.member m join public.person p on p.id = m.person_id
              where p.email = new.email and m.removed_at is null) then
    raise exception 'one e-mail, one Brain: the address already belongs to a Brain'
      using errcode = '23514', constraint = 'invitation_one_brain';
  end if;
  -- A person's own press, through an open sign-in session of theirs. An agent or a key has no session row.
  select p.role into inviter from public.session s join public.person p on p.id = s.person_id
   where s.id = new.session_id and s.person_id = new.invited_by and s.ended_at is null
     and s.expires_at > clock_timestamp() and p.disabled_at is null;
  if not found then
    raise exception 'an invitation is a person''s own press, in an open session of theirs' using errcode = '42501';
  end if;
  if inviter = 'founder' then
    return new;
  end if;
  if inviter = 'customer' and new.role = 'member' and public.named_session() = new.session_id
     and exists (select from public.member m where m.person_id = new.invited_by and m.brain_id = new.brain_id
                   and m.role = 'owner' and m.removed_at is null) then
    return new;
  end if;
  raise exception 'only a founder, or the Brain''s Sahip inviting an Üye, invites' using errcode = '42501';
end $$;
revoke all on function invitation_shape() from public;
create trigger invitation_shape before insert or update on invitation for each row execute function invitation_shape();

-- Row rules: hq_app as before (the grant is the right), upkeep reads and deletes (the erase), and the wall of 0052.
alter table invitation enable row level security;
create policy invitation_app on invitation for all to hq_app using (true) with check (true);
create policy invitation_maint on invitation for select to hq_maint using (true);
create policy invitation_maint_erase on invitation for delete to hq_maint using (true);
create policy invitation_member_wall on invitation as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()))
  with check (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()));
-- Only the Brain's Sahip reads its invitations, and adds an Üye's in their own name and session; nobody changes one.
create policy invitation_member_read on invitation as restrictive for select to hq_app
  using (coalesce(current_setting('hq.session', true), '') = ''
         or exists (select from public.member m where m.person_id = (select public.member_person())
                      and m.brain_id = invitation.brain_id and m.role = 'owner' and m.removed_at is null));
create policy invitation_member_add on invitation as restrictive for insert to hq_app
  with check (coalesce(current_setting('hq.session', true), '') = ''
              or (role = 'member' and invited_by = (select public.member_person())
                  and session_id = (select public.named_session())
                  and exists (select from public.member m where m.person_id = (select public.member_person())
                                and m.brain_id = invitation.brain_id and m.role = 'owner' and m.removed_at is null)));
create policy invitation_member_change on invitation as restrictive for update to hq_app
  using ((coalesce(current_setting('hq.session', true), '') = ''));
-- A key of one column to a table with a Brain (0052, p637): with a session named it points only at its own Brain.
create policy invitation_member_id_member_ref on invitation as restrictive for all to hq_app using (true)
  with check (coalesce(current_setting('hq.session', true), '') = '' or member_id is null
              or public.member_owns('member', member_id));

revoke all on invitation from public;
grant select, insert on invitation to hq_app;
grant update (used_at, member_id, revoked_at, revoked_by) on invitation to hq_app;
grant select, delete on invitation to hq_maint;

-- ---------- 2. sign-in codes and the lock per address ----------
create table sign_in_code (
  id             uuid primary key default gen_random_uuid(),
  email          text not null constraint sign_in_code_email_normal
                   check (email <> '' and email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \t\n\r\f\v]'),
  code_sha256    text not null constraint sign_in_code_hex check (code_sha256 ~ '^[0-9a-f]{64}$'),
  invitation_id  uuid references invitation (id) on delete cascade,
  member_id      uuid references member (id) on delete cascade,
  created_at     timestamptz not null default now(),
  expires_at     timestamptz not null,
  used_at        timestamptz,
  tries          integer not null default 0 check (tries between 0 and 5),
  constraint sign_in_code_for_one check (num_nonnulls(invitation_id, member_id) = 1),
  constraint sign_in_code_ten_minutes check (expires_at = created_at + interval '10 minutes'),
  constraint sign_in_code_used_in_time check (used_at is null or used_at < expires_at)
);
create index sign_in_code_newest on sign_in_code (email, created_at desc);
comment on table sign_in_code is
  'A six-digit sign-in code (0063): only its hash, 10 minutes, once. Reached only through sign_in_code_new and _try.';

create table sign_in_lock (
  email         text primary key constraint sign_in_lock_email_normal
                  check (email <> '' and email !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \t\n\r\f\v]'),
  wrong         integer not null default 0 check (wrong between 0 and 4),
  locked_until  timestamptz,
  changed_at    timestamptz not null default now()
);
comment on table sign_in_lock is
  'Wrong codes per address (0063): the fifth in a row locks the address for 15 minutes. Known or not, the same.';

-- A code once used stays used, and only its use and its wrong tries change.
create function sign_in_code_once() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.id <> old.id or new.email <> old.email or new.code_sha256 <> old.code_sha256
     or new.invitation_id is distinct from old.invitation_id or new.member_id is distinct from old.member_id
     or new.created_at <> old.created_at or new.expires_at <> old.expires_at or new.tries < old.tries then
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
revoke all on function sign_in_code_once() from public;
create trigger sign_in_code_once before update on sign_in_code for each row execute function sign_in_code_once();

-- No role but the owner reaches these two tables. Row rules on, none open; the names of 0052's key rule are kept so
-- that the rule of p637 holds here too.
alter table sign_in_code enable row level security;
alter table sign_in_lock enable row level security;
create policy sign_in_code_invitation_id_member_ref on sign_in_code as restrictive for all to hq_app using (true)
  with check (coalesce(current_setting('hq.session', true), '') = '' or invitation_id is null
              or public.member_owns('invitation', invitation_id));
create policy sign_in_code_member_id_member_ref on sign_in_code as restrictive for all to hq_app using (true)
  with check (coalesce(current_setting('hq.session', true), '') = '' or member_id is null
              or public.member_owns('member', member_id));
revoke all on sign_in_code, sign_in_lock from public;

-- A code for an address, or none. The same call for every address, known or not; the caller answers the same either
-- way. None when: the address is locked; a code went to it in the last minute; it is one of us, a guest or a
-- switched-off person; it has neither an open invitation (with this token) nor an open membership of an open Brain.
-- An invitation's address must be the address typed. A person who is a member already signs in to their membership.
create function sign_in_code_new(p_email text, p_code_sha256 text, p_invitation_sha256 text) returns uuid
  language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  open_invitation uuid;
  open_member uuid;
  made uuid;
  at timestamptz := clock_timestamp();
begin
  if public.session_named() then
    raise exception 'a customer''s session asks for no code' using errcode = '42501';
  end if;
  if coalesce(p_email, '') = '' or p_email ~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \t\n\r\f\v]' or coalesce(p_code_sha256, '') = '' then
    return null;
  end if;
  if exists (select from public.sign_in_lock l where l.email = p_email and l.locked_until > at) then
    return null;
  end if;
  if exists (select from public.sign_in_code c where c.email = p_email and c.created_at > at - interval '1 minute') then
    return null;
  end if;
  if exists (select from public.person p where p.email = p_email and (p.role <> 'customer' or p.disabled_at is not null)) then
    return null;
  end if;
  select m.id into open_member from public.member m join public.person p on p.id = m.person_id
    join public.brain b on b.id = m.brain_id
   where p.email = p_email and m.removed_at is null and b.life in ('active', 'paused');
  if open_member is null and p_invitation_sha256 is not null
     and not exists (select from public.member m join public.person p on p.id = m.person_id
                      where p.email = p_email and m.removed_at is null) then
    select i.id into open_invitation from public.invitation i join public.brain b on b.id = i.brain_id
     where i.token_sha256 = p_invitation_sha256 and i.email = p_email and i.used_at is null and i.revoked_at is null
       and i.expires_at > at and b.kind = 'company' and b.life in ('active', 'paused');
  end if;
  if open_member is null and open_invitation is null then
    return null;
  end if;
  insert into public.sign_in_code (email, code_sha256, invitation_id, member_id, created_at, expires_at)
    values (p_email, p_code_sha256, open_invitation, open_member, at, at + interval '10 minutes')
    returning id into made;
  return made;
end $$;

-- One try of a code for an address: 'ok' (the newest open code matches: it is used now and the address's count goes
-- back to 0), 'closed' (it matches, but what it signs in to closed since), 'wrong' (counted), or 'locked' (the fifth wrong code in a row locks the address for 15 minutes; while
-- locked even the right code is refused and nothing is counted). With 'ok' it names what the code signs in to.
create function sign_in_code_try(p_email text, p_code_sha256 text)
  returns table (answer text, invitation_id uuid, member_id uuid, locked_until timestamptz)
  language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  held public.sign_in_lock%rowtype;
  code public.sign_in_code%rowtype;
  at timestamptz := clock_timestamp();
begin
  if public.session_named() then
    raise exception 'a customer''s session tries no code' using errcode = '42501';
  end if;
  insert into public.sign_in_lock as l (email) values (p_email) on conflict (email) do nothing;
  select l.* into held from public.sign_in_lock l where l.email = p_email for update;
  if held.locked_until > at then
    return query select 'locked'::text, null::uuid, null::uuid, held.locked_until;
    return;
  end if;
  select c.* into code from public.sign_in_code c
   where c.email = p_email and c.used_at is null and c.expires_at > at
   order by c.created_at desc limit 1 for update;
  if found and code.code_sha256 = p_code_sha256 then
    -- The right code ends every open code of the address, not only this one: an older code never works again once a
    -- newer one was used.
    update public.sign_in_code c set used_at = at
     where c.email = p_email and c.used_at is null and c.expires_at > at;
    update public.sign_in_lock l set wrong = 0, locked_until = null, changed_at = at where l.email = p_email;
    -- The right code, for a door that closed since it was sent: an invitation that ran out or was revoked, a person
    -- removed or switched off, a Brain no longer open. Only the holder of the code learns it.
    if (code.invitation_id is not null and not exists (
          select from public.invitation i join public.brain b on b.id = i.brain_id
           where i.id = code.invitation_id and i.used_at is null and i.revoked_at is null and i.expires_at > at
             and b.life in ('active', 'paused')))
       or (code.member_id is not null and not exists (
          select from public.member m join public.person p on p.id = m.person_id join public.brain b on b.id = m.brain_id
           where m.id = code.member_id and m.removed_at is null and p.role = 'customer' and p.disabled_at is null
             and b.life in ('active', 'paused'))) then
      return query select 'closed'::text, code.invitation_id, code.member_id, null::timestamptz;
      return;
    end if;
    return query select 'ok'::text, code.invitation_id, code.member_id, null::timestamptz;
    return;
  end if;
  if code.id is not null then
    update public.sign_in_code c set tries = least(c.tries + 1, 5) where c.id = code.id;
  end if;
  update public.sign_in_lock l
     set wrong = case when l.wrong + 1 >= 5 then 0 else l.wrong + 1 end,
         locked_until = case when l.wrong + 1 >= 5 then at + interval '15 minutes' else l.locked_until end,
         changed_at = at
   where l.email = p_email
   returning l.* into held;
  return query select (case when held.locked_until > at then 'locked' else 'wrong' end)::text, null::uuid, null::uuid,
    (case when held.locked_until > at then held.locked_until end);
end $$;
revoke all on function sign_in_code_new(text, text, text), sign_in_code_try(text, text) from public;
grant execute on function sign_in_code_new(text, text, text), sign_in_code_try(text, text) to hq_app;

-- ---------- 3. a role changes only by a founder's own press ----------
-- No agent and no key changes a role: the change names an open sign-in session of a founder in hq.role_by_session
-- (set_config(..., true), for that transaction only), as an invitation names its session. A customer's session
-- changes no member at all (0052). There is no route for it yet; this holds the day one is built.
create function member_role_by_press() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  by_session text := coalesce(current_setting('hq.role_by_session', true), '');
begin
  if new.role is not distinct from old.role then
    return new;
  end if;
  if by_session !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or not exists (select from public.session s join public.person p on p.id = s.person_id
                     where s.id = by_session::uuid and s.ended_at is null and s.expires_at > clock_timestamp()
                       and p.role = 'founder' and p.disabled_at is null) then
    raise exception 'a role changes only by a founder''s own press, in an open session' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function member_role_by_press() from public;
create trigger member_role_by_press before update of role on member for each row execute function member_role_by_press();

-- ---------- 4. Geçmiş: the access lines ----------
alter table history_line drop constraint history_line_kind;
alter table history_line add constraint history_line_kind check (kind in (
  'step', 'decision', 'fact', 'change', 'undo', 'setting', 'switch', 'danger', 'lift', 'night', 'access'));
alter table history_line drop constraint history_line_source;
alter table history_line add constraint history_line_source check (source in (
  'run_step', 'queue_item', 'change_set', 'claim_act', 'claim_act_undo', 'danger_act', 'package_lift',
  'brain', 'brain_section', 'brain_rule', 'invitation', 'session'));
