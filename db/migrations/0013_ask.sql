set local hq.all_brains = 'on';
-- 0013: what Ask stores (task W2B3A-C2c, from reports/w2-c2-lines.md, rounds 1 to 3 and F3-1).
--
-- What it adds:
--   1. conversation: a group of turns one person started. On answer: conversation_id and turn, both or neither.
--      The exam and the command line write neither, so their insert does not change.
--   2. answer.question_plain: the question folded the Turkish way, stored, for History search (never by lower()). A partial index on
--      the Brain's turns, newest first. No text-match index: under the seal "like" is not leakproof, so the planner
--      would not use one (measured in the note).
--   3. mark and mark_undo: a person's keep or flag, and taking one back. Rows are only added.
--   4. answer.asked_as_level and asked_as_sections: what the asker could see. Null on the exam path.
--   5. answer.unchecked and answer.searched, for the engine line to fill. claim.retired_at: when a fact left
--      "live", written only by the database. An answer is "changed" when a fact in its packet has a retired_at
--      later than the answer; that is worked out when read, never stored.
--   5a. The Brain may ask back: answer.ask_back, the choices in ask_back_choice, and the tap (ask_back_pick,
--      ask_back_picked_at). The pick is a key into its own turn's choices.
--   6. The seal on the four new tables, exactly as 0006 did it for its six.
--
-- The first line: no statement here updates or deletes rows of a sealed table. The only rows that change are
-- answer's, whose question_plain the database fills while it adds the column (a table rewrite). The line is here
-- because the runner refuses a file that names a sealed table without it.
-- No backfill of claim.retired_at: a fact out of "live" before 0013 keeps a null. Every turn is newer than 0013,
-- so the "changed" rule never counts such a fact.

-- ---------- 1. conversation and turn ----------
-- A conversation holds no text, so it needs no level. Its day and title are worked out, never stored.
create table conversation (
  id          uuid primary key default gen_random_uuid(),
  brain_id    uuid not null references brain (id),
  started_by  uuid not null references person (id),
  created_at  timestamptz not null default now(),
  constraint conversation_brain_id_key unique (brain_id, id)
);
create index conversation_brain_time on conversation (brain_id, created_at desc);

alter table answer
  add column conversation_id uuid,
  add column turn int check (turn >= 1),
  add constraint answer_turn_pair check ((conversation_id is null) = (turn is null)),
  add constraint answer_conversation_same_brain
    foreign key (brain_id, conversation_id) references conversation (brain_id, id);
create unique index answer_turn on answer (brain_id, conversation_id, turn) where conversation_id is not null;

-- ---------- 2. the folded question, for search ----------
-- Small letters the Turkish way, then the Turkish letters as Latin ones. A to Z are made small by a letter swap,
-- not by lower(): lower() follows the server's language setting, so "É" would stay "É" on one server and become
-- "é" on another, and a stored column must come out the same everywhere. So only the Turkish capitals, A to Z and
-- the Latin-1 capitals (À to Þ) are made small, by a fixed swap; every other letter is kept as it is
-- (SOCIÉTÉ gives société, never societe).
-- Its twin in code is plainQuestion() in services/access/src/data/ask.ts; a test holds the two equal.
alter table answer
  add column question_plain text generated always as (
    translate(translate(translate(normalize(question, NFC), 'İIŞĞÜÖÇÂÎÛ', 'iışğüöçâîû'),
                        'ABCDEFGHIJKLMNOPQRSTUVWXYZÀÁÃÄÅÆÈÉÊËÌÍÏÐÑÒÓÔÕØÙÚÝÞ',
                        'abcdefghijklmnopqrstuvwxyzàáãäåæèéêëìíïðñòóôõøùúýþ'),
              'ışğüöçâîû', 'isguocaiu')) stored not null;
create index answer_brain_time on answer (brain_id, created_at desc) where conversation_id is not null;

-- ---------- 3. keep, flag and undo ----------
create table mark (
  id         uuid primary key default gen_random_uuid(),
  brain_id   uuid not null references brain (id),
  kind       text not null check (kind in ('keep', 'flag')),
  answer_id  uuid,
  claim_id   uuid,
  reason     text check (reason in ('wrong', 'missing', 'badly_told')),
  by_person  uuid not null references person (id),
  at         timestamptz not null default now(),
  constraint mark_brain_id_key      unique (brain_id, id),
  constraint mark_answer_same_brain foreign key (brain_id, answer_id) references answer (brain_id, id),
  constraint mark_claim_same_brain  foreign key (brain_id, claim_id)  references claim (brain_id, id),
  constraint mark_shape check (case
    when kind = 'keep' then answer_id is not null and claim_id is null and reason is null
    else reason is not null and (answer_id is not null or claim_id is not null) end)
);
create index mark_list   on mark (brain_id, kind, at desc);
create index mark_answer on mark (brain_id, answer_id) where answer_id is not null;
create index mark_claim  on mark (brain_id, claim_id)  where claim_id is not null;

-- A mark stands while no undo names it. The mark is the key, so a mark is undone at most once.
create table mark_undo (
  brain_id   uuid not null references brain (id),
  mark_id    uuid not null,
  by_person  uuid not null references person (id),
  at         timestamptz not null default now(),
  primary key (brain_id, mark_id),
  constraint mark_undo_same_brain foreign key (brain_id, mark_id) references mark (brain_id, id)
);

-- ---------- 4. what the asker could see ----------
alter table answer
  add column asked_as_level    smallint check (asked_as_level between 1 and 4),
  add column asked_as_sections text[],
  add constraint answer_asked_as_pair check ((asked_as_level is null) = (asked_as_sections is null));

-- ---------- 5. unchecked sentences, the "of N", and when a fact left "live" ----------
alter table answer
  add column unchecked jsonb not null default '[]' check (jsonb_typeof(unchecked) = 'array'),
  add column searched  int check (searched >= 0);

alter table claim add column retired_at timestamptz;
create function claim_retired() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'INSERT' then new.retired_at := null;                               -- a value from code is ignored
  elsif old.state = 'live' and new.state <> 'live' then new.retired_at := now(); -- the move out of live
  elsif new.state = 'live' then new.retired_at := null;                          -- back to live
  else new.retired_at := old.retired_at;                                         -- any other write keeps it
  end if;
  return new;
end $$;
revoke execute on function claim_retired() from public;
create trigger claim_retired_insert before insert on claim
  for each row when (new.retired_at is not null) execute function claim_retired();
create trigger claim_retired_update before update on claim
  for each row when (old.state is distinct from new.state or old.retired_at is distinct from new.retired_at)
  execute function claim_retired();
alter table claim add constraint claim_retired_not_live check (retired_at is null or state <> 'live');

-- ---------- 5a. the Brain asks back ----------
-- A turn can be a question back instead of an answer. Only a turn in a conversation can be one, so the exam path
-- never holds one. The tap is written once, by the tap route only.
alter table answer
  add column ask_back           text check (char_length(ask_back) between 1 and 300),
  add column ask_back_pick      smallint,
  add column ask_back_picked_at timestamptz,
  add constraint answer_ask_back_in_turn   check (ask_back is null or conversation_id is not null),
  add constraint answer_ask_back_pick_pair check ((ask_back_pick is null) = (ask_back_picked_at is null)),
  add constraint answer_ask_back_pick_open check (ask_back_pick is null or ask_back is not null);

-- Up to five choices, 1 to 5, each naming a thing of the same Brain. Choice 0 is "hepsi" (all) and names none.
-- Erasing an answer takes its choices with it (the key cascades), so the two tables that point at each other can
-- still be erased.
create table ask_back_choice (
  brain_id   uuid not null references brain (id),
  answer_id  uuid not null,
  n          smallint not null check (n between 0 and 5),
  label      text not null check (char_length(label) between 1 and 80),
  thing_id   uuid,
  primary key (brain_id, answer_id, n),
  constraint ask_back_choice_answer_same_brain foreign key (brain_id, answer_id) references answer (brain_id, id) on delete cascade,
  constraint ask_back_choice_thing_same_brain  foreign key (brain_id, thing_id)  references thing (brain_id, id),
  constraint ask_back_choice_shape check ((n = 0) = (thing_id is null))
);
-- The tap names a choice of its own turn, in its own Brain.
alter table answer add constraint answer_ask_back_pick_same_brain
  foreign key (brain_id, id, ask_back_pick) references ask_back_choice (brain_id, answer_id, n);

-- ---------- 6. the seal on the four new tables, exactly as 0006 ----------
do $$
declare t text;
begin
  foreach t in array array['conversation', 'mark', 'mark_undo', 'ask_back_choice'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('create policy %I on public.%I for all to hq_app using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()))', t || '_app', t);
    execute format('create policy %I on public.%I for select to hq_maint using (true)', t || '_maint', t);
    execute format('create policy %I on public.%I for delete to hq_maint using (true)', t || '_maint_erase', t);
    execute format('create policy %I on public.%I for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', t || '_owner', t, current_user);
  end loop;
end $$;

-- The access service reads and adds them in the Brain it named. It never changes or deletes one.
-- The erase rights read and delete them. The record service and a share link get nothing.
revoke all on conversation, mark, mark_undo, ask_back_choice from public;
grant select, insert on conversation, mark, mark_undo, ask_back_choice to hq_app;
grant select, delete on conversation, mark, mark_undo, ask_back_choice to hq_maint;
