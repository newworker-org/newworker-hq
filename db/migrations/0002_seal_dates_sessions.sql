-- 0002: seal each Brain in the database, dates on claims, sessions for sign-in.
--
-- Why, in the words of docs/decisions/0003-technical-book.md:
--   * A Brain is sealed by row policies, not by a coding rule. No Brain set means no rows.
--   * A share link reads through its own role. Its cap (level 2, live claims, listed sections) lives in the policy, not in a setting.
--   * No default sensitivity. A dropped file is level 3 until it is sorted.
--   * A claim carries when it was true. An old article is not today's fact.
--   * Sign-in is a code by e-mail, checked by Cloudflare Access. There is no sign-up and no password.
--
-- This migration only adds. Nothing from 0001 is removed or retyped.

-- ---------- 1. sign-in ----------
-- Cloudflare Access stands in front and checks a one-time code sent by e-mail. The access service reads the signed
-- Access token, finds the person by e-mail and keeps its own session here. We store no passwords.
alter table person add column disabled_at timestamptz;   -- a closed account. Its sessions end at once

create table session (                          -- sessions live on the server, so one click ends them
  id            uuid primary key default gen_random_uuid(),
  token_sha256  text not null unique,           -- the cookie holds the token, the table only its hash
  person_id     uuid not null references person (id),
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  expires_at    timestamptz not null,
  ended_at      timestamptz,
  ip            text,
  agent         text
);
create index session_person on session (person_id) where ended_at is null;

-- ---------- 2. when a claim was true ----------
alter table record add column doc_date        date;           -- the document's own date, not the day we fetched it
alter table record add column doc_date_basis  text check (doc_date_basis in ('stated', 'file', 'none'));

alter table claim add column true_from   date;
alter table claim add column true_to     date;                -- closed when a newer claim replaces it. Never deleted
alter table claim add column date_basis  text check (date_basis in ('stated', 'relative', 'assumed', 'file'));
alter table claim add constraint claim_period check (true_from is null or true_to is null or true_to >= true_from);
-- created_at stays "when the Brain learned it".
alter table claim add constraint claim_passage_has_record check (passage_id is null or record_id is not null);

-- ---------- 3. sensitivity on every knowledge row, and no default ----------
alter table section add column sensitivity_floor smallint not null default 1;   -- People is 3: set by the seed from config
alter table section add column tip       text;                 -- one line for the screen: what this section holds
alter table section add column found_in  text;                 -- one line for the screen: where such knowledge usually comes from
alter table record alter column sensitivity drop default;
alter table record add constraint record_doc_kind check (doc_kind in
  ('report', 'web_page', 'long_document', 'meeting_note', 'transcript', 'offer', 'invoice', 'contract', 'cv', 'sheet', 'structured', 'mail', 'other'));
alter table record add constraint record_unsorted_is_personal
  check (origin <> 'upload' or state not in ('received', 'parsed', 'needs_you') or sensitivity >= 3);

alter table passage add column context      text;             -- one or two sentences that place the passage in its record
alter table passage add column brain_id     uuid references brain (id);
alter table passage add column sensitivity  smallint;
update passage p set brain_id = r.brain_id, sensitivity = r.sensitivity from record r where r.id = p.record_id;
alter table passage alter column brain_id set not null;
alter table passage alter column sensitivity set not null;
create index passage_brain on passage (brain_id);

alter table claim add column sensitivity smallint;
update claim c set sensitivity = coalesce((select r.sensitivity from record r where r.id = c.record_id), 2);
alter table claim alter column sensitivity set not null;

alter table claim_tie add column brain_id uuid references brain (id);
update claim_tie t set brain_id = c.brain_id from claim c where c.id = t.from_id;
alter table claim_tie alter column brain_id set not null;

alter table section_summary add column sensitivity   smallint;               -- the highest level among the claims it was written from
alter table section_summary add column source_claims uuid[] not null default '{}';
update section_summary set sensitivity = 2;
alter table section_summary alter column sensitivity set not null;

-- The database fills these in, so no writer can state a lower level than the source has.
create function passage_inherit() returns trigger language plpgsql as $$
begin
  select r.brain_id, r.sensitivity into strict new.brain_id, new.sensitivity from record r where r.id = new.record_id;
  return new;
end $$;
create trigger passage_inherit before insert or update of record_id, brain_id, sensitivity on passage
  for each row execute function passage_inherit();

create function claim_inherit() returns trigger language plpgsql as $$
declare
  from_record smallint;
  floor       smallint;
begin
  if new.record_id is not null then
    select r.sensitivity into from_record from record r where r.id = new.record_id and r.brain_id = new.brain_id;
    if not found then raise exception 'claim and its record are in different Brains'; end if;
  end if;
  if new.passage_id is not null and not exists
     (select from passage p where p.id = new.passage_id and p.record_id = new.record_id) then
    raise exception 'the passage of a claim must be part of its record';
  end if;
  if exists (select from thing t where t.id in (new.about_id, new.to_id) and t.brain_id <> new.brain_id) then
    raise exception 'a claim cannot be about a thing in another Brain';
  end if;
  select s.sensitivity_floor into floor
    from section s join brain b on b.kind = s.brain_kind
   where b.id = new.brain_id and s.code = new.section_code;
  -- a claim with no record is our own thinking: level 2. It can be stated higher, never lower.
  new.sensitivity := greatest(coalesce(from_record, 2), coalesce(floor, 1), coalesce(new.sensitivity, 1));
  return new;
end $$;
create trigger claim_inherit before insert or update of record_id, passage_id, about_id, to_id, brain_id, section_code, sensitivity on claim
  for each row execute function claim_inherit();

create function claim_tie_inherit() returns trigger language plpgsql as $$
declare
  a uuid;
  b uuid;
begin
  select brain_id into strict a from claim where id = new.from_id;
  select brain_id into strict b from claim where id = new.to_id;
  if a <> b then raise exception 'a tie cannot join claims from two Brains'; end if;
  new.brain_id := a;
  return new;
end $$;
create trigger claim_tie_inherit before insert on claim_tie for each row execute function claim_tie_inherit();

-- Sorting a record changes its level. Its passages and claims follow.
create function record_level_changed() returns trigger language plpgsql as $$
begin
  update passage set sensitivity = new.sensitivity where record_id = new.id;
  update claim   set sensitivity = new.sensitivity where record_id = new.id;   -- claim_inherit keeps the section floor
  return null;
end $$;
create trigger record_level_changed after update of sensitivity on record
  for each row when (old.sensitivity is distinct from new.sensitivity) execute function record_level_changed();

-- ---------- 3b. prices as the provider prints them ----------
alter table model_price add column long_from_tokens    int;       -- a prompt longer than this pays the "long" prices
alter table model_price add column usd_in_long         numeric;
alter table model_price add column usd_out_long        numeric;
alter table model_price add column usd_cache_write_1h  numeric;   -- usd_cache_write is the 5-minute price
alter table model_price add column source              text;      -- the address of the price page it was read from

-- ---------- 4. roles ----------
-- Group roles with no login. Each service signs in with its own login role, which is a member of what it needs:
--   access service: hq_app and hq_share.   record service: hq_ingest.   erase and dumps: hq_maint.
-- A transaction picks one with SET LOCAL ROLE and names its Brain with set_config('hq.brain', ..., true).
-- Roles belong to the whole server, not to one database, so this block must be safe to run again and
-- safe when two databases are migrated at the same moment.
do $$
declare r text;
begin
  foreach r in array array['hq_app', 'hq_ingest', 'hq_share', 'hq_maint'] loop
    begin
      if not exists (select from pg_roles where rolname = r) then
        execute format('create role %I nologin', r);
      end if;
    exception when duplicate_object or unique_violation then null;   -- another migration made it first
    end;
    begin
      -- "set_option": being a member is not enough. An account that made the role, or was only
      -- given the right to manage it, is a member that may not step into it.
      if not exists (select from pg_auth_members m
                      where m.roleid = r::regrole and m.member = current_user::regrole
                        and m.set_option) then
        -- "inherit false": the owner can step into a role with SET ROLE, but holds none of its rights until it does.
        execute format('grant %I to current_user with inherit false, set true', r);
      end if;
    exception when others then
      if not exists (select from pg_auth_members m
                      where m.roleid = r::regrole and m.member = current_user::regrole
                        and m.set_option) then
        raise;
      end if;
    end;
  end loop;
end $$;

create function current_brain() returns uuid language sql stable as $$
  select nullif(current_setting('hq.brain', true), '')::uuid
$$;

-- The Brain a share link opens. A wrong, expired or revoked token gives null, and null matches no row.
create function share_brain() returns uuid language sql stable security definer set search_path = public as $$
  select l.brain_id from share_link l
   where l.token_sha256 = nullif(current_setting('hq.share_token', true), '')
     and l.revoked_at is null and l.expires_at > now()
$$;
create function share_sections() returns text[] language sql stable security definer set search_path = public as $$
  select l.sections from share_link l
   where l.token_sha256 = nullif(current_setting('hq.share_token', true), '')
     and l.revoked_at is null and l.expires_at > now()
$$;

-- ---------- 5. row policies: forced, deny by default ----------
do $$
declare t text;
begin
  foreach t in array array['record', 'passage', 'thing', 'claim', 'claim_tie', 'section_summary'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);      -- the owner is held to the policies too
    execute format('create policy %I on %I for all to hq_app using (brain_id = current_brain()) with check (brain_id = current_brain())', t || '_app', t);
    execute format('create policy %I on %I for all to hq_maint using (true) with check (true)', t || '_maint', t);
  end loop;
end $$;

-- The record service loads records and passages. It never sees a claim.
create policy record_ingest  on record  for all to hq_ingest using (brain_id = current_brain()) with check (brain_id = current_brain());
create policy passage_ingest on passage for all to hq_ingest using (brain_id = current_brain()) with check (brain_id = current_brain());

-- A share link: read only, level 2 at most, live claims in the listed sections. People (level 3) can never pass.
create policy record_share  on record  for select to hq_share using (brain_id = share_brain() and sensitivity <= 2);
create policy passage_share on passage for select to hq_share using (brain_id = share_brain() and sensitivity <= 2);
create policy thing_share   on thing   for select to hq_share using (brain_id = share_brain() and section_code = any (share_sections()));
create policy claim_share   on claim   for select to hq_share
  using (brain_id = share_brain() and sensitivity <= 2 and state = 'live' and seen_by = 'room' and section_code = any (share_sections()));
create policy summary_share on section_summary for select to hq_share
  using (brain_id = share_brain() and sensitivity <= 2 and section_code = any (share_sections()));

-- ---------- 6. grants: nothing unless listed ----------
revoke all on all tables in schema public from public;

grant select, insert, update on record, passage, thing, claim, claim_tie, section_summary to hq_app;
grant select, insert, update on person, brain, task, worker_beat, worker_card, worker_switch, model_route, model_price,
                                budget, queue_item, share_link, session to hq_app;
grant delete on worker_beat to hq_app;
grant select on section, question to hq_app;
grant select, insert on run_step, share_open, audit to hq_app;          -- rows are only ever added

grant select, insert, update on record, passage to hq_ingest;
grant select on brain, section to hq_ingest;
grant select, update on task to hq_ingest;
grant insert on task, run_step to hq_ingest;

grant select on record, passage, thing, claim, section_summary to hq_share;
grant select (id, kind, slug, name, sector) on brain to hq_share;
grant select on section, question to hq_share;
grant insert on share_open to hq_share;

grant select, insert, update, delete on record, passage, thing, claim, claim_tie, section_summary to hq_maint;   -- erase lives here
grant select on person, brain, section, question to hq_maint;
grant insert on audit to hq_maint;

grant usage on all sequences in schema public to hq_app, hq_ingest, hq_maint;
