set local hq.all_brains = 'on';
-- 0109: the customer's hub, part two: the plan (docs/contracts/data.md, "The hub"). It hangs on what the customer bought
-- (customer_product). Stages with their dates, approvals, deliveries and tests; files; and three things that are ours only:
-- the template a plan starts from, the draft of what we have not published, and private notes.
--
-- An agreed date moves only with the customer's yes. The first one is written once and stays. A new one is a question
-- (hub_stage_date, "asked") that only the stage's approver, or somebody with the duty "direction", answers, once, from
-- their own sign-in. So does an approval. We can take a question back, never answer it.
-- (The first line is the runner's rule for a file that names sealed tables.)

-- ---------- files ----------
create table hub_file (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  no           int not null constraint hub_file_no check (no > 0),
  name         text not null constraint hub_file_name check (char_length(name) between 1 and 300),
  type         text not null constraint hub_file_type check (type ~ '^[a-z0-9.+-]+/[a-z0-9.+-]+$' and char_length(type) <= 100),
  bytes        int not null constraint hub_file_bytes check (bytes between 1 and 104857600),
  sha256       text not null constraint hub_file_sha256 check (sha256 ~ '^[0-9a-f]{64}$'),
  storage_key  text not null unique,
  shown        boolean not null default true,                   -- false: ours, uploaded for something not published yet
  stage_id     uuid,
  who          text not null,
  at           timestamptz not null,
  constraint hub_file_storage_key check (storage_key ~ '^[a-z0-9/_.-]+$' and char_length(storage_key) <= 300 and starts_with(storage_key, customer_id::text || '/')),   -- never another customer's
  unique (customer_id, id),
  unique (customer_id, no)
);

-- ---------- the plan ----------
create table hub_stage (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  product_id   uuid not null,
  no           int not null constraint hub_stage_no check (no > 0),
  ord          int not null constraint hub_stage_ord check (ord > 0),                -- its place in the product
  name         text not null constraint hub_stage_name check (char_length(name) between 1 and 200),
  approver     uuid,                                            -- their person. Nobody: the duty "direction"
  state        text not null default 'planned' constraint hub_stage_state check (state in ('planned', 'working', 'asked', 'done', 'dropped')),
  reason       text constraint hub_stage_reason check (char_length(reason) between 1 and 1000),
  ready        int not null default 0 constraint hub_stage_ready check (ready between 0 and 100),
  closed_on    date,
  who          text not null,
  at           timestamptz not null,
  constraint hub_stage_dropped check ((state = 'dropped') = (reason is not null)),
  constraint hub_stage_closed check ((state in ('done', 'dropped')) = (closed_on is not null)),
  unique (customer_id, id),
  unique (customer_id, no),
  unique (product_id, ord) deferrable initially immediate,      -- a new stage in the middle moves the others in one statement
  constraint hub_stage_product_same_customer foreign key (customer_id, product_id) references customer_product (customer_id, id),
  constraint hub_stage_approver_same_customer foreign key (customer_id, approver) references customer_person (customer_id, id)
);
alter table hub_file add constraint hub_file_stage_same_customer foreign key (customer_id, stage_id) references hub_stage (customer_id, id);

-- Every day a stage had or was asked for. The agreed one is the newest of "first" and "accepted" (the view hub_stage_day).
create table hub_stage_date (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  stage_id     uuid not null,
  day          date not null,
  state        text not null constraint hub_stage_date_state check (state in ('first', 'asked', 'accepted', 'declined', 'withdrawn')),
  reason       text constraint hub_stage_date_reason check (char_length(reason) between 1 and 1000),
  note         text constraint hub_stage_date_note check (char_length(note) between 1 and 1000),       -- the customer's answer
  answered_by  text,
  answered_at  timestamptz,
  who          text not null,
  at           timestamptz not null,
  constraint hub_stage_date_asked check ((state = 'first') = (reason is null)),
  constraint hub_stage_date_answered check ((state in ('first', 'asked')) = (answered_at is null) and (answered_at is null) = (answered_by is null)),
  constraint hub_stage_date_why_not check ((state <> 'declined' or note is not null) and (note is null or state in ('accepted', 'declined'))),
  unique (customer_id, id),
  constraint hub_stage_date_stage_same_customer foreign key (customer_id, stage_id) references hub_stage (customer_id, id)
);
create unique index hub_stage_date_first on hub_stage_date (stage_id) where state = 'first';
create unique index hub_stage_date_open on hub_stage_date (stage_id) where state = 'asked';

create table hub_approval (
  id             uuid primary key default gen_random_uuid(),
  customer_id    uuid not null references customer (id),
  stage_id       uuid not null,
  answer         text constraint hub_approval_answer check (answer in ('approved', 'sent_back')),
  note           text constraint hub_approval_note check (char_length(note) between 1 and 1000),
  answered_by    text,
  answered_at    timestamptz,
  taken_back_at  timestamptz,                                   -- asked too early: we took it back, and the customer sees it no more
  who            text not null,
  at             timestamptz not null,
  constraint hub_approval_answered check ((answer is null) = (answered_at is null) and (answer is null) = (answered_by is null)
                                          and (answer is null or taken_back_at is null)),
  constraint hub_approval_what_to_correct check ((answer is distinct from 'sent_back' or note is not null) and (note is null or answer is not null)),
  unique (customer_id, id),
  constraint hub_approval_stage_same_customer foreign key (customer_id, stage_id) references hub_stage (customer_id, id)
);
create unique index hub_approval_open on hub_approval (stage_id) where answer is null and taken_back_at is null;

create table hub_delivery (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  stage_id     uuid not null,
  ord          int not null constraint hub_delivery_ord check (ord > 0),
  name         text not null constraint hub_delivery_name check (char_length(name) between 1 and 200),
  state        text not null default 'planned' constraint hub_delivery_state check (state in ('planned', 'preparing', 'ready')),
  line         text constraint hub_delivery_line check (char_length(line) between 1 and 300),
  file_id      uuid,
  link         text constraint hub_delivery_link check (link ~ '^https://' and char_length(link) <= 2000),
  page         text constraint hub_delivery_page check (page ~ '^/' and char_length(page) <= 300),     -- a page of the dashboard
  removed_at   timestamptz,
  who          text not null,
  at           timestamptz not null,
  constraint hub_delivery_one_place check (num_nonnulls(file_id, link, page) <= 1),
  unique (customer_id, id),
  constraint hub_delivery_stage_same_customer foreign key (customer_id, stage_id) references hub_stage (customer_id, id),
  constraint hub_delivery_file_same_customer foreign key (customer_id, file_id) references hub_file (customer_id, id)
);

-- A sentence that must hold before the stage closes, and every try of it. A try is never changed, so one that failed once
-- can always be read; and a sentence that was tried once keeps its words, so the try keeps its meaning.
create table hub_test (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  stage_id     uuid not null,
  ord          int not null constraint hub_test_ord check (ord > 0),
  sentence     text not null constraint hub_test_sentence check (char_length(sentence) between 1 and 300),
  limit_value  numeric,
  removed_at   timestamptz,
  who          text not null,
  at           timestamptz not null,
  unique (customer_id, id),
  constraint hub_test_stage_same_customer foreign key (customer_id, stage_id) references hub_stage (customer_id, id)
);
create table hub_test_result (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  test_id      uuid not null,
  day          date not null,
  passed       boolean not null,
  result       numeric,
  out_of       numeric,
  who          text not null,
  at           timestamptz not null,
  constraint hub_test_result_out_of check (out_of is null or result is not null),
  unique (customer_id, id),
  constraint hub_test_result_test_same_customer foreign key (customer_id, test_id) references hub_test (customer_id, id)
);

-- ---------- ours only ----------
-- What a plan starts from: the stages of a product in working days after the start, with their deliveries and tests. A
-- change is a new version, and a plan that has started keeps what it has. No customer in it.
create table hub_template (
  id       uuid primary key default gen_random_uuid(),
  product  text not null constraint hub_template_product check (product ~ '^[a-z][a-z0-9_]{1,39}$'),
  n        int not null constraint hub_template_n check (n > 0),
  file     jsonb not null constraint hub_template_file check (coalesce(jsonb_typeof(file -> 'stages') = 'array', false)),
  who      text not null,
  at       timestamptz not null,
  unique (product, n)
);

-- What we changed and have not published. `change` holds the new values of the touched columns, `was` the ones they had: a
-- row that is different by now is not overwritten, the draft becomes "clashed" and says so.
create table hub_draft (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  object       text not null constraint hub_draft_object check (object in ('stage', 'stage_date', 'approval', 'delivery', 'test')),
  object_id    uuid,                                            -- empty: a new row
  change       jsonb not null constraint hub_draft_change check (jsonb_typeof(change) = 'object'),
  was          jsonb constraint hub_draft_was check (jsonb_typeof(was) = 'object'),
  state        text not null default 'waiting' constraint hub_draft_state check (state in ('waiting', 'clashed', 'published', 'dropped')),
  ended_at     timestamptz,
  ended_by     text,
  who          text not null,
  at           timestamptz not null,
  constraint hub_draft_new check ((object_id is null) = (was is null)),
  constraint hub_draft_ended check ((state in ('published', 'dropped')) = (ended_at is not null) and (ended_at is null) = (ended_by is null)),
  unique (customer_id, id)
);
create unique index hub_draft_open on hub_draft (customer_id, object, object_id) where state in ('waiting', 'clashed');

create table hub_private_note (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references customer (id),
  text          text not null constraint hub_private_note_text check (char_length(text) between 1 and 5000),
  their_person  uuid,                                           -- what it is about: at most one of these
  stage_id      uuid,
  corrects      uuid,
  who           text not null,
  at            timestamptz not null,
  constraint hub_private_note_about check (num_nonnulls(their_person, stage_id) <= 1),
  unique (customer_id, id),
  constraint hub_private_note_person_same_customer foreign key (customer_id, their_person) references customer_person (customer_id, id),
  constraint hub_private_note_stage_same_customer foreign key (customer_id, stage_id) references hub_stage (customer_id, id),
  constraint hub_private_note_corrects_same_customer foreign key (customer_id, corrects) references hub_private_note (customer_id, id)
);

-- ---------- the seal, the log and what may change (0108, hub_table) ----------
alter table customer_log drop constraint customer_log_object;
alter table customer_log add constraint customer_log_object check (object in
  ('customer', 'short_name', 'person', 'duty', 'product', 'version', 'case', 'state', 'claim', 'tie', 'check', 'score', 'work', 'answer', 'page', 'run',
   'access', 'invitation', 'settings',
   'file', 'stage', 'stage_date', 'approval', 'delivery', 'test', 'test_result', 'draft', 'private_note'));

call hub_table('hub_file', 'file', array['shown']);
call hub_table('hub_stage', 'stage', array['ord', 'name', 'approver', 'state', 'reason', 'ready']);
call hub_table('hub_stage_date', 'stage_date', array['state', 'note']);
call hub_table('hub_approval', 'approval', array['answer', 'note', 'taken_back_at']);
call hub_table('hub_delivery', 'delivery', array['ord', 'name', 'state', 'line', 'file_id', 'link', 'page', 'removed_at']);
call hub_table('hub_test', 'test', array['ord', 'sentence', 'limit_value', 'removed_at']);
call hub_table('hub_test_result', 'test_result', null);
call hub_table('hub_draft', 'draft', array['change', 'was', 'state']);
call hub_table('hub_private_note', 'private_note', null);
revoke update (note) on hub_stage_date from hq_app;              -- the answers are the customer's
revoke update (answer, note) on hub_approval from hq_app;

do $$
declare t text;
begin
  foreach t in array array['hub_file', 'hub_stage', 'hub_stage_date', 'hub_approval', 'hub_delivery', 'hub_test', 'hub_test_result', 'hub_template', 'hub_draft', 'hub_private_note'] loop
    execute format('create trigger a_stamp before insert on %I for each row execute function public.hub_stamp()', t);
  end loop;
  foreach t in array array['file', 'stage'] loop
    execute format('create trigger a_number before insert on %I for each row when (not public.customer_read_back()) execute function public.hub_number(%L)', 'hub_' || t, t);
    execute format('create trigger a_number_kept before insert on %I for each row when (public.customer_read_back()) execute function public.hub_number_kept(%L)', 'hub_' || t, t);
  end loop;
end $$;

alter table hub_template enable row level security;
alter table hub_template force row level security;
create policy hub_template_app on hub_template for all to hq_app using (not (select public.session_named())) with check (not (select public.session_named()));
do $$ begin execute format('create policy hub_template_owner on hub_template for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user); end $$;
create trigger b_once before update or delete on hub_template for each row execute function customer_written_once();
create trigger c_never_emptied before truncate on hub_template for each statement execute function customer_written_once();
revoke all on hub_template from public;
grant select, insert on hub_template to hq_app;

-- ---------- what a row may become ----------
-- Whether the person signed in may answer for this stage: its approver, or the person or deputy of the duty "direction".
create function hub_may_answer(p_stage uuid) returns boolean language plpgsql stable
  set search_path = pg_catalog, public, pg_temp as $$
declare
  me uuid := public.hub_person();
begin
  return exists (select from public.hub_stage s where s.id = p_stage and (s.approver = me or exists (
    select from public.customer_duty d where d.customer_id = s.customer_id and d.side = 'theirs' and d.topic = 'direction'
       and me in (d.their_person, d.their_deputy) and d.since <= current_date and coalesce(d.until >= current_date, true))));
end $$;

-- A stage waits for approval while a question is open, is done only after a yes, and what is closed stays closed.
create function hub_stage_rules() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.state not in ('planned', 'working') then
      raise exception 'a stage starts planned or working' using errcode = '23514';
    end if;
    return new;
  end if;
  if old.state in ('done', 'dropped') and to_jsonb(new) - 'ord' is distinct from to_jsonb(old) - 'ord' then
    raise exception 'a stage that is closed stays as it is' using errcode = '23514', constraint = 'hub_stage_stays_closed';
  end if;
  if new.state is distinct from old.state then
    if (new.state = 'asked') is distinct from exists (select from public.hub_approval a where a.stage_id = new.id and a.answer is null and a.taken_back_at is null)
       and new.state <> 'dropped' then
      raise exception 'a stage waits for approval while a question for it is open, and only then' using errcode = '23514', constraint = 'hub_stage_waits';
    end if;
    if new.state = 'done' and (select a.answer from public.hub_approval a where a.stage_id = new.id and a.taken_back_at is null order by a.at desc limit 1) is distinct from 'approved' then
      raise exception 'a stage is done when the customer approved it' using errcode = '23514', constraint = 'hub_stage_approved';
    end if;
    if new.state in ('done', 'dropped') then
      new.closed_on := (clock_timestamp() at time zone (select c.time_zone from public.customer c where c.id = new.customer_id))::date;
    end if;
    if new.state = 'done' then new.ready := 100; end if;
  end if;
  return new;
end $$;
-- What was still asked about a stage goes with it. As the owner: the customer's yes closes it, and that role changes no row but its answer.
create function hub_stage_closes() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  update public.hub_stage_date d set state = 'withdrawn' where d.stage_id = new.id and d.state = 'asked';
  update public.hub_approval a set taken_back_at = clock_timestamp() where a.stage_id = new.id and a.answer is null and a.taken_back_at is null;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create function hub_stage_has_first_date() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if not exists (select from public.hub_stage_date d where d.stage_id = new.id and d.state = 'first') then
    raise exception 'a stage has a first date' using errcode = '23514', constraint = 'hub_stage_first_date';
  end if;
  return null;
end $$;

create function hub_stage_date_rules() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  stage_state text := (select s.state from public.hub_stage s where s.id = new.stage_id);
begin
  if tg_op = 'INSERT' then
    if new.state not in ('first', 'asked') then
      raise exception 'only the customer accepts a date' using errcode = '42501';
    end if;
    if stage_state in ('done', 'dropped') then
      raise exception 'the stage is closed' using errcode = '23514', constraint = 'hub_stage_stays_closed';
    end if;
    if new.state = 'asked' and new.day is not distinct from (select v.agreed from public.hub_stage_day v where v.stage_id = new.stage_id) then
      raise exception 'this day is agreed already' using errcode = '23514', constraint = 'hub_stage_date_new';
    end if;
    return new;
  end if;
  if old.state <> 'asked' then
    raise exception 'a date is answered once' using errcode = '23514', constraint = 'hub_stage_date_once';
  end if;
  if new.state in ('accepted', 'declined') then
    if not public.session_named() or not public.hub_may_answer(new.stage_id) then
      raise exception 'only the stage''s approver answers, from their own sign-in' using errcode = '42501';
    end if;
  elsif new.state <> 'withdrawn' or (public.session_named() and stage_state not in ('done', 'dropped')) then
    raise exception 'a question about a date is answered or taken back' using errcode = '42501';
  end if;
  new.answered_at := clock_timestamp();
  new.answered_by := public.hub_who();
  return new;
end $$;

create function hub_approval_rules() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.answer is not null or new.taken_back_at is not null then
      raise exception 'an approval starts as a question' using errcode = '42501';
    end if;
    if (select s.state from public.hub_stage s where s.id = new.stage_id) in ('done', 'dropped') then
      raise exception 'the stage is closed' using errcode = '23514', constraint = 'hub_stage_stays_closed';
    end if;
    return new;
  end if;
  if old.answer is not null or old.taken_back_at is not null then
    raise exception 'an approval is answered once' using errcode = '23514', constraint = 'hub_approval_once';
  end if;
  if new.answer is not null then
    if not public.session_named() or not public.hub_may_answer(new.stage_id) then
      raise exception 'only the stage''s approver answers, from their own sign-in' using errcode = '42501';
    end if;
    new.answered_at := clock_timestamp();
    new.answered_by := public.hub_who();
  elsif new.taken_back_at is not null then
    new.taken_back_at := clock_timestamp();
  end if;
  return new;
end $$;
-- The stage follows its question: it waits, it is done, or the work goes on. As the owner, for the customer's answer.
create function hub_approval_moves_stage() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  update public.hub_stage s
     set state = case when new.answer = 'approved' then 'done' when new.answer is null and new.taken_back_at is null then 'asked' else 'working' end
   where s.id = new.stage_id and s.state not in ('done', 'dropped');
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;

create function hub_test_rules() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if (new.sentence, new.limit_value) is distinct from (old.sentence, old.limit_value)
     and exists (select from public.hub_test_result r where r.test_id = new.id) then
    raise exception 'a test that was tried keeps its words: remove it and write a new one' using errcode = '23514', constraint = 'hub_test_tried';
  end if;
  return new;
end $$;

-- What was removed is hidden from the customer, stays here, and does not come back.
create function hub_removed() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if old.removed_at is not null then
    raise exception 'a row of % that was removed stays so', tg_table_name using errcode = '23514', constraint = 'hub_removed';
  end if;
  if new.removed_at is not null then new.removed_at := clock_timestamp(); end if;
  return new;
end $$;

-- A file that a published row points at is shown.
create function hub_file_shows() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  update public.hub_file f set shown = true where f.id = new.file_id and f.customer_id = new.customer_id and not f.shown;
  return null;
end $$;

create function hub_draft_rules() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  there boolean;
begin
  if tg_op = 'UPDATE' and old.state in ('published', 'dropped') then
    raise exception 'a draft that ended stays so' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' and new.state <> 'waiting' then
    raise exception 'a draft starts waiting' using errcode = '23514';
  end if;
  -- No key can hold a draft to its row, so this does: a row of the same customer.
  if tg_op = 'INSERT' and new.object_id is not null then
    execute format('select exists (select from public.%I x where x.id = $1 and x.customer_id = $2)', 'hub_' || new.object) into there using new.object_id, new.customer_id;
    if not there then
      raise exception 'a draft names a row of its own customer' using errcode = '23503', constraint = 'hub_draft_same_customer';
    end if;
  end if;
  if new.state in ('published', 'dropped') then
    new.ended_at := clock_timestamp();
    new.ended_by := public.hub_who();
  end if;
  return new;
end $$;

-- The days of each stage: the first, the agreed and the one asked for. With the rights and row rules of whoever asks.
create view hub_stage_day with (security_invoker = true) as
  select s.customer_id, s.product_id, s.id as stage_id,
         (select d.day from hub_stage_date d where d.stage_id = s.id and d.state = 'first') as first,
         (select d.day from hub_stage_date d where d.stage_id = s.id and d.state in ('first', 'accepted') order by coalesce(d.answered_at, d.at) desc limit 1) as agreed,
         (select d.day from hub_stage_date d where d.stage_id = s.id and d.state = 'asked') as asked
    from hub_stage s;
revoke all on hub_stage_day from public;
grant select on hub_stage_day to hq_app, hq_hub;

create trigger c_rules before insert or update on hub_stage for each row when (not customer_read_back()) execute function hub_stage_rules();
create trigger c_rules before insert or update on hub_stage_date for each row when (not customer_read_back()) execute function hub_stage_date_rules();
create trigger c_rules before insert or update on hub_approval for each row when (not customer_read_back()) execute function hub_approval_rules();
create trigger c_rules before update on hub_test for each row execute function hub_test_rules();
create trigger c_rules before insert or update on hub_draft for each row when (not customer_read_back()) execute function hub_draft_rules();
create trigger c_removed before update on hub_delivery for each row execute function hub_removed();
create trigger c_removed before update on hub_test for each row execute function hub_removed();
-- zz_: after the row's own line in the log, so the log reads in the order things happened.
create trigger zz_closes after update of state on hub_stage for each row when (new.state in ('done', 'dropped') and old.state <> new.state) execute function hub_stage_closes();
create trigger zz_moves after insert or update of answer, taken_back_at on hub_approval for each row when (not customer_read_back()) execute function hub_approval_moves_stage();
create trigger d_shows after insert or update of file_id on hub_delivery for each row when (new.file_id is not null) execute function hub_file_shows();
create constraint trigger stage_first_date after insert on hub_stage deferrable initially deferred for each row execute function hub_stage_has_first_date();

-- ---------- what a customer's request may read and do ----------
do $$
declare t text;
begin
  foreach t in array array['hub_stage', 'hub_stage_date'] loop
    execute format('create policy %I on %I for select to hq_hub using (customer_id = (select public.hub_customer()))', t || '_hub', t);
  end loop;
end $$;
create policy hub_file_hub on hub_file for select to hq_hub using (customer_id = (select hub_customer()) and shown);
create policy hub_approval_hub on hub_approval for select to hq_hub using (customer_id = (select hub_customer()) and taken_back_at is null);
create policy hub_delivery_hub on hub_delivery for select to hq_hub using (customer_id = (select hub_customer()) and removed_at is null);
create policy hub_test_hub on hub_test for select to hq_hub using (customer_id = (select hub_customer()) and removed_at is null);
create policy hub_test_result_hub on hub_test_result for select to hq_hub using (customer_id = (select hub_customer())
  and exists (select from hub_test t where t.id = hub_test_result.test_id));                                  -- a removed test takes its tries along
grant select on hub_stage, hub_stage_date, hub_test_result, hub_file, hub_approval, hub_delivery, hub_test to hq_hub;

-- The three things a customer does here: answer a date, answer an approval, send a file.
create policy hub_stage_date_hub_answer on hub_stage_date for update to hq_hub using (customer_id = (select hub_customer())) with check (customer_id = (select hub_customer()));
create policy hub_approval_hub_answer on hub_approval for update to hq_hub using (customer_id = (select hub_customer()) and taken_back_at is null) with check (customer_id = (select hub_customer()));
create policy hub_file_hub_send on hub_file for insert to hq_hub with check (customer_id = (select hub_customer()) and shown);
grant update (state, note) on hub_stage_date to hq_hub;
grant update (answer, note) on hub_approval to hq_hub;
grant insert (customer_id, name, type, bytes, sha256, storage_key, stage_id) on hub_file to hq_hub;

revoke execute on function hub_may_answer(uuid), hub_stage_rules(), hub_stage_closes(), hub_stage_has_first_date(), hub_stage_date_rules(), hub_approval_rules(),
  hub_approval_moves_stage(), hub_test_rules(), hub_removed(), hub_file_shows(), hub_draft_rules() from public;
grant execute on function hub_may_answer(uuid) to hq_app, hq_hub;
