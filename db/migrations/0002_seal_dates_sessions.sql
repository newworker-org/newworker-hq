-- 0002: seal each Brain in the database, levels, dates on claims, sessions for sign-in.
--
-- Why, in the words of docs/decisions/0003-technical-book.md:
--   * A Brain is sealed by rules in the database, not by a coding rule. No Brain named means no rows.
--   * A share link reads through its own role. Its cap lives in the rules, not in a setting.
--   * No default sensitivity. A dropped file is level 3 until it is sorted.
--   * A claim carries when it was true. An old article is not today's fact.
--   * Sign-in is a code by e-mail, checked by Cloudflare Access. There is no sign-up and no password.
--
-- Three settings carry who is asking, each for one transaction only:
--   hq.brain               the Brain this transaction works in (set by the access and record services)
--   hq.share_token_sha256  the hash of the share link's token (set for a share-link request)
--   hq.all_brains          'on' lets the OWNER of the tables through, and nobody else (migrations, dumps)
--
-- Every function here has a fixed search path that ends in pg_temp and names its tables with "public.".
-- Without that, a temporary table with the same name would be read in place of the real one.

-- This file changes rows of sealed tables. A migration that does must say so first.
set local hq.all_brains = 'on';

-- ---------- 1. sign-in ----------
-- Cloudflare Access stands in front and checks a one-time code sent by e-mail. The access service reads the signed
-- Access token, finds the person by e-mail and keeps its own session here. We store no passwords.
alter table person add column disabled_at timestamptz;   -- a closed account. The access service ends its sessions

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

-- Rule 5: a guess, an idea and an objection are for us, never for the room.
update claim set seen_by = 'us' where kind in ('guess', 'idea', 'objection') and seen_by <> 'us';
alter table claim add constraint claim_ours_not_for_room check (kind not in ('guess', 'idea', 'objection') or seen_by = 'us');
update claim c set record_id = p.record_id from passage p where p.id = c.passage_id and c.record_id is null;
alter table claim add constraint claim_passage_has_record check (passage_id is null or record_id is not null);

-- ---------- 3. levels: 1 public, 2 internal, 3 personal data, 4 secret. No default anywhere ----------
-- A level needs the floor of the row's section. A claim, a thing or a summary in a section that its kind of
-- Brain does not have has no floor. Such rows are not guessed at: the migration stops and names them.
do $$
declare
  n     int;
  lines text;
begin
  with odd as (
    select 'claim' as what, c.id::text as id, b.slug, b.kind, c.section_code
      from claim c join brain b on b.id = c.brain_id
     where not exists (select from section s where s.brain_kind = b.kind and s.code = c.section_code)
    union all
    select 'thing', t.id::text, b.slug, b.kind, t.section_code
      from thing t join brain b on b.id = t.brain_id
     where not exists (select from section s where s.brain_kind = b.kind and s.code = t.section_code)
    union all
    select 'summary', m.brain_id::text, b.slug, b.kind, m.section_code
      from section_summary m join brain b on b.id = m.brain_id
     where not exists (select from section s where s.brain_kind = b.kind and s.code = m.section_code)
  ), listed as (
    select count(*) over () as total,
           format('  %s %s in Brain "%s" (%s): section "%s"', what, id, slug, kind, section_code) as line
      from odd order by what, id limit 20
  )
  select max(total), string_agg(line, E'\n') into n, lines from listed;
  if n > 0 then
    raise exception E'% row(s) sit in a section that their kind of Brain does not have. Nothing was changed. Move them to a section that exists, or add the section, then run again. The first 20:\n%', n, lines
      using errcode = 'HQ001';
  end if;
end $$;

-- A section's floor is the lowest level anything in it can have. People and Relationships are 3.
alter table section add column sensitivity_floor smallint not null default 1
  constraint section_floor_range check (sensitivity_floor between 1 and 4);
update section set sensitivity_floor = 3
 where (brain_kind, code) in (('company', 'P'), ('own', 'R'));   -- rows that an earlier seed made
alter table section alter column sensitivity_floor drop default;  -- the seed states it, from config/sections.yaml
alter table section add column tip       text;                 -- one line for the screen: what this section holds
alter table section add column found_in  text;                 -- one line for the screen: where such knowledge usually comes from

-- A record states its level. A file that came from outside (dropped, sent through a share link, loaded
-- from a sheet) is level 3 or more until somebody or something has sorted it: sorted_by says who.
alter table record alter column sensitivity drop default;
update record set sensitivity = 3
 where origin in ('upload', 'share_link', 'import') and sorted_by is null and sensitivity < 3;
alter table record add constraint record_level check (sensitivity between 1 and 4);
alter table record add constraint record_doc_kind check (doc_kind in
  ('report', 'web_page', 'long_document', 'meeting_note', 'transcript', 'offer', 'invoice', 'contract', 'cv', 'sheet', 'structured', 'mail', 'other'));
alter table record add constraint record_sorted_by check (sorted_by in ('rule', 'model', 'hand'));
-- One more state: 'needs_ocr'. Nothing in the file can be read without text recognition, which a later task builds.
alter table record drop constraint record_state_check;
alter table record add constraint record_state_check
  check (state in ('received', 'parsed', 'needs_ocr', 'sorted', 'read', 'needs_you', 'skipped', 'failed'));
alter table record add constraint record_unsorted_is_personal
  check (origin not in ('upload', 'share_link', 'import') or sorted_by is not null or sensitivity >= 3);

-- A passage always has its record's Brain and its record's level. What a writer puts there is ignored.
alter table passage add column context      text;             -- one or two sentences that place the passage in its record
alter table passage add column brain_id     uuid references brain (id);
alter table passage add column sensitivity  smallint constraint passage_level check (sensitivity between 1 and 4);
update passage p set brain_id = r.brain_id, sensitivity = r.sensitivity from record r where r.id = p.record_id;
alter table passage alter column brain_id set not null;
alter table passage alter column sensitivity set not null;
create index passage_brain on passage (brain_id);

-- A thing's level: a person (kind 'role') is 3, everything else 1, never below its section's floor.
-- sensitivity_stated is what a writer may say. sensitivity is always worked out, never written.
alter table thing add column sensitivity_stated smallint constraint thing_level_stated check (sensitivity_stated between 1 and 4);
alter table thing add column sensitivity        smallint constraint thing_level        check (sensitivity between 1 and 4);
update thing t set sensitivity = greatest(
  case when t.kind = 'role' then 3 else 1 end,
  coalesce((select s.sensitivity_floor from section s join brain b on b.kind = s.brain_kind
             where b.id = t.brain_id and s.code = t.section_code), 4));   -- checked above: every row has a section
alter table thing alter column sensitivity set not null;

-- A claim's level is the highest of: what was stated, its record's level (2 when it has no record: our own
-- thinking), its section's floor, and the levels of the things it is about and points to.
alter table claim add column sensitivity_stated smallint constraint claim_level_stated check (sensitivity_stated between 1 and 4);
alter table claim add column sensitivity        smallint constraint claim_level        check (sensitivity between 1 and 4);
update claim c set sensitivity = greatest(
  coalesce((select r.sensitivity from record r where r.id = c.record_id), 2),
  coalesce((select s.sensitivity_floor from section s join brain b on b.kind = s.brain_kind
             where b.id = c.brain_id and s.code = c.section_code), 4),
  coalesce((select max(t.sensitivity) from thing t where t.id in (c.about_id, c.to_id)), 1));
alter table claim alter column sensitivity set not null;

alter table claim_tie add column brain_id uuid references brain (id);
update claim_tie t set brain_id = c.brain_id from claim c where c.id = t.from_id;
alter table claim_tie alter column brain_id set not null;

-- A summary's level: its section's floor, or the highest level among the section's live claims.
alter table section_summary add column sensitivity   smallint constraint section_summary_level check (sensitivity between 1 and 4);
alter table section_summary add column source_claims uuid[] not null default '{}';
update section_summary m set sensitivity = greatest(
  coalesce((select s.sensitivity_floor from section s join brain b on b.kind = s.brain_kind
             where b.id = m.brain_id and s.code = m.section_code), 4),
  coalesce((select max(c.sensitivity) from claim c
             where c.brain_id = m.brain_id and c.section_code = m.section_code and c.state = 'live'), 1));
alter table section_summary alter column sensitivity set not null;

-- ---------- 4. one Brain, by key ----------
-- What points at what must be in the same Brain. A key says it, so it holds for every role,
-- also for one that cannot see the other Brain.
alter table record  add constraint record_brain_id_key   unique (brain_id, id);
alter table passage add constraint passage_brain_id_key  unique (brain_id, id);
alter table passage add constraint passage_record_id_key unique (record_id, id);
alter table thing   add constraint thing_brain_id_key    unique (brain_id, id);
alter table claim   add constraint claim_brain_id_key    unique (brain_id, id);

alter table passage   add constraint passage_record_same_brain foreign key (brain_id, record_id)  references record  (brain_id, id);
alter table claim     add constraint claim_record_same_brain   foreign key (brain_id, record_id)  references record  (brain_id, id);
alter table claim     add constraint claim_passage_same_brain  foreign key (brain_id, passage_id) references passage (brain_id, id);
alter table claim     add constraint claim_passage_of_record   foreign key (record_id, passage_id) references passage (record_id, id);
alter table claim     add constraint claim_about_same_brain    foreign key (brain_id, about_id)   references thing   (brain_id, id);
alter table claim     add constraint claim_to_same_brain       foreign key (brain_id, to_id)      references thing   (brain_id, id);
alter table claim     add constraint claim_replaces_same_brain foreign key (brain_id, replaces)   references claim   (brain_id, id);
alter table thing     add constraint thing_merged_same_brain   foreign key (brain_id, merged_into) references thing  (brain_id, id);
alter table claim_tie add constraint claim_tie_from_same_brain foreign key (brain_id, from_id)    references claim   (brain_id, id);
alter table claim_tie add constraint claim_tie_to_same_brain   foreign key (brain_id, to_id)      references claim   (brain_id, id);

-- ---------- 5. prices as the provider prints them ----------
alter table model_price add column long_from_tokens         int;       -- a prompt longer than this pays the "long" prices
alter table model_price add column usd_in_long              numeric;
alter table model_price add column usd_out_long             numeric;
alter table model_price add column usd_cache_write_1h       numeric;   -- usd_cache_write is the 5-minute price
alter table model_price add column usd_cache_read_long      numeric;   -- the long tier has its own cache prices
alter table model_price add column usd_cache_write_long     numeric;
alter table model_price add column usd_cache_write_1h_long  numeric;
alter table model_price add column source                   text;      -- the address of the price page it was read from

-- ---------- 6. Live reads by number, nothing is announced ----------
-- 0001 announced every step on a channel. Any role that can connect can listen to a channel, so it goes.
-- Live reads steps by seq. A step can be written late, so the reader looks a little behind its last seq too.
drop trigger run_step_announce on run_step;
drop function announce_step();
alter table run_step add column seq bigint generated always as identity;
alter table run_step add constraint run_step_cost check (cost_usd >= 0 and cost_usd < 'Infinity');   -- money is only ever spent, and it is a real number (NaN sorts above Infinity)
create unique index run_step_seq on run_step (seq);

-- ---------- 7. roles ----------
-- Four group roles with no sign-in. Each service signs in with its own account, made by "pnpm db:logins",
-- which is a member of exactly one of them:
--   hq_access in hq_app (the access service)     hq_guest in hq_share (share-link requests)
--   hq_record in hq_ingest (the record service)  nobody in hq_maint (erase: a named job, run by hand)
-- A transaction picks its group with SET LOCAL ROLE and names its Brain with set_config('hq.brain', ..., true).
-- Roles belong to the whole server, not to one database, so this block must be safe to run again and
-- safe when two databases are migrated at the same moment.
do $$
declare r text;
begin
  foreach r in array array['hq_app', 'hq_ingest', 'hq_share', 'hq_maint'] loop
    begin
      if not exists (select from pg_catalog.pg_roles where rolname = r) then
        execute format('create role %I nologin', r);
      end if;
    exception when duplicate_object or unique_violation then null;   -- another migration made it first
    end;
    begin
      -- "set_option": being a member is not enough. An account that made the role, or was only
      -- given the right to manage it, is a member that may not step into it.
      if not exists (select from pg_catalog.pg_auth_members m
                      where m.roleid = r::regrole and m.member = (select oid from pg_catalog.pg_roles where rolname = current_user)
                        and m.set_option) then
        -- "inherit false": the owner can step into a role with SET ROLE, but holds none of its rights until it does.
        execute format('grant %I to current_user with inherit false, set true', r);
      end if;
    exception when others then
      if not exists (select from pg_catalog.pg_auth_members m
                      where m.roleid = r::regrole and m.member = (select oid from pg_catalog.pg_roles where rolname = current_user)
                        and m.set_option) then
        raise;
      end if;
    end;
  end loop;
end $$;

-- ---------- 8. functions ----------
create function current_brain() returns uuid language sql stable
  set search_path = pg_catalog, public, pg_temp as $$
  select nullif(current_setting('hq.brain', true), '')::uuid
$$;

-- True only when this transaction said "set local hq.all_brains = 'on'". Only the owner's rule asks.
create function all_brains() returns boolean language sql stable
  set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(current_setting('hq.all_brains', true), '') = 'on'
$$;

-- The share link this request holds. A wrong, expired or revoked token gives nothing, and so does a link
-- to an archived Brain. Nothing matches no row. Expiry is asked of the clock, not of the transaction's
-- start, so a link that runs out while a transaction is open stops reading at the next statement.
-- These four read share_link and brain for a role that cannot, so they run as their owner. They return
-- ids, a kind and section letters only, never a row of a sealed table.
create function share_link_id() returns uuid language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select l.id from public.share_link l join public.brain b on b.id = l.brain_id
   where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
     and l.revoked_at is null and l.expires_at > clock_timestamp() and b.state <> 'archived'
$$;
create function share_brain() returns uuid language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select l.brain_id from public.share_link l join public.brain b on b.id = l.brain_id
   where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
     and l.revoked_at is null and l.expires_at > clock_timestamp() and b.state <> 'archived'
$$;
-- The kind of the link's Brain. Section letters repeat between kinds, so a section is named by kind and letter.
create function share_brain_kind() returns text language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select b.kind from public.share_link l join public.brain b on b.id = l.brain_id
   where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
     and l.revoked_at is null and l.expires_at > clock_timestamp() and b.state <> 'archived'
$$;
-- The sections the link lists, without any that is "us only" or has a floor above 2, whatever the link says.
create function share_sections() returns text[] language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(array_agg(s.code), '{}'::text[])
    from public.share_link l
    join public.brain b on b.id = l.brain_id
    join public.section s on s.brain_kind = b.kind and s.code = any (l.sections)
   where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
     and l.revoked_at is null and l.expires_at > clock_timestamp() and b.state <> 'archived'
     and not s.us_only and s.sensitivity_floor <= 2
$$;

-- The floor of a section in a Brain. A section that this kind of Brain does not have is refused.
--
-- Two writers at the same moment. The functions below read a level from another row: a passage from its
-- record, a claim from its record and its things. If that row is being changed by somebody else right
-- then, the new row would keep the old level. So they read it "for share": the reader waits for a change
-- that is under way and then sees it, and a change waits for a reader that is under way and then finds
-- the reader's new row. The cost: two pieces of work that both add claims to one record and then both
-- change that record can be told by PostgreSQL to try again.
create function section_floor(of_brain uuid, of_code text) returns smallint language plpgsql stable
  set search_path = pg_catalog, public, pg_temp as $$
declare
  floor smallint;
begin
  select s.sensitivity_floor into floor
    from public.brain b join public.section s on s.brain_kind = b.kind
   where b.id = of_brain and s.code = of_code;
  if not found then
    raise exception 'section "%" is not a section of this kind of Brain', of_code using errcode = 'HQ001';
  end if;
  return floor;
end $$;

create function passage_inherit() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  of_brain uuid;
  of_level smallint;
begin
  select r.brain_id, r.sensitivity into of_brain, of_level from public.record r where r.id = new.record_id for share;
  if found then
    new.brain_id := of_brain;
    new.sensitivity := of_level;
  else
    -- No such record, or one in a Brain this role cannot see. The key passage_record_same_brain refuses the row.
    new.sensitivity := 4;
  end if;
  return new;
end $$;
create trigger passage_inherit before insert or update on passage
  for each row execute function passage_inherit();

create function thing_level() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  new.sensitivity := greatest(
    case when new.kind = 'role' then 3 else 1 end,
    public.section_floor(new.brain_id, new.section_code),
    coalesce(new.sensitivity_stated, 1));
  return new;
end $$;
create trigger thing_level before insert or update on thing
  for each row execute function thing_level();

create function claim_level() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  from_record smallint := 2;       -- no record: our own thinking
  from_things smallint;
  named       int;
  seen        int;
begin
  if new.record_id is not null then
    select r.sensitivity into from_record from public.record r where r.id = new.record_id for share;
    if not found then from_record := 4; end if;       -- the key claim_record_same_brain refuses the row
  end if;
  select coalesce(max(x.level), 1), count(*) into from_things, seen
    from (select t.sensitivity as level from public.thing t where t.id in (new.about_id, new.to_id) for share) x;
  named := (new.about_id is not null)::int
         + (new.to_id is not null and new.to_id is distinct from new.about_id)::int;
  if seen < named then from_things := 4; end if;      -- the keys claim_about/to_same_brain refuse the row
  new.sensitivity := greatest(
    from_record,
    from_things,
    public.section_floor(new.brain_id, new.section_code),
    coalesce(new.sensitivity_stated, 1));
  return new;
end $$;
create trigger claim_level before insert or update on claim
  for each row execute function claim_level();

-- A tie belongs to the Brain of the claim it starts from. The two keys then hold both ends to that Brain.
create function claim_tie_brain() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.brain_id is null then
    select c.brain_id into new.brain_id from public.claim c where c.id = new.from_id;
  end if;
  return new;
end $$;
create trigger claim_tie_brain before insert on claim_tie
  for each row execute function claim_tie_brain();

create function summary_level() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  new.sensitivity := greatest(
    public.section_floor(new.brain_id, new.section_code),
    coalesce((select max(c.sensitivity) from public.claim c
               where c.brain_id = new.brain_id and c.section_code = new.section_code and c.state = 'live'), 1));
  return new;
end $$;
create trigger summary_level before insert or update on section_summary
  for each row execute function summary_level();

-- When a thing's level changes, the claims that name it are worked out again.
create function thing_level_changed() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  update public.claim set sensitivity = sensitivity where about_id = new.id or to_id = new.id;
  return null;
end $$;
create trigger thing_level_changed after update on thing
  for each row when (old.sensitivity is distinct from new.sensitivity) execute function thing_level_changed();

-- Sorting a record changes its level. Its passages and claims follow. The record service may sort and cannot
-- touch a claim, and a floor is changed by the seed, which is in no Brain. So these two run as the owner and
-- switch hq.all_brains on for their own work, then put it back. They write levels and return nothing.
-- A floor is read by every writer and changed almost never (the seed, at a deploy). A changed floor
-- therefore stops all writing to things, claims and summaries until its transaction ends: writers
-- under way finish first, and writers that come later see the new floor.
create function record_level_changed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  update public.passage set sensitivity = new.sensitivity where record_id = new.id;   -- passage_inherit sets it
  update public.claim   set sensitivity = sensitivity     where record_id = new.id;   -- claim_level sets it
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger record_level_changed after update on record
  for each row when (old.sensitivity is distinct from new.sensitivity) execute function record_level_changed();

create function section_floor_changed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  lock table public.thing, public.claim, public.section_summary in share row exclusive mode;
  update public.thing t set sensitivity = t.sensitivity from public.brain b
   where b.id = t.brain_id and b.kind = new.brain_kind and t.section_code = new.code;
  update public.claim c set sensitivity = c.sensitivity from public.brain b
   where b.id = c.brain_id and b.kind = new.brain_kind and c.section_code = new.code;
  update public.section_summary m set sensitivity = m.sensitivity from public.brain b
   where b.id = m.brain_id and b.kind = new.brain_kind and m.section_code = new.code;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger section_floor_changed after update on section
  for each row when (old.sensitivity_floor is distinct from new.sensitivity_floor) execute function section_floor_changed();

-- ---------- 9. the seal: row rules, forced, deny by default ----------
-- hq_app and hq_ingest see the Brain they named. hq_maint reads and deletes all (erase). The owner of the tables is held
-- to the rules too ("force"), and passes only in a transaction that set hq.all_brains to 'on'.
do $$
declare t text;
begin
  foreach t in array array['record', 'passage', 'thing', 'claim', 'claim_tie', 'section_summary'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('create policy %I on public.%I for all to hq_app using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()))', t || '_app', t);
    execute format('create policy %I on public.%I for select to hq_maint using (true)', t || '_maint', t);
    execute format('create policy %I on public.%I for delete to hq_maint using (true)', t || '_maint_erase', t);
    execute format('create policy %I on public.%I for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', t || '_owner', t, current_user);
  end loop;
end $$;

-- The record service loads records and passages. It never sees a claim, a thing or a summary.
create policy record_ingest  on record  for all to hq_ingest
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy passage_ingest on passage for all to hq_ingest
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));

-- A share link reads claims that are in its Brain, level 2 or lower, live, marked for the room, and in a section
-- the link may show. It reads a record, a passage or a thing only when such a claim rests on it or names it:
-- the "exists" below asks the claim table as hq_share, so claim_share decides. A thing must also sit in a
-- section the link may show itself. Summaries are not shared.
create policy claim_share on claim for select to hq_share
  using (brain_id = (select public.share_brain()) and sensitivity <= 2 and state = 'live' and seen_by = 'room'
         and section_code = any ((select public.share_sections())::text[]));
create policy record_share on record for select to hq_share
  using (brain_id = (select public.share_brain()) and sensitivity <= 2
         and exists (select 1 from public.claim c where c.record_id = record.id));
create policy passage_share on passage for select to hq_share
  using (brain_id = (select public.share_brain()) and sensitivity <= 2
         and exists (select 1 from public.claim c where c.passage_id = passage.id));
create policy thing_share on thing for select to hq_share
  using (brain_id = (select public.share_brain()) and sensitivity <= 2
         and (section_code is null or section_code = any ((select public.share_sections())::text[]))
         and exists (select 1 from public.claim c where c.about_id = thing.id or c.to_id = thing.id));

-- ---------- 10. tables that are not sealed, but not open to every role either ----------
-- Row rules here are not forced: the owner seeds and tests them. The access service sees every row
-- (Live and the Queue show every Brain to a founder). Sealing them per Brain is task C3.
alter table brain enable row level security;
create policy brain_app    on brain for all    to hq_app    using (true) with check (true);
create policy brain_ingest on brain for select to hq_ingest using (true);
create policy brain_maint  on brain for select to hq_maint  using (true);
create policy brain_share  on brain for select to hq_share  using (id = (select public.share_brain()));

-- Sections and questions are our method. The services read all of them. A share link reads only the
-- sections it may show, of its own Brain's kind, and the questions of those sections.
alter table section enable row level security;
create policy section_ours  on section for select to hq_app, hq_ingest, hq_maint using (true);
create policy section_share on section for select to hq_share
  using (brain_kind = (select public.share_brain_kind()) and code = any ((select public.share_sections())::text[]));
alter table question enable row level security;
create policy question_ours  on question for select to hq_app, hq_ingest, hq_maint using (true);
create policy question_share on question for select to hq_share
  using (brain_kind = (select public.share_brain_kind()) and section_code = any ((select public.share_sections())::text[]));

-- The record service has two workers of its own: "parser" reads a file into text, "fetcher" fetches a page.
-- It takes only their tasks, writes only their steps and beats, and may open only "sort" items in the Queue.
alter table task enable row level security;
create policy task_app    on task for all    to hq_app    using (true) with check (true);
create policy task_ingest on task for select to hq_ingest using (worker in ('parser', 'fetcher'));
create policy task_ingest_lease on task for update to hq_ingest
  using (worker in ('parser', 'fetcher')) with check (worker in ('parser', 'fetcher'));

alter table run_step enable row level security;
create policy run_step_app    on run_step for all    to hq_app    using (true) with check (true);
create policy run_step_ingest on run_step for insert to hq_ingest
  with check (worker in ('parser', 'fetcher')
              and exists (select 1 from public.task t where t.id = run_step.task_id and t.brain_id is not distinct from run_step.brain_id));

alter table worker_beat enable row level security;
create policy worker_beat_app    on worker_beat for all to hq_app    using (true) with check (true);
create policy worker_beat_ingest on worker_beat for all to hq_ingest
  using (worker in ('parser', 'fetcher')) with check (worker in ('parser', 'fetcher'));

alter table queue_item enable row level security;
create policy queue_item_app    on queue_item for all    to hq_app    using (true) with check (true);
-- A "sort" item is new and undecided, points at no claim, and names a record only of the Brain it is for.
create policy queue_item_ingest on queue_item for insert to hq_ingest
  with check (kind = 'sort' and state = 'open' and decision is null and decided_by is null and decided_at is null
              and claim_id is null
              and (brain_id is null or brain_id = (select public.current_brain()))
              and (record_id is null or exists (select 1 from public.record r
                                                 where r.id = queue_item.record_id and r.brain_id = queue_item.brain_id)));

-- A share link may note that it was opened: for its own link only, at the moment the database says, for a
-- section it may show or for none, and for a length of time that fits in a day.
alter table share_open add constraint share_open_seconds check (seconds is null or seconds between 0 and 86400);
alter table share_open enable row level security;
create policy share_open_app   on share_open for all    to hq_app   using (true) with check (true);
create policy share_open_share on share_open for insert to hq_share
  with check (link_id = (select public.share_link_id())
              and (section_code is null or section_code = any ((select public.share_sections())::text[])));

-- ---------- 11. grants: nothing unless listed ----------
revoke all on all tables in schema public from public;
-- No role but the owner makes temporary tables in this database.
do $$ begin execute format('revoke temporary on database %I from public', current_database()); end $$;
-- Functions start closed: the ones here, and the ones this account makes later. The functions of the two
-- extensions (pgcrypto, pg_trgm) belong to the server's own account and stay open: they hold no data.
alter default privileges revoke execute on functions from public;
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_catalog.pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and not exists (select from pg_catalog.pg_depend d
                               where d.classid = 'pg_catalog.pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e') loop
    execute format('revoke execute on function %s from public', f);
  end loop;
end $$;

-- the access service
grant select, insert, update on record, passage, thing, claim, claim_tie, section_summary to hq_app;
grant select, insert, update on person, task, worker_beat, worker_card, worker_switch, model_route, model_price,
                                budget, queue_item, share_link, session to hq_app;
grant select, insert on brain to hq_app;
grant update (slug, name, state, sector, next_meeting, summary) on brain to hq_app;   -- a Brain's kind never changes: its sections hang on it
grant delete on worker_beat to hq_app;
grant select on section, question to hq_app;
grant select, insert on run_step, share_open, audit to hq_app;          -- rows are only ever added
grant usage on all sequences in schema public to hq_app;
grant execute on function current_brain(), section_floor(uuid, text) to hq_app;

-- the record service
grant select, insert, update on record, passage to hq_ingest;
grant select (id, kind, slug, name, state) on brain to hq_ingest;
grant select on section, question to hq_ingest;
grant select on task to hq_ingest;                                       -- its own workers' tasks only (task_ingest)
grant update (state, wake_at, attempts, lease_until, handover) on task to hq_ingest;   -- the lease and the result
grant insert on run_step to hq_ingest;                                   -- no read
grant select, insert, update, delete on worker_beat to hq_ingest;        -- its own workers' beats only
grant insert on queue_item to hq_ingest;                                 -- kind 'sort' only
grant execute on function current_brain() to hq_ingest;

-- a share link
grant select (id, brain_id, kind, about_id, to_id, relation, section_code, question_code, short, body, grade, likelihood, seen_by, origin,
              record_id, passage_id, due, state, replaces, created_at, true_from, true_to, date_basis, sensitivity) on claim to hq_share;
grant select (id, brain_id, kind, origin, title, url, lang, pages, doc_kind, doc_date, doc_date_basis, fetched_at, sensitivity) on record to hq_share;
grant select (id, brain_id, record_id, page, start_char, end_char, body, context, sensitivity) on passage to hq_share;
grant select (id, brain_id, kind, name, aliases, section_code, sensitivity) on thing to hq_share;
grant select (id, slug, name) on brain to hq_share;
grant select on section, question to hq_share;
grant insert (link_id, section_code, seconds) on share_open to hq_share;   -- not "at": the database writes the moment
grant execute on function share_link_id(), share_brain(), share_brain_kind(), share_sections() to hq_share;

-- erase: read and delete knowledge rows, and write down that it did. It adds and changes nothing.
grant select, delete on record, passage, thing, claim, claim_tie, section_summary to hq_maint;
grant select on person, brain, section, question to hq_maint;
grant insert on audit to hq_maint;
grant usage on sequence audit_id_seq to hq_maint;
