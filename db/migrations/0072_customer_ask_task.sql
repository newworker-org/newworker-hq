-- 0072: a customer's question writes its own task (plan 5, task C2.4: customer Sor; the lead's yes of 11 Dec 2026).
--
-- POST ask writes, in the customer's own session, a conversation, the Answerer's task and the answer row. 0052 holds
-- every key of one column for a session (`<table>_<column>_member_ref`): a new row may point only at a row the session
-- can see, by member_owns(). A task's root_id is written by the database (0040, task_root): for a first task it is the
-- task's own id. member_owns('task', root_id) looks for that row, and the row being written is not there yet, so a
-- customer's session could never write a first task. This file drops that one rule and makes it again, the same, with
-- one more case: a task that is its own root (root_id = id).
--
-- Why that opens nothing: the task's own row is held to the session's Brain by 0052's rule on brain_id (a session
-- writes no task of another Brain, nor one with no Brain), and root_id is never the writer's: the database sets it on
-- insert (from the parent, which task_parent_id_member_ref still holds to the session's Brain) and ignores it on
-- update. Our side (no session named) is not touched. Probes p704 to p706.
--
-- No other rule changes. No row changes. task is not a sealed table.

drop policy task_root_id_member_ref on task;
create policy task_root_id_member_ref on task as restrictive for all to hq_app using (true)
  with check (coalesce(current_setting('hq.session', true), '') = '' or root_id is null or root_id = id
              or public.member_owns('task', root_id));
