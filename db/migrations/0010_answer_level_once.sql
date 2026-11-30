set local hq.all_brains = 'on';
-- 0010: an answer's level is worked out once per statement, not once per fact.
--
-- Why: since 0006 each fact written to answer_fact fired answer_fact_added, which touched its answer,
-- which fired answer_level, which read all the answer's facts again. An answer with 1,000 facts read
-- its facts 1,000 times: 1.8 s and more, growing with the square (reports/p2.md, reports/b2-design.md).
--
-- What changes: the two row triggers on answer_fact (after insert, after update) become statement
-- triggers. Each sees the rows its statement wrote (a "transition table") and touches each answer
-- named there once, after the statement. answer_level then works the level out once, as before.
--
-- What stays the same, on purpose:
-- - answer_level (0008) is not changed: the level is still the highest level of the answer's facts,
--   never below 2, and 4 for a fact that cannot be seen. It does not read the asker.
-- - The same answers are touched: on insert the answers of the new rows, on update the answers the
--   rows name after the update (0006 used new.answer_id only). A delete still touches nothing.
-- - Row triggers on answer_fact also fired after the whole statement, and saw all its rows. So the
--   level after a statement is the level 0006 gave, for one insert of many rows and for row-by-row
--   inserts alike.
-- - It runs as whoever wrote the facts (the access service in its Brain, or the owner), under the row
--   rules of answer, as before. The answer is matched on its Brain and id, and the foreign keys say a
--   fact's Brain is its answer's Brain, so another Brain's facts never count.
-- - claim_level_moves_answers is not changed.
--
-- The first line is there because this file names sealed tables. It changes no rows.

drop trigger answer_fact_added on answer_fact;
drop function answer_fact_added();

create function answer_facts_added() returns trigger language plpgsql
  set search_path = pg_catalog, public, pg_temp as $$
begin
  update public.answer a set sensitivity = a.sensitivity
   where (a.brain_id, a.id) in (select distinct n.brain_id, n.answer_id from answer_facts_new n);
  return null;
end $$;

-- A transition table can serve one kind of change only, so insert and update have a trigger each.
create trigger answer_facts_added after insert on answer_fact
  referencing new table as answer_facts_new
  for each statement execute function answer_facts_added();
create trigger answer_facts_changed after update on answer_fact
  referencing new table as answer_facts_new
  for each statement execute function answer_facts_added();
