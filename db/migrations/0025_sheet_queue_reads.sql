set local hq.all_brains = 'on';
-- 0025 (contract PR 3, change 6): the keys that bounded reads of the sheets and the queue need. Indexes only.
--
-- 1. claim_to: the ties of a thing, read from their far end (claim.to_id had no index).
-- 2. claim_replaced_by: the newest fact whose `replaces` is a given fact (the fact sheet's replaced_by).
-- 3. claim_about_live: a thing's live facts, paged by kind, newest first, then id (GET things/:id/claims).
-- 4. passage_record_order: a source's text, paged in the order the sheet reads it: page, start, id (GET records/:id/pages).
-- 5. queue_open_unbrained: the open items that have no Brain, for the total of the queue across Brains.
-- Indexes are built without `concurrently` (the runner works in one transaction, and holds every lock until it commits):
-- writes to claim, passage and queue_item wait until the migration ends. On a large Brain, run it at a quiet hour.

create index claim_to on claim (brain_id, to_id) where kind = 'relation';
create index claim_replaced_by on claim (brain_id, replaces) where replaces is not null;
create index claim_about_live on claim (brain_id, about_id, kind, created_at desc, id desc) where state = 'live';
create index passage_record_order on passage (record_id, page, start_char, id);
create index queue_open_unbrained on queue_item (created_at) where state = 'open' and brain_id is null;
