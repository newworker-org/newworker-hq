-- 0066: a held invitation, and one open invitation per address in a Brain (plan 5, task C2.3, review round 1; the
-- lead's ruling A and B).
--
-- The seats of a package (0038) count a Brain's people: its open members and its open invitations. Before this file a
-- Sahip's invitation of one of us, a guest, or a member of another Brain made no row (0063 refused it, and the door
-- answered as a success), so it took no seat, and the count told the Sahip whose the address was. Now such an
-- invitation is made, held:
--
--   held     set by the database, never by the writer: true when the Sahip (from their own session) invites an address
--            that is one of us, a guest, or a member of another Brain. A held invitation looks like any other to the
--            Sahip and takes a seat for its days, but no mail goes, no code is ever made for it, and it is never used
--            (no sign-in, no membership). A founder is still told the refusal (invitation_not_customer,
--            invitation_one_brain); an address that is already in the same Brain is refused as before (the Sahip sees
--            that Brain's people anyway).
--
-- One open invitation per address in a Brain (invitation_one_open): a second one, real or held, fails with 23505. An
-- open one that ran out is closed by the next invitation of its address (revoked in the name of the one who invites
-- again), so the index never blocks an address whose invitation only ran out.
--
-- No row of a sealed table changes (the new column takes its default).

alter table invitation add column held boolean not null default false;
comment on column invitation.held is
  'C2.3 (0066): the Sahip invited one of us, a guest or another Brain''s member. Takes a seat; no mail, no code, no use.';

create or replace function invitation_shape() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  inviter text;
  ours boolean;
  elsewhere boolean;
begin
  if tg_op = 'UPDATE' then
    if new.id <> old.id or new.brain_id <> old.brain_id or new.email <> old.email or new.role <> old.role
       or new.token_sha256 <> old.token_sha256 or new.invited_by <> old.invited_by or new.session_id <> old.session_id
       or new.created_at <> old.created_at or new.expires_at <> old.expires_at or new.held <> old.held then
      raise exception 'an invitation keeps what it was sent with' using errcode = '23514';
    end if;
    if old.used_at is not null and (new.used_at is distinct from old.used_at or new.member_id is distinct from old.member_id) then
      raise exception 'an invitation works once' using errcode = '23514';
    end if;
    if old.revoked_at is not null and (new.revoked_at is distinct from old.revoked_at or new.revoked_by is distinct from old.revoked_by) then
      raise exception 'a revoked invitation stays revoked' using errcode = '23514';
    end if;
    if old.used_at is null and new.used_at is not null then
      if old.held then
        raise exception 'a held invitation is never used' using errcode = '23514';
      end if;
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
  if new.held then
    raise exception 'only the database holds an invitation' using errcode = '23514';
  end if;
  if not exists (select from public.brain b where b.id = new.brain_id and b.kind = 'company' and b.life in ('active', 'paused')) then
    raise exception 'an invitation is to an open company Brain' using errcode = '23514';
  end if;
  -- A person's own press, through an open sign-in session of theirs. An agent or a key has no session row.
  select p.role into inviter from public.session s join public.person p on p.id = s.person_id
   where s.id = new.session_id and s.person_id = new.invited_by and s.ended_at is null
     and s.expires_at > clock_timestamp() and p.disabled_at is null;
  if not found then
    raise exception 'an invitation is a person''s own press, in an open session of theirs' using errcode = '42501';
  end if;
  -- coalesce: with no session named, named_session() is null, and a null must refuse, never let through.
  if not coalesce(inviter = 'founder'
          or (inviter = 'customer' and new.role = 'member' and public.named_session() = new.session_id
              and exists (select from public.member m where m.person_id = new.invited_by and m.brain_id = new.brain_id
                            and m.role = 'owner' and m.removed_at is null)), false) then
    raise exception 'only a founder, or the Brain''s Sahip inviting an Üye, invites' using errcode = '42501';
  end if;
  -- An address already in this Brain is refused for everyone: its people are no secret to its Sahip.
  if exists (select from public.member m join public.person p on p.id = m.person_id
              where p.email = new.email and m.brain_id = new.brain_id and m.removed_at is null) then
    raise exception 'one e-mail, one Brain: the address already belongs to a Brain'
      using errcode = '23514', constraint = 'invitation_one_brain';
  end if;
  ours := exists (select from public.person p where p.email = new.email and p.role <> 'customer');
  elsewhere := exists (select from public.member m join public.person p on p.id = m.person_id
                        where p.email = new.email and m.removed_at is null);
  if ours or elsewhere then
    -- A founder is told which. The Sahip's invitation is held: it looks and counts like any other, and goes nowhere.
    if inviter = 'founder' then
      if ours then
        raise exception 'one of us or a guest is never invited as a customer'
          using errcode = '23514', constraint = 'invitation_not_customer';
      end if;
      raise exception 'one e-mail, one Brain: the address already belongs to a Brain'
        using errcode = '23514', constraint = 'invitation_one_brain';
    end if;
    new.held := true;
  end if;
  -- An open invitation of the same address that only ran out is closed now, so it holds no seat and blocks nothing.
  update public.invitation i set revoked_at = clock_timestamp(), revoked_by = new.invited_by
   where i.brain_id = new.brain_id and i.email = new.email and i.used_at is null and i.revoked_at is null
     and i.expires_at <= clock_timestamp();
  return new;
end $$;
revoke all on function invitation_shape() from public;

-- One open invitation (real or held) per address in a Brain.
create unique index invitation_one_open on invitation (brain_id, email) where used_at is null and revoked_at is null;

-- No code is ever made for a held invitation.
create or replace function sign_in_code_new(p_email text, p_code_sha256 text, p_invitation_sha256 text) returns uuid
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
     where i.token_sha256 = p_invitation_sha256 and i.email = p_email and not i.held and i.used_at is null and i.revoked_at is null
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
revoke all on function sign_in_code_new(text, text, text) from public;
grant execute on function sign_in_code_new(text, text, text) to hq_app;
