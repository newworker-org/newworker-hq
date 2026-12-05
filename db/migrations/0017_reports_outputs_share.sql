-- 0017: reports, outputs and the share link with a code (v1 contracts, C4, C9 and C11; approved by esad on
-- 5 Dec 2026, 7:39 PM Istanbul).
--
-- What this file does:
--   1. report, report_claim (C4): a written report at three levels (brain, group, thing), with the claims the
--      writer saw. Built like answer and answer_fact (0006, 0010): the level is the database's work, worked out
--      from every linked claim (cited or only seen), their areas' floors and the claims' later changes. Code never
--      writes it. A frozen report cannot change its body or its links. A room edition (room = true) may link only
--      claims that a share link may read today, and has no people line.
--   2. output, output_claim (C9): a made thing (the deck), with its own level, built the same way.
--   3. The share link (C11): a code beside the token, tries and a lock, the approved room report it shows, and
--      the functions that make all of it hold in the database: nothing is read unless both the token and the code
--      match; a wrong code counts; ten lock the link; five days more keep the same address and are audited; the
--      link's own room report and the trimmed company card come through functions.
--
-- Two settings carry who is asking a share function, each for one transaction only (0002 names the first):
--   hq.share_token_sha256  the SHA-256 of the link's token
--   hq.share_code_sha256   the SHA-256 of the code the visitor typed (new here). Set like the token's.
--
-- A link made before this file has no code, so it reads nothing until a person makes it a code. That is on purpose.
--
-- Errors named here: 23514 (a check said no) for every refusal of a report, an output or a link; the room
-- rules and the frozen rule use it too.
--
-- This file names sealed tables and works with their rows. A migration that does must say so first.
set local hq.all_brains = 'on';

-- ---------- 1. what a share link may read of one claim, today ----------
-- One rule, said once: level 2 or lower, live, checked or confirmed, for the room, in an area that is not ours only and
-- whose floor is 2 or lower. It is the claim rule of a share link (0002, 0006) without the link's own list of
-- sections. Runs as the writer, so it sees the writer's Brain.
create function claim_room_ok(of_brain uuid, of_claim uuid) returns boolean language sql stable
  set search_path = pg_catalog, public, pg_temp as $$
  select exists (
    select from public.claim c
      join public.brain b on b.id = c.brain_id
      join public.section s on s.brain_kind = b.kind and s.code = c.section_code
     where c.brain_id = of_brain and c.id = of_claim
       and c.sensitivity <= 2 and c.state = 'live' and c.trust in ('checked', 'confirmed') and c.seen_by = 'room'
       and not s.us_only and s.sensitivity_floor <= 2)
$$;
grant execute on function claim_room_ok(uuid, uuid) to hq_app;

-- ---------- 2. reports ----------
-- scope: the whole Brain, a group (a type: scope_key is its key) or one thing (scope_key is its id). A report of the
-- whole Brain has scope_key ''. "body" is one form, { lead, notable[], people[], changed[], gaps[], next[] }, each
-- line { text, claims: uuid[] }. Every claim named in the body must be a row of report_claim: a deferred check holds
-- it at the end of the transaction, because an id inside JSON has no key of its own.
-- "room" is the prospect's edition: scope brain only, never changed once written.
create table report (
  id           uuid primary key default gen_random_uuid(),
  brain_id     uuid not null references brain (id),
  scope        text not null check (scope in ('brain', 'group', 'thing')),
  scope_key    text not null default '',
  edition      int not null check (edition >= 1),
  room         boolean not null default false,
  body         jsonb not null,
  sensitivity  smallint not null constraint report_level check (sensitivity between 1 and 4),
  frozen       boolean not null default false,
  written_by   text not null,
  written_at   timestamptz not null default now(),
  constraint report_brain_id_key unique (brain_id, id),
  constraint report_one_edition unique (brain_id, scope, scope_key, room, edition),
  constraint report_body_is_object check (jsonb_typeof(body) = 'object'),
  constraint report_scope_key check ((scope = 'brain') = (scope_key = '')),
  constraint report_room_is_brain check (not room or scope = 'brain'),
  constraint report_room_has_no_people check (not room or coalesce(body -> 'people' = '[]'::jsonb, false)),
  constraint report_written_by check (written_by <> '')
);

-- Every claim the writer saw, cited or not. The report's level is the highest of them.
create table report_claim (
  report_id  uuid not null,
  brain_id   uuid not null,
  claim_id   uuid not null,
  used       boolean not null,
  primary key (report_id, claim_id),
  constraint report_claim_report_same_brain foreign key (brain_id, report_id) references report (brain_id, id),
  constraint report_claim_claim_same_brain  foreign key (brain_id, claim_id)  references claim (brain_id, id)
);
create index report_claim_claim on report_claim (claim_id);
create index report_latest on report (brain_id, scope, scope_key, room, edition desc);

-- ---------- 3. outputs: the deck ----------
-- Drawn in the access service from HTML the deck worker wrote, kept under brains/<brain id>/out/<output id>.pdf.
-- Approved in the Queue before it is shared. Its level is worked out like a report's.
create table output (
  id           uuid primary key default gen_random_uuid(),
  brain_id     uuid not null references brain (id),
  task_id      uuid,
  kind         text not null check (kind in ('deck')),
  title        text not null,
  version      int not null default 1 check (version >= 1),
  storage_key  text,
  sensitivity  smallint not null constraint output_level check (sensitivity between 1 and 4),
  state        text not null default 'draft' check (state in ('draft', 'approved', 'sent')),
  approved_by  uuid references person (id),
  created_at   timestamptz not null default now(),
  constraint output_brain_id_key unique (brain_id, id),
  constraint output_task_same_brain foreign key (brain_id, task_id) references task (brain_id, id),
  constraint output_approved_by_person check (state = 'draft' or approved_by is not null),
  constraint output_title check (title <> '')
);
create table output_claim (
  output_id  uuid not null,
  brain_id   uuid not null,
  claim_id   uuid not null,
  used       boolean not null,
  primary key (output_id, claim_id),
  constraint output_claim_output_same_brain foreign key (brain_id, output_id) references output (brain_id, id),
  constraint output_claim_claim_same_brain  foreign key (brain_id, claim_id)  references claim (brain_id, id)
);
create index output_claim_claim on output_claim (claim_id);

-- ---------- 4. the level of a report and of an output, worked out ----------
-- The highest of: every linked claim's level, and the floor of every linked claim's area. A claim that cannot be
-- seen counts as level 4, as in answer_level (0006). The claims are read "for share", for the reason 0002 gives at
-- section_floor. A report and an output with no link yet are level 1; the statement trigger below raises them at
-- the statement that adds the links.
create function report_level() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  from_claims smallint;
  seen        int;
  named       int;
begin
  select count(*) into named from public.report_claim l where l.report_id = new.id;
  select coalesce(max(x.level), 1), count(*) into from_claims, seen
    from (select greatest(c.sensitivity, public.section_floor(c.brain_id, c.section_code)) as level
            from public.report_claim l join public.claim c on c.id = l.claim_id
           where l.report_id = new.id for share of c) x;
  if seen < named then from_claims := 4; end if;
  new.sensitivity := from_claims;
  return new;
end $$;
create trigger report_level before insert or update on report
  for each row execute function report_level();

create function output_level() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  from_claims smallint;
  seen        int;
  named       int;
begin
  select count(*) into named from public.output_claim l where l.output_id = new.id;
  select coalesce(max(x.level), 1), count(*) into from_claims, seen
    from (select greatest(c.sensitivity, public.section_floor(c.brain_id, c.section_code)) as level
            from public.output_claim l join public.claim c on c.id = l.claim_id
           where l.output_id = new.id for share of c) x;
  if seen < named then from_claims := 4; end if;
  new.sensitivity := from_claims;
  return new;
end $$;
create trigger output_level before insert or update on output
  for each row execute function output_level();

-- Links added to a report or an output raise it at once. Once per statement, as 0010 does for answers: each report
-- named by the statement is touched once, after it.
create function report_links_added() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  update public.report r set sensitivity = r.sensitivity
   where (r.brain_id, r.id) in (select distinct n.brain_id, n.report_id from report_links_new n);
  return null;
end $$;
create trigger report_links_added after insert on report_claim
  referencing new table as report_links_new for each statement execute function report_links_added();
create trigger report_links_changed after update on report_claim
  referencing new table as report_links_new for each statement execute function report_links_added();

create function output_links_added() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  update public.output o set sensitivity = o.sensitivity
   where (o.brain_id, o.id) in (select distinct n.brain_id, n.output_id from output_links_new n);
  return null;
end $$;
create trigger output_links_added after insert on output_claim
  referencing new table as output_links_new for each statement execute function output_links_added();
create trigger output_links_changed after update on output_claim
  referencing new table as output_links_new for each statement execute function output_links_added();

-- A claim whose level or state changes moves the reports and outputs that saw it. It runs as whoever changed the
-- claim, as claim_level_moves_answers does (0006).
create function claim_moves_reports() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  update public.report r set sensitivity = r.sensitivity
   where r.id in (select l.report_id from public.report_claim l where l.claim_id = new.id);
  update public.output o set sensitivity = o.sensitivity
   where o.id in (select l.output_id from public.output_claim l where l.claim_id = new.id);
  return null;
end $$;
create trigger claim_moves_reports after update on claim
  for each row when (old.sensitivity is distinct from new.sensitivity or old.state is distinct from new.state)
  execute function claim_moves_reports();

-- ---------- 5. frozen, and the room edition ----------
-- A report is never written frozen: it is written, linked, then frozen. Once frozen it stays as it is: its body, its
-- links, its words and its freeze. Only its level may still rise. A room edition is never changed into or out of a room
-- edition, and may be frozen only while every claim it links is still one a share link may read.
create function report_guard() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  bad int;
begin
  if tg_op = 'INSERT' then
    if new.frozen then
      raise exception 'a report is written first and frozen after: it cannot be inserted frozen' using errcode = '23514';
    end if;
    return new;
  end if;
  if (new.brain_id, new.scope, new.scope_key, new.edition, new.room)
     is distinct from (old.brain_id, old.scope, old.scope_key, old.edition, old.room) then
    raise exception 'report %: its Brain, scope, edition and room never change', old.id using errcode = '23514';
  end if;
  if old.frozen and (new.body, new.frozen, new.written_by, new.written_at)
     is distinct from (old.body, old.frozen, old.written_by, old.written_at) then
    raise exception 'report % is frozen: its body cannot change', old.id using errcode = '23514';
  end if;
  if new.frozen and not old.frozen and new.room then
    select count(*) into bad from public.report_claim l
     where l.report_id = new.id and not public.claim_room_ok(l.brain_id, l.claim_id);
    if bad > 0 then
      raise exception 'report %: a room edition may be frozen only when every claim it links can be read through a share link today (% cannot)', new.id, bad
        using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger report_guard before insert or update on report
  for each row execute function report_guard();

-- The links of a report. A frozen report's links never change (the erase right, which removes a whole Brain, may delete
-- them). A link is never moved to another report or claim. A room edition links only claims a share link may read today.
create function report_claim_guard() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  of_report public.report%rowtype;
begin
  if tg_op = 'DELETE' then
    if current_user = 'hq_maint' then return old; end if;
    select * into of_report from public.report r where r.id = old.report_id and r.brain_id = old.brain_id;
    if found and of_report.frozen then
      raise exception 'report % is frozen: its links cannot change', old.report_id using errcode = '23514';
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and (new.report_id, new.brain_id, new.claim_id) is distinct from (old.report_id, old.brain_id, old.claim_id) then
    raise exception 'a link of a report is never moved to another report or claim' using errcode = '23514';
  end if;
  select * into of_report from public.report r where r.id = new.report_id and r.brain_id = new.brain_id;
  if not found then
    return new;     -- the key report_claim_report_same_brain refuses the row
  end if;
  if of_report.frozen then
    raise exception 'report % is frozen: its links cannot change', new.report_id using errcode = '23514';
  end if;
  if of_report.room and not public.claim_room_ok(new.brain_id, new.claim_id) then
    raise exception 'report % is a room edition: it may link only claims that a share link may read today', new.report_id
      using errcode = '23514';
  end if;
  return new;
end $$;
create trigger report_claim_guard before insert or update or delete on report_claim
  for each row execute function report_claim_guard();

-- At the end of the transaction every claim named in a report's body is one of its links. An id in JSON has no key of
-- its own, so this is its key. Every "claims" list anywhere in the body counts.
create function report_cites_linked() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  lost int;
begin
  if exists (select from jsonb_path_query(new.body, '$.**.claims') c where jsonb_typeof(c) <> 'array') then
    raise exception 'report %: every "claims" in its body is a list of claim ids', new.id using errcode = '23514';
  end if;
  select count(*) into lost
    from (select distinct e.v
            from jsonb_path_query(new.body, '$.**.claims') c, jsonb_array_elements_text(c) e (v)) cited
   where not exists (select from public.report_claim l
                      where l.report_id = new.id and l.brain_id = new.brain_id and l.claim_id::text = cited.v);
  if lost > 0 then
    raise exception 'report %: its body names % claim(s) that are not among its links', new.id, lost using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger report_cites_linked after insert or update of body on report
  deferrable initially deferred for each row execute function report_cites_linked();

-- An output's links follow the same rule: the same Brain by key, never moved.
create function output_claim_guard() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and (new.output_id, new.brain_id, new.claim_id) is distinct from (old.output_id, old.brain_id, old.claim_id) then
    raise exception 'a link of an output is never moved to another output or claim' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger output_claim_guard before update on output_claim
  for each row execute function output_claim_guard();

-- ---------- 6. the seal, exactly as 0002 part 9 and 0006 ----------
do $$
declare t text;
begin
  foreach t in array array['report', 'report_claim', 'output', 'output_claim'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('create policy %I on public.%I for all to hq_app using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()))', t || '_app', t);
    execute format('create policy %I on public.%I for select to hq_maint using (true)', t || '_maint', t);
    execute format('create policy %I on public.%I for delete to hq_maint using (true)', t || '_maint_erase', t);
    execute format('create policy %I on public.%I for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', t || '_owner', t, current_user);
  end loop;
end $$;
-- The access service reads, adds and changes them in the Brain it named. It never deletes.
-- The erase rights read and delete them. The record service and a share link get nothing: a link reads a room
-- report only through share_room_report() below.
grant select, insert, update on report, report_claim, output, output_claim to hq_app;
grant select, delete on report, report_claim, output, output_claim to hq_maint;

-- ---------- 7. the share link: a code, tries, a lock, and its room report ----------
alter table share_link add column code_sha256 text;
alter table share_link add column report_id   uuid;
alter table share_link add column tries       int not null default 0 check (tries >= 0);
alter table share_link add column locked_at   timestamptz;
alter table share_link add constraint share_link_report_same_brain foreign key (brain_id, report_id) references report (brain_id, id);
alter table share_link add constraint share_link_code_not_empty check (code_sha256 is null or code_sha256 <> '');

-- The report a link shows is its Brain's frozen room edition. Read as the writer, who names the Brain: a report that
-- the writer cannot see is refused.
create function share_link_report_is_room() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.report_id is not null and not exists (
       select from public.report r where r.brain_id = new.brain_id and r.id = new.report_id and r.room and r.frozen) then
    raise exception 'a share link shows only a frozen room edition of its own Brain' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger share_link_report_is_room before insert or update of report_id, brain_id on share_link
  for each row execute function share_link_report_is_room();

-- The four functions of 0002 now ask for the code too. A link with no code, a wrong code or a lock reads nothing.
-- Same bodies as before, one more condition. They run as their owner and return ids, a kind and section letters only.
create or replace function share_link_id() returns uuid language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select l.id from public.share_link l join public.brain b on b.id = l.brain_id
   where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
     and l.code_sha256 = nullif(current_setting('hq.share_code_sha256', true), '') and l.locked_at is null
     and l.revoked_at is null and l.expires_at > clock_timestamp() and b.state <> 'archived'
$$;
create or replace function share_brain() returns uuid language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select l.brain_id from public.share_link l join public.brain b on b.id = l.brain_id
   where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
     and l.code_sha256 = nullif(current_setting('hq.share_code_sha256', true), '') and l.locked_at is null
     and l.revoked_at is null and l.expires_at > clock_timestamp() and b.state <> 'archived'
$$;
create or replace function share_brain_kind() returns text language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select b.kind from public.share_link l join public.brain b on b.id = l.brain_id
   where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
     and l.code_sha256 = nullif(current_setting('hq.share_code_sha256', true), '') and l.locked_at is null
     and l.revoked_at is null and l.expires_at > clock_timestamp() and b.state <> 'archived'
$$;
create or replace function share_sections() returns text[] language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(array_agg(s.code), '{}'::text[])
    from public.share_link l
    join public.brain b on b.id = l.brain_id
    join public.section s on s.brain_kind = b.kind and s.code = any (l.sections)
   where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
     and l.code_sha256 = nullif(current_setting('hq.share_code_sha256', true), '') and l.locked_at is null
     and l.revoked_at is null and l.expires_at > clock_timestamp() and b.state <> 'archived'
     and not s.us_only and s.sensitivity_floor <= 2
$$;

-- The visitor types the code. This is the only place a wrong code is counted, because the functions above are
-- read-only (a row rule asks them, many times a request). It answers:
--   'ok'      the token and the code match and the link is open
--   'wrong'   the link is open, the code is not its code: one more try is counted
--   'locked'  ten wrong codes were counted (this one, or before): nothing reads, ever
--   'none'    no open link has this token (wrong, expired, revoked, or its Brain is archived)
-- It must run in a transaction of its own that is committed also when the answer is 'wrong', or the try is lost.
-- It runs as its owner: the guest account cannot read or change share_link. The row is locked while it counts.
create function share_unlock() returns text language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  link   public.share_link%rowtype;
  typed  text := nullif(current_setting('hq.share_code_sha256', true), '');
begin
  select l.* into link from public.share_link l join public.brain b on b.id = l.brain_id
   where l.token_sha256 = nullif(current_setting('hq.share_token_sha256', true), '')
     and l.revoked_at is null and l.expires_at > clock_timestamp() and b.state <> 'archived'
   for update of l;
  if not found then return 'none'; end if;
  if link.locked_at is not null then return 'locked'; end if;
  if link.code_sha256 is not null and link.code_sha256 = typed then return 'ok'; end if;
  update public.share_link l set tries = l.tries + 1,
         locked_at = case when l.tries + 1 >= 10 then clock_timestamp() end
   where l.id = link.id returning l.locked_at into link.locked_at;
  return case when link.locked_at is not null then 'locked' else 'wrong' end;
end $$;

-- "5 gün uzat": the link keeps its address, its token and its code; only its end moves, five days further than it
-- stands (or than now, if it has already run out). An audit line says who and from when to when. A revoked link
-- cannot be extended. Called by the access service, for the person who pressed the button. It runs as its owner,
-- because the access service has no right to write expires_at (see the column rights below): this is the only way
-- the end of a link moves, and it always leaves its audit line.
create function share_extend(of_link uuid, by_person uuid) returns timestamptz language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  was timestamptz;
  later timestamptz;
begin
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

-- The link's own frozen room edition, as one JSON object { id, edition, written_at, body }, or null. Null when the link
-- is not open, shows no report, or any claim the report links is no longer one this link may read today (level 2 or
-- lower, live, checked or confirmed, for the room, in a section the link lists that is not ours only). It runs as its
-- owner and reads only the link's own report and the claims that report links, then puts hq.all_brains back.
create function share_room_report() returns jsonb language plpgsql volatile security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before   text := coalesce(current_setting('hq.all_brains', true), '');
  link     uuid := public.share_link_id();
  listed   text[] := public.share_sections();
  found_r  public.report%rowtype;
  answer   jsonb;
begin
  if link is null then return null; end if;
  perform set_config('hq.all_brains', 'on', true);
  select r.* into found_r from public.share_link l join public.report r on r.brain_id = l.brain_id and r.id = l.report_id
   where l.id = link and r.room and r.frozen and r.sensitivity <= 2;
  if found and not exists (
       select from public.report_claim rc
         join public.claim c on c.brain_id = rc.brain_id and c.id = rc.claim_id
         join public.brain b on b.id = c.brain_id
         join public.section s on s.brain_kind = b.kind and s.code = c.section_code
        where rc.report_id = found_r.id
          and not (c.sensitivity <= 2 and c.state = 'live' and c.trust in ('checked', 'confirmed') and c.seen_by = 'room'
                   and not s.us_only and s.sensitivity_floor <= 2 and c.section_code = any (listed))) then
    answer := jsonb_build_object('id', found_r.id, 'edition', found_r.edition, 'written_at', found_r.written_at, 'body', found_r.body);
  end if;
  perform set_config('hq.all_brains', before, true);
  return answer;
end $$;

-- The company card for the link: its title, its tags, and the groups "shape", "what" and "run" (Biçim, Ne yapar,
-- Nasıl çalışır), in the card's own order. Never "who" (Kim: it can name people), never "for_us", never the voice.
-- Null when the link is not open or the Brain has no card.
create function share_card() returns jsonb language plpgsql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  of_brain uuid := public.share_brain();
  c        jsonb;
begin
  if of_brain is null then return null; end if;
  select b.card into c from public.brain b where b.id = of_brain;
  if c is null then return null; end if;
  return jsonb_build_object(
    'title', c -> 'title',
    'tags', case when jsonb_typeof(c -> 'tags') = 'array' then c -> 'tags' else '[]'::jsonb end,
    'groups', case when jsonb_typeof(c -> 'groups') = 'array' then
        coalesce((select jsonb_agg(g.v order by g.n) from jsonb_array_elements(c -> 'groups') with ordinality g (v, n)
                   where g.v ->> 'key' in ('shape', 'what', 'run')), '[]'::jsonb)
      else '[]'::jsonb end);
end $$;

-- A guest gets the four functions of 0002 (kept by "create or replace"), and these three. Nothing else.
grant execute on function share_unlock(), share_room_report(), share_card() to hq_share;
-- The access service makes the code, the link and the extension.
grant execute on function share_extend(uuid, uuid) to hq_app;

-- The access service may no longer write a share link at will. 0002 gave it update on every column; the counting
-- of wrong codes (share_unlock) and the extension (share_extend, with its audit line) run as their owner, so the
-- columns they write are not the access service's to write. What it keeps: revoked_at (a person revokes a link),
-- sections, allow_flags, allow_answers and report_id (what the link shows; report_id is held by its own trigger).
-- Not in the grant: id, brain_id, token_sha256, code_sha256, expires_at, tries, locked_at, created_by, created_at.
-- Insert stays: the access service makes the link, its token and its code.
revoke update on share_link from hq_app;
grant update (revoked_at, sections, allow_flags, allow_answers, report_id) on share_link to hq_app;
