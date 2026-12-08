# Review of B10C (PR 169, branch `t/B10C-new-version`, commit 291425a)

Brief: `/mnt/project-files/hq-build/briefs/B10.md`, Part C and its shared head. Contract PR 3 (in main) wins where it differs. It adds `upload.replaces` (migration 0024), so a parts upload may carry `replaces`, and the builder followed the contract there. Reviewed: the diff against `origin/main`, plus `changes.ts`, `uploads.ts`, `checks.ts` and `sorting.ts` on the branch, and `data.md` "Change sets: the rules" and "Levels". No existing test was changed. The only test file is the new `test/db/file-actions.test.ts`. I ran nothing heavy.

## Findings

1. **must-fix**: `services/access/src/data/file-actions.ts` 275-297, with `services/access/src/data/changes.ts` 722-765 and 905-946 (point a). **What happens:** a resort copies a `proposed` fact as a `proposed` copy. The apply's replace branch then makes the copy `live`. Its open review item on the old fact is closed as `superseded` with `closed_by_set`. So a fact nobody reviewed (often `trust 'draft'`, unchecked) goes live just because a person moved its file to another area, and its review item disappears. The test asserts this at file-actions.test.ts ~776 (`newOf(f.proposed)` becomes `live`). The fixtures plant proposed facts with no item, so the lost item is never exercised. **What should happen:** a moved fact keeps its state, and its open items follow it. **Smallest fix,** kind-aware and only in the two page functions: in `applyPage`, for a `resort_file` set where `was === 'proposed'`:
   - Old fact: `superseded`/`change_set` as now.
   - New fact: stays `proposed`, so leave it out of `moves`.
   - Leave the old id out of `gone`. Instead re-point its open items in one statement: `update queue_item set claim_id = new, payload = payload || {moved_by_set: <set id>, moved_from: <old id>}` (ids only).
   - For a clash item, also add `claim_tie (new, to_id, 'clashes')` copied from the old fact's `clashes` ties. Otherwise the clash loses its tie.

   In `undoPage`, for the same lines:
   - The guard becomes "new fact still `proposed`" instead of `live`.
   - Old fact goes back to `proposed`, new fact to `rejected`/`undone`.
   - Point the still-open items marked `moved_by_set` back to `moved_from` and remove the two keys, rather than closing them.

   Add a test: a proposed fact with an open item, resorted, approved and undone. Item and state must follow each time, and no fact may be `proposed` without an open item. (The alternative of moving only `live` facts is smaller, but it leaves proposed facts in the old area, where they later go live in the wrong area. The lead's view rules it out.)

2. **must-fix**: `file-actions.ts` 292 (levels). **What happens:** the copy takes only `o.sensitivity_stated`, and the database works the level out again from the new area's floor. A fact moved out of People (floor 3) into an area with floor 1 drops to its record or passage level, for example 2, unless it is about a person thing. Level-2 people can then read a fact that was level 3. This breaks "a moved fact never drops below the old fact's level". **What should happen:** the copy keeps at least the old level. **Smallest fix:** write `greatest(o.sensitivity_stated, o.sensitivity)` in place of `o.sensitivity_stated`. A stated level only adds, which is allowed, and `greatest` skips nulls. Add a test: resort from P to B, and the new fact's `sensitivity` is at least the old one's.

3. **should-fix**: `file-actions.ts` 290 (`seen_by`). **What happens:** `seen_by` becomes `'us'` only when the new area is `us_only`. A fact moved **out of** H or F (`us_only`, so no share link reads it) keeps its stored `seen_by`. If that is `'room'` (the database refuses this only for guesses, ideas and objections), a share link can now show it. That is a widening. **Smallest fix:** `case when $4 or (select s.us_only from section s join brain b on b.kind = s.brain_kind where b.id = o.brain_id and s.code = o.section_code) then 'us' else o.seen_by end`.

4. **should-fix**: `services/access/src/data/uploads.ts` 430 (point c). **What happens:** `replacesOk` reads without a lock. `startReplace` then locks and checks again, and throws `ChangeRefusal('busy')` if a Kaldır or another version got in between. `keepFinished` runs through `work` and the finish route does not catch it, so the finish answers 500 and rolls back. A second finish then keeps the file as an ordinary file. **What should happen:** the same result on the first call. **Smallest fix:** in `keepFinished`, wrap the call in `try { await startReplace(…) } catch (e) { if (!(e instanceof ChangeRefusal)) throw e; }`. The refusal is thrown in JS before any insert, so the transaction is still clean. On point c itself: keeping the bytes as an ordinary file is right, because refusing at finish would throw away a completed upload. But the person is told nothing. Note it for D or as a contract request (for example, a `failed` set with a fixed code).

5. **should-fix**: `services/access/src/data/changes.ts` 780 (`finishApply`). **What happens:** only a `remove_file` sweeps facts written meanwhile. A `replace_file` hides the old record in its last page, but any `live` or `proposed` fact written to that record after `fill` (a Reader rerun, a hand fact) stays live on a hidden file. It keeps counting in `facts:live` and holds clash or gap ties. Undo cannot reach it either, because it is in no line. **Smallest fix:** `if ((kind === "remove_file" || kind === "replace_file") && recordId)`.

6. **should-fix**: `services/access/src/work/change-apply.ts` 34 (fill handler). **What happens:** the bare `catch {}` turns every error into "later, 60 s". That includes "the task is no longer this runner's", a constraint error and a bug. The 6-hour give-up sits inside the call that fails, so a set whose fill always throws comes back every minute for ever, and never shows in Sorunlar. **Smallest fix:** rethrow everything (`workAgain` already retries `40P01` and `40001`), or at least rethrow anything that is not a lock or serialization code.

7. **should-fix**: `file-actions.ts` 255-262 against 275-297. **What happens:** the 5,000 cap is counted before the facts are locked. The record lock (`for no key update`) does not block a claim insert into that record (an insert takes only `key share`), so a Reader can add facts between the count and the copy. The cap and the audit's `facts: n` can then be passed. **Smallest fix:** add `limit $6` (5,001) to `locked` and refuse (throw, so it rolls back) when the copy wrote more than 5,000. Or read `n` from the `made` count. Minor.

8. **should-fix**: tests. Missing:
   - The brief's "a new version approved hides the old file from Ask and undo shows it again". The test checks `passagesOf` and the record sheet only, never the word search or meaning search through `SEEN_IDS`. Add one Ask search before, after and on undo.
   - The tests for finding 1 (state and item follow) and finding 2 (level).

## Points the lead asked about

- **(a)** Finding 1: must-fix, smallest fix given there.
- **(b)** `undoPage`'s `gone` now exempts any fact whose file was removed by *this* set (`removedBy === setId`), where before it exempted only a `remove_file`'s lines. I checked it against every path, and it is exact:
  - The only sets that set `removed_by` are `remove_file` and `replace_file`, both on their own `record_id`. A removed record cannot be removed again, re-versioned or resorted (`removed_at` guards plus `BUSY`). So `removed_by === setId` holds only for the facts this set retired.
  - A retire line restores only from `rejected`/`change_set`, and a line whose `before_state` was not live or proposed is skipped. So a fact a later set or person changed is left.
  - Items reopen only with `closed_by_set` = this set inside `decided_at..applied_at`. Retire lines carry no ties, and the state is restored from `before_state`, so state, ties, levels and items all come back as they were.
  - `data.md`'s sentence "except the lines of a `remove_file` itself" should also name `replace_file`. That is a note for the coordinator, not a fault of this PR.
- **(c)** See finding 4: the behaviour is acceptable, but the race answers 500.
- **(d)** Overwriting `note` with `not_read` is what Part C says in words. The title is still reachable through `record_id`. Acceptable.
- **(e)** `400` above 5,000 is what the brief says, and the contract lists only `400` and `404` for resort. Acceptable. (The `400` for "nothing to move" is not in the brief, but it is reasonable.)
- **The Brain seal.** Every new statement names its Brain: `brain_id = $1`, or a join on `c.brain_id` or `b.id = o.brain_id`. `startReplace` runs inside `keepFile`'s and `keepFinished`'s `inBrain`. `replacesOk` is wrapped in `inBrain` in `index.ts`. No issue.
- **Levels.** A new version's facts are the new file's own, so no issue there. The resort copy can drop a level: finding 2.

merge after fixes
