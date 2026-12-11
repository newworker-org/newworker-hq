-- 0056: our looks into a customer's Brain, readable by their owner (contract list 1, line 35; plan 5, task C1.3;
-- his card 6 of 10 Dec 2026: "we see everything in her Brain; every look by one of us is a line she can read").
--
--   look   one line per person of ours, per thing they read, per hour: who (by_person, and the name they had then,
--          by_name), when (at: the hour; last_at: the newest read in it; n: how many reads), what (the place in the
--          Brain they read, as the address names it, such as "map" or "things/<id>"). Only ever added to, or counted
--          up in its hour; the database refuses a count or a time that goes back. An hour, not a minute, so a screen
--          that asks again by itself every few seconds fills one line, not hundreds. A Brain whose state is customer
--          gets lines; the access service writes one before it sends a read of ours inside that Brain, so a read
--          whose line failed is not sent.
--
-- Sealed by its Brain, as claim_act is (0043): the access service reads and writes it in the Brain it named; the erase
-- right reads and deletes it; the record service and a share link get nothing. It holds no content of the Brain.
-- A customer's session (0052): it reads its own Brain's lines (the service shows them to Sahip only) and writes,
-- changes and deletes none. Sahip and Üye are the same here, as in 0052: only the service keeps the list to Sahip.
-- by_name is kept on the line because a session does not read our people's rows (0052).
--
-- No row of a sealed table changes here; the file names sealed tables, so it says so first.
set local hq.all_brains = 'on';

create table look (
  id         uuid primary key default gen_random_uuid(),
  brain_id   uuid not null references brain (id) on delete cascade,
  by_person  uuid not null references person (id),
  by_name    text not null check (char_length(by_name) between 1 and 200),
  what       text not null check (char_length(what) between 1 and 300),
  at         timestamptz not null check (at = date_trunc('hour', at)),
  last_at    timestamptz not null,
  n          integer not null default 1 check (n >= 1),
  constraint look_last_in_hour check (last_at >= at and last_at < at + interval '1 hour'),
  constraint look_once_an_hour unique (brain_id, by_person, what, at)
);
create index look_newest on look (brain_id, last_at desc);
comment on table look is
  'Our looks into a customer''s Brain (0056): who, when, what, one line per person, place and hour. Their owner reads it.';

-- The seal, exactly as 0043 sets it for claim_act.
alter table look enable row level security;
alter table look force row level security;
create policy look_app on look for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy look_maint on look for select to hq_maint using (true);
create policy look_maint_erase on look for delete to hq_maint using (true);
create policy look_owner on look for all to current_user
  using ((select public.all_brains())) with check ((select public.all_brains()));

-- The wall of 0052 for a customer's session: only its own Brain's lines, and it writes or changes none.
create policy look_member_wall on look as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()))
  with check (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()));
create policy look_member_add on look as restrictive for insert to hq_app
  with check (coalesce(current_setting('hq.session', true), '') = '');
create policy look_member_change on look as restrictive for update to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '');

-- A line only counts up: its person, place and hour stay, and its count and newest time never go back.
create function look_only_up() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.brain_id <> old.brain_id or new.by_person <> old.by_person or new.by_name <> old.by_name
     or new.what <> old.what or new.at <> old.at or new.n < old.n or new.last_at < old.last_at then
    raise exception 'a line of looks only counts up' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function look_only_up() from public;
create trigger look_only_up before update on look for each row execute function look_only_up();

-- The access service reads, adds and counts up in the Brain it named; it never deletes one. The erase right reads and
-- deletes them. The record service and a share link get nothing.
revoke all on look from public;
grant select, insert on look to hq_app;
grant update (n, last_at) on look to hq_app;
grant select, delete on look to hq_maint;
