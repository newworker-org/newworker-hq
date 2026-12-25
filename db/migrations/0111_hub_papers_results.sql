set local hq.all_brains = 'on';
-- 0111: the customer's hub, part four: papers, results, who opens which system, the first day's letter, and the news
-- (docs/contracts/data.md, "The hub").
--
-- A paper is one document with its state, end date and at most three short lines. A guide is the same for every customer. A
-- value of a measure is written once; a correction is a new row for the same day. The news since the last visit come from the
-- log through hub_news, and only about rows the reader can see: a customer has no right on the log itself.
-- (The first line is the runner's rule for a file that names sealed tables.)

-- ---------- papers ----------
create table hub_document (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  no           int not null constraint hub_document_no check (no > 0),
  shelf        text not null constraint hub_document_shelf check (shelf in ('legal', 'report', 'security')),
  title        text not null constraint hub_document_title check (char_length(title) between 1 and 200),
  state        text not null constraint hub_document_state check (state in ('to_sign', 'signed', 'current', 'replaced')),
  day          date not null,
  ends_on      date,
  lines        text[] not null default '{}' constraint hub_document_lines check (cardinality(lines) <= 3 and array_position(lines, null) is null and char_length(array_to_string(lines, '')) <= 600),
  file_id      uuid,
  product_id   uuid,
  stage_id     uuid,
  removed_at   timestamptz,
  who          text not null,
  at           timestamptz not null,
  constraint hub_document_ends check (ends_on >= day),
  unique (customer_id, id),
  unique (customer_id, no),
  constraint hub_document_file_same_customer foreign key (customer_id, file_id) references hub_file (customer_id, id),
  constraint hub_document_product_same_customer foreign key (customer_id, product_id) references customer_product (customer_id, id),
  constraint hub_document_stage_same_customer foreign key (customer_id, stage_id) references hub_stage (customer_id, id)
);

-- A guide or a frequent question, the same for every customer. A new text is a new version of the same number, and the
-- newest one counts. "off" takes the guide away.
create table hub_guide (
  id       uuid primary key default gen_random_uuid(),
  no       int not null constraint hub_guide_no check (no > 0),
  n        int not null constraint hub_guide_n check (n > 0),
  shelf    text not null constraint hub_guide_shelf check (shelf in ('guide', 'question', 'security')),
  product  text constraint hub_guide_product check (product ~ '^[a-z][a-z0-9_]{1,39}$'),
  title    text not null constraint hub_guide_title check (char_length(title) between 1 and 200),
  lines    text[] not null default '{}' constraint hub_guide_lines check (cardinality(lines) <= 3 and array_position(lines, null) is null and char_length(array_to_string(lines, '')) <= 600),
  text     text constraint hub_guide_text check (char_length(text) between 1 and 20000),
  "off"    boolean not null default false,
  who      text not null,
  at       timestamptz not null,
  unique (no, n)
);

-- ---------- results ----------
create table hub_measure (
  id             uuid primary key default gen_random_uuid(),
  customer_id    uuid not null references customer (id),
  no             int not null constraint hub_measure_no check (no > 0),
  name           text not null constraint hub_measure_name check (char_length(name) between 1 and 200),
  unit           text not null constraint hub_measure_unit check (char_length(unit) between 1 and 40),
  goal           numeric,
  direction      text not null constraint hub_measure_direction check (direction in ('down', 'up')),
  every          text not null constraint hub_measure_every check (every in ('week', 'month')),
  product_id     uuid,
  source         text constraint hub_measure_source check (char_length(source) between 1 and 300),
  times_a_week   numeric constraint hub_measure_times check (times_a_week > 0),
  minutes_each   numeric constraint hub_measure_minutes check (minutes_each > 0),
  removed_at     timestamptz,
  who            text not null,
  at             timestamptz not null,
  constraint hub_measure_saves check ((times_a_week is null) = (minutes_each is null)),
  unique (customer_id, id),
  unique (customer_id, no),
  constraint hub_measure_product_same_customer foreign key (customer_id, product_id) references customer_product (customer_id, id)
);

create table hub_measure_value (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  measure_id   uuid not null,
  day          date not null,
  value        numeric not null,
  corrects     uuid,
  who          text not null,
  at           timestamptz not null,
  unique (customer_id, id),
  unique (customer_id, measure_id, day, id),
  constraint hub_measure_value_measure_same_customer foreign key (customer_id, measure_id) references hub_measure (customer_id, id),
  constraint hub_measure_value_corrects_same_day foreign key (customer_id, measure_id, day, corrects) references hub_measure_value (customer_id, measure_id, day, id)
);
create unique index hub_measure_value_one_a_day on hub_measure_value (measure_id, day) where corrects is null;
create unique index hub_measure_value_corrected_once on hub_measure_value (corrects);

-- ---------- who of us opens which system of theirs ----------
create table hub_system_access (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  our_person   uuid references person (id),                     -- one of the two
  product_id   uuid,
  system       text not null constraint hub_system_access_system check (char_length(system) between 1 and 120),
  may          text not null constraint hub_system_access_may check (char_length(may) between 1 and 200),
  since        date not null,
  until        date,
  last_used    date,
  stops        text constraint hub_system_access_stops check (char_length(stops) between 1 and 300),
  who          text not null,
  at           timestamptz not null,
  constraint hub_system_access_one check (num_nonnulls(our_person, product_id) = 1),
  constraint hub_system_access_until check (until >= since),
  unique (customer_id, id),
  constraint hub_system_access_product_same_customer foreign key (customer_id, product_id) references customer_product (customer_id, id)
);

-- ---------- the first day's letter, and the last visit ----------
create table hub_letter (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  text         text not null constraint hub_letter_text check (char_length(text) between 1 and 1000),
  signed_by    uuid not null references person (id),
  removed_at   timestamptz,
  who          text not null,
  at           timestamptz not null,
  unique (customer_id, id)
);
create unique index hub_letter_one on hub_letter (customer_id) where removed_at is null;

-- One row for each person who was here. Half an hour without a press ends a visit.
create table hub_visit (
  id              uuid primary key default gen_random_uuid(),
  customer_id     uuid not null references customer (id),
  their_person    uuid not null,
  seen_at         timestamptz not null,
  since_at        timestamptz,                                  -- the end of the visit before this one. Empty: the first visit
  letter_away_at  timestamptz,                                  -- the letter was read and put away
  constraint hub_visit_order check (since_at <= seen_at),
  unique (customer_id, id),
  unique (customer_id, their_person),
  constraint hub_visit_person_same_customer foreign key (customer_id, their_person) references customer_person (customer_id, id)
);

-- ---------- the seal, the log and what may change ----------
alter table customer_log drop constraint customer_log_object;
alter table customer_log add constraint customer_log_object check (object in
  ('customer', 'short_name', 'person', 'duty', 'product', 'version', 'case', 'state', 'claim', 'tie', 'check', 'score', 'work', 'answer', 'page', 'run',
   'access', 'invitation', 'settings',
   'file', 'stage', 'stage_date', 'approval', 'delivery', 'test', 'test_result', 'draft', 'private_note',
   'meeting', 'meeting_person', 'point', 'note', 'decision', 'task', 'request', 'request_line',
   'document', 'measure', 'measure_value', 'system_access', 'letter'));

call hub_table('hub_document', 'document', array['state', 'ends_on', 'file_id', 'removed_at']);
call hub_table('hub_measure', 'measure', array['name', 'unit', 'goal', 'direction', 'every', 'product_id', 'source', 'times_a_week', 'minutes_each', 'removed_at']);
call hub_table('hub_measure_value', 'measure_value', null);
call hub_table('hub_system_access', 'system_access', array['until', 'last_used', 'stops']);
call hub_table('hub_letter', 'letter', array['removed_at']);
call hub_table('hub_visit', null, array['seen_at', 'since_at', 'letter_away_at']);
revoke update on hub_visit from hq_app;                          -- hub_seen() and the reader write it

do $$
declare t text;
begin
  foreach t in array array['document', 'measure', 'measure_value', 'system_access', 'letter', 'guide'] loop
    execute format('create trigger a_stamp before insert on %I for each row execute function public.hub_stamp()', 'hub_' || t);
  end loop;
  foreach t in array array['document', 'measure'] loop
    execute format('create trigger a_number before insert on %I for each row when (not public.customer_read_back()) execute function public.hub_number(%L)', 'hub_' || t, t);
    execute format('create trigger a_number_kept before insert on %I for each row when (public.customer_read_back()) execute function public.hub_number_kept(%L)', 'hub_' || t, t);
  end loop;
  foreach t in array array['document', 'measure', 'letter'] loop
    execute format('create trigger c_removed before update on %I for each row execute function public.hub_removed()', 'hub_' || t);
  end loop;
end $$;

-- A guide belongs to no customer: we write it, every hub reads it, and it is written once.
alter table hub_guide enable row level security;
alter table hub_guide force row level security;
create policy hub_guide_app on hub_guide for all to hq_app using (not (select session_named())) with check (not (select session_named()));
create policy hub_guide_hub on hub_guide for select to hq_hub using ((select hub_customer()) is not null);
do $$ begin execute format('create policy hub_guide_owner on hub_guide for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user); end $$;
create trigger b_once before update or delete on hub_guide for each row execute function customer_written_once();
create trigger c_never_emptied before truncate on hub_guide for each statement execute function customer_written_once();
revoke all on hub_guide from public;
grant select, insert on hub_guide to hq_app;

alter table hub_draft drop constraint hub_draft_object;
alter table hub_draft add constraint hub_draft_object check (object in
  ('stage', 'stage_date', 'approval', 'delivery', 'test', 'measure', 'measure_value', 'system_access', 'letter'));

-- ---------- what a row may become ----------
create function hub_document_rules() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if new.state <> old.state and (old.state, new.state) not in (('to_sign', 'signed'), ('to_sign', 'replaced'), ('signed', 'replaced'), ('current', 'replaced')) then
    raise exception 'a paper goes from to sign to signed, and from any of them to replaced' using errcode = '23514', constraint = 'hub_document_step';
  end if;
  -- The signed copy comes with the signature. After it, the file and the end stay.
  if old.state <> 'to_sign' and (new.file_id, new.ends_on) is distinct from (old.file_id, old.ends_on) then
    raise exception 'a paper that is signed or in force keeps its file and its end' using errcode = '23514', constraint = 'hub_document_stays';
  end if;
  return new;
end $$;
create trigger c_rules before update on hub_document for each row execute function hub_document_rules();
create trigger d_shows after insert or update of file_id on hub_document for each row when (new.file_id is not null) execute function hub_file_shows();

-- A number means something only with its unit: once a value stands, what it measures stays.
create function hub_measure_rules() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if exists (select from public.hub_measure_value v where v.measure_id = new.id) then
    raise exception 'a measure with values keeps its name, unit, direction and rhythm' using errcode = '23514', constraint = 'hub_measure_stays';
  end if;
  return new;
end $$;
create trigger c_rules before update on hub_measure for each row
  when ((new.name, new.unit, new.direction, new.every) is distinct from (old.name, old.unit, old.direction, old.every)) execute function hub_measure_rules();

create function hub_system_access_rules() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if old.until is not null and new.until is distinct from old.until then
    raise exception 'an access that was closed stays closed' using errcode = '23514', constraint = 'hub_system_access_closed';
  end if;
  return new;
end $$;
create trigger c_rules before update on hub_system_access for each row execute function hub_system_access_rules();

-- ---------- the visit ----------
-- Called when the hub opens. Answers since when the news are new to this person.
create function hub_seen() returns timestamptz language plpgsql security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  c uuid := public.hub_customer();
  p uuid := public.hub_person();
  now_is timestamptz := clock_timestamp();
  since timestamptz;
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  if c is null or p is null then
    raise exception 'this sign-in has no hub' using errcode = '42501';
  end if;
  perform set_config('hq.all_brains', 'on', true);
  insert into public.hub_visit as v (customer_id, their_person, seen_at) values (c, p, now_is)
    on conflict (customer_id, their_person) do update
      set since_at = case when v.seen_at < now_is - interval '30 minutes' then v.seen_at else v.since_at end, seen_at = greatest(v.seen_at, now_is)
    returning v.since_at into since;
  perform set_config('hq.all_brains', before, true);
  return since;
end $$;

create function hub_letter_away() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  new.letter_away_at := coalesce(old.letter_away_at, clock_timestamp());
  return new;
end $$;
create trigger c_letter before update of letter_away_at on hub_visit for each row when (session_named()) execute function hub_letter_away();

-- ---------- the news ----------
-- The lines of the log that are news, of the asking hub only. It gives no words, only what happened to which row and who did
-- it. hub_news below keeps the lines whose row the reader can see.
create function hub_news_lines() returns table (at timestamptz, seq bigint, who text, object text, object_id uuid, kind text) language plpgsql stable security definer
  set search_path = pg_catalog, public, pg_temp as $$
declare
  c uuid := public.hub_customer();
  before text := coalesce(current_setting('hq.all_brains', true), '');
begin
  if c is null then return; end if;
  perform set_config('hq.all_brains', 'on', true);
  return query
    select l.at, l.seq, l.who, l.object, l.object_id, w.kind
      from public.customer_log l
      join (values
        ('approval', 'added', null, 'stage_asked'), ('approval', 'changed', 'sent_back', 'stage_sent_back'),
        ('stage', 'changed', 'done', 'stage_done'), ('stage', 'changed', 'dropped', 'stage_dropped'),
        ('stage_date', 'added', 'asked', 'date_asked'), ('stage_date', 'changed', 'accepted', 'date_accepted'), ('stage_date', 'changed', 'declined', 'date_declined'),
        ('meeting', 'added', 'planned', 'meeting_planned'), ('meeting', 'changed', 'moved', 'meeting_moved'),
        ('meeting', 'changed', 'cancelled', 'meeting_cancelled'), ('meeting', 'changed', 'notes_shared', 'notes_shared'),
        ('request', 'added', 'sent', 'request_sent'), ('request_line', 'added', 'ours', 'request_answered'), ('request', 'changed', 'done', 'request_done'),
        ('task', 'changed', 'done', 'task_done'), ('document', 'added', null, 'document_added'),
        ('file', 'added', 'shown', 'file_added'), ('file', 'changed', 'shown', 'file_added')
      ) w(object, act, result, kind) on w.object = l.object and w.act = l.act and (w.result is null or w.result = l.result)
     where l.customer_id = c;
  perform set_config('hq.all_brains', before, true);
end $$;

-- What happened, about what, newest last. `thing` and `no` open its window, `name` is its title.
create view hub_news with (security_invoker = true) as
  select l.at, l.seq, l.kind, l.who, x.thing, x.no, x.name, x.product_id
    from hub_news_lines() l
    join (
      select 'stage' as object, s.id, 'stage' as thing, s.no, s.name, s.product_id from hub_stage s
      union all select 'approval', a.id, 'stage', s.no, s.name, s.product_id from hub_approval a join hub_stage s on s.id = a.stage_id
      union all select 'stage_date', d.id, 'stage', s.no, s.name, s.product_id from hub_stage_date d join hub_stage s on s.id = d.stage_id
      union all select 'meeting', m.id, 'meeting', m.no, m.title, m.product_id from hub_meeting m
      union all select 'request', r.id, 'request', r.no, r.title, r.product_id from hub_request r
      union all select 'request_line', n.id, 'request', r.no, r.title, r.product_id from hub_request_line n join hub_request r on r.id = n.request_id
      union all select 'task', t.id, 'task', t.no, t.text, null from hub_task t
      union all select 'document', p.id, 'document', p.no, p.title, p.product_id from hub_document p
      -- a file that belongs to a paper, a delivery, a point or a request is no news of its own
      union all select 'file', f.id, 'file', f.no, f.name, null from hub_file f
        where f.request_id is null and not exists (select from hub_document p where p.file_id = f.id) and not exists (select from hub_delivery d where d.file_id = f.id)
          and not exists (select from hub_meeting_point q where q.file_id = f.id) and not exists (select from hub_request_line n where n.file_id = f.id)
    ) x on x.object = l.object and x.id = l.object_id;
revoke all on hub_news from public;
grant select on hub_news to hq_hub;

-- What waits for the person who asks: a new day to say yes or no to, a stage to approve, an open task, a request that waits
-- for their answer. `since` is when it began to wait. An approval is due on the agreed day of its stage.
create view hub_waits with (security_invoker = true) as
  select 'date' as kind, 'stage' as thing, s.id, s.no, s.name, s.product_id, d.at as since, null::date as due, y.agreed as from_day, d.day as to_day, d.reason
    from hub_stage_date d join hub_stage s on s.id = d.stage_id join hub_stage_day y on y.stage_id = s.id
   where d.state = 'asked' and hub_may_answer(s.id)
  union all
  select 'approval', 'stage', s.id, s.no, s.name, s.product_id, a.at, y.agreed, null, null, null
    from hub_approval a join hub_stage s on s.id = a.stage_id join hub_stage_day y on y.stage_id = s.id
   where a.answer is null and a.taken_back_at is null and hub_may_answer(s.id)
  union all
  select 'task', 'task', t.id, t.no, t.text, null, t.at, t.due, null, null, null
    from hub_task t where t.their_person = hub_person() and t.done_at is null and t.removed_at is null
  union all
  select 'answer', 'request', r.id, r.no, r.title, r.product_id, coalesce((select max(l.at) from hub_request_line l where l.request_id = r.id), r.at), null, null, null, null
    from hub_request r where r.from_person = hub_person() and r.state = 'waits_for_you';
revoke all on hub_waits from public;
grant select on hub_waits to hq_hub;

-- The values that count: without those a later row corrected.
create view hub_measure_reading with (security_invoker = true) as
  select v.customer_id, v.measure_id, v.day, v.value, v.id from hub_measure_value v
   where not exists (select from hub_measure_value c where c.corrects = v.id);
-- The guides in force: the newest version of each, unless it takes the guide away.
create view hub_guide_now with (security_invoker = true) as
  select g.id, g.no, g.n, g.shelf, g.product, g.title, g.lines, g.text from hub_guide g
   where not g."off" and not exists (select from hub_guide x where x.no = g.no and x.n > g.n);
revoke all on hub_measure_reading, hub_guide_now from public;
grant select on hub_measure_reading, hub_guide_now to hq_app, hq_hub;

-- ---------- what a customer's request may read and do ----------
create policy hub_document_hub on hub_document for select to hq_hub using (customer_id = (select hub_customer()) and removed_at is null);
create policy hub_measure_hub on hub_measure for select to hq_hub using (customer_id = (select hub_customer()) and removed_at is null);
create policy hub_measure_value_hub on hub_measure_value for select to hq_hub using (customer_id = (select hub_customer())
  and exists (select from hub_measure m where m.id = hub_measure_value.measure_id));
create policy hub_system_access_hub on hub_system_access for select to hq_hub using (customer_id = (select hub_customer()));
create policy hub_letter_hub on hub_letter for select to hq_hub using (customer_id = (select hub_customer()) and removed_at is null);
create policy hub_visit_hub on hub_visit for select to hq_hub using (customer_id = (select hub_customer()) and their_person = (select hub_person()));
create policy hub_visit_hub_away on hub_visit for update to hq_hub using (customer_id = (select hub_customer()) and their_person = (select hub_person()))
  with check (customer_id = (select hub_customer()) and their_person = (select hub_person()));
grant select on hub_document, hub_guide, hub_measure, hub_measure_value, hub_system_access, hub_letter, hub_visit to hq_hub;
grant update (letter_away_at) on hub_visit to hq_hub;

-- The card of who signed the letter or opens one of their systems is theirs to read too.
drop policy our_card_hub on our_card;
create policy our_card_hub on our_card for select to hq_hub using (
  exists (select from customer_duty d where d.side = 'ours' and our_card.person_id in (d.our_person, d.our_deputy))
  or exists (select from hub_meeting_person m where m.our_person = our_card.person_id)
  or exists (select from hub_request r where r.owner = our_card.person_id)
  or exists (select from hub_task t where t.our_person = our_card.person_id)
  or exists (select from hub_letter l where l.signed_by = our_card.person_id)
  or exists (select from hub_system_access a where a.our_person = our_card.person_id));

revoke execute on function hub_document_rules(), hub_measure_rules(), hub_system_access_rules(), hub_seen(), hub_letter_away(), hub_news_lines() from public;
grant execute on function hub_seen(), hub_news_lines() to hq_hub;
