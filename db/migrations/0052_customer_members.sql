-- 0052: who belongs to which Brain (contract list 1, lines 30 and 38; plan 5, task C1.1; his yes of 10 Dec 2026, 1:02 PM).
--
-- A customer's people sign in to their own Brain and to no other. Until now no table tied a person to a Brain: the seal
-- kept Brains apart only by hq.brain, and the access service names whatever Brain the address asks for. A customer's
-- Brain must come from this table, never from the address.
--
--   person.role 'customer'   a customer's person. Not one of us: sees no money, never enters through our door.
--   member                   person, Brain, role: 'owner' (Sahip) or 'member' (Üye). One open row per person
--                            (one e-mail, one Brain). Removed, never deleted: removed_at, removed_by.
--   hq.session               a setting for one transaction (set_config(..., true)). The access service names the
--                            customer's sign-in session with it. Once it is named:
--                              - current_brain() gives hq.brain only when it is the Brain of that session's open
--                                membership, else nothing: every knowledge rule of 0002 to 0048 asks it.
--                              - every table with brain_id (and the brain table) gets a restrictive rule for hq_app
--                                that lets only that Brain's rows through, for reading and for writing.
--                              - share links, their opens and the audit trail read nothing; person and session read
--                                only the asker, the asker's sessions and the people of the asker's Brain.
--                              - member rows are read for the asker's own Brain only and never written; the brain row
--                                is read, never changed; an audit line names the asker.
--                              - a row it writes may point only at rows it can see (a key of one column is checked
--                                past the rules).
--                              - the house's tables (batch door, beats, caps, routes, prices, kept spend, alarms) give
--                                nothing; agent cards and switches are read only.
--                            An unknown, ended, expired or someone else's session, a switched-off person, a removed
--                            membership: the session names no Brain, so nothing is read and nothing is written.
--   A removed membership ends every session of that person in the same statement.
--
-- member is not sealed by hq.brain, on purpose: it is what names the Brain, so it is read before any Brain is named.
-- Its rows are held by its own rules for hq_app; the owner is not held to them (member_brain() reads it as its owner).
-- person, session and audit stay unsealed as before; they gain rules only for a transaction that names a session.
--
-- What it does not stop: a statement that never names the session. That is the access service's one data module
-- (services/access/src/data/tx.ts): a customer's work names the session first, and refuses another Brain before it
-- names one. Tables of settings anyone may read (section, question, thing_type) stay as they are.
--
-- The file names sealed tables (it adds rules to them), so it says so first. No row of a sealed table changes.
set local hq.all_brains = 'on';

-- ---------- 1. the role ----------
alter table person drop constraint person_role_check;
alter table person add constraint person_role_check check (role in ('founder', 'engineer', 'guest', 'customer'));

-- ---------- 2. members ----------
create table member (
  id          uuid primary key default gen_random_uuid(),
  brain_id    uuid not null references brain (id) on delete cascade,  -- the erase of a Brain takes its members
  person_id   uuid not null references person (id),
  role        text not null check (role in ('owner', 'member')),
  added_by    uuid references person (id),                             -- a founder; empty for a seed or a test
  added_at    timestamptz not null default now(),
  removed_at  timestamptz,
  removed_by  uuid references person (id),
  constraint member_removed_whole check ((removed_at is null) = (removed_by is null))
);
create unique index member_one_open on member (person_id) where removed_at is null;   -- one e-mail, one Brain
create index member_brain on member (brain_id) where removed_at is null;
comment on table member is
  'Who belongs to which customer Brain (0052). The Brain of a customer''s session comes from here, never from the address.';

-- A member is a customer's person in a company Brain. Our own people are founders, never members. It runs as its owner,
-- so it judges the person and the Brain as they are, not as a customer's session may see them.
create function member_shape() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and (new.brain_id <> old.brain_id or new.person_id <> old.person_id) then
    raise exception 'a membership keeps its Brain and its person' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' and old.removed_at is not null then
    raise exception 'a removed membership stays removed' using errcode = '23514';
  end if;
  if tg_op = 'UPDATE' then
    return new;   -- a removal is never held back by the person's or the Brain's later changes
  end if;
  if not exists (select from public.person p where p.id = new.person_id and p.role = 'customer') then
    raise exception 'only a customer''s person is a member' using errcode = '23514';
  end if;
  if not exists (select from public.brain b where b.id = new.brain_id and b.kind = 'company') then
    raise exception 'a member belongs to a company Brain' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function member_shape() from public;
create trigger member_shape before insert or update on member for each row execute function member_shape();

-- A removed person loses every session at once, in the same statement, whoever removes them.
create function member_removed_ends_sessions() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
begin
  update public.session s set ended_at = new.removed_at where s.person_id = new.person_id and s.ended_at is null;
  return null;
end $$;
revoke all on function member_removed_ends_sessions() from public;
create trigger member_removed_ends_sessions after update of removed_at on member
  for each row when (old.removed_at is null and new.removed_at is not null)
  execute function member_removed_ends_sessions();

-- ---------- 3. the session a transaction names ----------
-- True when this transaction named a customer's session, whatever its value. Never null: a value that is not a
-- session id still counts as named, so a bad value closes the wall instead of opening it.
create function session_named() returns boolean language sql stable
  set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(current_setting('hq.session', true), '') <> ''
$$;

-- The named session's id, or null when none is named or the value is not a session id.
create function named_session() returns uuid language sql stable
  set search_path = pg_catalog, public, pg_temp as $$
  select case when current_setting('hq.session', true) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then current_setting('hq.session', true)::uuid end
$$;

-- The person of the named session, when it is open, not past its end by the database's clock, and its person is a
-- customer who is not switched off. Null for anything else. Runs as its owner: hq_app may be held from reading the
-- session row it asks about.
create function member_person() returns uuid language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select p.id from public.session s join public.person p on p.id = s.person_id
   where s.id = public.named_session() and s.ended_at is null and s.expires_at > clock_timestamp()
     and p.disabled_at is null and p.role = 'customer'
$$;

-- The Brain of that person's open membership, while the Brain is active or paused (not archived, not to be deleted).
-- Null for anything else.
create function member_brain() returns uuid language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select m.brain_id from public.member m join public.brain b on b.id = m.brain_id
   where m.person_id = public.member_person() and m.removed_at is null and b.life in ('active', 'paused')
$$;

-- The Brain this transaction works in. With a customer's session named, only the Brain of its membership.
create or replace function current_brain() returns uuid language plpgsql stable
  set search_path = pg_catalog, public, pg_temp as $$
declare
  named uuid := nullif(current_setting('hq.brain', true), '')::uuid;
begin
  if coalesce(current_setting('hq.session', true), '') = '' then
    return named;
  end if;
  if named = public.member_brain() then
    return named;
  end if;
  return null;
end
$$;

revoke all on function session_named(), named_session(), member_person(), member_brain() from public;
grant execute on function session_named(), named_session(), member_person(), member_brain() to hq_app;
grant execute on function session_named(), member_brain() to hq_ingest;   -- current_brain() asks them

-- ---------- 4. the wall on every table with a Brain ----------
-- share_link had no row rules (0002): the grant was the right. It gets rules that keep exactly that for every role.
alter table share_link enable row level security;
create policy share_link_app on share_link for all to hq_app using (true) with check (true);
create policy share_link_maint on share_link for select to hq_maint using (true);
create policy share_link_maint_erase on share_link for delete to hq_maint using (true);
-- member: rules for hq_app; a session reads its own Brain's members (the wall below) and writes none.
alter table member enable row level security;
create policy member_app on member for all to hq_app using (true) with check (true);
create policy member_maint on member for select to hq_maint using (true);
create policy member_maint_erase on member for delete to hq_maint using (true);
create policy member_wall_add on member as restrictive for insert to hq_app with check ((coalesce(current_setting('hq.session', true), '') = ''));
create policy member_wall_change on member as restrictive for update to hq_app using ((coalesce(current_setting('hq.session', true), '') = ''));

-- Every table with brain_id that has row rules: a named session lets only its own Brain's rows through.
-- Restrictive, so it holds beside every rule that is already there, the sealed ones and the open ones.
do $$
declare t text;
begin
  for t in select c.relname from pg_catalog.pg_class c join pg_catalog.pg_attribute a on a.attrelid = c.oid
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relrowsecurity
              and a.attname = 'brain_id' and not a.attisdropped order by 1 loop
    execute format('create policy %I on public.%I as restrictive for all to hq_app '
                   'using (coalesce(current_setting(''hq.session'', true), '''') = '''' or brain_id = (select public.member_brain())) '
                   'with check (coalesce(current_setting(''hq.session'', true), '''') = '''' or brain_id = (select public.member_brain()))',
                   t || '_member_wall', t);
  end loop;
end $$;
create policy brain_member_wall on brain as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' or id = (select public.member_brain()))
  with check (coalesce(current_setting('hq.session', true), '') = '' or id = (select public.member_brain()));
create policy brain_member_no_change on brain as restrictive for update to hq_app
  using ((coalesce(current_setting('hq.session', true), '') = ''));
create policy share_link_member_none on share_link as restrictive for all to hq_app
  using ((coalesce(current_setting('hq.session', true), '') = '')) with check ((coalesce(current_setting('hq.session', true), '') = ''));
create policy share_open_member_wall on share_open as restrictive for all to hq_app
  using ((coalesce(current_setting('hq.session', true), '') = '')) with check ((coalesce(current_setting('hq.session', true), '') = ''));

-- person: the asker, and the people of the asker's Brain. A session changes no person.
alter table person enable row level security;
create policy person_app on person for all to hq_app using (true) with check (true);
create policy person_maint on person for select to hq_maint using (true);
create policy person_member_wall on person as restrictive for select to hq_app
  using ((coalesce(current_setting('hq.session', true), '') = '')
         or id = (select public.member_person())
         or exists (select from public.member m
                     where m.person_id = person.id and m.removed_at is null and m.brain_id = (select public.member_brain())));
create policy person_member_wall_add on person as restrictive for insert to hq_app
  with check ((coalesce(current_setting('hq.session', true), '') = ''));
create policy person_member_wall_change on person as restrictive for update to hq_app
  using ((coalesce(current_setting('hq.session', true), '') = ''));

-- session: only the asker's own sessions, read or ended. A session starts no session.
alter table session enable row level security;
create policy session_app on session for all to hq_app using (true) with check (true);
create policy session_member_wall on session as restrictive for all to hq_app
  using ((coalesce(current_setting('hq.session', true), '') = '') or person_id = (select public.member_person()))
  with check ((coalesce(current_setting('hq.session', true), '') = '') or person_id = (select public.member_person()));
create policy session_member_wall_add on session as restrictive for insert to hq_app
  with check ((coalesce(current_setting('hq.session', true), '') = ''));

-- audit: a session may add a line and reads none.
alter table audit enable row level security;
create policy audit_app on audit for all to hq_app using (true) with check (true);
create policy audit_maint on audit for insert to hq_maint with check (true);
create policy audit_member_wall on audit as restrictive for select to hq_app
  using ((coalesce(current_setting('hq.session', true), '') = ''));
create policy audit_member_wall_add on audit as restrictive for insert to hq_app
  with check ((coalesce(current_setting('hq.session', true), '') = '') or person_id = (select public.member_person()));


-- A session ends its own sessions, and changes nothing else in them.
create policy session_member_wall_change on session as restrictive for update to hq_app
  using (true) with check ((coalesce(current_setting('hq.session', true), '') = '') or ended_at is not null);

-- ---------- 5. rows tied to a Brain by another row, and the house's own tables ----------
-- A key of one column (task.parent_id, queue_item.claim_id, worker_beat.task_id ...) is checked by the database as the
-- table's owner, past every rule. So a session could point a row of its own Brain at a row of another Brain. With a
-- session named, a new or changed row may point only at a row the session can see.
-- member_owns(table, id): the row is in the Brain of the named session. It reads as its owner, so a key to a row of the
-- same table (task.parent_id, claim.replaces) asks no rule of its own table again. The table name is fixed in each rule;
-- the id is a parameter.
create function member_owns(of_table text, of_id uuid) returns boolean language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
  mine uuid := public.member_brain();
  found_it boolean;
begin
  if mine is null then return false; end if;
  perform set_config('hq.all_brains', 'on', true);
  if of_table = 'brain' then
    found_it := of_id = mine;
  else
    execute format('select exists (select from public.%I r where r.id = $1 and r.brain_id = $2)', of_table)
      into found_it using of_id, mine;
  end if;
  perform set_config('hq.all_brains', before, true);
  return found_it;
end $$;
revoke all on function member_owns(text, uuid) from public;
grant execute on function member_owns(text, uuid) to hq_app;

alter table model_batch enable row level security;
create policy model_batch_app on model_batch for all to hq_app using (true) with check (true);
do $$
declare k record;
begin
  for k in select cl.relname as t, a.attname as col, rc.relname as ref
             from pg_catalog.pg_constraint c
             join pg_catalog.pg_class cl on cl.oid = c.conrelid
             join pg_catalog.pg_class rc on rc.oid = c.confrelid
             join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
            where c.contype = 'f' and array_length(c.conkey, 1) = 1 and cl.relnamespace = 'public'::regnamespace
              and cl.relrowsecurity and a.attname <> 'brain_id'
              and (rc.relname = 'brain' or exists (select from pg_catalog.pg_attribute b
                                                   where b.attrelid = rc.oid and b.attname = 'brain_id' and not b.attisdropped))
            order by 1, 2 loop
    execute format('create policy %I on public.%I as restrictive for all to hq_app using (true) '
                   'with check (coalesce(current_setting(''hq.session'', true), '''') = '''' or %I is null '
                   'or public.member_owns(%L, %I))',
                   k.t || '_' || k.col || '_member_ref', k.t, k.col, k.ref, k.col);
  end loop;
end $$;

-- The house's own tables carry no Brain but run every Brain: the batch door, the beats, money caps, routes and prices,
-- kept spend, alarms. A session reads and writes none of them. Agent cards and switches it may read, never change.
alter table budget enable row level security;
create policy budget_app on budget for all to hq_app using (true) with check (true);
alter table model_route enable row level security;
create policy model_route_app on model_route for all to hq_app using (true) with check (true);
alter table model_price enable row level security;
create policy model_price_app on model_price for all to hq_app using (true) with check (true);
alter table spend_kept enable row level security;
create policy spend_kept_app on spend_kept for select to hq_app using (true);
do $$
declare t text;
begin
  foreach t in array array['model_batch', 'worker_beat', 'budget', 'model_route', 'model_price', 'spend_kept',
                           'alarm', 'house_beat'] loop
    execute format('create policy %I on public.%I as restrictive for all to hq_app '
                   'using ((coalesce(current_setting(''hq.session'', true), '''') = '''')) with check ((coalesce(current_setting(''hq.session'', true), '''') = ''''))',
                   t || '_member_none', t);
  end loop;
  foreach t in array array['worker_card', 'worker_switch'] loop
    execute format('create policy %I on public.%I as restrictive for all to hq_app '
                   'using (true) with check ((coalesce(current_setting(''hq.session'', true), '''') = ''''))', t || '_member_read_only', t);
  end loop;
end $$;

-- ---------- 6. the two functions hq_app runs as their owner ----------
-- share_extend reads and writes share_link as its owner. A customer's session never extends a link.
create or replace function share_extend(of_link uuid, by_person uuid) returns timestamptz language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  was timestamptz;
  later timestamptz;
begin
  if public.session_named() then
    raise exception 'a customer''s session does not extend a share link' using errcode = '42501';
  end if;
  select l.expires_at into was from public.share_link l where l.id = of_link and l.revoked_at is null for update;
  if not found then
    raise exception 'no open share link %', of_link using errcode = '23514';
  end if;
  later := greatest(was, clock_timestamp()) + interval '5 days';
  update public.share_link l set expires_at = later where l.id = of_link;
  insert into public.audit (person_id, action, object, detail)
    values (by_person, 'share_link.extend', 'share_link:' || of_link::text,
            jsonb_build_object('from', was, 'to', later));
  return later;
end $$;
-- tally_compact() folds the Brain current_brain() gives, so a named session folds only its own Brain.

grant select, insert, update on member to hq_app;
grant select, delete on member to hq_maint;   -- the erase of a Brain (0041) takes its members
