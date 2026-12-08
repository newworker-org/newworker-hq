# SW1 and SW3, second look at the fix rounds

Fresh reviewer, 7 Dec 2026. I read only the fix commits, against the rulings in wave7-batch1-rulings.md. I ran nothing. Line numbers are on the branch heads.

## A. PR 198, t/SW1-bugun-rows (87b67fc..d304298), `services/access/src/data/queue.ts`

What holds:
- A single item and a group decide new against old by `record.doc_date`, in `orient` (414-431) and in `PAIRS`/`oriented` (769-781).
- A pair written both ways round in one group becomes one row (`distinct on (least, greatest)`), and the DB test pins `take_new` and `keep_old` for it.
- A missing or equal date, or a fact with no file (typed or from the web): `coalesce(..., false)` keeps the item's own way. The service does the same as the screen (`useOrientedPairs`).
- Undo: the 10 s hold lives in the browser (`hold.ts`) and sends nothing until it ends, so Geri al still restores exactly the old state. The service change does not touch it.
- Speed commit d304298: the new `union` of two keyed joins skips the same items as the old `or exists` form. No check was dropped and the behaviour is the same.
- Every new statement runs inside `inBrain`, is keyed on `brain_id = $1`, takes parameters only, and is bounded by the locked ids, or returns one row (`orient`).

1. **must-fix. A twin item stays open after a single decision and can undo it.** `queue.ts:622-628` (decideItem), and the same at `921-926` for a twin outside the group.
   - What happens: item A is written the wrong way round (its own fact `a` comes from the older file) and has a twin B (fact `b` against `a`). A's `take_new` turns: `b` is confirmed and `a` is retired, so `gone = [a]`. Only items on `a` are closed, so B (`claim_id = b`) stays open.
   - A later `keep_old` on B then rejects `b`. `a` is already superseded and is not brought back, so the subject has no live fact at all.
   - Two people deciding A and B at the same time get the same result: the two item locks do not serialise them, and `rejectFact` re-reads `b` as live after the first commit.
   - The same happens after `keep_old` on an unturned A: B stays open and refuses every decision except dismiss.
   - Should happen: a pair present both ways round is one decision on every path, as the ruling says.
   - Smallest fix: in `decideItem`, for a clash, lock and close (`decision = 'superseded'`) every other open clash item whose `claim_id` is one side of the decided pair and whose `other_claim_ids` holds the other side. Do this in the same transaction, before the facts are written. Do the same in `decideGroup` for twins outside the group. Add a DB test: a twin pair as two single items, decide A, and check that B is closed.

2. **must-fix. An item with several older facts is decided one way alone and another way in a group, and either way can leave two clashing facts live.** `queue.ts:421` and `787-797` (`news`/`targets`).
   - Single item: with `other_claim_ids = [b, c]`, `orient` never turns, even when `b`'s file is newer than `a`'s. "Yenisi geçsin" keeps the older file's fact `a` and supersedes the newer `b`.
   - The same item in a group is split into pairs (a,b) and (a,c). `b` is new in one pair and `a` is new in the other, and "a fact that is new in one pair wins over being older", so `take_new` leaves both `a` and `b` live and confirmed.
   - A chain behaves the same way. With pairs (a,b) and (d,a), and `d` the newest, `take_new` leaves `a` and `d` live.
   - Should happen: one rule for both paths. The newest file among the item's own fact and its older facts is new, and the rest are old.
   - Smallest fix:
     - In `orient`, pick the newest by `doc_date` among `[own, ...older]`, and keep `own` on ties and missing dates.
     - In `TARGETS`, make a fact new only when it is the old side of no pair (`news` minus `old_id`) when the decision is `take_new`.
     - Add tests: one item with two older facts where one is newer, and a three-file chain.

3. **should-fix. A turned `keep_old` or `both_true` can end with no live fact.** `queue.ts:511-517` (single) and `CLAIM_STEP.keep_old` (group).
   - What happens: after the turn, the old side can be a `proposed` fact. When the person deciding wrote it, the `created_by is distinct from` guard leaves it `proposed`, while the new fact is rejected and the item closes. Before this PR the old side was always live, so leaving it as it was did no harm.
   - Smallest fix:
     - Single path: refuse `not_allowed` when the old side is proposed and written by the person.
     - Group: run the skip check for `keep_old` too, against `oriented.old_id`.

4. **should-fix. A fact with no file always loses its turn.** `queue.ts:423` and `775-776`.
   - What happens: a fact a person typed, or one from the web, has no `doc_date`, so the item's own way holds. When the Sorter wrote the item for a file fact dated 2019 against a person's typed fact from yesterday, "Yenisi geçsin" replaces the person's fact with the 2019 one.
   - Smallest fix: use `coalesce(r.doc_date, c.created_at::date)` on both sides, in the service and in `useOrientedPairs`. If that is not wanted, add a test that pins the current choice and say it in the PR.
   - Also: no test covers equal dates or a missing date.

Closing line, PR 198: merge after fixes.

## B. PR 197, t/SW3-flows (f2ae1aa..3c9861b)

### (1) `startFix` target check

What holds:
- The check at `data/changes.ts:1099-1111` runs inside `inBrain`, takes parameters only, and uses the same `where` as `targetCandidate`: level, sections and a removed file.
- A hidden fact and a missing fact both answer the same 400. A second marker is refused.
- `out_of_reach` comes only after a 202, so only an asker who passed the check sees it. That asker already saw the fact, so the code does not tell anyone that a hidden fact exists.

5. **should-fix. The asker's view is never passed in.** `routes/changes.ts:79`, which calls `data.changes.start(...)` with no `view`.
   - What happens: `startFix` and the handler (`duzeltici.ts:84`) both use the Brain's v1 view (`fixView`/`askedAsOf`). The asker's own level is checked only in tests that pass a view. In v1 everyone is level 4, so nothing leaks today.
   - Smallest fix: once a person's view exists, pass it from the route and store it in the task's input, so the handler uses the same view. Until then, put it on the contract list with SW1's level-3 note.

6. **should-fix. `out_of_reach` is found only after a paid model call.** `work/duzeltici.ts:176-190`.
   - What happens: the target check runs after Call 1 (line 113) and after the candidate paging. A fact whose file was removed, or whose kind the worker does not write, still costs one model call.
   - Smallest fix: move the `targetCandidate` and `kinds` check before Call 1. In `startFix`, also refuse 400 for a target whose kind is not in `card.writes`; the kind is visible to the asker, so the refusal leaks nothing.

### (2) Hashes matched to a `received` record's `sha256_claim`

7. **must-fix. A wrong or hostile claim makes a different, real file be dropped as already seen. That is data loss.** `data/uploads.ts:166-167` (`SAME_HASH`), used by `recordWithHash` (264-275) and `seenHashes` (170-183).
   - What happens: a member's browser (modified, or buggy) starts a parts upload of file X and claims `sha256_claim = H(Y)`. While X is `received`, any upload of the real file Y is dropped:
     - in the browser's preflight (`routes/api.ts:593`), which never posts Y;
     - in the one-call path (`api.ts:477`). There the server has computed Y's true hash itself, matches it against X's unchecked claim, ends Y `seen` and never stores its bytes;
     - when a parts upload finishes (`api.ts:644` and `765`).
   - Then the record service reads X, finds that the claim is false, drops X's bytes and ends it `hash_mismatch` (`runner.py:680-692`).
   - Result: X is gone, Y was never kept, and Y's line says "Zaten vardı" and points at a failed record. Nothing makes Y come again.
   - The same loss happens without hostility, whenever the first copy fails after reading for any reason that is not its content.
   - Should happen: only a hash the server has checked decides that a file is already there.
   - Smallest fix:
     - Drop the claim branch from `SAME_HASH`, so a match needs `sha256 = h`.
     - Fix the original count at its cause, as ruled: a record that the record service ends `skipped` with reason `duplicate` (a checked hash, from `_end_duplicate`) is counted and listed under Tekrar, not Okunamayan. Change this in the problems filter and tally path of `data/uploads.ts` (or `data/review.ts`).
     - Keep the DB test with one new file and one second copy, and add a test where the claim does not match: the second file is kept.
   - If the claim branch must stay, then an upload matched only by claim must not end `seen`. It should go on, or wait until the first record is checked.
   - The claim branch also turns `sha256 = any(...)` into an `or` over `unnest`. On a Brain with 100,000 records and a large preflight, that becomes a scan of every record for each hash. Dropping the branch fixes this too.

Closing line, PR 197: merge after fixes.
