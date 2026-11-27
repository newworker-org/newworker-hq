-- 0005: one step per model call, and an index for the audit lines that money reads.
--
-- Why: the second review of pull request 12 (Q3). When the COMMIT of a step went through but its
-- answer was lost, the wrapper wrote the step again: one call was charged twice, and the second
-- write took away another call's hold. Nothing tied a step to its call.
-- What each column means, and who may do what: docs/contracts/data.md and events.md ("Money").
--
-- This file names no sealed table, and changes no row: old steps keep call_id empty.

-- ---------- 1. the id of the call a step belongs to ----------
-- The wrapper makes one id per model call and writes it with the call's step. A step of a call is
-- written once: a second write with the same id in the same task is skipped
-- ("on conflict (task_id, call_id) where call_id is not null do nothing"). A step with no id
-- (every step before 0005, and the record service's steps) is not held to this.
alter table run_step add column call_id uuid;
create unique index run_step_one_per_call on run_step (task_id, call_id) where call_id is not null;

-- Only the access service writes it. It has select and insert on every column of run_step (0002),
-- and no update. The record service had insert on every column (0002): that becomes a list of
-- columns, every column it could write before, but not this one. "seq" is left out too: the
-- database gives it ("generated always"), and nobody writes it. It still reads only task_id and n
-- (0004). A share link and hq_maint have no right on run_step, and gain none.
revoke insert on run_step from hq_ingest;
grant insert (task_id, n, brain_id, worker, worker_version, kind, verb, target, state, model,
              tokens_in, tokens_out, tokens_cache_read, tokens_cache_write, tokens_cache_write_1h,
              cost_usd, ms, claims, error, message, at)
  on run_step to hq_ingest;

-- ---------- 2. audit lines by what they are about ----------
-- The money wrapper reads task.hold_released and task.unrecorded lines of one task on every call
-- (src/data/money.ts: lastRelease, spendOf, releaseDeadHolds).
create index audit_action_object on audit (action, object);
