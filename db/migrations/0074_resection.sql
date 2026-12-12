set local hq.all_brains = 'on';
-- 0074 (contract list 1, line 15; plan 6, thread S3, task S3.1 "Önizle"): the preview of a re-sort after a section's
-- definition changes.
--
--   resection        one draft of new definitions for one or more sections of one Brain, and its preview. The draft
--                    changes nothing live: brain_section and brain.sections_version stay as they are. Its preview is
--                    one run of the worker `resection` over the Brain's live facts with these definitions.
--                    `based_on` is the Brain's sections_version when the draft was written: an apply (S3.2) is refused
--                    when it moved since. `facts` and `est_usd` are the price shown before the run. `before_counts`
--                    is the live facts per section the run read, `seen` how many it placed, `skipped` how many it
--                    could not (held back at level 3, or an answer it could not read), `moves` how many moves it wrote.
--                    `answers` keeps each finished call's answers (a fact's id to its section, "!" when held back),
--                    so a run taken again sends those calls no more. Önizle prices the draft again (facts, est_usd).
--   resection_move   the set of moves the preview wrote: one fact, the section it is in, the section the draft would
--                    put it in. Only facts that would move. S3.2 applies exactly this set and undoes it from from_code.
--
-- States: draft (priced, not run), running (its task is queued or running), ready (the set is written), failed,
-- applied and undone (S3.2), dropped (a person let it go). Nothing here moves a fact: S3.2's apply and undo do, in
-- the access service, with `applied_at`, `undone_at` and `undo` here.
--
-- Who may do what:
--   hq_app       reads, adds and moves the state of the drafts of the Brain it named; reads and adds their moves.
--                Never changes the definitions of a draft or a move, and deletes none.
--   hq_maint     reads and deletes both (the erase of a Brain takes them).
--   others       nothing. A customer's session reaches neither (the wall of 0052): customers never see a re-sort.
-- No row of a sealed table changes here. The first line is there because the file names sealed tables.

-- ---------- 1. a draft and its preview ----------
create table resection (
  id             uuid primary key default gen_random_uuid(),
  brain_id       uuid not null references brain (id),
  definitions    jsonb not null,
  based_on       int not null constraint resection_based_on check (based_on >= 1),
  state          text not null default 'draft' constraint resection_state
                   check (state in ('draft', 'running', 'ready', 'failed', 'applied', 'undone', 'dropped')),
  facts          int not null constraint resection_facts check (facts >= 0),
  est_usd        numeric not null constraint resection_est_usd check (est_usd >= 0 and est_usd < 'Infinity'),
  task_id        uuid,
  seen           int constraint resection_seen check (seen >= 0),
  skipped        int constraint resection_skipped check (skipped >= 0),
  moves          int constraint resection_moves check (moves >= 0),
  answers        jsonb not null default '{}' constraint resection_answers check (jsonb_typeof(answers) = 'object'
                   and not jsonb_path_exists(answers, '$.* ? (@.type() != "string")')),
  before_counts  jsonb constraint resection_before_counts check (jsonb_typeof(before_counts) = 'object'
                   and not jsonb_path_exists(before_counts, '$.* ? (@.type() != "number" || @ < 0)')),
  made_by        uuid not null references person (id),
  made_at        timestamptz not null default now(),
  ready_at       timestamptz,
  -- S3.2 "Uygula" and "Geri al". `undo` is what an undo needs and the facts no longer hold: each changed section's own
  -- definition before the apply (null: the kind's), and the facts whose room mark the apply took off.
  applied_at     timestamptz,
  undone_at      timestamptz,
  undo           jsonb constraint resection_undo check (jsonb_typeof(undo) = 'object'),
  constraint resection_brain_id_key unique (brain_id, id),
  constraint resection_task_same_brain foreign key (brain_id, task_id) references task (brain_id, id)
    on delete set null (task_id),
  -- A set that is ready says what it read; a draft and a running one have read nothing yet.
  constraint resection_read check (state not in ('ready', 'applied', 'undone')
    or (seen is not null and skipped is not null and moves is not null and before_counts is not null
        and ready_at is not null)),
  constraint resection_unread check (state not in ('draft', 'running') or (seen is null and moves is null and ready_at is null)),
  -- An applied set says when and keeps its undo; only an undone one says when it was undone.
  constraint resection_applied check ((state in ('applied', 'undone')) = (applied_at is not null and undo is not null)),
  constraint resection_undone check ((state = 'undone') = (undone_at is not null))
);
create index resection_brain on resection (brain_id, made_at desc);
comment on table resection is
  'A draft of new section definitions for one Brain and its preview (0074, S3.1). Nothing live changes.';

-- The draft's definitions: a letter of the Brain's kind (section_floor raises HQ001 for another), each 1 to 2000
-- letters, at least one. Checked on insert; no account may change them after.
create function resection_shape() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
declare
  k text;
  v jsonb;
begin
  if jsonb_typeof(new.definitions) <> 'object' or new.definitions = '{}'::jsonb then
    raise exception 'a draft names at least one section' using errcode = '23514', constraint = 'resection_definitions';
  end if;
  for k, v in select * from jsonb_each(new.definitions) loop
    if k !~ '^[A-Z]$' or jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') not between 1 and 2000 then
      raise exception 'a definition is one letter and 1 to 2000 characters' using errcode = '23514', constraint = 'resection_definitions';
    end if;
    perform public.section_floor(new.brain_id, k);
  end loop;
  return new;
end $$;
revoke execute on function resection_shape() from public;
create trigger resection_shape before insert or update of definitions, brain_id on resection
  for each row execute function resection_shape();

-- ---------- 2. the set of moves ----------
create table resection_move (
  brain_id      uuid not null,
  resection_id  uuid not null,
  claim_id      uuid not null,
  n             int not null constraint resection_move_n check (n >= 1),
  from_code     text not null,
  to_code       text not null,
  primary key (resection_id, claim_id),
  constraint resection_move_moves check (from_code <> to_code),
  constraint resection_move_resection_same_brain foreign key (brain_id, resection_id)
    references resection (brain_id, id) on delete cascade,
  -- A fact that goes (Boşalt and Yeniden kur delete facts, 0067) takes its moves with it. resection.moves keeps the
  -- count the preview wrote, so an apply (S3.2) sees that the set is no longer the one previewed.
  constraint resection_move_claim_same_brain foreign key (brain_id, claim_id) references claim (brain_id, id)
    on delete cascade
);
create index resection_move_order on resection_move (resection_id, n);
comment on table resection_move is
  'One fact a previewed re-sort would move: from the section it is in to the one the draft gives it (0074, S3.1).';

-- Both letters are sections of the Brain's kind (HQ001 otherwise), as for facts.
create function resection_move_known() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.section_floor(new.brain_id, new.from_code);
  perform public.section_floor(new.brain_id, new.to_code);
  return new;
end $$;
revoke execute on function resection_move_known() from public;
create trigger resection_move_known before insert or update on resection_move
  for each row execute function resection_move_known();

-- ---------- 3. the seal, as for every Brain table since 0006, and the wall of 0052 ----------
alter table resection enable row level security;
alter table resection force row level security;
alter table resection_move enable row level security;
alter table resection_move force row level security;

create policy resection_app on resection for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy resection_maint on resection for select to hq_maint using (true);
create policy resection_maint_erase on resection for delete to hq_maint using (true);
create policy resection_member_wall on resection as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()))
  with check (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()));
create policy resection_member_none on resection as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '')
  with check (coalesce(current_setting('hq.session', true), '') = '');

create policy resection_move_app on resection_move for all to hq_app
  using (brain_id = (select public.current_brain())) with check (brain_id = (select public.current_brain()));
create policy resection_move_maint on resection_move for select to hq_maint using (true);
create policy resection_move_maint_erase on resection_move for delete to hq_maint using (true);
create policy resection_move_member_wall on resection_move as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()))
  with check (coalesce(current_setting('hq.session', true), '') = '' or brain_id = (select public.member_brain()));
create policy resection_move_member_none on resection_move as restrictive for all to hq_app
  using (coalesce(current_setting('hq.session', true), '') = '')
  with check (coalesce(current_setting('hq.session', true), '') = '');

do $$
begin
  execute format('create policy resection_owner on public.resection for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
  execute format('create policy resection_move_owner on public.resection_move for all to %I using ((select public.all_brains())) with check ((select public.all_brains()))', current_user);
end $$;

-- The definitions, the Brain, who made it and when are written once. The price, the answers and the rest move with
-- Önizle and the run (and S3.2).
grant select, insert (id, brain_id, definitions, based_on, state, facts, est_usd, made_by) on resection to hq_app;
grant update (state, task_id, facts, est_usd, seen, skipped, moves, answers, before_counts, ready_at,
              applied_at, undone_at, undo) on resection to hq_app;
grant select, insert (brain_id, resection_id, claim_id, n, from_code, to_code) on resection_move to hq_app;
grant select, delete on resection, resection_move to hq_maint;
