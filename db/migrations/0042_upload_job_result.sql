-- 0042 (contract line C6, his yes of 10 Dec 2026, 9:51 PM, "Yes to all six", ledger W30; the work-area page, W1.3
-- and W3.2): an upload is a job of its own, and a job names its result.
--
-- A drop (`batch`) had no task above its files: every file's parser task is a first task of its own, so one drop of 40
-- files showed as 40 jobs on the left strip. The parser tasks cannot go under one parent: `task_one_follow_up` allows
-- one `event` task per parent and worker, and the record service takes a parser task's parent for "the file's first
-- parser task" (page ranges). So the drop gets a first task of its own, kind `upload`, worker `upload`, made with the
-- batch row in the same piece of work. It has no steps and is never queued: the loop never takes it. Where the job
-- stands is read from its drop's counts (api.md, "Jobs"). Drops made before 0042 get none.
--
-- A job's result: `result_kind` and `result_id`, on a first task only, both or neither:
--   batch   the drop an upload job made (its first write names it)
--   report  the report a job wrote (a research round: the whole-Brain edition its close wrote)
--   output  what a worker made that is not a report (the deck)
-- The id has no key of its own (it names one of three tables). Only the access service writes them: the record
-- service's column rights on task (0002, 0004) leave them out.
--
-- task is not sealed and no row changes here, but this file names sealed tables (batch, report, output, as words of
-- result_kind), and the runner asks a file that names one to say so first. The checks read every row of task under
-- its lock: rather than queue every loop behind an open transaction, give up.
set local hq.all_brains = 'on';
set local lock_timeout = '10s';

alter table task drop constraint task_kind_check;
alter table task add constraint task_kind_check check (kind in
  ('research', 'move', 'manual', 'intake', 'ask', 'test', 'summary', 'check', 'match', 'exam', 'upload'));

-- An upload task is the first task (coalesce: a null in a check passes it, so a missing field must fail it) of a drop's job and nothing else: no parent, no money, never open, its drop named.
alter table task add constraint task_upload check (
  (kind = 'upload') = (worker = 'upload')
  and (kind <> 'upload' or coalesce(
    parent_id is null and budget_usd = 0 and state in ('done', 'stopped')
    and jsonb_typeof(input) = 'object' and (input - 'batch_id') = '{}'::jsonb
    and coalesce(input ->> 'batch_id', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and dedupe = 'upload:' || (input ->> 'batch_id'), false)));

alter table task add column result_kind text check (result_kind in ('batch', 'report', 'output'));
alter table task add column result_id uuid;
alter table task add constraint task_result check (
  (result_kind is null) = (result_id is null)
  and (result_kind is null or parent_id is null)
  and (kind <> 'upload' or coalesce(result_kind = 'batch' and result_id::text = input ->> 'batch_id', false)));

-- The left strip's upload jobs: a person's newest drops.
create index task_upload on task (asked_by, created_at desc) where kind = 'upload';
