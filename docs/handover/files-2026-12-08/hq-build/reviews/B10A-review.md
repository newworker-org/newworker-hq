# B10A review: the change-set engine and Kaldır (branch t/B10A-change-sets, commit fe1ce15, base 2c859cc)

Reviewed by a fresh reviewer, 6 Dec 2026. I read the diff (23 files), the code around it in `/home/user/wt/B10A`, the brief `B10.md` (all parts), the B8A and B4A reviews, `CLAUDE.md` and `docs/contracts/api.md`. I changed no file.

What I ran:

- `test/db/changes.test.ts`: 31 passed (39.7 s). Scale test alone: 2,000-line fix and 10,000-fact remove, apply pages 170 to 280 ms with 12 statements each, undo pages 170 to 280 ms with 11 statements each, and the closing page 9 statements.
- `test/db/sheets.test.ts` and `record-seen.test.ts`: 37 passed.
- `test/db/queue.test.ts`: 20 passed twice. In the first run together with `passages-same-lists`, "a group decision and a decision on one of its items at once" failed. Run on its own it failed 4 times in 9 runs, every time with `TestTimeoutError: Test timed out in 5000ms` (line 929). The test has no timeout of its own and takes about 5 s under the shared database, so this is load, not a wrong result. B10A does not touch that test. It is the test the board asked wave 3 to look into: it should get its own timeout.
- `tsc --noEmit` for `@hq/access`: clean. `biome check` on the four new source files: clean.

Count: **2 must fix, 6 should fix, 9 notes.**

## Findings

### 1. Must fix. A `replace` line takes away the old fact when the new fact is no longer `proposed`. The fact is lost and undo cannot bring it back

`services/access/src/data/changes.ts:658-673` (`applyPage`). When the old fact is `live` or `proposed`, the page always moves it to `superseded`. It moves the new fact to `live` only `if (nw?.state === "proposed")`. If the new fact has already left `proposed`, the old fact is superseded with no live fact after it, and the line still counts as applied. Undo (`:840-860`) needs the new fact `live` before it restores anything, so it leaves both facts as they are. The fact is gone for good.

How this happens: B10B writes the Düzeltici's new facts on the instruction note's passage ("the new fact then rests on that passage (the note's or the old one's) and its record"). A person removes that note with `POST files/:id/remove`. `removeFile`'s busy check looks only at `record_id` and `new_record_id`, never at `instruction_record_id`, so the remove goes ahead. Kaldır retires the new fact (`proposed` → `rejected`). The fix's own item has no `claim_id`, so it stays open. The person approves the fix: the old fact O is `superseded` and no fact replaces it. Undoing the fix does nothing for O. Undoing the Kaldır brings the new fact back as `proposed` with no item, and O stays superseded. Other roads lead here too: a later set or B10C's `replace_file` lines can retire a proposed new fact.

Smallest fix: in the `LIVE.has(was)` branch, when a `replace` line's new fact is not `proposed`, leave the old fact as it is. Do not add it to `moves` or to `gone`, and count the line as skipped. The line still stores `before_state = was`. Undo needs nothing new: it restores a `replace` line only when the old fact is `superseded` with `change_set`, and here the old fact was never moved, so undo leaves it. Also add `or instruction_record_id = $2` to Kaldır's busy check at `:476-478`. Add a test: plant a replace line whose new fact is `rejected`, apply it, and expect the old fact still `live`.

### 2. Must fix. Undo puts a fact back `live` on a file that has been removed since, so a removed file's fact reaches Ask

`changes.ts:826-861` (`undoPage`). Undo restores a fact when it is still `rejected` or `superseded` with reason `change_set`. It never checks whether the fact's record now has `removed_at` set. Kaldır makes lines only for facts that are `live` or `proposed` at that moment, so a fact a fix had already retired gets no line and no later sweep.

A concrete case: fix A retires fact O of file R, and A is applied. The person then removes R. Kaldır's set has no line for O, because O is `rejected`. The person undoes A within 30 days. O is `live` again on a removed file. Ask's fact search (`READABLE` in `data/answer.ts:69`), the thing sheet, the Sorter's older facts and the Replacer all read facts without looking at `record.removed_at`, so O is in answers until someone also undoes the Kaldır. The same happens for a `replace` line whose old fact's file was removed.

Smallest fix: in `lockFacts` for the undo page, also read `exists(select 1 from record r where r.brain_id = c.brain_id and r.id = c.record_id and r.removed_at is not null) as removed`, and treat a removed fact as "changed since": leave it and count it in `left`. Then undoing the Kaldır later brings O back by its own line only if O had one. If esad wants O back after both undos, the rule must say so; until then, leaving it is the safe pick. Add a test: retire, remove the file, undo the retire, and expect O to stay `rejected`.

### 3. Should fix. Undo leaves open items on the new facts it rejects

`changes.ts:815-820`. The undo page locks only the clash items that name a new fact as the older side. It never locks or closes the open items whose `claim_id` is a new fact. After an apply, the new fact is `live`, and the Sorter or Checker can open a `score` spot check on it. A clash item can also wait with the new fact as its waiting side. Undo then makes that fact `rejected` and the item stays open: Bekleyen asks a person to judge a fact that is no longer there. This breaks the tests' own rule, "no open item on a retired fact" (`agree()`). No test covers it, because no test opens an item on a new fact after the apply.

Smallest fix: call `lockOpenItems(tx, brainId, newsToReject, news)`. After `moveFacts`, close the open items on the new facts that became `rejected` with the same statement the apply uses (`dismissed`, `superseded`, `closed_by_set`).

### 4. Should fix. A fact the Reader writes as the file is removed can stay `live` for good

`knowledge.ts:65-72` (`writeClaims`) refuses a claim whose record is removed by `not exists (... removed_at is not null)` inside the insert. Under read committed, that check reads the statement's snapshot and takes no lock on the record. The claim's foreign key check takes only `for key share`, and that lock does not conflict with Kaldır's `for no key update`.

The case: the Reader's insert starts before Kaldır commits, so it sees the file as not removed. The applier then runs its single page and the closing sweep (a small file finishes in milliseconds), and the set becomes `applied`. Then the Reader commits. Its fact is `live` on a removed file, and no sweep will ever run again. This is the brief's own design ("one `exists`"), so the fault is in the brief, but the code is the place to close it.

Smallest fix: in `writeClaims`, before the inserts, read each distinct record once with `select removed_at from record where brain_id = $1 and id = any($2) for share`, and refuse when it is set. `for share` conflicts with Kaldır's `for no key update`, so one of the two waits for the other, and either Kaldır's line insert sees the fact or the Reader sees `removed_at`. Then the `exists` in the statement can stay as a second guard.

### 5. Should fix. Other roads still show a removed file in Ask

This is the full read list I asked for. It is under "Every read of `record` and `passage`" below. These are the ones that reach the person:

- `data/ask.ts:960-964` (`starterPicks`, "newest_source"): Ask's start screen can offer a removed file's title as a starter, and its link opens a sheet that now answers `404`. Fix: add `and removed_at is null`.
- `data/links.ts:42-75` (`linksSeenBy`) and `:100-125` (`extraPassages`), used by `links/answer-side.ts` inside Ask. A link whose old paper is removed still lives, because its relation fact belongs to the newer paper. The answer then says that this paper replaced the removed one, by title and date. While a remove is being applied, `extraPassages` can also return the removed file's own passages. Fix: add `and r.removed_at is null` (ro and rn in `linksSeenBy`; r in `extraPassages`).
- Every fact read (Ask's fact search, the thing sheet, the Sorter's older facts, the Replacer) keeps showing the removed file's facts until the applier's pages have run. If the applier task fails, that lasts until someone runs `engine:change resume`. This is the brief's design, and the brief forbids touching Ask. The lead should know the window is "until the task finishes", not "from this commit". At the least, a failed applier task must show in Sorunlar (it does) and point to `resume`.

### 6. Should fix. The Sorter's write and a page take locks in opposite orders, and the Sorter's write is not run again

`data/sorting.ts` `writeSort` (not changed here) updates facts first and then the `score` items on them. It runs under `work`, not `workAgain` (`data/index.ts:1171`). An apply or undo page locks the items on its facts first, then the facts. A Kaldır page and a Sorter write on the same file, or a fix page and a Sorter write on the same facts, can deadlock. The page is run again, but the Sorter's write fails, and its task fails. The brief names this race ("a remove and a Sorter page of that record"). The test at `changes.test.ts:1081-1096` races Kaldır against `sorting.read` (a read), never against `sorting.write`, so it cannot find this.

Smallest fix: run `sorting.write` through `workAgain`. Its advisory lock and its guarded update are safe to run again. Then add the write to the test.

### 7. Should fix. The two-at-once tests do not prove the two transactions overlap

`changes.test.ts:604-865`. Each test fires the two calls with `Promise.all` and checks that either order gives an allowed result. Nothing makes the second call wait inside the first one's locks: no held lock, no barrier. Most rounds probably run one after the other. The tests would pass even with the old wrong lock order in `replaceClaim`, unless the timing happened to land. B8A's review asked for the same thing.

Smallest fix: for the page-against-X tests, open an owner transaction that holds the fact's row lock (`select … for update`), start both calls, wait until `pg_locks` shows both waiting, then release the lock. That forces a real meeting each round.

### 8. Should fix. A removed file cannot be uploaded again, and nothing says so

`data/uploads.ts:150` and `:238`, `data/records.ts:95-100` (`seenBefore`), and the record service's sha256 checks. A file is "seen" when a record with the same hash exists, removed or not. A person who removes a file and later drops it again gets `200 { skipped: "seen" }`, and the file stays hidden. The record service cannot read `removed_at`, so its side cannot be fixed without a contract change. Either the screen (B10D) says "Bu dosya kaldırıldı; geri almak için Değişiklikler" on such a skip, or the access side's `seenBefore` treats a removed record as not seen. The second choice needs a ruling, because it makes two records with one hash. This should go to the lead as a question, and into contract request 10.

### 9. Note. Lock order, path by path

| Path | Order taken |
|---|---|
| Approve, change call (`onItem`) | set read without a lock → own item `for update` → set `for no key update` → set update, task insert → item close |
| Approve or dismiss, Bekleyen (`decideItem` → `decideSet`) | (group `for share` when grouped) → item `for update` → set `for no key update` → (dismiss: new facts `for no key update` by id) → item close |
| Dismiss, change call | item → set → new facts by id |
| Undo request | set `for no key update` |
| Apply page | task (`holdTask`) → set → lines `for update` by n → items on the old facts and clash items naming them, by id → old and new facts by id, in one statement → facts, lines, items, ties |
| Undo page | task → set → lines → clash items naming the new facts → facts → facts, lines → **the items to open again, locked after the facts** → clash items put back (already locked) |
| Hand fix (`replaceClaim`) | items on the fact and clash items naming it → the fact → new fact → items → ties |
| `decideItem` on a fact item (B8A, not changed) | item → facts → **other open items on the facts that left `live`** |
| `decideGroup` (B8A) | group `for update` → items → facts |
| Kaldır | record `for no key update` → set → lines (facts read without a lock) → record → task |
| `writeSort` (not changed) | advisory lock → **facts → score items** |

These differ from the one order in three places (in bold). The undo page opens items again only after the facts. Those items are `dismissed`, and the other paths lock only `open` items, so they never wait on them. `decideItem` closes other items after the facts: a page that holds a second item on the same fact can deadlock with it, and both run through `workAgain`, so this is safe but rare. The third, `writeSort`, is finding 6. Approve against undo cannot meet: one needs `proposed`, the other `applied`.

### 10. Note. Every read of `record` and `passage`

Filtered for a removed file (`removed_at`): `SEEN_IDS` (word search, meaning search through `visibleIds`, `tablePieces`, `passageNeighbours`, the `visible` count); `seen-drift.ts` (both rules, kept equal, also in `passages-same-lists.test.ts`); `knowledge.passagesOf` (the Reader); `knowledge.writeClaims` (the write); `checks.draftsOf` (record, passages, drafts); `sorting.sortPage` (facts); `uploads.dropLines` (both statements); `sheets.claimSheet` and `recordSheet` (already filtered on main).

Not filtered, and they reach the person: `ask.starterPicks`, `links.linksSeenBy`, `links.extraPassages` (finding 5); `answer.quotedPassages` and `ask.ts:812` (the sources of an answer kept before the remove: history, acceptable).

Not filtered, read by workers or by hand commands: `meaning.passagesForLine` and `passageTexts` (embedding a removed file's passages costs money and gives search nothing until an undo); `owner.recordsForOwner` (code only, writes `meta.owner`, harmless); `links-scan.scanRecords` and `replaceWordPassages` with `links-write.writeLink` (the `engine:links` command can write a new live relation fact about a removed paper); `replace.ts` (the Replacer's facts are `live` only, and its passages are read by record); `title-facts.recordsWithoutFact` and `writeTitleFacts` (a removed file with no facts at all can get a title fact through the hand command); `grades.ts`, `end-dates.ts`, `rounds.ts` (research counts), `sorting.ts:109` (title only), `reading.recordInfo` (title only), `records.batchFiles` (the older file list; its route now uses `dropLines`); the eval code (`exam*`, `measure`, `reading-check`, `plant`). I would filter `links-scan`, `title-facts` and `meaning` when B10C touches these files. None of them is in the brief's list.

The record service does not read `record` or `passage` to answer anyone. It writes them, and it reads them for its own states and for duplicate hashes (finding 8).

### 11. Note. `queue.test.ts`: 400 changed to 404 `not_found`

That is the contract's answer. `api.md` says that `POST /api/queue/:id/decide` with `approve` "does what `POST changes/:id/approve` does", and that call answers `404` for a set it cannot find. A set id of another Brain gives the same `404`, because `decideSet` runs inside the item's Brain. Keep the change.

One gap on the Bekleyen road: `decideItem` decides any `approve` item that carries a `change_set_id`. It does not check that the item's `record_id` is the set's own instruction record or new record, as `onItem` does. Only B10B writes these items, so the risk is low. One `and` in `decideSet`'s set read would close it.

### 12. Note. Bounds and reads

The page is 500 lines with a fixed number of statements (12 and 11, measured). Lists are 1 to 50, lines 1 to 200, examples 10, with no `offset` and no count. The remove is one `insert … select` and the sweep is 500 a page.

`changeList` gives exactly `limit` rows with no `limit + 1`. The contract has no `next`, so the screen learns that the list has ended only from a short page. Its key is `made_at` alone, and `made_at` comes out cut to milliseconds, so two sets in the same millisecond at a page break can be skipped. This is unlikely.

The Kaldır busy check names `'approved'`, which this code never stores. It also stops the partial index `change_set_busy` from being used. Drop it.

### 13. Note. The cost of the removed-file filter on every search

`SEEN_IDS` now runs `p.record_id not in (select r.id from record r where r.brain_id = $1 and r.removed_at is not null)`. The only index that leads with `brain_id` is `record_brain (brain_id, fetched_at)`, so every search reads all of the Brain's records to find the removed ones, and it does so several times a search (`visibleIds`, `tablePieces`, neighbours, counts). That is cheap at today's sizes and grows with the Brain. A partial index `record (brain_id) where removed_at is not null` would make it free. That is a migration, so it is a contract request for the lead.

### 14. Note. The applier's handler treats every page error alike

`work/change-apply.ts:43` catches every error, including "the task is no longer this runner's", and answers `later: 60 s`. A runner that lost its task should stop, not reschedule. A page that always fails comes back every 60 s for good. The brief asks for that, but there is no limit.

`resumeChange` queues a new task without checking for one that is already queued, with `dedupe` null. Pages run one at a time under the set's lock, so a second task does no harm.

### 15. Note. Undo has no level check

`undoChange` does not read the removed file's level. Approve, dismiss and remove do read it, through `removeFile`'s `sensitivity <= level`. In v1 every asker is level 4 (`askedAsOf`), so this changes nothing today, but the gap should be closed before levels arrive.

### 16. Note. A file removed while it is being read

The claim write refuses, and it throws ("its file is removed"). The Reader's task then fails and shows in Sorunlar. After an undo, the file is not read again. This matches the brief ("the claim write refuses"). An undo of a Kaldır on a file that was still being read should queue a read, or the screen should say so.

### 17. Note. Small departures from the brief

- The client functions are added at the end of `api`, not after `decide:`.
- No `bodyLimit` on the four POSTs. They take no body and read none, so this is harmless.
- Approve goes straight to `applying`. `approved` is never stored. The contract allows it.

## Checked and found sound

- Approve against approve, by either road: both lock the set's own item first. The second finds it closed and answers `409`. One task, tested.
- Approve against dismiss, and two undos: the set lock and the guarded updates allow one winner.
- An undo request while a page runs waits on the set's lock, then reads `applying` and answers `409`.
- A page run twice, a resumed task, or a page after a crash: lines are taken `waiting` (or `applied`) under the set's lock, in order by n. A page is one transaction. The "stopped after page 1 of 4" test moves each line once.
- Facts move in one `update claim … from unnest(…)` with the state guard, and the page rolls back if any row did not move. Facts are locked first, so this cannot happen by chance.
- `tally_counts` equals `tally_sum` after apply and after undo, in every test that calls `agree()`. Nothing is deleted (row counts are tested).
- The rules for two sets on one fact behave as the brief says (tested: apply A, apply B, undo A, undo B).
- An undo leaves a new fact someone fixed by hand since (tested).
- Ties: `closes` and `rests_on` are copied, `clashes` and the scores are not. Clash items are re-pointed in one statement and pointed back on undo. The hand fix carries ties and now locks items first.
- The seal: every statement is inside `inBrain` with the Brain named. `queue_item` (not sealed) always has `brain_id` in its `where`. A set of Brain A under Brain B's slug answers `404` (tested).
- SQL: parameters only. The only text put into SQL is fixed fragments (`iso()`, `VIS`, `SEEN`).
- The routes parse every reply through its contract shape. Queries are parsed through `changesQuery` and `changeLinesQuery`, and a repeated name answers `400`.
- A file's title in `note` is held back from an asker below the file's level (tested). Lines leave out facts above the level (tested).
- The undo window is compared in SQL under the lock (`undo_until < now()`). Too late is tested.
- The forced `40P01` is retried once (tested).

## What I could not check

- How `HandlerResult.later` and a lost lease meet in `work/run.ts` when the applier returns `later` after `holdTask` fails.
- `pnpm check` whole, and the local pgvector problem. I ran tsc, biome on the new files, and the four DB test files named above, not the whole `test:db`.
- B10B's real writer of proposals. Findings 1 and 3 are judged against the brief's description of it.
