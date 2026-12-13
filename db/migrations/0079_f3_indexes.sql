set local hq.all_brains = 'on';
-- 0079 (contract line F3.8 of the HQ v1 board): three indexes the reviews of F3.2, F3.4 and F3.5 asked for.
-- Indexes only: no row, rule, grant or function changes. The first line is there because the runner asks it of
-- every file that names a sealed table (record); an index is built from every row whatever the row rules say.
--
-- Plain `create index`, not `concurrently`: the runner wraps a file in one transaction. The tables are small today.

-- 1. A share link's opens (F3.2). The Brain card's share state (`shareFacts`) and the list of a Brain's links count a
-- link's share_open rows and take the newest `at`, on every read. share_open (0001) had no index at all, so each read
-- scanned every open of every link. With (link_id, at) both the count and max(at) are read through the index.
create index share_open_link on share_open (link_id, at);

-- 2. A drop's duplicates (F3.4). GET batches/:id and a job's drop counts (`dropCounts`) count the files of a batch the
-- record service ended `skipped`, reason `duplicate`, on every read. record_batch (0001) finds the batch's files, but
-- every one is then read to test its state and meta; a big drop is read whole for a count that is mostly 0.
-- A partial index of only those files is chosen over a kept tally key: a key would need a new reason input to
-- tally_record_keys (0021, replaced in 0027 and 0028), so its signature, the record trigger and the recount would all
-- change, with a refill of every Brain. The index changes no code, and it holds only the duplicates, so it stays tiny.
create index record_batch_duplicate on record (brain_id, batch_id)
  where state = 'skipped' and meta ->> 'reason' = 'duplicate';

-- 3. A Brain's gates (F3.5). A team's outputs find every approve item of the Brain, open or decided, by task.
-- queue_open_brain (0019) holds open items only, so decided gates were found by scanning the Brain's whole queue.
-- Only kind 'approve' is ever read this way, so the index holds only those. task_id serves a later look-up of one
-- job's gate (queue_item has no task_id index at all); today's read uses brain_id.
create index queue_approve_brain on queue_item (brain_id, task_id) where kind = 'approve';
