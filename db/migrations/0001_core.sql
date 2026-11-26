-- 0001_core.sql
-- The database is the contract between the record service (Python) and the access service (TypeScript).
-- The two services never call each other. Read docs/contracts/data.md before changing anything here.
-- Rules that hold everywhere:
--   * Every row that carries knowledge belongs to exactly one Brain (brain_id). A query without a Brain is a bug.
--   * Nothing is deleted. A claim is replaced (state 'superseded') or closed, a thing is merged, a record is kept as it arrived.
--   * A worker cannot write a claim without the passage it rests on, except its own guesses, ideas, gaps and lessons.

create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

-- ---------- people ----------
create table person (
  id          uuid primary key default gen_random_uuid(),
  email       text not null unique,
  name        text not null default '',
  role        text not null default 'founder' check (role in ('founder', 'engineer', 'guest')),
  created_at  timestamptz not null default now()
);

-- ---------- Brains: sealed containers ----------
create table brain (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('own', 'company', 'sector')),
  slug          text not null unique,
  name          text not null,
  state         text not null default 'target' check (state in ('ours', 'target', 'prospect', 'customer', 'sector', 'archived')),
  sector        text,
  next_meeting  date,
  summary       text,                       -- written from the section summaries, never from the whole Brain
  created_at    timestamptz not null default now()
);
create unique index brain_only_one_own on brain (kind) where kind = 'own';

create table section (
  brain_kind  text not null check (brain_kind in ('own', 'company', 'sector')),
  code        text not null,                -- one letter: I B P D H F for a company, M R O D C Y L for our own
  name        text not null,
  color       text not null,
  us_only     boolean not null default false,
  pos         int not null,
  primary key (brain_kind, code)
);

create table question (
  brain_kind    text not null,
  code          text not null,              -- section letter + number, e.g. B3
  section_code  text not null,
  label         text not null,              -- two or three words for the screen
  body          text not null,              -- the full question
  pos           int not null,
  primary key (brain_kind, code),
  foreign key (brain_kind, section_code) references section (brain_kind, code)
);

create table section_summary (
  brain_id      uuid not null references brain (id),
  section_code  text not null,
  body          text not null,
  claims_seen   int not null default 0,     -- how many live claims it was written from
  written_at    timestamptz not null default now(),
  primary key (brain_id, section_code)
);

-- ---------- records: every source, kept as it arrived ----------
create table record (
  id           uuid primary key default gen_random_uuid(),
  brain_id     uuid not null references brain (id),
  kind         text not null check (kind in ('web', 'file', 'note', 'registry', 'notice', 'meeting', 'own')),
  origin       text not null check (origin in ('crawl', 'upload', 'typed', 'lookup', 'share_link', 'import')),
  title        text not null,
  url          text,
  path         text,                        -- the folder path of a dropped file, kept as a hint for sorting
  mime         text,
  bytes        bigint,
  pages        int,
  sha256       text,
  storage_key  text,                        -- where the raw copy lives
  text_key     text,                        -- where the parsed text lives
  lang         text,
  doc_kind     text,                        -- the Sorter's label: offer, invoice, contract, meeting_note, cv, report, mail, sheet, other
  sensitivity  smallint not null default 1, -- 1 public, 2 internal, 3 personal data, 4 secret
  state        text not null default 'received' check (state in ('received', 'parsed', 'sorted', 'read', 'needs_you', 'skipped', 'failed')),
  batch_id     uuid,                        -- one drop of many files shares a batch
  sorted_by    text,                        -- 'rule', 'model' or 'hand'
  sort_conf    real,                        -- how sure the Sorter was, 0 to 1
  created_by   uuid references person (id),
  fetched_at   timestamptz not null default now(),
  meta         jsonb not null default '{}',
  unique (brain_id, sha256)
);
create index record_brain on record (brain_id, fetched_at desc);
create index record_batch on record (batch_id) where batch_id is not null;

create table passage (
  id          uuid primary key default gen_random_uuid(),
  record_id   uuid not null references record (id),
  page        int,
  start_char  int,
  end_char    int,
  body        text not null
);
create index passage_record on passage (record_id);

-- ---------- things and claims ----------
create table thing (
  id            uuid primary key default gen_random_uuid(),
  brain_id      uuid not null references brain (id),
  kind          text not null default 'other' check (kind in ('org', 'role', 'project', 'system', 'place', 'topic', 'offer', 'build', 'worker', 'money', 'company', 'other')),
  name          text not null,
  aliases       text[] not null default '{}',
  section_code  text not null,
  opens_brain   uuid references brain (id), -- in our own Brain: the company whose sealed Brain this dot opens
  merged_into   uuid references thing (id),
  created_at    timestamptz not null default now()
);
create index thing_brain on thing (brain_id);
create index thing_name_trgm on thing using gin (name gin_trgm_ops);

create table claim (
  id              uuid primary key default gen_random_uuid(),
  brain_id        uuid not null references brain (id),
  kind            text not null check (kind in ('fact', 'quote', 'signal', 'guess', 'idea', 'gap', 'need', 'ask', 'promise', 'objection', 'decision', 'lesson', 'wish', 'relation')),
  about_id        uuid references thing (id),   -- null means: about the Brain's own subject
  to_id           uuid references thing (id),   -- only for kind 'relation'
  relation        text,                         -- only for kind 'relation': funds, bids_with, decides, owns, lives_in, addresses, part_of ...
  section_code    text not null,
  question_code   text,
  short           text not null check (char_length(short) <= 48),
  body            text not null,
  grade           text check (grade ~ '^[A-C][1-3]$'),   -- source reliability A to C, information credibility 1 to 3
  likelihood      text check (likelihood in ('very likely', 'likely', 'roughly even', 'unlikely')),
  seen_by         text not null default 'us' check (seen_by in ('us', 'room')),
  origin          text not null check (origin in ('worker', 'hand', 'meeting', 'share_link', 'import')),
  record_id       uuid references record (id),
  passage_id      uuid references passage (id),
  task_id         uuid,
  worker          text,
  worker_version  int,
  created_by      uuid references person (id),
  due             date,                         -- for promises
  state           text not null default 'live' check (state in ('proposed', 'live', 'closed', 'superseded', 'rejected')),
  replaces        uuid references claim (id),
  created_at      timestamptz not null default now(),
  check (kind <> 'relation' or (about_id is not null and to_id is not null and relation is not null)),
  check (origin <> 'worker' or kind in ('guess', 'idea', 'gap', 'lesson') or passage_id is not null)
);
create index claim_brain on claim (brain_id, state);
create index claim_about on claim (about_id);
create index claim_record on claim (record_id);
create index claim_question on claim (brain_id, question_code);

-- how claims act on each other
create table claim_tie (
  from_id     uuid not null references claim (id),
  to_id       uuid not null references claim (id),
  tie         text not null check (tie in ('closes', 'scores_right', 'scores_wrong', 'clashes', 'rests_on')),
  created_at  timestamptz not null default now(),
  primary key (from_id, to_id, tie)
);

-- ---------- work: the task table is the queue, run_step is the event log ----------
create table task (
  id           uuid primary key default gen_random_uuid(),
  brain_id     uuid references brain (id),
  worker       text not null,
  kind         text not null default 'research' check (kind in ('research', 'move', 'manual', 'intake', 'ask', 'test', 'summary')),
  asked_by     uuid references person (id),    -- null for a schedule or an event
  trigger      text not null check (trigger in ('schedule', 'ask', 'event', 'hand')),
  input        jsonb not null default '{}',    -- ids only, never content
  parent_id    uuid references task (id),
  handover     text,
  state        text not null default 'queued' check (state in ('queued', 'running', 'done', 'failed', 'stopped', 'waiting')),
  wake_at      timestamptz not null default now(),
  attempts     int not null default 0,
  lease_until  timestamptz,
  budget_usd   numeric not null default 0,
  spent_usd    numeric not null default 0,
  dry_run      boolean not null default false, -- a Test: runs fully, writes no claims
  dedupe       text unique,
  created_at   timestamptz not null default now()
);
create index task_due on task (wake_at) where state in ('queued', 'running');
create index task_brain on task (brain_id, created_at desc);

create table run_step (
  task_id             uuid not null references task (id),
  n                   int not null,
  brain_id            uuid references brain (id),
  worker              text not null,
  worker_version      int,
  kind                text not null check (kind in ('model', 'tool', 'action', 'note')),
  verb                text not null,           -- found, fetched, wrote, guessed, checked, sorted, asked, stopped ...
  target              text,                    -- the address, file or thing it worked on
  state               text not null default 'ok' check (state in ('ok', 'failed', 'skipped', 'blocked')),
  model               text,
  tokens_in           int,
  tokens_out          int,
  tokens_cache_read   int,
  tokens_cache_write  int,
  cost_usd            numeric not null default 0,
  ms                  int,
  claims              int not null default 0,
  error               text,
  message             jsonb,                   -- exactly as sent or received, when kept
  at                  timestamptz not null default now(),
  primary key (task_id, n)
);
create index run_step_at on run_step (at desc);
create index run_step_worker on run_step (worker, at desc);
create index run_step_brain on run_step (brain_id, at desc);

-- every new step is announced, so the Live page and the strip need no polling
create function announce_step() returns trigger language plpgsql as $$
begin
  perform pg_notify('live', json_build_object('task_id', new.task_id, 'n', new.n, 'brain_id', new.brain_id, 'worker', new.worker, 'verb', new.verb,
    'target', left(coalesce(new.target, ''), 200), 'state', new.state, 'cost_usd', new.cost_usd, 'claims', new.claims, 'at', new.at)::text);
  return new;
end $$;
create trigger run_step_announce after insert on run_step for each row execute function announce_step();

create table worker_beat (                     -- "is it alive": one row per running worker, rewritten every few seconds
  worker   text not null,
  task_id  uuid not null references task (id),
  state    text not null check (state in ('working', 'waiting', 'idle')),
  target   text,
  at       timestamptz not null default now(),
  primary key (worker, task_id)
);

-- ---------- workers, routing, money ----------
create table worker_card (                     -- version 1 comes from workers/*.yaml; later versions are edits waiting for a yes
  worker      text not null,
  n           int not null,
  card        jsonb not null,
  status      text not null default 'draft' check (status in ('draft', 'waiting', 'current', 'rejected', 'retired')),
  created_by  uuid references person (id),
  created_at  timestamptz not null default now(),
  primary key (worker, n)
);
create unique index worker_card_one_current on worker_card (worker) where status = 'current';

create table worker_switch (
  worker  text primary key,
  paused  boolean not null default false
);

create table model_route (                     -- which model does which job; the Rules page edits this
  job    text primary key,
  model  text not null
);

create table model_price (                     -- dollars per million tokens; filled from the provider's price page, never from memory
  model               text not null,
  valid_from          date not null,
  usd_in              numeric not null,
  usd_out             numeric not null,
  usd_cache_read      numeric,
  usd_cache_write     numeric,
  primary key (model, valid_from)
);

create table budget (
  scope  text primary key,                     -- 'run:light', 'run:standard', 'run:deep', 'month', 'ask'
  usd    numeric not null
);

-- ---------- the Queue: everything that waits for a person ----------
create table queue_item (
  id          uuid primary key default gen_random_uuid(),
  brain_id    uuid references brain (id),
  kind        text not null check (kind in ('clash', 'score', 'promise', 'approve', 'sort', 'proposal', 'correction', 'answer', 'spend')),
  title       text not null,
  payload     jsonb not null default '{}',
  claim_id    uuid references claim (id),
  record_id   uuid references record (id),
  task_id     uuid references task (id),
  worker      text,
  due         date,
  state       text not null default 'open' check (state in ('open', 'done', 'dismissed')),
  decision    text,
  decided_by  uuid references person (id),
  decided_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index queue_open on queue_item (created_at) where state = 'open';

-- ---------- sharing and the audit trail ----------
create table share_link (
  id             uuid primary key default gen_random_uuid(),
  brain_id       uuid not null references brain (id),
  token_sha256   text not null unique,
  sections       text[] not null,              -- which sections this link may show; People is off unless listed
  allow_flags    boolean not null default true,
  allow_answers  boolean not null default true,
  expires_at     timestamptz not null,
  revoked_at     timestamptz,
  created_by     uuid references person (id),
  created_at     timestamptz not null default now()
);

create table share_open (
  link_id       uuid not null references share_link (id),
  at            timestamptz not null default now(),
  section_code  text,
  seconds       int
);

create table audit (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  person_id  uuid references person (id),
  action     text not null,
  object     text not null,
  detail     jsonb not null default '{}'
);
