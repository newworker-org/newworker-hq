set local hq.all_brains = 'on';
-- 0022 (contract PR 2, part 5): big files, in parts; a drop with its own row; page ranges joined into one record;
-- page and position on passages; where masked personal data is marked; a batch summary.
--
-- What holds:
-- 1. batch, upload, upload_part: a drop, each file of it, and the parts of a big file. Sealed like every knowledge table.
-- 2. record_part and passage.part: a long document read as page ranges that are joined into one record (F2).
--    The record service may queue one task for a part, in exactly the shape of the policy task_ingest_part.
-- 3. passage.page_last, page_char: where a passage stands in the original file. The share account reads neither.
-- 4. passage.pii: the spans of masked personal data. A passage with a span is level 3 or more; a fact on it is too.
-- 5. report scope 'batch' (the summary of a drop), record.summary (one line on a file).
-- 6. tally keys for uploads and for personal data.

-- ---------- 1. batch, upload, upload_part ----------
create table batch (
  id        uuid primary key,
  brain_id  uuid not null references brain (id),
  hint      text constraint batch_hint check (char_length(hint) <= 200),
  files     int,
  bytes     bigint,
  pages     int,
  made_by   uuid references person (id),
  made_at   timestamptz not null default now(),
  constraint batch_brain_id_key unique (brain_id, id)
);
create index batch_brain on batch (brain_id, made_at desc);

create table upload (
  id             uuid primary key default gen_random_uuid(),
  brain_id       uuid not null references brain (id),
  batch_id       uuid not null,
  name           text not null constraint upload_name check (char_length(name) between 1 and 255 and name !~ '[\x01-\x1f\x7f]'),
  path           text not null default '' constraint upload_path check (char_length(path) <= 1000),
  bytes          bigint not null constraint upload_bytes check (bytes between 0 and 2147483648),
  last_modified  timestamptz,
  sha256         text constraint upload_sha256 check (sha256 ~ '^[0-9a-f]{64}$'),
  doc_kind       text check (doc_kind in ('transcript')),
  how            text not null check (how in ('one_call', 'parts')),
  storage_key    text,
  r2_upload_id   text,
  part_bytes     int,
  parts          int,
  state          text not null default 'sending' check (state in ('sending', 'kept', 'seen', 'refused', 'aborted', 'failed')),
  reason         text check (reason in ('cap', 'no_room', 'paused', 'brain_archived', 'model_down', 'provider_refused', 'maybe_billed', 'timeout', 'bad_reply', 'tool_errors', 'robots', 'never_listed', 'never_load', 'refused_address', 'credentials_in_address', 'network_error', 'http_error', 'too_many_redirects', 'not_text_or_pdf', 'encoded', 'too_large', 'duplicate', 'seen', 'no_text', 'needs_ocr', 'password', 'damaged', 'unsupported', 'hash_mismatch', 'moved', 'other')),
  record_id      uuid,
  made_by        uuid references person (id),
  made_at        timestamptz not null default now(),
  ended_at       timestamptz,
  constraint upload_brain_id_key unique (brain_id, id),
  constraint upload_batch_id_same_brain foreign key (brain_id, batch_id) references batch (brain_id, id),
  constraint upload_record_id_same_brain foreign key (brain_id, record_id) references record (brain_id, id),
  -- A kept or seen file points at its record. A refused or failed one says why.
  constraint upload_record_when_kept check (state not in ('kept', 'seen') or record_id is not null),
  constraint upload_reason_when_refused check (state not in ('refused', 'failed') or reason is not null),
  constraint upload_ended check (state = 'sending' or ended_at is not null),
  -- A parts upload names its R2 upload, its stored file, its part size and its count of parts. A one-call upload has none of them.
  constraint upload_parts_hold check (
    (how = 'parts' and storage_key is not null and r2_upload_id is not null and part_bytes = 8388608
       and parts = ceil(bytes::numeric / 8388608)::int and parts >= 1)
    or (how = 'one_call' and r2_upload_id is null and part_bytes is null and parts is null))
);
create index upload_batch on upload (brain_id, batch_id, made_at, id);
create index upload_open on upload (made_at) where state = 'sending';

create table upload_part (
  brain_id   uuid not null references brain (id),
  upload_id  uuid not null,
  n          int not null check (n between 1 and 10000),
  bytes      int not null check (bytes > 0),
  etag       text not null,
  at         timestamptz not null default now(),
  primary key (upload_id, n),
  constraint upload_part_upload_same_brain foreign key (brain_id, upload_id) references upload (brain_id, id)
);

-- ---------- 2. record_part ----------
create table record_part (
  brain_id    uuid not null references brain (id),
  record_id   uuid not null,
  n           smallint not null check (n >= 0),
  page_from   int not null check (page_from >= 1),
  page_to     int not null,
  state       text not null default 'queued' check (state in ('queued', 'parsed', 'needs_ocr', 'failed')),
  text_key    text,
  chars       int,
  reason      text check (reason in ('cap', 'no_room', 'paused', 'brain_archived', 'model_down', 'provider_refused', 'maybe_billed', 'timeout', 'bad_reply', 'tool_errors', 'robots', 'never_listed', 'never_load', 'refused_address', 'credentials_in_address', 'network_error', 'http_error', 'too_many_redirects', 'not_text_or_pdf', 'encoded', 'too_large', 'duplicate', 'seen', 'no_text', 'needs_ocr', 'password', 'damaged', 'unsupported', 'hash_mismatch', 'moved', 'other')),
  task_id     uuid,
  updated_at  timestamptz not null default now(),
  primary key (record_id, n),
  constraint record_part_range check (page_to >= page_from and page_to - page_from < 50),
  constraint record_part_record_same_brain foreign key (brain_id, record_id) references record (brain_id, id),
  constraint record_part_task_same_brain foreign key (brain_id, task_id) references task (brain_id, id)
);

-- The seal for the four new tables.
do $$
declare t text;
begin
  foreach t in array array['batch', 'upload', 'upload_part', 'record_part'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('create policy %I on public.%I for all to hq_app using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()))', t || '_app', t);
    execute format('create policy %I on public.%I for select to hq_maint using (true)', t || '_maint', t);
    execute format('create policy %I on public.%I for delete to hq_maint using (true)', t || '_maint_erase', t);
    execute format('create policy %I on public.%I for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', t || '_owner', t, current_user);
    execute format('grant select on public.%I to hq_maint', t);
    execute format('grant delete on public.%I to hq_maint', t);
  end loop;
end $$;
-- A drop's hint can change after the drop is made; nothing else of it does.
grant select, insert on batch to hq_app;
grant update (hint) on batch to hq_app;
grant select, insert, update on upload, upload_part to hq_app;
-- The record service reads and writes the parts of the files it reads, in its named Brain only. hq_app only reads them.
drop policy record_part_app on record_part;
create policy record_part_app on record_part for select to hq_app using (brain_id = (select public.current_brain()));
create policy record_part_ingest on record_part for all to hq_ingest
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
grant select on record_part to hq_app;
grant select, insert, update on record_part to hq_ingest;

-- ---------- 3. passage: part, page_last, page_char, pii ----------
alter table passage add column part smallint;
alter table passage add column page_last int;
alter table passage add column page_char int;
alter table passage add column pii jsonb;
alter table passage add constraint passage_part foreign key (record_id, part) references record_part (record_id, n);
alter table passage add constraint passage_page_last check (page_last >= page);
alter table passage add constraint passage_page_char check (page_char >= 0);
alter table passage add constraint passage_pii_array check (pii is null or jsonb_typeof(pii) = 'array');
create index passage_part on passage (record_id, part) where part is not null;
-- The facts that rest on a passage are found by it when its level changes.
create index claim_passage on claim (passage_id) where passage_id is not null;

-- ---------- 4. personal data makes a passage level 3, and the facts on it ----------
create or replace function passage_inherit() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  of_brain uuid;
  of_level smallint;
  spans boolean := case when jsonb_typeof(new.pii) = 'array' then jsonb_array_length(new.pii) > 0 else false end;
begin
  select r.brain_id, r.sensitivity into of_brain, of_level from public.record r where r.id = new.record_id for share;
  if found then
    new.brain_id := of_brain;
    new.sensitivity := case when spans then greatest(of_level, 3) else of_level end;
  else
    -- No such record, or one in a Brain this role cannot see. The key passage_record_same_brain refuses the row.
    new.sensitivity := 4;
  end if;
  return new;
end $$;

create or replace function claim_level() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  from_record smallint := 2;       -- no record: our own thinking
  from_passage smallint := 1;
  from_things smallint;
  named       int;
  seen        int;
begin
  if new.record_id is not null then
    select r.sensitivity into from_record from public.record r where r.id = new.record_id for share;
    if not found then from_record := 4; end if;       -- the key claim_record_same_brain refuses the row
  end if;
  if new.passage_id is not null then
    select p.sensitivity into from_passage from public.passage p where p.id = new.passage_id for share;
    if not found then from_passage := 4; end if;      -- the key claim_passage_same_brain refuses the row
  end if;
  select coalesce(max(x.level), 1), count(*) into from_things, seen
    from (select t.sensitivity as level from public.thing t where t.id in (new.about_id, new.to_id) for share) x;
  named := (new.about_id is not null)::int
         + (new.to_id is not null and new.to_id is distinct from new.about_id)::int;
  if seen < named then from_things := 4; end if;      -- the keys claim_about/to_same_brain refuse the row
  new.sensitivity := greatest(
    from_record,
    from_passage,
    from_things,
    public.section_floor(new.brain_id, new.section_code),
    coalesce(new.sensitivity_stated, 1));
  return new;
end $$;

-- When a passage's level changes (its spans were written or cleared, or its record's level moved), the facts on it follow.
-- It runs once for a statement. The record service cannot change a fact, so the work runs as the owner.
create function passage_level_changed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  update public.claim c set sensitivity = c.sensitivity
    from passage_level_new n join passage_level_old o on o.id = n.id and o.sensitivity is distinct from n.sensitivity
   where c.passage_id = n.id;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger passage_level_changed after update on passage
  referencing old table as passage_level_old new table as passage_level_new
  for each statement execute function passage_level_changed();

-- ---------- 5. a batch summary, one line on a file ----------
alter table report drop constraint report_scope_check;
alter table report add constraint report_scope_check check (scope in ('brain', 'group', 'thing', 'batch'));
alter table report drop constraint report_scope_key;
alter table report add constraint report_scope_key check (
  ((scope = 'brain') = (scope_key = ''))
  and (scope <> 'batch' or scope_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'));
alter table record add column summary text constraint record_summary check (char_length(summary) <= 240);
-- The record service reads the columns it reads today and not the new one: its read right on record becomes a list of columns.
revoke select on record from hq_ingest;
grant select (id, brain_id, kind, origin, title, url, path, mime, bytes, pages, sha256, storage_key, text_key, lang, doc_kind,
              sensitivity, state, batch_id, sorted_by, sort_conf, created_by, fetched_at, meta, doc_date, doc_date_basis, file_date)
  on record to hq_ingest;

-- ---------- 6. the page-range task of the record service ----------
-- A part's task: the parser reads one range of one file. The chain cannot grow: its parent is a parser task of the same file
-- that is not a part itself. A second task for the same part is refused by task_one_part.
-- Its trigger is 'ask', not 'event': task_one_follow_up (0004, one 'event' child for each parent and worker) stays exactly as it
-- is, so the access service that is running while this migration is applied keeps working ('on conflict (parent_id, worker)
-- where trigger = ''event'' and parent_id is not null' still finds its index). A round's fetcher tasks use 'ask' for the same reason.
create unique index task_one_part on task (parent_id, (input ->> 'part'))
  where worker = 'parser' and input ? 'part';

-- The Reader is started once for a file, by the first parser task. follow_up_allowed (0004) took any parser task as a parent,
-- so with a part task as parent task_one_follow_up would have allowed one Reader for each part. A part task is no parent of a follow-up.
create or replace function follow_up_allowed(of_parent uuid, of_worker text) returns boolean
  language sql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
  select of_worker not in ('parser', 'fetcher')
     and exists (select 1 from public.task p
                  where p.id = of_parent and p.brain_id = public.current_brain() and p.worker in ('parser', 'fetcher')
                    and not (p.worker = 'parser' and p.input ? 'part'))
     and exists (select 1 from public.worker_card w
                  where w.worker = of_worker and w.status = 'current'
                    and jsonb_typeof(w.card -> 'starts_on') = 'array'
                    and (w.card -> 'starts_on') ?| array['record.parsed'])
$$;

create policy task_ingest_part on task for insert to hq_ingest with check (
  brain_id = (select public.current_brain())
  and worker = 'parser' and kind = 'intake' and trigger = 'ask' and state = 'queued'
  and jsonb_typeof(input) = 'object'
  and (input - 'record_id' - 'part') = '{}'::jsonb
  and jsonb_typeof(input -> 'record_id') = 'string'
  and jsonb_typeof(input -> 'part') = 'number'
  and exists (
    select 1 from record_part rp
     where rp.brain_id = task.brain_id
       and rp.record_id = case when (task.input ->> 'record_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                               then (task.input ->> 'record_id')::uuid end
       and rp.n = case when (task.input ->> 'part') ~ '^[0-9]{1,4}$' then (task.input ->> 'part')::int end)
  and parent_id is not null
  and exists (
    select 1 from task p
     where p.id = task.parent_id and p.brain_id = task.brain_id and p.worker = 'parser'
       and not (p.input ? 'part') and (p.input ->> 'record_id') = (task.input ->> 'record_id'))
  and budget_usd = 0 and spent_usd = 0 and held_usd = 0
  and asked_by is null and not dry_run and attempts = 0
  and lease_until is null and handover is null and dedupe is null);

-- ---------- 7. tally: uploads and personal data ----------
create function tally_upload_keys(u_state text, u_reason text) returns table (key text)
  language sql immutable parallel safe set search_path = pg_catalog, public, pg_temp as $$
  select 'upload:sent'
  union all select 'upload:sending' where u_state = 'sending'
  union all select 'upload:kept' where u_state = 'kept'
  union all select 'upload:seen' where u_state = 'seen'
  union all select 'upload:aborted' where u_state = 'aborted'
  union all select 'upload:failed' where u_state = 'failed'
  union all select 'upload:refused:' || u_reason where u_state = 'refused' and u_reason is not null
$$;

create or replace function tally_counts(of_brain uuid)
  returns table (brain_id uuid, batch_id uuid, key text, n bigint) language plpgsql security definer stable
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  return query
    select s.brain_id, s.batch_id, s.key, sum(s.n)::bigint
      from (
        select c.brain_id, case when k.in_batch then r.batch_id end as batch_id, k.key, 1::bigint as n
          from public.claim c
          left join public.record r on r.id = c.record_id
          left join public.thing t on t.id = c.about_id
          cross join lateral public.tally_claim_keys(c.state, c.trust, c.kind, c.section_code, c.change_kind,
                                                      r.batch_id is not null, t.type_key) k
         where c.brain_id = of_brain
        union all
        select r.brain_id, r.batch_id, k.key, k.n
          from public.record r
          cross join lateral public.tally_record_keys(r.batch_id, r.state, r.bytes, r.pages) k
         where r.brain_id = of_brain
        union all
        select t.brain_id, null::uuid, public.tally_thing_key(t.type_key, t.merged_into), 1::bigint
          from public.thing t where t.brain_id = of_brain
        union all
        select q.brain_id, k.batch_id, k.key, 1::bigint
          from public.queue_item q
          cross join lateral public.tally_queue_keys(q.state, q.kind, q.decision, q.payload) k
         where q.brain_id = of_brain
        union all
        select u.brain_id, u.batch_id, k.key, 1::bigint
          from public.upload u
          cross join lateral public.tally_upload_keys(u.state, u.reason) k
         where u.brain_id = of_brain
        union all
        select p.brain_id, r.batch_id, 'pii', 1::bigint
          from public.passage p join public.record r on r.id = p.record_id
         where p.brain_id = of_brain and r.batch_id is not null
           and case when jsonb_typeof(p.pii) = 'array' then jsonb_array_length(p.pii) > 0 else false end) s
     where s.key ~ '^[a-z_]+(:[A-Za-z0-9_-]+)*$'
     group by s.brain_id, s.batch_id, s.key
    having sum(s.n) > 0;
  perform set_config('hq.all_brains', before, true);
end $$;

-- A file that changes batch also moves the 'pii' count of its passages.
create or replace function tally_records_changed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(y.brain_id), array_agg(y.batch_id), array_agg(y.key), array_agg(y.d))
    from (select x.brain_id, x.batch_id, x.key, sum(x.d)::bigint as d
            from (select r.brain_id, r.batch_id, k.key, -k.n as d
                    from tally_old_records r
                    cross join lateral public.tally_record_keys(r.batch_id, r.state, r.bytes, r.pages) k
                  union all
                  select r.brain_id, r.batch_id, k.key, k.n
                    from tally_new_records r
                    cross join lateral public.tally_record_keys(r.batch_id, r.state, r.bytes, r.pages) k
                  union all
                  select c.brain_id, o.batch_id, k.key, -1
                    from tally_old_records o
                    join tally_new_records n on n.id = o.id and n.batch_id is distinct from o.batch_id
                    join public.claim c on c.record_id = o.id
                    left join public.thing t on t.id = c.about_id
                    cross join lateral public.tally_claim_keys(c.state, c.trust, c.kind, c.section_code, c.change_kind,
                                                                o.batch_id is not null, t.type_key) k
                   where k.in_batch and o.batch_id is not null
                  union all
                  select c.brain_id, n.batch_id, k.key, 1
                    from tally_old_records o
                    join tally_new_records n on n.id = o.id and n.batch_id is distinct from o.batch_id
                    join public.claim c on c.record_id = o.id
                    left join public.thing t on t.id = c.about_id
                    cross join lateral public.tally_claim_keys(c.state, c.trust, c.kind, c.section_code, c.change_kind,
                                                                n.batch_id is not null, t.type_key) k
                   where k.in_batch and n.batch_id is not null
                  union all
                  -- the passages with personal data of a file that left a batch (minus) and entered one (plus)
                  select p.brain_id, o.batch_id, 'pii', -1
                    from tally_old_records o
                    join tally_new_records n on n.id = o.id and n.batch_id is distinct from o.batch_id
                    join public.passage p on p.record_id = o.id
                   where o.batch_id is not null
                     and case when jsonb_typeof(p.pii) = 'array' then jsonb_array_length(p.pii) > 0 else false end
                  union all
                  select p.brain_id, n.batch_id, 'pii', 1
                    from tally_old_records o
                    join tally_new_records n on n.id = o.id and n.batch_id is distinct from o.batch_id
                    join public.passage p on p.record_id = o.id
                   where n.batch_id is not null
                     and case when jsonb_typeof(p.pii) = 'array' then jsonb_array_length(p.pii) > 0 else false end) x
           group by x.brain_id, x.batch_id, x.key
          having sum(x.d) <> 0) y;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;

-- Uploads.
create function tally_uploads_added() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(x.brain_id), array_agg(x.batch_id), array_agg(x.key), array_agg(x.d))
    from (select u.brain_id, u.batch_id, k.key, count(*)::bigint as d
            from tally_new_uploads u cross join lateral public.tally_upload_keys(u.state, u.reason) k
           group by 1, 2, 3) x;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_uploads_added after insert on upload
  referencing new table as tally_new_uploads for each statement execute function tally_uploads_added();

create function tally_uploads_erased() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(x.brain_id), array_agg(x.batch_id), array_agg(x.key), array_agg(-x.d))
    from (select u.brain_id, u.batch_id, k.key, count(*)::bigint as d
            from tally_old_uploads u cross join lateral public.tally_upload_keys(u.state, u.reason) k
           group by 1, 2, 3) x;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_uploads_erased after delete on upload
  referencing old table as tally_old_uploads for each statement execute function tally_uploads_erased();

create function tally_uploads_changed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(y.brain_id), array_agg(y.batch_id), array_agg(y.key), array_agg(y.d))
    from (select x.brain_id, x.batch_id, x.key, sum(x.d)::bigint as d
            from (select u.brain_id, u.batch_id, k.key, -1 as d
                    from tally_old_uploads u cross join lateral public.tally_upload_keys(u.state, u.reason) k
                  union all
                  select u.brain_id, u.batch_id, k.key, 1
                    from tally_new_uploads u cross join lateral public.tally_upload_keys(u.state, u.reason) k) x
           group by x.brain_id, x.batch_id, x.key
          having sum(x.d) <> 0) y;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_uploads_changed after update on upload
  referencing old table as tally_old_uploads new table as tally_new_uploads
  for each statement execute function tally_uploads_changed();

-- Passages with personal data, counted in the batch of their record.
create function tally_passages_added() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(x.brain_id), array_agg(x.batch_id), array_agg('pii'::text), array_agg(x.d))
    from (select p.brain_id, r.batch_id, count(*)::bigint as d
            from tally_new_passages p join public.record r on r.id = p.record_id
           where r.batch_id is not null
             and case when jsonb_typeof(p.pii) = 'array' then jsonb_array_length(p.pii) > 0 else false end
           group by 1, 2) x;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_passages_added after insert on passage
  referencing new table as tally_new_passages for each statement execute function tally_passages_added();

create function tally_passages_erased() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(x.brain_id), array_agg(x.batch_id), array_agg('pii'::text), array_agg(-x.d))
    from (select p.brain_id, r.batch_id, count(*)::bigint as d
            from tally_old_passages p join public.record r on r.id = p.record_id
           where r.batch_id is not null
             and case when jsonb_typeof(p.pii) = 'array' then jsonb_array_length(p.pii) > 0 else false end
           group by 1, 2) x;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_passages_erased after delete on passage
  referencing old table as tally_old_passages for each statement execute function tally_passages_erased();

create function tally_passages_changed() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  perform public.tally_apply(array_agg(y.brain_id), array_agg(y.batch_id), array_agg('pii'::text), array_agg(y.d))
    from (select x.brain_id, x.batch_id, sum(x.d)::bigint as d
            from (select p.brain_id, r.batch_id, -1 as d
                    from tally_old_passages p join public.record r on r.id = p.record_id
                   where r.batch_id is not null
                     and case when jsonb_typeof(p.pii) = 'array' then jsonb_array_length(p.pii) > 0 else false end
                  union all
                  select p.brain_id, r.batch_id, 1
                    from tally_new_passages p join public.record r on r.id = p.record_id
                   where r.batch_id is not null
                     and case when jsonb_typeof(p.pii) = 'array' then jsonb_array_length(p.pii) > 0 else false end) x
           group by x.brain_id, x.batch_id
          having sum(x.d) <> 0) y;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger tally_passages_changed after update on passage
  referencing old table as tally_old_passages new table as tally_new_passages
  for each statement execute function tally_passages_changed();

revoke all on function tally_counts(uuid) from public;
