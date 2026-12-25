set local hq.all_brains = 'on';
-- 0110: the customer's hub, part three: meetings and requests (docs/contracts/data.md, "The hub").
--
-- A meeting has what was planned (points), talked (notes), decided (decisions) and tasked (tasks). Notes, and the decisions
-- and tasks that came of the meeting, are ours until the notes are shared: then they are published at once, and what they say
-- stays. A correction is a new row. Nobody's minutes are kept: who came is yes, no or unknown.
-- A request is the customer's word to us, a line is written once, and the hour an answer is due is the database's.
-- (The first line is the runner's rule for a file that names sealed tables.)

-- ---------- requests ----------
create table hub_request (
  id               uuid primary key default gen_random_uuid(),
  customer_id      uuid not null references customer (id),
  no               int not null constraint hub_request_no check (no > 0),
  kind             text not null constraint hub_request_kind check (kind in ('ask', 'problem', 'complaint')),
  title            text not null constraint hub_request_title check (char_length(title) between 1 and 200),
  text             text constraint hub_request_text check (char_length(text) between 1 and 5000),
  from_person      uuid not null,                               -- theirs. From the sign-in, or typed by us when it came by phone
  product_id       uuid,
  page             text constraint hub_request_page check (page ~ '^/' and char_length(page) <= 300),   -- the page of the dashboard it was sent from
  owner            uuid references person (id),                 -- who of us answers
  state            text not null default 'sent' constraint hub_request_state check (state in ('sent', 'read', 'working', 'waits_for_you', 'done')),
  answer_due       timestamptz not null,
  first_answer_at  timestamptz,
  -- A wish for a meeting: up to three starts, who should come, the meeting it follows from or the one it should replace.
  times            timestamptz[] constraint hub_request_times check (cardinality(times) between 1 and 3),
  people           uuid[] constraint hub_request_people check (cardinality(people) between 1 and 30),
  after_meeting    uuid,
  instead_of       uuid,
  who              text not null,
  at               timestamptz not null,
  unique (customer_id, id),
  unique (customer_id, no),
  constraint hub_request_person_same_customer foreign key (customer_id, from_person) references customer_person (customer_id, id),
  constraint hub_request_product_same_customer foreign key (customer_id, product_id) references customer_product (customer_id, id)
);

-- ---------- meetings ----------
create table hub_meeting (
  id             uuid primary key default gen_random_uuid(),
  customer_id    uuid not null references customer (id),
  no             int not null constraint hub_meeting_no check (no > 0),
  title          text not null constraint hub_meeting_title check (char_length(title) between 1 and 200),
  product_id     uuid,
  starts_at      timestamptz not null,
  minutes        int not null constraint hub_meeting_minutes check (minutes between 5 and 1440),             -- as planned
  place          text not null constraint hub_meeting_place check (place in ('meet', 'onsite', 'phone')),
  link           text constraint hub_meeting_link check (link ~ '^https://' and char_length(link) <= 2000),
  state          text not null default 'planned' constraint hub_meeting_state check (state in ('planned', 'held', 'cancelled')),
  started_at     timestamptz,
  ended_at       timestamptz,
  moved_from     timestamptz,                                   -- the start before the last move
  note_state     text not null default 'none' constraint hub_meeting_note_state check (note_state in ('none', 'draft', 'shared')),
  shared_at      timestamptz,
  shared_by      text,
  transcript_ok  boolean not null default false,                -- the customer allowed a transcript
  request_id     uuid,                                          -- the request it came of
  who            text not null,
  at             timestamptz not null,
  constraint hub_meeting_held check ((state = 'held' or (started_at is null and note_state = 'none')) and (ended_at is null or ended_at >= started_at)),
  constraint hub_meeting_shared check ((note_state = 'shared') = (shared_at is not null) and (shared_at is null) = (shared_by is null)),
  unique (customer_id, id),
  unique (customer_id, no),
  constraint hub_meeting_product_same_customer foreign key (customer_id, product_id) references customer_product (customer_id, id),
  constraint hub_meeting_request_same_customer foreign key (customer_id, request_id) references hub_request (customer_id, id)
);
-- A meeting may come of a request and a request name a meeting, so an erase needs one of the two checked at its end.
alter table hub_request
  add constraint hub_request_after_same_customer foreign key (customer_id, after_meeting) references hub_meeting (customer_id, id) deferrable initially deferred,
  add constraint hub_request_instead_same_customer foreign key (customer_id, instead_of) references hub_meeting (customer_id, id) deferrable initially deferred;

create table hub_meeting_person (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references customer (id),
  meeting_id    uuid not null,
  their_person  uuid,
  our_person    uuid references person (id),
  coming        text constraint hub_meeting_person_coming check (coming in ('yes', 'no', 'maybe')),
  joined        boolean,                                        -- empty: not known. No times, on purpose
  removed_at    timestamptz,
  who           text not null,
  at            timestamptz not null,
  constraint hub_meeting_person_one check (num_nonnulls(their_person, our_person) = 1),
  unique (customer_id, id),
  constraint hub_meeting_person_meeting_same_customer foreign key (customer_id, meeting_id) references hub_meeting (customer_id, id),
  constraint hub_meeting_person_theirs_same_customer foreign key (customer_id, their_person) references customer_person (customer_id, id)
);
create unique index hub_meeting_person_once on hub_meeting_person (meeting_id, coalesce(their_person, our_person)) where removed_at is null;

create table hub_meeting_point (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  meeting_id   uuid not null,
  ord          int not null constraint hub_meeting_point_ord check (ord > 0),        -- the next one when nobody says
  text         text not null constraint hub_meeting_point_text check (char_length(text) between 1 and 300),
  file_id      uuid,
  state        text not null default 'open' constraint hub_meeting_point_state check (state in ('open', 'talked', 'moved')),
  moved_to     uuid,
  removed_at   timestamptz,
  who          text not null,
  at           timestamptz not null,
  constraint hub_meeting_point_moved check ((state = 'moved') = (moved_to is not null) and moved_to is distinct from meeting_id),
  unique (customer_id, id),
  unique (customer_id, meeting_id, id),
  constraint hub_meeting_point_meeting_same_customer foreign key (customer_id, meeting_id) references hub_meeting (customer_id, id),
  constraint hub_meeting_point_moved_same_customer foreign key (customer_id, moved_to) references hub_meeting (customer_id, id),
  constraint hub_meeting_point_file_same_customer foreign key (customer_id, file_id) references hub_file (customer_id, id)
);

create table hub_meeting_note (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  meeting_id   uuid not null,
  ord          int not null constraint hub_meeting_note_ord check (ord > 0),
  topic        text constraint hub_meeting_note_topic check (char_length(topic) between 1 and 300),   -- empty: the summary of the meeting
  text         text not null constraint hub_meeting_note_text check (char_length(text) between 1 and 5000),
  point_id     uuid,
  corrects     uuid,
  removed_at   timestamptz,
  who          text not null,
  at           timestamptz not null,
  constraint hub_meeting_note_summary check (topic is not null or point_id is null),
  unique (customer_id, id),
  unique (customer_id, meeting_id, id),
  constraint hub_meeting_note_meeting_same_customer foreign key (customer_id, meeting_id) references hub_meeting (customer_id, id),
  constraint hub_meeting_note_point_same_customer foreign key (customer_id, meeting_id, point_id) references hub_meeting_point (customer_id, meeting_id, id),
  constraint hub_meeting_note_corrects_same_customer foreign key (customer_id, meeting_id, corrects) references hub_meeting_note (customer_id, meeting_id, id)
);
create unique index hub_meeting_note_one_summary on hub_meeting_note (meeting_id) where topic is null and corrects is null and removed_at is null;
create unique index hub_meeting_note_corrected_once on hub_meeting_note (corrects) where removed_at is null;

alter table hub_stage_date add constraint hub_stage_date_of_stage unique (customer_id, stage_id, id);
create table hub_decision (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  no           int not null constraint hub_decision_no check (no > 0),
  meeting_id   uuid,
  text         text not null constraint hub_decision_text check (char_length(text) between 1 and 1000),
  reason       text constraint hub_decision_reason check (char_length(reason) between 1 and 1000),
  stage_id     uuid,                                            -- the stage it touches
  date_id      uuid,                                            -- the question about its date that the decision opened
  state        text not null default 'made' constraint hub_decision_state check (state in ('open', 'made', 'dropped')),
  corrects     uuid,
  removed_at   timestamptz,
  who          text not null,
  at           timestamptz not null,
  constraint hub_decision_date check (date_id is null or stage_id is not null),
  unique (customer_id, id),
  unique (customer_id, no),
  constraint hub_decision_meeting_same_customer foreign key (customer_id, meeting_id) references hub_meeting (customer_id, id),
  constraint hub_decision_stage_same_customer foreign key (customer_id, stage_id) references hub_stage (customer_id, id),
  constraint hub_decision_date_same_customer foreign key (customer_id, stage_id, date_id) references hub_stage_date (customer_id, stage_id, id),
  constraint hub_decision_corrects_same_customer foreign key (customer_id, corrects) references hub_decision (customer_id, id)
);
create unique index hub_decision_corrected_once on hub_decision (corrects) where removed_at is null;

-- A task between a customer and us. HQ's own "task" is an agent's work, and something else.
create table hub_task (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references customer (id),
  no            int not null constraint hub_task_no check (no > 0),
  text          text not null constraint hub_task_text check (char_length(text) between 1 and 500),
  their_person  uuid,                                           -- one owner, of one side
  our_person    uuid references person (id),
  due           date,
  done_at       timestamptz,
  done_by       text,
  meeting_id    uuid,                                           -- where it came from: one of the two, or neither
  request_id    uuid,
  removed_at    timestamptz,
  who           text not null,
  at            timestamptz not null,
  constraint hub_task_one_owner check (num_nonnulls(their_person, our_person) = 1),
  constraint hub_task_one_source check (num_nonnulls(meeting_id, request_id) <= 1),
  constraint hub_task_done check ((done_at is null) = (done_by is null)),
  unique (customer_id, id),
  unique (customer_id, no),
  constraint hub_task_person_same_customer foreign key (customer_id, their_person) references customer_person (customer_id, id),
  constraint hub_task_meeting_same_customer foreign key (customer_id, meeting_id) references hub_meeting (customer_id, id),
  constraint hub_task_request_same_customer foreign key (customer_id, request_id) references hub_request (customer_id, id)
);

create table hub_request_line (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  request_id   uuid not null,
  text         text not null constraint hub_request_line_text check (char_length(text) between 1 and 5000),
  file_id      uuid,
  who          text not null,
  at           timestamptz not null,
  unique (customer_id, id),
  constraint hub_request_line_request_same_customer foreign key (customer_id, request_id) references hub_request (customer_id, id),
  constraint hub_request_line_file_same_customer foreign key (customer_id, file_id) references hub_file (customer_id, id)
);

-- A file may belong to a meeting or a request, and a private note may be about one.
alter table hub_file
  add column meeting_id uuid, add column request_id uuid,
  add constraint hub_file_one_place check (num_nonnulls(stage_id, meeting_id, request_id) <= 1),
  add constraint hub_file_meeting_same_customer foreign key (customer_id, meeting_id) references hub_meeting (customer_id, id),
  add constraint hub_file_request_same_customer foreign key (customer_id, request_id) references hub_request (customer_id, id);
alter table hub_private_note
  add column meeting_id uuid, add column request_id uuid,
  drop constraint hub_private_note_about,
  add constraint hub_private_note_about check (num_nonnulls(their_person, stage_id, meeting_id, request_id) <= 1),
  add constraint hub_private_note_meeting_same_customer foreign key (customer_id, meeting_id) references hub_meeting (customer_id, id),
  add constraint hub_private_note_request_same_customer foreign key (customer_id, request_id) references hub_request (customer_id, id);

create index hub_meeting_when on hub_meeting (customer_id, starts_at);
create index hub_meeting_point_of on hub_meeting_point (meeting_id);
create index hub_meeting_note_of on hub_meeting_note (meeting_id);
create index hub_request_line_of on hub_request_line (request_id, at);

-- ---------- the seal, the log and what may change ----------
alter table customer_log drop constraint customer_log_object;
alter table customer_log add constraint customer_log_object check (object in
  ('customer', 'short_name', 'person', 'duty', 'product', 'version', 'case', 'state', 'claim', 'tie', 'check', 'score', 'work', 'answer', 'page', 'run',
   'access', 'invitation', 'settings',
   'file', 'stage', 'stage_date', 'approval', 'delivery', 'test', 'test_result', 'draft', 'private_note',
   'meeting', 'meeting_person', 'point', 'note', 'decision', 'task', 'request', 'request_line'));

-- 0108's line of each row. New here are the words for a meeting that moved or whose notes were shared, a task that was
-- done, a line's side, and a file that is shown later.
create or replace function hub_log_line() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  r jsonb := to_jsonb(new);
  o jsonb := case tg_op when 'UPDATE' then to_jsonb(old) else '{}' end;
  said text := coalesce(current_setting('hq.customer_who', true), '');
  before text := coalesce(current_setting('hq.all_brains', true), '');
  is_change boolean := tg_op = 'UPDATE';
  word text;
begin
  word := case
    when tg_argv[0] = 'access' then case when r ->> 'until' is not null then 'ended'
      else concat_ws('_', case when (r ->> 'hub')::boolean then 'hub' end, case when (r ->> 'panel')::boolean then 'panel' end) end
    when tg_argv[0] = 'invitation' then case when r ->> 'used_at' is not null then 'used' when r ->> 'revoked_at' is not null then 'revoked' else 'open' end
    when tg_argv[0] = 'test_result' then case when (r ->> 'passed')::boolean then 'passed' else 'failed' end
    when tg_argv[0] = 'request_line' then split_part(r ->> 'who', ':', 1)
    when is_change and r ->> 'removed_at' is not null and o ->> 'removed_at' is null then 'removed'
    when tg_argv[0] = 'file' then case when (r ->> 'shown')::boolean is distinct from coalesce((o ->> 'shown')::boolean, false) then case when (r ->> 'shown')::boolean then 'shown' else 'hidden' end end
    when tg_argv[0] = 'task' then case when r -> 'done_at' is distinct from coalesce(o -> 'done_at', 'null') then case when r ->> 'done_at' is null then 'open' else 'done' end end
    when tg_argv[0] = 'meeting' and is_change and r -> 'note_state' is distinct from o -> 'note_state' then 'notes_' || (r ->> 'note_state')
    when tg_argv[0] = 'meeting' and is_change and r -> 'starts_at' is distinct from o -> 'starts_at' then 'moved'
    when is_change and (r -> 'state', r -> 'answer') is not distinct from (o -> 'state', o -> 'answer') then null
    else coalesce(r ->> 'answer', r ->> 'state') end;
  perform set_config('hq.customer_who', public.hub_who(), true), set_config('hq.customer_read_back', '', true);
  perform set_config('hq.all_brains', 'on', true);
  insert into public.customer_log (customer_id, act, object, object_id, result)
    values ((r ->> 'customer_id')::uuid, case tg_op when 'INSERT' then 'added' else 'changed' end, tg_argv[0], (r ->> 'id')::uuid, word);
  perform set_config('hq.customer_who', said, true);
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;

call hub_table('hub_request', 'request', array['state', 'owner', 'first_answer_at']);
call hub_table('hub_request_line', 'request_line', null);
call hub_table('hub_meeting', 'meeting', array['title', 'product_id', 'starts_at', 'minutes', 'place', 'link', 'state', 'started_at', 'ended_at', 'note_state', 'transcript_ok']);
call hub_table('hub_meeting_person', 'meeting_person', array['coming', 'joined', 'removed_at']);
call hub_table('hub_meeting_point', 'point', array['ord', 'text', 'file_id', 'state', 'moved_to', 'removed_at']);
call hub_table('hub_meeting_note', 'note', array['ord', 'topic', 'text', 'point_id', 'removed_at']);
call hub_table('hub_decision', 'decision', array['text', 'reason', 'stage_id', 'date_id', 'state', 'removed_at']);
call hub_table('hub_task', 'task', array['text', 'their_person', 'our_person', 'due', 'done_at', 'removed_at']);
revoke update (first_answer_at) on hub_request from hq_app;      -- a line of ours writes it
drop trigger b_keeps on hub_file;
create trigger b_keeps before update on hub_file for each row execute function hub_keeps('shown', 'stage_id', 'meeting_id', 'request_id');
grant update (stage_id, meeting_id, request_id) on hub_file to hq_app;

do $$
declare t text;
begin
  foreach t in array array['request', 'request_line', 'meeting', 'meeting_person', 'meeting_point', 'meeting_note', 'decision', 'task'] loop
    execute format('create trigger a_stamp before insert on %I for each row execute function public.hub_stamp()', 'hub_' || t);
  end loop;
  foreach t in array array['request', 'meeting', 'decision', 'task'] loop
    execute format('create trigger a_number before insert on %I for each row when (not public.customer_read_back()) execute function public.hub_number(%L)', 'hub_' || t, t);
    execute format('create trigger a_number_kept before insert on %I for each row when (public.customer_read_back()) execute function public.hub_number_kept(%L)', 'hub_' || t, t);
  end loop;
  foreach t in array array['meeting_person', 'meeting_point', 'meeting_note', 'decision', 'task'] loop
    execute format('create trigger c_removed before update on %I for each row execute function public.hub_removed()', 'hub_' || t);
  end loop;
end $$;

-- ---------- what a row may become ----------
-- A file gets its place once.
create function hub_file_place() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if num_nonnulls(old.stage_id, old.meeting_id, old.request_id) > 0 then
    raise exception 'a file keeps the place it was put to' using errcode = '23514', constraint = 'hub_file_place_stays';
  end if;
  return new;
end $$;
create trigger c_place before update on hub_file for each row
  when ((new.stage_id, new.meeting_id, new.request_id) is distinct from (old.stage_id, old.meeting_id, old.request_id)) execute function hub_file_place();

create function hub_meeting_rules() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.state = 'cancelled' or new.note_state = 'shared' or new.moved_from is not null then
      raise exception 'a meeting starts planned or held, and its notes are shared later' using errcode = '23514';
    end if;
    return new;
  end if;
  if old.state <> 'planned' and new.state <> old.state then
    raise exception 'a meeting that was held or cancelled stays so' using errcode = '23514', constraint = 'hub_meeting_over';
  end if;
  if new.starts_at <> old.starts_at then
    if old.state <> 'planned' then
      raise exception 'only a planned meeting moves' using errcode = '23514', constraint = 'hub_meeting_over';
    end if;
    new.moved_from := old.starts_at;
  end if;
  if old.note_state = 'shared' and new.note_state <> 'shared' then
    raise exception 'notes that were shared stay shared' using errcode = '23514', constraint = 'hub_meeting_notes_stay';
  end if;
  if new.note_state = 'shared' and old.note_state <> 'shared' then
    new.shared_at := clock_timestamp();
    new.shared_by := public.hub_who();
  end if;
  return new;
end $$;
create trigger c_rules before insert or update on hub_meeting for each row when (not customer_read_back()) execute function hub_meeting_rules();

-- The next place in the list, when nobody says one.
create function hub_next_ord() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  execute format('select coalesce(max(x.ord), 0) + 1 from public.%I x where x.meeting_id = $1', tg_table_name) into new.ord using new.meeting_id;
  return new;
end $$;
create trigger a_ord before insert on hub_meeting_point for each row when (new.ord is null) execute function hub_next_ord();
create trigger a_ord before insert on hub_meeting_note for each row when (new.ord is null) execute function hub_next_ord();

create function hub_meeting_point_rules() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if (select m.state from public.hub_meeting m where m.id = new.meeting_id) is distinct from 'planned' and public.session_named() then
      raise exception 'the meeting is over' using errcode = '23514', constraint = 'hub_meeting_over';
    end if;
  elsif old.who like 'theirs:%' and (new.text, new.file_id, new.removed_at) is distinct from (old.text, old.file_id, old.removed_at) then
    raise exception 'a customer''s point stays, in the customer''s words' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger c_rules before insert or update on hub_meeting_point for each row when (not customer_read_back()) execute function hub_meeting_point_rules();

-- Notes, decisions and tasks. What the customer can read keeps its words: a correction is a new row that names the old one.
-- A decision or a task without a meeting is readable at once. A decision may still be made or dropped, a task done, given
-- to somebody else or to another day, and a task alone may be taken away.
create function hub_said_stays() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  n jsonb := to_jsonb(new);
  o jsonb := case tg_op when 'UPDATE' then to_jsonb(old) end;
  may_change text[] := array['ord', 'state', 'their_person', 'our_person', 'due', 'done_at', 'done_by'] || case tg_table_name when 'hub_task' then 'removed_at' end;
  read_by_them boolean := n ->> 'meeting_id' is null or exists (
    select from public.hub_meeting m where m.id = (n ->> 'meeting_id')::uuid and m.note_state = 'shared');
begin
  if tg_op = 'INSERT' then
    if tg_table_name = 'hub_meeting_note' then
      if (read_by_them) <> (n ->> 'corrects' is not null) then
        raise exception 'notes are written before they are shared, and corrected after' using errcode = '23514', constraint = 'hub_said_stays';
      end if;
    elsif n ->> 'done_at' is not null then
      raise exception 'a task starts open' using errcode = '23514';
    end if;
  elsif read_by_them and n - may_change is distinct from o - may_change then
    raise exception 'what the customer has read keeps its words' using errcode = '23514', constraint = 'hub_said_stays';
  end if;
  return new;
end $$;
create trigger c_said before insert or update on hub_meeting_note for each row when (not customer_read_back()) execute function hub_said_stays();
create trigger c_said before insert or update on hub_decision for each row when (not customer_read_back()) execute function hub_said_stays();
create trigger c_said before insert or update on hub_task for each row when (not customer_read_back()) execute function hub_said_stays();

-- A customer ticks its own task once. We may tick any, and open one again.
create function hub_task_done() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.done_at is null then
    if public.session_named() then
      raise exception 'only we open a task again' using errcode = '42501';
    end if;
    new.done_by := null;
  elsif old.done_at is not null then
    raise exception 'the task is done already' using errcode = '23514', constraint = 'hub_task_once';
  else
    new.done_at := clock_timestamp();
    new.done_by := public.hub_who();
  end if;
  return new;
end $$;
create trigger d_done before update of done_at on hub_task for each row execute function hub_task_done();

-- When an answer is due: so many working minutes later, Monday to Friday, in the customer's time zone. Holidays are not known here.
create function hub_answer_due(p_customer uuid, p_kind text, p_from timestamptz) returns timestamptz language plpgsql stable
  set search_path = pg_catalog, public, pg_temp as $$
declare
  zone text := (select c.time_zone from public.customer c where c.id = p_customer);
  t timestamp := p_from at time zone zone;
  minutes_left numeric := 0;
  opens time;
  closes time;
  start_at timestamp;
  minutes_here numeric;
begin
  select case p_kind when 'ask' then s.ask_minutes when 'problem' then s.problem_minutes else s.complaint_minutes end, s.day_from::time, s.day_until::time
    into minutes_left, opens, closes from public.hub_settings s where s.customer_id = p_customer;
  if not found then
    raise exception 'the hub of this customer has no settings' using errcode = '23514', constraint = 'hub_request_settings';
  end if;
  loop
    if extract(isodow from t) < 6 then
      start_at := greatest(t, t::date + opens);
      minutes_here := extract(epoch from (t::date + closes) - start_at) / 60;
      if minutes_here >= minutes_left then
        return (start_at + minutes_left * interval '1 minute') at time zone zone;
      end if;
      minutes_left := minutes_left - greatest(minutes_here, 0);
    end if;
    t := t::date + 1;
  end loop;
end $$;

create function hub_request_rules() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'UPDATE' then
    if new.state <> old.state and new.state = 'sent' then
      raise exception 'a request that was read is not unread again' using errcode = '23514';
    end if;
    return new;
  end if;
  if public.session_named() then new.from_person := public.hub_person(); end if;
  new.state := 'sent';
  new.first_answer_at := null;
  new.answer_due := public.hub_answer_due(new.customer_id, new.kind, new.at);
  if new.instead_of is not null and (select m.state from public.hub_meeting m where m.id = new.instead_of) is distinct from 'planned' then
    raise exception 'the meeting is over' using errcode = '23514', constraint = 'hub_meeting_over';
  end if;
  -- No key can hold a list to its rows, so this does: people of this customer, or of ours that it can see.
  if exists (select from unnest(new.people) x(id)
              where not exists (select from public.customer_person p where p.customer_id = new.customer_id and p.id = x.id)
                and not exists (select from public.our_card o where o.person_id = x.id)) then
    raise exception 'the request names somebody this customer does not know' using errcode = '23503', constraint = 'hub_request_people_known';
  end if;
  return new;
end $$;
create trigger c_rules before insert or update on hub_request for each row when (not customer_read_back()) execute function hub_request_rules();

-- A line moves its request: our first one is the answer, one of theirs takes a waiting or finished request up again. As the
-- owner, because that role changes no request.
create function hub_request_line_moves() returns trigger language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  perform set_config('hq.all_brains', 'on', true);
  if new.who like 'theirs:%' then
    update public.hub_request r set state = 'working' where r.id = new.request_id and r.state in ('waits_for_you', 'done');
  elsif new.who like 'ours:%' then
    update public.hub_request r set first_answer_at = coalesce(r.first_answer_at, new.at), state = case r.state when 'sent' then 'read' else r.state end
     where r.id = new.request_id and (r.first_answer_at is null or r.state = 'sent');
  end if;
  perform set_config('hq.all_brains', before, true);
  return null;
end $$;
create trigger zz_moves after insert on hub_request_line for each row when (not customer_read_back()) execute function hub_request_line_moves();

create trigger d_shows after insert or update of file_id on hub_meeting_point for each row when (new.file_id is not null and not session_named()) execute function hub_file_shows();
create trigger d_shows after insert on hub_request_line for each row when (new.file_id is not null and not session_named()) execute function hub_file_shows();

-- ---------- what a customer's request may read and do ----------
create policy hub_request_hub on hub_request for select to hq_hub using (customer_id = (select hub_customer()));
create policy hub_request_line_hub on hub_request_line for select to hq_hub using (customer_id = (select hub_customer()));
create policy hub_meeting_hub on hub_meeting for select to hq_hub using (customer_id = (select hub_customer()));
create policy hub_meeting_person_hub on hub_meeting_person for select to hq_hub using (customer_id = (select hub_customer()) and removed_at is null);
create policy hub_meeting_point_hub on hub_meeting_point for select to hq_hub using (customer_id = (select hub_customer()) and removed_at is null);
create policy hub_meeting_note_hub on hub_meeting_note for select to hq_hub using (customer_id = (select hub_customer()) and removed_at is null
  and exists (select from hub_meeting m where m.id = hub_meeting_note.meeting_id and m.note_state = 'shared'));
create policy hub_decision_hub on hub_decision for select to hq_hub using (customer_id = (select hub_customer()) and removed_at is null
  and (meeting_id is null or exists (select from hub_meeting m where m.id = hub_decision.meeting_id and m.note_state = 'shared')));
create policy hub_task_hub on hub_task for select to hq_hub using (customer_id = (select hub_customer()) and removed_at is null
  and (meeting_id is null or exists (select from hub_meeting m where m.id = hub_task.meeting_id and m.note_state = 'shared')));
grant select on hub_request, hub_request_line, hub_meeting, hub_meeting_person, hub_meeting_point, hub_meeting_note, hub_decision, hub_task to hq_hub;

-- Add a point, tick their own task, send a request, write a line, put their own file to a request.
create policy hub_meeting_point_hub_add on hub_meeting_point for insert to hq_hub with check (customer_id = (select hub_customer()) and state = 'open'
  and (file_id is null or exists (select from hub_file f where f.id = file_id)));
create policy hub_task_hub_tick on hub_task for update to hq_hub using (customer_id = (select hub_customer()) and their_person = (select hub_person()))
  with check (customer_id = (select hub_customer()));
create policy hub_request_hub_send on hub_request for insert to hq_hub with check (customer_id = (select hub_customer()) and owner is null);
create policy hub_request_line_hub_write on hub_request_line for insert to hq_hub with check (customer_id = (select hub_customer())
  and (file_id is null or exists (select from hub_file f where f.id = file_id)));
create policy hub_file_hub_put on hub_file for update to hq_hub using (customer_id = (select hub_customer()) and shown and who = 'theirs:' || (select hub_person())::text)
  with check (customer_id = (select hub_customer()) and shown);
grant insert (customer_id, meeting_id, text, file_id) on hub_meeting_point to hq_hub;
grant update (done_at) on hub_task to hq_hub;
grant insert (customer_id, kind, title, text, product_id, page, times, people, after_meeting, instead_of) on hub_request to hq_hub;
grant insert (customer_id, request_id, text, file_id) on hub_request_line to hq_hub;
grant insert (meeting_id, request_id), update (request_id) on hub_file to hq_hub;

-- The cards a customer sees: who holds or held a duty for it, was asked to one of its meetings, or answers a request or
-- owns a task it can read. Each of these tables answers under its own rule.
drop policy our_card_hub on our_card;
create policy our_card_hub on our_card for select to hq_hub using (
  exists (select from customer_duty d where d.side = 'ours' and our_card.person_id in (d.our_person, d.our_deputy))
  or exists (select from hub_meeting_person m where m.our_person = our_card.person_id)
  or exists (select from hub_request r where r.owner = our_card.person_id)
  or exists (select from hub_task t where t.our_person = our_card.person_id));

revoke execute on function hub_file_place(), hub_meeting_rules(), hub_next_ord(), hub_meeting_point_rules(), hub_said_stays(), hub_task_done(),
  hub_answer_due(uuid, text, timestamptz), hub_request_rules(), hub_request_line_moves() from public;
grant execute on function hub_answer_due(uuid, text, timestamptz) to hq_app, hq_hub;
