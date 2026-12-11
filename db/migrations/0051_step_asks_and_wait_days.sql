-- 0051 (contract yes of 10 Dec, list 1 line 22, and of 10 Dec, list 3 line 17, R10; page 4 "the agent area",
-- step 4b "the life of a job"; build plan 2, task A1.1): a step asks a person, and a Brain says how long a wait lasts.
--
-- A step may end on "Sizi bekliyor" with the reason `question` (soru). What it asks is a Bekleyen item of the new
-- kind `question`. Its payload has one shape (R10): the question, two to six choices, the agent's pick among them and
-- its reason; the person's choice is added to it when they answer (`chosen`). The shape is checked by the access
-- service (packages/contracts, questionPayload), as every payload is: payloads are free JSON to the database.
--
-- `brain.person_wait_days`: how many days a step of this Brain waits for a person before it turns "Durdu" with the
-- reason wait_expired (0040). Default 7, from 1 to 90. The access service reads it when a step starts to wait.
--
-- No row of a sealed table changes here: queue_item and brain are not sealed, and the new column's default fills the
-- rows of brain. The kind list names the word of a sealed table (answer), so the file says so first.
set local hq.all_brains = 'on';

alter table queue_item drop constraint queue_item_kind_check;
alter table queue_item add constraint queue_item_kind_check check (kind in
  ('clash', 'score', 'promise', 'approve', 'sort', 'proposal', 'correction', 'answer', 'spend', 'match', 'question'));

alter table brain add column person_wait_days int not null default 7
  constraint brain_person_wait_days check (person_wait_days between 1 and 90);
