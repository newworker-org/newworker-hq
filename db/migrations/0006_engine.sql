-- 0006: what the engine needs (wave 1): a fact's exact quote, its trust beside its state, the
-- Checker's verdict and a person's confirmation held apart from the writer, hard keys, matches
-- between things, answers with their facts, and the exam.
--
-- Why: product/contract-delta.md, section 2 (fourteen changes), with the coordinator's picks:
--   1. Trust is its own column beside "state". "state" keeps rule 2 and the share rule.
--   2. "In clash" and "Old" are worked out from ties and dates, never stored.
--   3. The Checker's verdict is columns on the claim, held by checks in the row. The run_step line is its log.
--   4. True answers of the exam are kept from the engine in code. No fourth set of rights.
--   5. A hard key is columns on the claim: a key is a fact with its source and its level.
-- What each column means, and who may do what: docs/contracts/data.md.
--
-- This file changes rows of sealed tables (claim). A migration that does must say so first.
set local hq.all_brains = 'on';

-- ---------- 1. the exact quote ----------
-- The words of the source, copied. A worker's claim with a passage has one that is not empty. Code
-- checks that it is found in the passage, word for word. Claims written before 0006 had no quote:
-- they take their passage's whole text, which is the source's own words too.
alter table claim add column quote text;
update claim c set quote = p.body from passage p
 where p.id = c.passage_id and c.origin = 'worker' and coalesce(c.quote, '') = '';
alter table claim add constraint claim_worker_quote
  check (origin <> 'worker' or passage_id is null or coalesce(quote, '') <> '');

-- ---------- 2. trust, beside the state ----------
-- draft: written, not yet checked. checked: the Checker said it holds. confirmed: a person said so.
-- Every claim from before 0006 is a draft.
alter table claim add column trust text not null default 'draft' check (trust in ('draft', 'checked', 'confirmed'));

-- ---------- 3. the Checker's verdict ----------
alter table task add constraint task_brain_id_key unique (brain_id, id);
alter table claim add column checked_by_worker  text;
alter table claim add column checked_by_version int;
alter table claim add column checked_task_id    uuid;
alter table claim add column checked_at         timestamptz;
alter table claim add column check_verdict      text check (check_verdict in ('holds', 'broken', 'not_sure'));
alter table claim add constraint claim_checked_task_same_brain foreign key (brain_id, checked_task_id) references task (brain_id, id);

-- ---------- 4. a person's confirmation ----------
alter table claim add column confirmed_by uuid references person (id);
alter table claim add column confirmed_at timestamptz;

-- ---------- 5. the writer is never the approver, for every writer ----------
-- A verdict names its checker and its time. Checked needs the verdict "holds". The checker is never
-- the worker that wrote the claim. Confirmed needs a person, who is never the person that wrote it.
alter table claim add constraint claim_verdict_has_checker
  check ((check_verdict is null) = (checked_by_worker is null) and (check_verdict is null) = (checked_at is null));
alter table claim add constraint claim_checked_holds
  check (trust <> 'checked' or check_verdict is not distinct from 'holds');
alter table claim add constraint claim_checker_not_writer
  check (checked_by_worker is null or checked_by_worker is distinct from worker);
alter table claim add constraint claim_confirmed_by_person
  check ((confirmed_by is null) = (confirmed_at is null) and (trust <> 'confirmed' or confirmed_by is not null));
alter table claim add constraint claim_confirmer_not_writer
  check (confirmed_by is null or confirmed_by is distinct from created_by);

-- ---------- 6. why a claim was retired ----------
-- Filled by code when a claim turns superseded or rejected: the Checker's "Broken", a person's "Wrong".
-- The database checks only that a claim rejected after the verdict "broken" says why.
alter table claim add column retired_reason text;
alter table claim add constraint claim_broken_says_why
  check (state <> 'rejected' or check_verdict is distinct from 'broken' or coalesce(retired_reason, '') <> '');

-- ---------- 7. hard keys ----------
-- A key is a fact with its source: a work e-mail, a tax number, a registry number, a contract number.
-- Both or neither. The value is kept in one written form, like person.email: no A to Z in capitals,
-- no space, tab or line break. An e-mail key is personal data: its writer states level 3 or more.
alter table claim add column key_kind  text check (key_kind in ('email', 'tax_no', 'registry_no', 'contract_no'));
alter table claim add column key_value text;
alter table claim add constraint claim_key_whole
  check ((key_kind is null) = (key_value is null));
alter table claim add constraint claim_key_normal
  check (key_value is null or (key_value <> '' and key_value !~ '[ABCDEFGHIJKLMNOPQRSTUVWXYZ \t\n\r\f\v]'));
alter table claim add constraint claim_email_key_personal
  check (key_kind is distinct from 'email' or coalesce(sensitivity_stated, 0) >= 3);
create index claim_key on claim (brain_id, key_kind, key_value) where key_kind is not null;

-- ---------- 8. more values ----------
alter table thing drop constraint thing_kind_check;
alter table thing add constraint thing_kind_check check (kind in
  ('org', 'role', 'project', 'system', 'place', 'topic', 'offer', 'build', 'worker', 'money', 'company', 'product', 'brand', 'other'));
alter table task drop constraint task_kind_check;
alter table task add constraint task_kind_check check (kind in
  ('research', 'move', 'manual', 'intake', 'ask', 'test', 'summary', 'check', 'match', 'exam'));
alter table queue_item drop constraint queue_item_kind_check;
alter table queue_item add constraint queue_item_kind_check check (kind in
  ('clash', 'score', 'promise', 'approve', 'sort', 'proposal', 'correction', 'answer', 'spend', 'match'));

-- ---------- 9. two things that may be one ----------
-- One row per pair, whichever comes first, so a refused pair is never suggested again. A match by a
-- hard key may be merged by the Matcher alone. A suggestion is merged or refused only by a person.
-- "evidence" holds the ids of the claims behind it. It has no key, so code never trusts it alone.
create table thing_match (
  id          uuid primary key default gen_random_uuid(),
  brain_id    uuid not null references brain (id),
  a_id        uuid not null,
  b_id        uuid not null,
  basis       text not null check (basis in ('hard_key', 'suggested')),
  evidence    uuid[] not null default '{}',
  state       text not null default 'suggested' check (state in ('suggested', 'merged', 'refused')),
  by_worker   text,
  decided_by  uuid references person (id),
  decided_at  timestamptz,
  created_at  timestamptz not null default now(),
  constraint thing_match_a_same_brain foreign key (brain_id, a_id) references thing (brain_id, id),
  constraint thing_match_b_same_brain foreign key (brain_id, b_id) references thing (brain_id, id),
  constraint thing_match_two_things check (a_id <> b_id),
  constraint thing_match_decided check ((decided_by is null) = (decided_at is null)),
  constraint thing_match_person_decides check (state = 'suggested' or (state = 'merged' and basis = 'hard_key') or decided_by is not null)
);
-- Each "one per" key starts with brain_id, so the same-Brain key answers first, not this one: a row
-- written in one Brain with ids of another never learns that the pair exists there.
create unique index thing_match_one_per_pair on thing_match (brain_id, least(a_id, b_id), greatest(a_id, b_id));

-- ---------- 10. an answer ----------
-- Its time per step, cost and model are the steps of its task (run_step), not copied here.
-- Its level is worked out, never written: the highest level of the facts in its packet, never below 2.
create table answer (
  id           uuid primary key default gen_random_uuid(),
  brain_id     uuid not null references brain (id),
  task_id      uuid not null,
  question     text not null,
  asked_by     uuid references person (id),
  known        jsonb not null default '[]' check (jsonb_typeof(known) = 'array'),
  thinking     text,
  found        boolean not null,
  ms_total     int check (ms_total >= 0),
  oldest_fact  date,
  from_kept    boolean not null default false,
  sensitivity  smallint not null constraint answer_level check (sensitivity between 1 and 4),
  created_at   timestamptz not null default now(),
  constraint answer_brain_id_key unique (brain_id, id),
  constraint answer_task_same_brain foreign key (brain_id, task_id) references task (brain_id, id)
);

-- ---------- 11. the facts an answer saw and used ----------
-- "sentence" is which Known sentence names the fact, counted from 0. This table is the proof, not "known".
create table answer_fact (
  id          uuid primary key default gen_random_uuid(),
  brain_id    uuid not null references brain (id),
  answer_id   uuid not null,
  claim_id    uuid not null,
  use         text not null check (use in ('seen', 'used')),
  sentence    int check (sentence >= 0),
  created_at  timestamptz not null default now(),
  constraint answer_fact_answer_same_brain foreign key (brain_id, answer_id) references answer (brain_id, id),
  constraint answer_fact_claim_same_brain  foreign key (brain_id, claim_id)  references claim (brain_id, id)
);
create unique index answer_fact_once on answer_fact (brain_id, answer_id, claim_id, coalesce(sentence, -1));
create index answer_fact_claim on answer_fact (claim_id);

-- ---------- 12. the exam's questions ----------
-- A true answer is written by a person before the engine answers. "asked_as_level" and
-- "asked_as_sections" say what the asker may see: they stand in for role and area until wave 5.
-- No worker tool reads this table: that is held in code, with a test.
create table exam_question (
  id                  uuid primary key default gen_random_uuid(),
  brain_id            uuid not null references brain (id),
  exam                text not null check (exam in ('brain', 'team', 'system')),
  kind                text not null check (kind in ('lookup', 'count', 'across', 'over_time', 'refuse')),
  body                text not null,
  true_answer         text not null,
  true_by             uuid not null references person (id),
  true_at             timestamptz not null default now(),
  asked_as_level      smallint not null constraint exam_question_asked_as_level check (asked_as_level between 1 and 4),
  asked_as_sections   text[] not null default '{}',
  frozen              boolean not null default false,
  sensitivity_stated  smallint not null constraint exam_question_level_stated check (sensitivity_stated between 1 and 4),
  created_at          timestamptz not null default now(),
  constraint exam_question_brain_id_key unique (brain_id, id)
);

-- A frozen question stays as it is: its words, its true answer, what its asker may see, and the
-- freeze itself. Only its level may still rise. This holds for every writer, not only in code.
create function exam_question_frozen() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if old.frozen and (new.brain_id, new.exam, new.kind, new.body, new.true_answer, new.true_by, new.true_at,
                     new.asked_as_level, new.asked_as_sections, new.frozen)
      is distinct from (old.brain_id, old.exam, old.kind, old.body, old.true_answer, old.true_by, old.true_at,
                        old.asked_as_level, old.asked_as_sections, old.frozen) then
    raise exception 'exam question % is frozen: its words and its true answer cannot change', old.id using errcode = '23514';
  end if;
  return new;
end $$;
create trigger exam_question_frozen before update on exam_question
  for each row execute function exam_question_frozen();

-- ---------- 13. an exam run and its marks ----------
-- "snapshot" holds the card versions and the model routes the run used.
create table exam_run (
  id          uuid primary key default gen_random_uuid(),
  brain_id    uuid not null references brain (id),
  started_by  uuid references person (id),
  started_at  timestamptz not null default now(),
  ended_at    timestamptz,
  snapshot    jsonb not null default '{}',
  score       numeric check (score >= 0 and score < 'Infinity'),
  constraint exam_run_brain_id_key unique (brain_id, id)
);

-- A mark is empty until a person gives it, and then names who and when.
create table exam_mark (
  id           uuid primary key default gen_random_uuid(),
  brain_id     uuid not null references brain (id),
  run_id       uuid not null,
  question_id  uuid not null,
  answer_id    uuid,
  code_check   jsonb not null default '{}',
  mark         text check (mark in ('right', 'partly', 'wrong', 'missed')),
  made_up      boolean not null default false,
  leak         boolean not null default false,
  why          text check (why in ('fact_missing', 'fact_wrong', 'wording')),
  marked_by    uuid references person (id),
  marked_at    timestamptz,
  constraint exam_mark_once unique (brain_id, run_id, question_id),
  constraint exam_mark_run_same_brain      foreign key (brain_id, run_id)      references exam_run (brain_id, id),
  constraint exam_mark_question_same_brain foreign key (brain_id, question_id) references exam_question (brain_id, id),
  constraint exam_mark_answer_same_brain   foreign key (brain_id, answer_id)   references answer (brain_id, id),
  constraint exam_mark_by_person check ((marked_by is null) = (marked_at is null) and (mark is null or marked_by is not null))
);

-- ---------- the level of an answer ----------
-- Worked out on every write of the answer, from the facts it names. A claim that cannot be seen counts
-- as level 4, as in claim_level. The facts are read "for share", for the reason 0002 gives at section_floor.
create function answer_level() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  from_facts smallint;
  seen       int;
  named      int;
begin
  select count(*) into named from public.answer_fact f where f.answer_id = new.id;
  select coalesce(max(x.level), 1), count(*) into from_facts, seen
    from (select c.sensitivity as level from public.answer_fact f join public.claim c on c.id = f.claim_id
           where f.answer_id = new.id for share of c) x;
  if seen < named then from_facts := 4; end if;
  new.sensitivity := greatest(2, from_facts);
  return new;
end $$;
create trigger answer_level before insert or update on answer
  for each row execute function answer_level();

-- A fact added to an answer's packet raises the answer at once.
create function answer_fact_added() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  update public.answer set sensitivity = sensitivity where id = new.answer_id;
  return null;
end $$;
create trigger answer_fact_added after insert or update on answer_fact
  for each row execute function answer_fact_added();

-- A claim whose level changes moves the answers that used it. It runs as whoever changed the claim:
-- the access service in its Brain, or the owner inside record_level_changed and section_floor_changed,
-- which switch hq.all_brains on for their own work.
create function claim_level_moves_answers() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  update public.answer a set sensitivity = a.sensitivity
   where a.id in (select f.answer_id from public.answer_fact f where f.claim_id = new.id);
  return null;
end $$;
create trigger claim_level_moves_answers after update on claim
  for each row when (old.sensitivity is distinct from new.sensitivity) execute function claim_level_moves_answers();

-- ---------- the seal on the six new tables, exactly as 0002 part 9 ----------
do $$
declare t text;
begin
  foreach t in array array['thing_match', 'answer', 'answer_fact', 'exam_question', 'exam_run', 'exam_mark'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('create policy %I on public.%I for all to hq_app using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()))', t || '_app', t);
    execute format('create policy %I on public.%I for select to hq_maint using (true)', t || '_maint', t);
    execute format('create policy %I on public.%I for delete to hq_maint using (true)', t || '_maint_erase', t);
    execute format('create policy %I on public.%I for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', t || '_owner', t, current_user);
  end loop;
end $$;

-- The access service reads, adds and changes them in the Brain it named. It never deletes.
-- The erase rights read and delete them. The record service and a share link get nothing.
grant select, insert, update on thing_match, answer, answer_fact, exam_question, exam_run, exam_mark to hq_app;
grant select, delete on thing_match, answer, answer_fact, exam_question, exam_run, exam_mark to hq_maint;

-- ---------- who made a task ----------
-- The rights a task was written with: 'hq_ingest' for the record service, 'hq_app' for the access
-- service. The database writes it, never a login: a value named on insert is replaced, and an update
-- keeps the old one. So the worker loop can fund only the record service's follow-up tasks (task C8).
-- Tasks from before 0006 are 'unknown', so none of them is funded by mistake.
alter table task add column made_by text;
update task set made_by = 'unknown';
alter table task alter column made_by set not null;
alter table task alter column made_by set default current_user;
create function task_made_by() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.made_by := current_user;
  else
    new.made_by := old.made_by;
  end if;
  return new;
end $$;
create trigger task_made_by before insert or update on task
  for each row execute function task_made_by();

-- ---------- 14. a share link reads only checked or confirmed facts ----------
-- It only narrows. No new column of claim is granted to hq_share: the column grants of 0002 still
-- list all it reads, so it cannot read the quote, a key, a checker or a verdict.
alter policy claim_share on claim to hq_share
  using (brain_id = (select public.share_brain()) and sensitivity <= 2 and state = 'live' and seen_by = 'room'
         and trust in ('checked', 'confirmed')
         and section_code = any ((select public.share_sections())::text[]));
