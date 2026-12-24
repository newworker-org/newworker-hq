set local hq.all_brains = 'on';
-- 0093: a customer above its products, and the case with its claims, scores, states and log (docs/contracts/data.md,
-- "A customer and its cases").
--
-- Until now everything a customer had hung on a Brain. A customer may also buy only an agent team, and an empty Brain
-- is not a way around that. So a customer is a row of its own, and none of these tables has a brain_id. No table that has
-- one changes here. (The first line is the runner's rule for a file that names sealed tables.)
--
-- The seal. Every table carries customer_id. hq_app sees and writes only rows of the customer this transaction named
-- with set_config('hq.customer', id, true); with none named, no rows. A transaction that names a customer's sign-in
-- session (hq.session, 0052) sees none until sign-in for these customers is built. The record service and a share link
-- have no right at all. One exception for reading: customer_short_name, by which code finds a customer before it can
-- name one. It holds short names and ids, nothing else.
--
-- Written once. A version, a claim, a tie, a check, a score and a log line are never changed or deleted: the services
-- have no right to, and a trigger refuses the owner too. The erase right (hq_maint), which no service holds, may delete
-- a whole customer and empty the words of a claim.
--
-- Who did it. The transaction names it once (hq.customer_who), and the database writes it, with its own clock, on every
-- row: 'ours:<person id>', 'theirs:<customer_person id>', 'agent:<key>' or 'rule:<key>'. No name stands in it.
-- Every row writes its own line into customer_log in the same moment, so a line cannot be forgotten.
--
-- What a team is called, asks, scores and stops on stands in its version's file (team_version.file), never here.

-- ---------- functions ----------
-- The customer this transaction named. Nothing while a sign-in session is named.
create function current_customer() returns uuid language sql stable
  set search_path = pg_catalog, public, pg_temp as $$
  select case when coalesce(current_setting('hq.session', true), '') = ''
              then nullif(current_setting('hq.customer', true), '')::uuid end
$$;

-- True only for the owner of these tables, in a transaction that reads a written-out case back: then the rows keep
-- their own times and writers, and write no new lines. A service that sets this changes nothing.
create function customer_read_back() returns boolean language sql stable
  set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(current_setting('hq.customer_read_back', true), '') = 'on'
     and current_user = (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = to_regclass('public.customer_log'))
$$;

-- ---------- the customer ----------
create table customer (
  id          uuid primary key default gen_random_uuid(),
  name        text not null constraint customer_name check (char_length(name) between 1 and 200),
  state       text not null default 'preparing' constraint customer_state check (state in ('preparing', 'active', 'paused', 'ended')),
  language    text not null default 'tr' constraint customer_language check (language ~ '^[a-z]{2}$'),
  time_zone   text not null default 'Europe/Istanbul' constraint customer_time_zone check (char_length(time_zone) between 1 and 60),
  first_day   date,
  created_at  timestamptz not null default now()
);
comment on table customer is 'A company that bought from us, above its products (0093). Its short names are in customer_short_name.';

-- Every short name a customer has or had. It is the key, so an old one can never go to someone else.
create table customer_short_name (
  short        text primary key constraint customer_short_name_shape check (short ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(short) between 2 and 40),
  customer_id  uuid not null references customer (id),
  since        timestamptz not null default now(),
  until        timestamptz constraint customer_short_name_until check (until >= since)
);
create unique index customer_short_name_open on customer_short_name (customer_id) where until is null;

-- A person on the customer's side. Not a sign-in. Other rows name the id only, so a name can go while they stay.
create table customer_person (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references customer (id),
  name          text constraint customer_person_name check (char_length(name) between 1 and 200),
  address_as    text constraint customer_person_address_as check (char_length(address_as) between 1 and 100),  -- typed, never guessed
  job_title     text constraint customer_person_job_title check (char_length(job_title) between 1 and 200),
  active_from   date not null default current_date,
  active_until  date constraint customer_person_until check (active_until >= active_from),
  erased_at     timestamptz,
  constraint customer_person_erased check ((erased_at is null) = (name is not null) and (erased_at is null or (address_as is null and job_title is null))),
  unique (customer_id, id)
);

-- Who answers for what, on both sides. A change ends the old row and starts a new one.
create table customer_duty (
  id            uuid primary key default gen_random_uuid(),
  customer_id   uuid not null references customer (id),
  side          text not null constraint customer_duty_side check (side in ('theirs', 'ours')),
  topic         text not null constraint customer_duty_topic check (topic in ('direction', 'daily', 'access', 'contract')),
  their_person  uuid,
  their_deputy  uuid,
  our_person    uuid references person (id),
  our_deputy    uuid references person (id),
  since         date not null default current_date,
  until         date constraint customer_duty_until check (until >= since),
  constraint customer_duty_one_side check (
    case side when 'theirs' then their_person is not null and our_person is null and our_deputy is null
              else our_person is not null and their_person is null and their_deputy is null end),
  constraint customer_duty_person_same_customer foreign key (customer_id, their_person) references customer_person (customer_id, id),
  constraint customer_duty_deputy_same_customer foreign key (customer_id, their_deputy) references customer_person (customer_id, id)
);
create unique index customer_duty_open on customer_duty (customer_id, side, topic) where until is null;

-- What the customer bought. The same product may stand twice, so a team hangs on the row and not on the product.
create table customer_product (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  product      text not null constraint customer_product_key check (product ~ '^[a-z][a-z0-9_]{1,39}$'),  -- the word on screen comes from a file
  line         text constraint customer_product_line check (char_length(line) between 1 and 300),
  state        text not null default 'preparing' constraint customer_product_state check (state in ('preparing', 'active', 'paused', 'ended')),
  since        date,
  until        date constraint customer_product_until check (until >= since),
  unique (customer_id, id)
);

-- One saved state of a team's settings and of the customer's own values, whole, never changed.
create table team_version (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  product_id   uuid not null,
  team         text not null constraint team_version_team check (team ~ '^[a-z][a-z0-9-]{1,39}$'),
  n            int not null constraint team_version_n check (n > 0),
  folder       text not null constraint team_version_folder check (folder ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{1,3}$'),
  sha256       text not null constraint team_version_sha256 check (sha256 ~ '^[0-9a-f]{64}$'),
  file         jsonb not null constraint team_version_file check (coalesce(jsonb_typeof(file -> 'team' -> 'states') = 'array' and jsonb_typeof(file -> 'team' -> 'results') = 'array', false)),
  who          text not null,
  at           timestamptz not null,
  unique (customer_id, id),
  unique (customer_id, product_id, id),
  unique (product_id, n),
  unique (product_id, sha256),
  constraint team_version_product_same_customer foreign key (customer_id, product_id) references customer_product (customer_id, id)
);

-- ---------- the case ----------
create table customer_case (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references customer (id),
  product_id   uuid not null,
  no           int not null constraint customer_case_no check (no > 0),
  name         text not null constraint customer_case_name check (char_length(name) between 1 and 200),
  address      text constraint customer_case_address check (address ~ '^https?://' and char_length(address) <= 500),
  address_key  text constraint customer_case_address_key check (char_length(address_key) between 1 and 500),
  other_names  text[] not null default '{}',
  fields       jsonb not null default '{}' constraint customer_case_fields check (jsonb_typeof(fields) = 'object'),
  mode         text not null constraint customer_case_mode check (mode ~ '^[a-z][a-z0-9_]{0,39}$'),
  version_id   uuid not null,                                   -- the version it was opened with
  who          text not null,
  at           timestamptz not null,
  constraint customer_case_address_whole check ((address is null) = (address_key is null)),
  unique (customer_id, id),
  unique (product_id, no),
  unique (product_id, address_key),                             -- a second case with the same address is refused. Empty ones may repeat
  constraint customer_case_version_same_customer foreign key (customer_id, product_id, version_id) references team_version (customer_id, product_id, id)
);

-- One statement. Written once. An erase of a person empties its words and keeps the row.
create table case_claim (
  id              uuid primary key default gen_random_uuid(),
  customer_id     uuid not null,
  case_id         uuid not null,
  no              int not null constraint case_claim_no check (no > 0),
  question        text not null constraint case_claim_question check (question ~ '^[a-z][a-z0-9_]{0,59}$'),
  mark            text not null constraint case_claim_mark check (mark in ('sourced', 'guess', 'unknown')),
  text            text constraint case_claim_text check (char_length(text) between 1 and 2000),
  value           text constraint case_claim_value check (char_length(value) between 1 and 200),
  absent          boolean not null default false,               -- looked for and not there: no words to quote
  event           text constraint case_claim_event check (event ~ '^[a-z][a-z0-9_]{0,59}$'),
  happened_on     date,                                         -- the day of the event, not of the page
  source_address  text constraint case_claim_source_address check (source_address ~ '^https?://' and char_length(source_address) <= 2000),
  source_title    text constraint case_claim_source_title check (char_length(source_title) between 1 and 500),
  source_date     date,
  read_at         timestamptz,
  quote           text constraint case_claim_quote check (char_length(quote) between 1 and 2000),
  basis           text constraint case_claim_basis check (char_length(basis) between 1 and 2000),
  looked_at       jsonb constraint case_claim_looked_at check (
                    jsonb_typeof(looked_at) = 'array' and jsonb_array_length(looked_at) > 0
                    and not jsonb_path_exists(looked_at, '$[*] ? (!(@.address like_regex "^https?://") || !(@.opened == "content" || @.opened == "refused" || @.opened == "empty"))')),
  about_person    text constraint case_claim_about_person check (about_person ~ '^p[0-9]{1,3}$'),
  test            boolean not null default false,               -- a test answer, shown as one wherever it is used
  model           text constraint case_claim_model check (char_length(model) between 1 and 100),
  version_id      uuid not null,
  run_id          uuid,                                         -- the run's first task (task.root_id). No key, the claim outlives it
  who             text not null,
  at              timestamptz not null,
  erased_at       timestamptz,
  constraint case_claim_event_whole check ((event is null) = (happened_on is null)),
  constraint case_claim_absent check (not absent or mark = 'sourced'),
  constraint case_claim_by_agent check ((who like 'agent:%') = (model is not null)),
  constraint case_claim_whole check (
    case when erased_at is not null then
           text is null and value is null and quote is null and basis is null and looked_at is null
           and source_address is null and source_title is null and about_person is not null
         when text is null then false
         when mark = 'guess' then basis is not null and quote is null and source_address is null
         when mark = 'unknown' then looked_at is not null and value is null and quote is null and source_address is null
         when absent then looked_at is not null and read_at is not null and quote is null and source_address is null
           and not jsonb_path_exists(looked_at, '$[*] ? (@.opened != "content")')     -- "could not look" is never "not there"
         when who like 'agent:%' or who like 'rule:%' then
           source_address is not null and source_title is not null and quote is not null and read_at is not null
         else true end),                                        -- a person's own answer: the person is the source
  unique (case_id, no),
  unique (customer_id, case_id, id),
  constraint case_claim_case_same_customer foreign key (customer_id, case_id) references customer_case (customer_id, id),
  constraint case_claim_version_same_customer foreign key (customer_id, version_id) references team_version (customer_id, id)
);

create table case_claim_tie (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null,
  case_id      uuid not null,
  from_claim   uuid not null,
  to_claim     uuid not null constraint case_claim_tie_two check (to_claim <> from_claim),
  kind         text not null constraint case_claim_tie_kind check (kind in ('rests_on', 'confirms', 'conflicts', 'corrects')),
  who          text not null,
  at           timestamptz not null,
  unique (from_claim, to_claim, kind),
  constraint case_claim_tie_from_same_customer foreign key (customer_id, case_id, from_claim) references case_claim (customer_id, case_id, id),
  constraint case_claim_tie_to_same_customer foreign key (customer_id, case_id, to_claim) references case_claim (customer_id, case_id, id)
);

-- The checker opened the source again. The newest one counts.
create table case_claim_check (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null,
  case_id      uuid not null,
  claim_id     uuid not null,
  verdict      text not null constraint case_claim_check_verdict check (verdict in ('holds', 'does_not_hold', 'cannot_open')),
  saw          text constraint case_claim_check_saw check (char_length(saw) between 1 and 2000),
  model        text constraint case_claim_check_model check (char_length(model) between 1 and 100),
  run_id       uuid,
  who          text not null,
  at           timestamptz not null,
  constraint case_claim_check_by_agent check ((who like 'agent:%') = (model is not null)),
  constraint case_claim_check_claim_same_customer foreign key (customer_id, case_id, claim_id) references case_claim (customer_id, case_id, id)
);
create index case_claim_check_claim on case_claim_check (claim_id, at desc);

-- Every score is kept. Code gives the points and adds them up; the database adds them up again.
create table case_score (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null,
  case_id      uuid not null,
  n            int not null constraint case_score_n check (n > 0),
  version_id   uuid not null,
  stage        text not null constraint case_score_stage check (stage in ('card', 'file')),
  scored_on    date not null,                                   -- the day freshness was counted from
  proven       int not null,
  possible     int not null,
  line         int not null,
  outcome      text not null constraint case_score_outcome check (outcome in ('passed', 'one_answer', 'under_line', 'stopped')),
  asks         text constraint case_score_asks check (asks ~ '^[a-z][a-z0-9_]{0,59}$'),   -- the one signal or rule to ask about
  test         boolean not null default false,                  -- a test answer stands behind it
  run_id       uuid,
  who          text not null,
  at           timestamptz not null,
  constraint case_score_points check (0 <= proven and proven <= possible and possible <= 100 and line between 1 and 100),
  constraint case_score_asks_whole check ((outcome = 'one_answer') = (asks is not null)),
  unique (case_id, n),
  unique (customer_id, case_id, id),
  constraint case_score_case_same_customer foreign key (customer_id, case_id) references customer_case (customer_id, id),
  constraint case_score_version_same_customer foreign key (customer_id, version_id) references team_version (customer_id, id)
);

-- One line of a score: a signal with its points, or a stop rule with its answer.
create table case_score_answer (
  customer_id  uuid not null,
  case_id      uuid not null,
  score_id     uuid not null,
  kind         text not null constraint case_score_answer_kind check (kind in ('signal', 'rule')),
  key          text not null constraint case_score_answer_key check (key ~ '^[a-z][a-z0-9_]{0,59}$'),
  part         text constraint case_score_answer_part check (part ~ '^[a-z][a-z0-9_]{0,59}$'),
  said         text not null constraint case_score_answer_said check (said in ('full', 'half', 'none', 'yes', 'no', 'unknown')),
  answer       text not null constraint case_score_answer_answer check (answer in ('full', 'half', 'none', 'yes', 'no', 'unknown')),
  held_back    text constraint case_score_answer_held_back check (held_back in ('no_claim', 'guess', 'failed_check', 'cannot_open', 'too_old')),
  proven       int not null default 0,
  possible     int not null default 0,
  why          text constraint case_score_answer_why check (char_length(why) between 1 and 1000),
  primary key (score_id, kind, key),
  constraint case_score_answer_points check (0 <= proven and proven <= possible and possible <= 100),
  constraint case_score_answer_whole check (
    case kind when 'signal' then part is not null and said not in ('yes', 'no') and answer not in ('yes', 'no')
              else part is null and possible = 0 and said in ('yes', 'no', 'unknown') and answer in ('yes', 'no', 'unknown') end),
  -- Counted as said, or held back to "unknown" with the reason.
  constraint case_score_answer_held check (case when held_back is null then answer = said else answer = 'unknown' and said <> 'unknown' end),
  constraint case_score_answer_score_same_customer foreign key (customer_id, case_id, score_id) references case_score (customer_id, case_id, id)
);

create table case_score_claim (
  customer_id  uuid not null,
  case_id      uuid not null,
  score_id     uuid not null,
  kind         text not null constraint case_score_claim_kind check (kind in ('signal', 'rule')),
  key          text not null,
  claim_id     uuid not null,
  primary key (score_id, kind, key, claim_id),
  constraint case_score_claim_score_same_customer foreign key (customer_id, case_id, score_id) references case_score (customer_id, case_id, id),
  constraint case_score_claim_answer foreign key (score_id, kind, key) references case_score_answer (score_id, kind, key),
  constraint case_score_claim_claim_same_customer foreign key (customer_id, case_id, claim_id) references case_claim (customer_id, case_id, id)
);

-- One row for each time a case stood in a state. The row without an end is where it stands now.
create table case_state (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null,
  case_id      uuid not null,
  state        text not null constraint case_state_state check (state ~ '^[a-z][a-z0-9_]{0,59}$'),
  kind         text not null constraint case_state_kind check (kind in ('new', 'working', 'waiting', 'resting', 'closed')),   -- the database's, from the version's file
  waits_for    text constraint case_state_waits_for check (waits_for in ('customer', 'outsider')),                            -- likewise
  asks_for     text constraint case_state_asks_for check (asks_for in ('answer', 'decision')),                                -- likewise
  next_step    text constraint case_state_next_step check (char_length(next_step) between 1 and 300),
  next_on      date,
  owner        text,                                            -- who takes the next step, in the form of "who"
  because      text not null constraint case_state_because check (because in ('opened', 'passed', 'one_answer', 'under_line', 'stopped', 'person')),
  score_id     uuid,                                            -- the score that led here
  result       text constraint case_state_result check (result ~ '^[a-z][a-z0-9_]{0,59}$'),
  result_kind  text constraint case_state_result_kind check (result_kind in ('good', 'bad', 'no_answer', 'refused', 'stopped')),   -- the database's
  stop_rule    text constraint case_state_stop_rule check (stop_rule ~ '^[a-z][a-z0-9_]{0,59}$'),
  claim_id     uuid,                                            -- the claim behind the rule
  reason       text constraint case_state_reason check (char_length(reason) between 1 and 1000),
  version_id   uuid not null,
  who          text not null,
  at           timestamptz not null,                            -- since when
  until        timestamptz constraint case_state_until check (until >= at),
  constraint case_state_open_whole check (case when kind = 'closed' then next_step is null and next_on is null and owner is null
                                               else next_step is not null and next_on is not null and owner is not null end),
  constraint case_state_waiting check ((kind = 'waiting') = (waits_for is not null) and (waits_for is not distinct from 'customer') = (asks_for is not null)),
  constraint case_state_closed check ((kind = 'closed') = (result is not null) and (result is null) = (result_kind is null)),
  constraint case_state_stopped check ((result_kind is not distinct from 'stopped') = (stop_rule is not null) and (claim_id is null or stop_rule is not null)),
  constraint case_state_case_same_customer foreign key (customer_id, case_id) references customer_case (customer_id, id),
  constraint case_state_version_same_customer foreign key (customer_id, version_id) references team_version (customer_id, id),
  constraint case_state_score_same_customer foreign key (customer_id, case_id, score_id) references case_score (customer_id, case_id, id),
  constraint case_state_claim_same_customer foreign key (customer_id, case_id, claim_id) references case_claim (customer_id, case_id, id)
);
create unique index case_state_open on case_state (case_id) where until is null;
create index case_state_next on case_state (customer_id, next_on) where until is null and kind <> 'closed';

-- ---------- the log ----------
-- One line for every act. No name, no quote and no address: ids and fixed words only.
create table customer_log (
  id           uuid primary key default gen_random_uuid(),
  seq          bigint generated by default as identity,         -- the order of lines of one moment
  customer_id  uuid not null references customer (id),
  at           timestamptz not null,
  who          text not null constraint customer_log_who check (who ~ '^((ours|theirs):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|(agent|rule):[a-z][a-z0-9_]{0,39})$'),
  act          text not null constraint customer_log_act check (act in ('added', 'changed', 'handed_in', 'corrected', 'erased', 'read_back')),
  object       text not null constraint customer_log_object check (object in ('customer', 'short_name', 'person', 'duty', 'product', 'version', 'case', 'state', 'claim', 'tie', 'check', 'score', 'work')),
  object_id    uuid,
  case_id      uuid,                                            -- empty for a line about the customer itself
  result       text constraint customer_log_result check (result ~ '^[a-z0-9_/.-]{1,80}$'),
  source       uuid,                                            -- the claim that holds the page. Never the page's address
  version_id   uuid,
  run_id       uuid,
  ms           bigint constraint customer_log_ms check (ms >= 0),
  cost_usd     numeric constraint customer_log_cost check (cost_usd >= 0 and cost_usd < 'Infinity'),
  test         boolean not null default false,
  corrects     uuid,                                            -- a correction is a new line that points at the old one
  constraint customer_log_corrects check ((act = 'corrected') = (corrects is not null)),
  unique (customer_id, id),
  constraint customer_log_case_same_customer foreign key (customer_id, case_id) references customer_case (customer_id, id),
  constraint customer_log_version_same_customer foreign key (customer_id, version_id) references team_version (customer_id, id),
  constraint customer_log_corrects_same_customer foreign key (customer_id, corrects) references customer_log (customer_id, id)
);
create index customer_log_case on customer_log (customer_id, case_id, at, seq);
comment on table customer_log is 'One line for every act on a customer and its cases (0093). Added by the database, never changed.';

-- ---------- triggers. All run as the role that writes, so the seal holds inside them too ----------
-- Who and when are the database's: whatever a writer put there is replaced.
create function customer_stamp() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if not public.customer_read_back() then
    new.at := clock_timestamp();
    new.who := nullif(current_setting('hq.customer_who', true), '');
    if new.who is null then
      raise exception 'this transaction did not say who writes (hq.customer_who)' using errcode = '23502';
    end if;
  end if;
  return new;
end $$;

-- A person named in "who" must be one of this customer's, or one of ours. In plpgsql on purpose: a plain SQL function keeps
-- the row rules of the role that ran it first in a transaction, and a transaction may step from the owner into another role.
create function customer_who_exists(who text, customer uuid) returns boolean language plpgsql stable
  set search_path = pg_catalog, public, pg_temp as $$
begin
  return case split_part(who, ':', 1)
    when 'theirs' then exists (select from public.customer_person p where p.customer_id = customer and p.id = split_part(who, ':', 2)::uuid)
    when 'ours' then exists (select from public.person p where p.id = split_part(who, ':', 2)::uuid and p.role <> 'customer')
    else who ~ '^(agent|rule):[a-z][a-z0-9_]{0,39}$' end;
end $$;

create function customer_log_who() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if not public.customer_who_exists(new.who, new.customer_id) then
    raise exception 'the log names nobody this customer knows' using errcode = '23503';
  end if;
  return new;
end $$;

-- The line of each row. TG_ARGV: the object's word.
create function customer_log_line() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  r jsonb := to_jsonb(new);
begin
  if public.customer_read_back() then return null; end if;
  insert into public.customer_log (customer_id, act, object, object_id, case_id, result, source, version_id, run_id, test)
  values (
    case tg_argv[0] when 'customer' then (r ->> 'id')::uuid else (r ->> 'customer_id')::uuid end,
    case tg_op when 'INSERT' then 'added' else case when r ->> 'erased_at' is null then 'changed' else 'erased' end end,
    tg_argv[0],
    (r ->> 'id')::uuid,
    case tg_argv[0] when 'case' then (r ->> 'id')::uuid else (r ->> 'case_id')::uuid end,
    case tg_argv[0]
      when 'state' then concat_ws('/', r ->> 'state', r ->> 'result')
      when 'claim' then r ->> 'mark'
      when 'tie' then r ->> 'kind'
      when 'check' then r ->> 'verdict'
      when 'score' then concat(r ->> 'proven', '-', r ->> 'possible', '/', r ->> 'outcome')
      when 'duty' then concat(r ->> 'side', '/', r ->> 'topic')
      when 'version' then r ->> 'folder'
      when 'short_name' then null
      when 'person' then null
      else r ->> 'state' end,
    case tg_argv[0] when 'claim' then (r ->> 'id')::uuid else (r ->> 'claim_id')::uuid end,
    case tg_argv[0] when 'version' then (r ->> 'id')::uuid else (r ->> 'version_id')::uuid end,
    (r ->> 'run_id')::uuid,
    coalesce((r ->> 'test')::boolean, false));
  return null;
end $$;

-- Written once. Only the erase right gets past, and its rights name the few columns it may empty.
create function customer_written_once() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_level = 'ROW' and current_user = 'hq_maint' then
    return case tg_op when 'DELETE' then old else new end;
  end if;
  raise exception '% is written once: % is refused', tg_table_name, lower(tg_op) using errcode = '42501';
end $$;

-- A state takes its kind from the version's file, ends the state before it, and may ask for a decision only when every
-- claim behind the newest score was checked.
create function case_state_from_file() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  team jsonb;
  s jsonb;
  open_claims int;
begin
  if public.customer_read_back() then return new; end if;
  select v.file -> 'team' into team
    from public.team_version v join public.customer_case c on c.customer_id = v.customer_id and c.product_id = v.product_id
   where v.id = new.version_id and c.id = new.case_id;
  select x into s from jsonb_array_elements(team -> 'states') x where x ->> 'key' = new.state;
  if s is null then
    raise exception 'the team''s version has no state "%"', new.state using errcode = '23514';
  end if;
  new.kind := s ->> 'kind';
  new.waits_for := s ->> 'waits_for';
  new.asks_for := s ->> 'asks';
  new.until := null;
  new.result_kind := (select x ->> 'kind' from jsonb_array_elements(team -> 'results') x where x ->> 'key' = new.result);
  if new.result is not null and new.result_kind is null then
    raise exception 'the team''s version has no result "%"', new.result using errcode = '23514';
  end if;
  if new.owner is not null and not public.customer_who_exists(new.owner, new.customer_id) then
    raise exception 'the next step''s owner is nobody this customer knows' using errcode = '23503';
  end if;
  if new.asks_for = 'decision' then
    select count(*) into open_claims
      from public.case_score_claim sc
      join public.case_claim cl on cl.id = sc.claim_id and cl.mark = 'sourced' and cl.who like 'agent:%'
     where sc.score_id = (select z.id from public.case_score z where z.case_id = new.case_id order by z.n desc limit 1)
       and not exists (select from public.case_claim_check k where k.claim_id = sc.claim_id);
    if open_claims > 0 then
      raise exception 'a decision cannot be asked: % claims behind the score are not checked', open_claims using errcode = '23514';
    end if;
  end if;
  update public.case_state set until = new.at where case_id = new.case_id and until is null;
  return new;
end $$;

-- At the end of the transaction a case stands in exactly one state.
create function case_has_state() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  the_case uuid := case tg_table_name when 'customer_case' then (to_jsonb(new) ->> 'id')::uuid else (to_jsonb(new) ->> 'case_id')::uuid end;
begin
  if (select count(*) from public.case_state s where s.case_id = the_case and s.until is null) <> 1 then
    raise exception 'a case must stand in one state' using errcode = '23514';
  end if;
  return null;
end $$;

-- At the end of the transaction the score is the sum of its signals.
create function case_score_adds_up() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  the_score uuid := case tg_table_name when 'case_score' then (to_jsonb(new) ->> 'id')::uuid else (to_jsonb(new) ->> 'score_id')::uuid end;
begin
  if not exists (select from public.case_score z where z.id = the_score
                   and (z.proven, z.possible) = (select coalesce(sum(a.proven), 0), coalesce(sum(a.possible), 0)
                                                   from public.case_score_answer a where a.score_id = the_score)) then
    raise exception 'a score is the sum of its signals' using errcode = '23514';
  end if;
  return null;
end $$;

-- The checker is never the model that wrote the claim.
create function case_check_other_model() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if exists (select from public.case_claim c where c.id = new.claim_id and (c.model = new.model or c.who = new.who)) then
    raise exception 'a claim is checked by another model than the one that wrote it' using errcode = '23514';
  end if;
  return new;
end $$;

do $$
declare
  t text;
  word text;
begin
  -- Triggers of one kind fire in the order of their names: the stamp (a_) comes before what reads it (b_).
  foreach t in array array['team_version', 'customer_case', 'case_claim', 'case_claim_tie', 'case_claim_check', 'case_score', 'case_state', 'customer_log'] loop
    execute format('create trigger a_stamp before insert on %I for each row execute function customer_stamp()', t);
  end loop;
  for t, word in values ('customer', 'customer'), ('customer_person', 'person'), ('customer_duty', 'duty'), ('customer_product', 'product'),
                        ('customer_case', 'case'), ('customer_short_name', 'short_name') loop
    execute format('create trigger z_log after insert or update on %I for each row execute function customer_log_line(%L)', t, word);
  end loop;
  for t, word in values ('team_version', 'version'), ('case_claim', 'claim'), ('case_claim_tie', 'tie'), ('case_claim_check', 'check'),
                        ('case_score', 'score'), ('case_state', 'state') loop
    execute format('create trigger z_log after insert on %I for each row execute function customer_log_line(%L)', t, word);
  end loop;
  foreach t in array array['team_version', 'case_claim', 'case_claim_tie', 'case_claim_check', 'case_score', 'case_score_answer', 'case_score_claim', 'customer_log'] loop
    execute format('create trigger b_once before update or delete on %I for each row execute function customer_written_once()', t);
  end loop;
end $$;
create trigger z_log_erase after update of erased_at on case_claim for each row execute function customer_log_line('claim');
create trigger b_who before insert on customer_log for each row execute function customer_log_who();
create trigger b_file before insert on case_state for each row execute function case_state_from_file();
create trigger b_model before insert on case_claim_check for each row execute function case_check_other_model();
create constraint trigger case_stands after insert on customer_case deferrable initially deferred for each row execute function case_has_state();
create constraint trigger state_stands after insert or update on case_state deferrable initially deferred for each row execute function case_has_state();
create constraint trigger score_sum after insert on case_score deferrable initially deferred for each row execute function case_score_adds_up();
create constraint trigger answer_sum after insert on case_score_answer deferrable initially deferred for each row execute function case_score_adds_up();

-- ---------- the seal ----------
do $$
declare
  t text;
  tables text[] := array['customer', 'customer_short_name', 'customer_person', 'customer_duty', 'customer_product', 'team_version', 'customer_case',
                         'case_claim', 'case_claim_tie', 'case_claim_check', 'case_score', 'case_score_answer', 'case_score_claim', 'case_state', 'customer_log'];
  col text;
begin
  foreach t in array tables loop
    col := case t when 'customer' then 'id' else 'customer_id' end;
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %I on %I for all to hq_app using (%I = (select public.current_customer())) with check (%I = (select public.current_customer()))', t || '_app', t, col, col);
    execute format('create policy %I on %I for all to hq_maint using (true) with check (true)', t || '_maint', t);
    execute format('create policy %I on %I for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', t || '_owner', t, current_user);
    execute format('create trigger c_never_emptied before truncate on %I for each statement execute function customer_written_once()', t);
    execute format('revoke all on %I from public', t);
    execute format('grant select on %I to hq_app', t);
    execute format('grant select, delete on %I to hq_maint', t);
  end loop;
end $$;
-- The one door before a customer is named: short names and ids, for our own work only.
create policy customer_short_name_find on customer_short_name for select to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '');

grant insert on customer, customer_short_name, customer_person, customer_duty, customer_product, team_version, customer_case, case_claim,
  case_claim_tie, case_claim_check, case_score, case_score_answer, case_score_claim, case_state to hq_app;
grant insert (customer_id, act, object, object_id, case_id, result, source, version_id, run_id, ms, cost_usd, test, corrects) on customer_log to hq_app, hq_maint;
grant update (name, state, language, time_zone, first_day) on customer to hq_app;
grant update (until) on customer_short_name, customer_duty, case_state to hq_app;
grant update (name, address_as, job_title, active_from, active_until) on customer_person to hq_app;
grant update (product, line, state, since, until) on customer_product to hq_app;
grant update (name, address, address_key, other_names, fields, mode) on customer_case to hq_app;
-- An erase of a person empties words and keeps the rows.
grant update (name, address_as, job_title, erased_at) on customer_person to hq_maint;
grant update (text, value, quote, basis, looked_at, source_address, source_title, erased_at) on case_claim to hq_maint;
grant update (saw) on case_claim_check to hq_maint;
grant update (why) on case_score_answer to hq_maint;
grant update (next_step, reason) on case_state to hq_maint;

revoke execute on function current_customer(), customer_read_back(), customer_stamp(), customer_who_exists(text, uuid), customer_log_who(),
  customer_log_line(), customer_written_once(), case_state_from_file(), case_has_state(), case_score_adds_up(), case_check_other_model() from public;
grant execute on function current_customer(), customer_read_back(), customer_who_exists(text, uuid) to hq_app, hq_maint;
