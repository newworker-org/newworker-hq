set local hq.all_brains = 'on';
-- 0023 (contract PR 2, part 6): grades on final outputs, gold cases made from rejections, change sets (many changes
-- approved once and undone once), and the removal of a file.
--
-- What holds:
-- 1. grade: what a grader task scored a final output at, against its card's rubric. Added only.
-- 2. gold_case: a rejection kept as a test of the worker that made the mistake. Only its state changes after it is made.
-- 3. change_set and change_set_line: a set of changes to facts, proposed, approved, applied, and undone. Nothing is deleted.
-- 4. record.removed_at, removed_by: a removed file. The record service and a share link have no grant on them.

-- ---------- 1. grade ----------
create table grade (
  id               uuid primary key default gen_random_uuid(),
  brain_id         uuid not null references brain (id),
  task_id          uuid not null,
  report_id        uuid,
  output_id        uuid,
  worker           text not null,
  card_n           int not null,
  grader_task_id   uuid not null,
  scores           jsonb not null constraint grade_scores_array check (jsonb_typeof(scores) = 'array'),
  total            numeric not null constraint grade_total check (total between 0 and 1),
  passed           boolean not null,
  created_at       timestamptz not null default now(),
  constraint grade_grader_task_id_key unique (grader_task_id),
  constraint grade_brain_id_key unique (brain_id, id),
  constraint grade_task_same_brain foreign key (brain_id, task_id) references task (brain_id, id),
  constraint grade_grader_task_same_brain foreign key (brain_id, grader_task_id) references task (brain_id, id),
  constraint grade_report_same_brain foreign key (brain_id, report_id) references report (brain_id, id),
  constraint grade_output_same_brain foreign key (brain_id, output_id) references output (brain_id, id)
);
create index grade_task on grade (brain_id, task_id);
create index grade_brain on grade (brain_id, created_at desc);

-- ---------- 2. gold_case ----------
create table gold_case (
  id             uuid primary key default gen_random_uuid(),
  brain_id       uuid not null references brain (id),
  worker         text not null,
  card_n         int not null,
  queue_item_id  uuid not null references queue_item (id),
  claim_id       uuid not null,
  record_id      uuid,
  passage_id     uuid,
  reason         text not null check (reason in ('misread', 'outdated', 'wrong_thing', 'keep_private', 'not_needed')),
  fix            jsonb,
  made_by        uuid not null references person (id),
  made_at        timestamptz not null default now(),
  state          text not null default 'active' check (state in ('active', 'retired')),
  constraint gold_case_claim_id_key unique (claim_id),
  constraint gold_case_brain_id_key unique (brain_id, id),
  constraint gold_case_claim_same_brain foreign key (brain_id, claim_id) references claim (brain_id, id),
  constraint gold_case_record_same_brain foreign key (brain_id, record_id) references record (brain_id, id),
  constraint gold_case_passage_same_brain foreign key (brain_id, passage_id) references passage (brain_id, id)
);
create index gold_case_worker on gold_case (brain_id, worker, made_at desc) where state = 'active';

-- ---------- 3. change_set, change_set_line ----------
create table change_set (
  id                      uuid primary key default gen_random_uuid(),
  brain_id                uuid not null references brain (id),
  kind                    text not null check (kind in ('fix', 'remove_file', 'replace_file', 'resort_file')),
  state                   text not null default 'proposed'
                            check (state in ('proposed', 'approved', 'applying', 'applied', 'undoing', 'undone', 'dismissed', 'failed')),
  record_id               uuid,
  new_record_id           uuid,
  instruction_record_id   uuid,
  task_id                 uuid,
  lines                   int not null default 0 constraint change_set_lines check (lines >= 0),
  made_by                 uuid references person (id),
  made_at                 timestamptz not null default now(),
  decided_by              uuid references person (id),
  decided_at              timestamptz,
  applied_at              timestamptz,
  undo_until              timestamptz,
  undone_by               uuid references person (id),
  undone_at               timestamptz,
  note                    text,
  constraint change_set_brain_id_key unique (brain_id, id),
  constraint change_set_record_same_brain foreign key (brain_id, record_id) references record (brain_id, id),
  constraint change_set_new_record_same_brain foreign key (brain_id, new_record_id) references record (brain_id, id),
  constraint change_set_instruction_same_brain foreign key (brain_id, instruction_record_id) references record (brain_id, id),
  constraint change_set_task_same_brain foreign key (brain_id, task_id) references task (brain_id, id),
  -- A fix has the person's words. The three file kinds name their file, and a replacement names the new one.
  constraint change_set_fix_has_instruction check (kind <> 'fix' or instruction_record_id is not null),
  constraint change_set_file_has_record check (kind = 'fix' or record_id is not null),
  constraint change_set_replace_has_new check (kind <> 'replace_file' or new_record_id is not null),
  -- A fix is at most 2,000 lines (CHANGE_SET_MAX_LINES).
  constraint change_set_fix_lines check (kind <> 'fix' or lines <= 2000)
);
create index change_set_brain on change_set (brain_id, made_at desc);
create index change_set_busy on change_set (brain_id) where state in ('proposed', 'applying', 'undoing');

create table change_set_line (
  brain_id      uuid not null references brain (id),
  set_id        uuid not null,
  n             int not null check (n >= 1),
  claim_id      uuid not null,
  action        text not null check (action in ('retire', 'replace')),
  new_claim_id  uuid,
  before_state  text not null check (before_state in ('proposed', 'live', 'closed', 'superseded', 'rejected')),
  state         text not null default 'waiting' check (state in ('waiting', 'applied', 'undone')),
  primary key (set_id, n),
  constraint change_set_line_set_claim_key unique (set_id, claim_id),
  constraint change_set_line_replace_has_new check (action <> 'replace' or new_claim_id is not null),
  constraint change_set_line_set_same_brain foreign key (brain_id, set_id) references change_set (brain_id, id),
  constraint change_set_line_claim_same_brain foreign key (brain_id, claim_id) references claim (brain_id, id),
  constraint change_set_line_new_claim_same_brain foreign key (brain_id, new_claim_id) references claim (brain_id, id)
);

-- The seal for the four new tables.
do $$
declare t text;
begin
  foreach t in array array['grade', 'gold_case', 'change_set', 'change_set_line'] loop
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
-- A grade is added and never changed. A gold case changes its state only. A change set and its lines change as the work goes.
grant select, insert on grade to hq_app;
grant select, insert on gold_case to hq_app;
grant update (state) on gold_case to hq_app;
grant select, insert, update on change_set, change_set_line to hq_app;

-- ---------- 4. a removed file ----------
alter table record add column removed_at timestamptz;
alter table record add column removed_by uuid;
-- A removed file always has the set that removed it, and a set that removed a file always has its file's time: both or
-- neither. The key to the set is deferred (checked at the end of the piece of work) and has no delete action, so the
-- erase right can delete the set and then the file in one piece of work, which commits clean, while deleting the set
-- alone, or an app role writing one half, is refused. The set and the file point at each other (change_set.record_id).
alter table record add constraint record_removed_by_same_brain
  foreign key (brain_id, removed_by) references change_set (brain_id, id) deferrable initially deferred;
alter table record add constraint record_removed_both check ((removed_at is null) = (removed_by is null));
