# B8A review: Bekleyen, the queue service (branch t/B8-bekleyen, commit 7d6cb7c)

Reviewer: a fresh reviewer who did not write the code. Read: brief B8 Part A, CLAUDE.md, api.md C7 and "Clash groups", data.md (trust, groups and clash groups, the Sorter's queue items, counts, levels, gold cases), and the whole diff. Nothing was edited, committed or pushed.

Run: `pnpm with-db pnpm --filter @hq/access exec vitest run test/db/queue.test.ts`: 15 passed. The scale test printed `queue pages: first 30 ms, 80th of one Brain 4 ms, 100th of all 5 ms` and `group of 3000 decided in 3510 ms with 22 statements`. With `QUEUE_TIMES=1` the two claim updates took 1,672 ms and 1,321 ms. A race was reproduced with two psql sessions on a scratch database (finding 1).

## Findings

### 1. Must fix: a group decision and a decision on one of its items at the same moment leave the facts contradicting both decisions
`services/access/src/data/queue.ts:337-385` (decideItem) and `:505-612` (decideGroup).
decideItem locks its item only at its last statement. It does not touch the group row. decideGroup locks the group and then works from the `items` CTE. Each statement takes a new snapshot, and nothing locks the items.
Suppose decideItem gets the fact's row first (take_new on item I). decideGroup's `update claim … from items` waits on that row. Once decideItem commits, PostgreSQL re-checks only the claim row's own `where` (`state in ('proposed','live')`). The fact is now `live`, so the group rejects it with `keep_old`. The group's close of the items then skips I, which is no longer open, and the group commits.
Reproduced on a scratch database with the service's own statements. The result: the new fact `rejected/keep_old`, the older fact `superseded/take_new` (both facts of the pair are gone), item I `done/take_new`, the group `decided/keep_old`.
Because each statement re-reads `items`, the fact steps and the close step can also act on different sets of items.
**Fix:** after locking the group, lock the open items once: `select id, claim_id, payload from queue_item where brain_id=$1 and group_id=$2 and state='open' and id <> all($3) for update`. Pass those ids as an array to every later statement instead of re-reading the CTE. In decideItem, when the item has a `group_id`, first take `select 1 from clash_group where id=$1 for share`. This conflicts with the group's `for update` but not with other single decisions. Then re-read the item `for update` and check that it is still `open` before writing any fact.
**Test:** two real transactions, the group and one of its items, in both orders. Afterwards the facts must agree with the decision stored on each item.

### 2. Should fix: two Sorter runs at the same instant leave clash items with no group, for good
`services/access/src/data/sorting.ts:442-470`.
The insert into `clash_group` and the read of the groups are CTEs of one statement, so they share one snapshot. Take a drop of two files that clash with each other, sorted in parallel. The advisory lock is per record, so it does not separate them. Both runs try to make the group for the pair (A,B). The second insert waits on `clash_group_open` and then does nothing, so `made` is empty. The `groups` read cannot see the row the first run committed, so the second run's items get `group_id = null`. Nothing fills it in later.
The builder's "may leave an item ungrouped" is exactly this. It is not rare: two versions of one price list in one drop is the main use case.
The brief ("one insert … then one update queue_item") and data.md ("insert … on conflict do nothing, then a read") both ask for two statements. Under read committed, the second statement takes a new snapshot and sees the committed group.
**Fix:** make the `clash_group` insert its own statement, before the queue insert (or after it, with the brief's `update queue_item … where group_id is null`). That costs one statement per page.
B3b's `change_kind` write is untouched and safe: it stays in the first `update claim`, and the CTE only reads `claim o`.

### 3. Should fix: the 3,000-item group misses the 3 s target, and a cheaper way exists
`queue.ts:560-594`; the test bound is `test/db/queue.test.ts:1084` (`toBeLessThan(6000)`, twice the brief's 3 s).
Measured with `explain analyze` on 3,000-row claim updates. Most of the time is **not** the row triggers, as the test's comment says. It is the statement trigger `tally_claims_changed`, which took 570 to 810 ms **for each statement**. The row triggers (`claim_level` 167 ms, `claim_moves_reports` 54 ms, the foreign keys about 13 ms each) cost much less.
take_new runs two claim updates, so it pays the tally trigger twice. One `update claim … from (new ids union all old ids)` with `case` on the columns took 1.8 s, against about 2.3 s for the two statements. keep_old and both_true have the same pair of statements.
**Fix:** one claim statement for each decision. With it, 3,000 items should fit in about 3 s. Put the test's bound back to 3 s, or report the real figure as missing the target.

### 4. Should fix: approving a match whose thing was already merged answers 500, and the item can never be approved
`services/access/src/data/match.ts:240-281`.
After the suggestion, the Matcher can merge the newer thing on a hard key, or a person can merge it elsewhere. `update thing set merged_into … where merged_into is null` then finds no row, and the code throws a plain `Error`, so the answer is 500. If the two things are already merged the other way, HQ002 gives the same 500.
The brief said to reuse applyMatches' statement through a small export, or to close the item only. This adds a 49-line function with its own copy of the merge.
**Fix:** when the newer thing is already merged, or the merge would loop, return false so the item is closed only. Better: export the one merge statement from `applyMatches` and call it. Add a test.

### 5. Should fix: 403 on a group decision is not in the contract
`queue.ts:549-557`.
take_new and both_true refuse the whole group with `403 not_allowed` if any item's fact was written by the person. api.md's refusals for `POST clash-groups/:id/decide` are 409, 400, 404 and 409 `brain_archived`, with no 403.
Either report it to the coordinator as a contract change, or close those items unchanged as if they were in `except` (and say so in the report). There is no test for this path, and none for `brain_archived` on a group.

### 6. Should fix: tests that are missing
- A group decision racing an item decision (finding 1).
- Two group decisions at once.
- 403 and `brain_archived` on a group decision.
- A match approved after its thing was merged (finding 4).
- Two Sorter runs at once for one pair (finding 2).
- The scale test's bound of 6 s against the brief's 3 s (finding 3).

### 7. Note: a group with 0 open items can still be decided
It answers `200 { closed: 0 }` and sets a decision that acted on nothing. This happens after the last item was decided alone, or when every open item is in `except`. Consider `409 already_decided` when `open` is 0 and `except` is empty.

### 8. Note: the Sorter can add an item to a group while it is being decided
The foreign-key check takes FOR KEY SHARE on the group. If the decision's `for update` came first, the Sorter waits and then inserts an open item that points at a group that is now `decided`. The item can still be decided alone. It is harmless, but the screen should expect it.

### 9. Note: these calls are right
- **Leaving a group `open` after its last item is decided alone.** The contract has `decided` only with one decision, a person and a time, and an item decided alone gives none. A later clash on the same pair joins that open group, which is what "one open group per pair" means.
- **The note dropped on a single item.** The brief says to do this, as contract request 3.
- **403 only for decisions that confirm.** This matches the brief ("never confirm a fact the person wrote"), and the older facts of a clash that the person wrote are skipped, not refused.
- **Two decides on one item.** The guarded close throws, and every fact write rolls back. The test covers it.

### 10. Note: these were checked and found sound
- **The seal and `brain_id`.** Every fact, group and thing statement runs inside `inBrain` with the item's own Brain, and the test shows a foreign fact named in a payload is left as it is. A group id asked under another Brain's slug answers 404.
- **SQL from strings.** Only fixed fragments and parameter numbers are joined.
- **The cursors.** The keyed `(created_at, id)` order holds, the cursor carries microseconds, and a bad cursor answers 400.
- **The list's indexes.** `queue_open_brain` is used and pages answer under 30 ms.
- **`workAgain`.**
- **Access.** No role limit exists in the contract for these calls.
- **decideMatch keeps the older thing.** This is the same as `olderFirst` in the Matcher's rules.

### 11. Note: one small step outside the brief
`services/access/src/data/index.ts:284` adds a `refused` helper, while the brief said "nothing else" for that file. It is harmless and could live in `queue.ts`.

## Verdict

**Not ready to merge.**
- Fix 1 (reproduced data corruption under a concurrent group decision and item decision).
- Fix 2 (lost grouping; the brief already asks for two statements).
- Do 3 and 4, and either take 5 to the coordinator or change the code.
- Add the tests in 6.
The rest is sound: the decision table, gold cases, superseding of other items, the seal, the cursors and the list's speed all follow the contract.
