-- 0033 (contract yes of 10 Dec, line 18; page 3 "Brain settings", build plan part 1 item 3): a Brain's life.
--
-- `brain.state` said two things at once: what the company is to us (target, prospect, customer) and whether the Brain
-- is closed (archived). From here they are apart:
--   state  what the Brain is: ours, target, prospect, customer, sector. "archived" is no longer a state.
--   life   whether it works: active, paused, archived, to_be_deleted.
--     active          everything runs.
--     paused          (Duraklat) its work waits: the loop takes none of its tasks, and they stay queued. It can be read
--                     and asked, and a share link still reads it.
--     archived        (Arşivle) read only. Its queued work is stopped. A share link reads nothing.
--     to_be_deleted   (Kalıcı sil) archived, and `delete_after` says from which day a founder may run the hand erase.
--                     The move back to archived cancels it.
-- The database allows only these moves (a trigger refuses the rest with 23514):
--   active <-> paused, active -> archived, paused -> archived, archived -> active, archived <-> to_be_deleted.
-- Our own Brain may only be active or paused. A new Brain starts active, or paused (a copy, Çoğalt, starts paused).
--
-- Also for later tasks (no code writes them yet):
--   delete_after   the first day the hand erase may run. Set exactly when life is to_be_deleted.
--   copy_of        the Brain this one was copied from (Çoğalt). A copy ends on `copy_ends_on`.
--
-- The rows that were archived move over: life archived, and state from the phase the archive kept
-- (P0 target, P1 prospect, P2 to P5 customer; a sector Brain is sector; no phase, target and phase P0).
-- `brain` is not a sealed table, so the file needs no "hq.all_brains" line.

alter table brain add column life text not null default 'active'
  constraint brain_life check (life in ('active', 'paused', 'archived', 'to_be_deleted'));
alter table brain add column delete_after date;
alter table brain add column copy_of uuid references brain (id);
alter table brain add column copy_ends_on date;

update brain set life = 'archived',
       state = case
         when kind = 'sector' then 'sector'
         when phase = 'P1' then 'prospect'
         when phase in ('P2', 'P3', 'P4', 'P5') then 'customer'
         else 'target'
       end,
       -- A Brain archived before 0015 (or made archived) has no phase; it gets the one its new state gives, so the
       -- phase calls work again after an unarchive.
       phase = coalesce(phase, 'P0')
 where state = 'archived';

alter table brain drop constraint brain_state_check;
alter table brain add constraint brain_state_check
  check (state in ('ours', 'target', 'prospect', 'customer', 'sector'));
alter table brain add constraint brain_delete_after_when_to_be_deleted
  check ((life = 'to_be_deleted') = (delete_after is not null));
alter table brain add constraint brain_copy_end_needs_copy check (copy_ends_on is null or copy_of is not null);
alter table brain add constraint brain_copy_not_itself check (copy_of is distinct from id);
alter table brain add constraint brain_own_never_closed check (kind <> 'own' or life in ('active', 'paused'));

-- The moves. A change of life that is not on the list is refused; so is a new Brain that starts closed.
create function brain_life_move() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.life not in ('active', 'paused') then
      raise exception 'a new Brain starts active or paused, not %', new.life using errcode = '23514';
    end if;
    return new;
  end if;
  if new.life is distinct from old.life and not (
       (old.life = 'active' and new.life in ('paused', 'archived'))
    or (old.life = 'paused' and new.life in ('active', 'archived'))
    or (old.life = 'archived' and new.life in ('active', 'to_be_deleted'))
    or (old.life = 'to_be_deleted' and new.life = 'archived')) then
    raise exception 'a Brain cannot go from % to %', old.life, new.life using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function brain_life_move() from public;
create trigger brain_life_move before insert or update of life on brain
  for each row execute function brain_life_move();

-- The access service moves a Brain's life and sets the erase day. copy_of and copy_ends_on are written with the copy
-- (insert, which it already may). The record service may read the life, to skip a Brain that is not active.
grant update (life, delete_after) on brain to hq_app;
grant select (life) on brain to hq_ingest;

-- The five share functions read the life instead of the old state: a share link reads an active or a paused Brain,
-- never an archived one or one to be deleted. Same bodies as 0017 and 0030, one condition changed.
create or replace function share_link_id() returns uuid language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select l.id from public.share_link l join public.brain b on b.id = l.brain_id
   where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
     and l.code_sha256 = nullif(current_setting('hq.share_code_sha256', true), '') and l.locked_at is null
     and l.revoked_at is null and l.expires_at > clock_timestamp() and b.life in ('active', 'paused')
$$;
create or replace function share_brain() returns uuid language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select l.brain_id from public.share_link l join public.brain b on b.id = l.brain_id
   where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
     and l.code_sha256 = nullif(current_setting('hq.share_code_sha256', true), '') and l.locked_at is null
     and l.revoked_at is null and l.expires_at > clock_timestamp() and b.life in ('active', 'paused')
$$;
create or replace function share_brain_kind() returns text language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select b.kind from public.share_link l join public.brain b on b.id = l.brain_id
   where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
     and l.code_sha256 = nullif(current_setting('hq.share_code_sha256', true), '') and l.locked_at is null
     and l.revoked_at is null and l.expires_at > clock_timestamp() and b.life in ('active', 'paused')
$$;
create or replace function share_sections() returns text[] language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(array_agg(s.code), '{}'::text[])
    from public.share_link l
    join public.brain b on b.id = l.brain_id
    join public.section s on s.brain_kind = b.kind and s.code = any (l.sections)
   where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
     and l.code_sha256 = nullif(current_setting('hq.share_code_sha256', true), '') and l.locked_at is null
     and l.revoked_at is null and l.expires_at > clock_timestamp() and b.life in ('active', 'paused')
     and not s.us_only and s.sensitivity_floor <= 2
$$;
create or replace function share_unlock() returns text language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  link   public.share_link%rowtype;
  typed  text := nullif(current_setting('hq.share_code_sha256', true), '');
begin
  select l.* into link from public.share_link l join public.brain b on b.id = l.brain_id
   where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
     and l.revoked_at is null and l.expires_at > clock_timestamp() and b.life in ('active', 'paused')
   for update of l;
  if not found then return 'none'; end if;
  if link.locked_at is not null then return 'locked'; end if;
  if link.code_sha256 is not null and link.code_sha256 = typed then return 'ok'; end if;
  update public.share_link l set tries = l.tries + 1,
         locked_at = case when l.tries + 1 >= 10 then clock_timestamp() end
   where l.id = link.id returning l.locked_at, l.tries into link.locked_at, link.tries;
  if link.locked_at is not null then
    insert into public.audit (person_id, action, object, detail)
      values (null, 'share_link.locked', 'share_link:' || link.id::text, jsonb_build_object('tries', link.tries));
    return 'locked';
  end if;
  return 'wrong';
end $$;
