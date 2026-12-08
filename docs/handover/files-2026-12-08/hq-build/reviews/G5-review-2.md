# G5 review 2: the fixes after the first review (branch `t/G5-contracts-2`)

Reviewer: a fresh Opus, 6 Dec 2026. I read `agent-rules.md`, the repo's `CLAUDE.md`, the brief `briefs/G5.md` with the lead's rulings, and the first review `reviews/G5-review.md`. Then I read the four fix commits one at a time: cdd29f2 (fix 1, counts), d6d29ee (fix 2, change sets), 95cd94b (fix 3, the worker test call), cbc80ab (fix 4 and 5). The brief named 5aeebef for fix 3. That commit was amended into 95cd94b (reflog `HEAD@{1}: commit (amend)`), and its text is the same. I changed no code. I tested some points with throwaway SQL in a scratch database (`g5r2_scratch`, migrated from this branch), and dropped it afterwards.

## What I ran

- `pnpm check` in the worktree. Steps 1 to 7 pass: Biome, ruff, tsc, mypy, vitest (contracts 91, access 1,614, hq 449), pytest (1,064), and the build. Step 8 stops at the access service's database tests, as expected: **912 passed, 2 failed**. The two failures are the known ones in `meaning-index-script.test.ts` (pgvector 0.6.0 has no `halfvec`, error 42704). The contracts database tests (drift, policies, tally) pass: 5 files, 37 tests.
- `scripts/check-db-local.ts`, which goes on past those two failures. Every step passed: migrations twice, the seed, drift, the record service's database tests, **"the Brain seal holds: 448 leak probes answered ok"**, old rows, logins, the migration lock, and two writers on levels. Exit 0.
- `seal.sql` compared against the merge base with `origin/main` (d16957a) and against 62b7f43. The numbers p1 to p448 are each used once, and `PROBES = 448`. Against main, the only removed lines are the expected lists of p73, p80 and p110, which only grew (every old name in p80 is still there). Against 62b7f43, the changed probes are all G5's own: p299, p335 and p357 grew their lists. p341, p342 and the two helpers now read `tally_sum`. p344 now puts two equal keys in one statement, which tests the same unique key. p379 to p383 use trigger `ask`. **p426 was narrowed** (finding 4).

## The three must-fixes of review 1

| Review 1 | Status | Notes |
|---|---|---|
| 1. `tally` deadlocks writers | **Fixed**, with one new hole | Writers only insert into `tally_delta`, so counts no longer make two writers wait or deadlock. The two-writer test now uses real transactions of several statements, in opposite orders, with no retry. `data.md` now says a `40P01` or `40001` retries the whole piece of work. But the new `tally_compact` lets one Brain compact another's (finding 1). |
| 2. Change-set calls and rules missing | **Fixed** | `approve`, `dismiss` and `undo` are in `api.md`, with zod `changeStarted` and `changeDismissReply` and a test. The rules are in `data.md`, "Change sets: the rules". Smaller gaps are in note 13. |
| 3. T4's test call | **Fixed** | The row says it runs every active case, Brain by Brain, as `exam_run`s that name the case ids, and that a version goes current only when it passes all of them. |

## The eleven should-fixes of review 1 (4 to 14)

4 fixed. 5 fixed (`TALLY_ROWS_MAX = 100` for a batch, with a test of the key space; no cap on a Brain read). 6 partly fixed: the wording now contradicts itself (finding 7). 7 partly fixed: it opens a new problem (finding 5). 8 partly fixed: the error codes and the multipart envelope are wrong (finding 6). 9 fixed in a different way (trigger `ask`; judged in note 9). 10 fixed, with p445. 11 fixed (a, b and c); one line in `data.md` still has the old index (note 11). 12 fixed by loosening a check and its probe (finding 4). 13 fixed. 14 fixed, with one gap (finding 8).

---

## Findings

### Must fix

**1. Must fix. The access service can compact another Brain's counts by setting `hq.all_brains` itself.** `db/migrations/0021_counts.sql:159-166`, `:250`. `docs/contracts/data.md:293`, `:295`. Probe p437 (`seal.sql:2331`).
- What: `tally_compact` is `security definer`, and `hq_app` may execute it. Its only guard is `before <> 'on' and of_brain is distinct from current_brain()`, and `before` is the caller's own `hq.all_brains`. That is a custom setting, and any role may set it. So `hq_app` runs `select set_config('hq.all_brains','on',true)`, and then `tally_compact('<another Brain>')` passes.
- Proof (scratch database, Brain A named as `hq_app`): the plain call on Brain B answers `ERROR: tally_compact: not this Brain`. After `set_config('hq.all_brains','on',true)`, the same call **returns 2**, the number of Brain B's delta rows it folded, and it rewrites Brain B's `tally` rows.
- Why it matters: rule 3 says the database enforces the seal. `hq.all_brains` is meant to open the owner's rule only, and the owner's rule is `to <owner>`. Here it opens a cross-Brain write for the access service, and the return value tells it how busy another Brain is. The fold keeps the sums, so no count changes today. But the function also clamps at 0 and deletes rows at zero, and it is the first function an app role can call that crosses Brains on a setting it chose itself. p437 only tries the call without the setting, so it passes. `data.md:293` ("any other Brain answers `42501`") is not true.
- Fix: never trust the caller's `hq.all_brains` inside a definer. Give `hq_app` a function with no Brain argument, `tally_compact()`, that always folds `current_brain()` and refuses (`42501`) when no Brain is named. Keep `tally_compact(uuid)` for the owner only (revoke it from `hq_app`; the owner's migration and repair lines call it). Add a probe: `hq_app` with `hq.all_brains` on still cannot fold another Brain's counts, and `tally_compact()` with no Brain named answers `42501`.

### Should fix

**2. Should fix. Erasing in the natural order leaves negative deltas behind.** `0021_counts.sql` (the triggers and `tally_apply`). `data.md`, "Counts", "Who writes". The erase job is task C7.
- What: before fix 1, a negative change to a count row that did not exist was dropped. Now every delete of a fact, record, thing or queue item inserts a negative delta, through the owner's definer. So an erase that deletes `tally_delta` and `tally` first, and then the facts, leaves rows behind.
- Proof (scratch database, as `hq_maint`): delete Brain B's `tally_delta`, then its `tally`, then its claims. That leaves `area:B=-2 facts:live=-2` in `tally_delta`, and `tally_sum` shows both as negative counts. Those rows still point at `brain (id)`, so they would block deleting the Brain row. `tallyRow` in zod is `min(0)`, so a negative count read by `GET batches/:id` fails its shape.
- Fix: in `data.md`, say that an erase deletes `tally_delta` and `tally` **last**, after every table whose triggers write counts. Add a probe: `hq_maint` erases a Brain's facts and then its counts, and no delta is left. (Another way: the trigger functions write nothing when the role is `hq_maint`.)

**3. Should fix. Nothing compacts yet, so every count read grows with the work done.** `data.md:293` ("No handler calls it yet"), `api.md:270` ("Counts come from `tally_sum` … never from counting … rows on load").
- What: `tally_sum` adds every delta that has not been folded yet. Each write statement adds about one delta row for each key it touches. A Brain that a worker writes to one fact at a time will hold hundreds of thousands of delta rows. `GET counts` on every frame, `GET groups` and `GET batches/:id` then add them all up on load. In effect that counts the Brain's changes on load. The performance rule ("`GET batches/:id` is one keyed read of at most about 60 rows") holds only after a compaction, and no job is named to run one. I checked the plan: the filter does reach both `tally_key` and `tally_delta_read` through the view, so the cost is the number of deltas, not a full scan.
- Fix: name the caller and the moment in the contract now, so the first job that reads counts builds it. For example: the worker loop runs `tally_compact()` for a Brain at the end of any task that wrote facts, and the count reads run it first when the Brain holds more than 1,000 deltas (a cheap keyed `count` with a `limit`). Say which job owns it (B2b or the loop).

**4. Should fix. p426 was loosened, and loosening it was not the only way.** `0023_grades_gold_changes.sql:138-140`, `seal.sql:2662`, `checks.ts`.
- What: `record_removed_both` went from "both or neither" to "a `removed_by` has its `removed_at`". p426 no longer tries "the time without the set". So `hq_app` may now mark a file removed with no change set: no lines, no `before_state`, no undo. That is exactly what change 24 exists to prevent.
- It is not the only way. I tested this in the scratch database: keep `check ((removed_at is null) = (removed_by is null))`, and make `record_removed_by_same_brain` `deferrable initially deferred` with no `on delete` action. Then `hq_app` is refused the time without the set (`23514`). And `hq_maint` deletes the set and then the file in one piece of work, which commits clean (both rows gone). An erase deletes the file anyway (its passages and the set's `record_id` key point at it). So the deferred key keeps the rule whole.
- Fix: go back to both-or-neither with the deferred key. Put p426 back to its first wording, testing both directions. Change p447 to "the erase right erases a removed file and its set in one piece of work". `p447`'s current check (the file stays removed with no set) would then be wrong.

**5. Should fix. The new hash rule leaves a collision and a window.** `intake.md:45`, `api.md:320-321` (`POST files/seen`, `POST uploads`).
- (a) "`seen` only when the stored hash **and** the byte size both match." When the hash matches and the size does not, the call is not `seen`, so it goes on to make a record. Its `sha256` then collides with `record_brain_id_sha256_key` (unique), which is a `23505` and a 500. The same happens to a one-call `POST files` whose true hash equals a hash some parts upload only claimed. The contract does not say what happens.
- (b) Until the record service has checked the hash, a record that holds a claimed hash still answers `seen` for the true file of the same size. That true file is then skipped and points at a record that will fail with `hash_mismatch`.
- Fix (removes both): a parts upload's record keeps `sha256` **null** until the record service has checked it, and only then writes it. If it then collides with a record already in the Brain, the record ends as the duplicate (`skipped`, `reason` `duplicate`, `meta.duplicate_of`). `seen` then only ever reads hashes the server computed, and the size rule is not needed.

**6. Should fix. The `Content-Length` refusals give the wrong code for a short part and refuse a one-call file of exactly 50 MiB.** `api.md:144` (`POST files`), `api.md:322` (`PUT uploads/:id/parts/:n`).
- (a) A part whose `Content-Length` is smaller than `UPLOAD_PART_BYTES` (and is not the last part) now answers `413 too_large`. The brief says a wrong size is `400 bad_request`, and 413 means "too large". Use 413 only when it is larger, and `400 bad_request` when it is smaller.
- (b) `POST files` is multipart, so its `Content-Length` includes the form's envelope. "413 over 50 MiB, checked from `Content-Length`" would refuse a file of exactly 50 MiB, which the screen sends in one call. The handler on main (`routes/api.ts:291`) already allows `MAX_UPLOAD_BYTES + 256 KiB` for the envelope, and then checks `file.size`. Write that: refuse from `Content-Length` above `MAX_UPLOAD_BYTES` plus 256 KiB, then check the file's own size again.
- (c) Say what happens when the body that arrives is shorter or longer than its `Content-Length` (R2's `uploadPart` refuses it): `400 bad_request`, with no `upload_part` row written.

**7. Should fix. "settled" now says two different things.** `api.md:319` against `api.md:331`.
- `:319` says settled means every file is at rest "and no fact of it waits to be sorted". In the same cell it then says settled "does not wait for facts that still go through the Checker and the Sorter", and that B2b freezes the summary "only when the batch's Sorter tasks are done".
- `:331` still says "the edition written when the batch is settled is frozen".
- Fix: drop "and no fact of it waits to be sorted" from the definition. Then make `:331` say what `:319` says about when an edition is frozen.

**8. Should fix. A page range whose task dies never reaches rest, so its record never joins.** `intake.md:66`.
- The join waits until every part is `parsed`, `needs_ocr` or `failed`. A part task can end `failed`, or keep losing its lease, without writing its part's state. Its part then stays `queued`, the record stays `received` for ever, and the batch never settles.
- Fix: say that a part task that ends `failed` sets its part `failed`, with its reason, in the same write. Then the last part to rest still joins.
- Also: a record that ends `parsed` with a failed part's pages missing is not in the `problems` filter, so nobody sees the gap. Either count it there, or show its `reason` as a problem. `record_part.reason` also has no check against `REASON_CODES`, unlike `run_step.reason` and `upload.reason`. Add one.

### Notes

9. **Note. Trigger `ask` on page-range tasks: sound.** Leaving `task_one_follow_up` exactly as in 0004 keeps the access service of main working while 0022 is applied. p448 pins its definition. `loop.ts` is back to main's line: `git diff origin/main -- services/access/src` is empty. The decision is safe:
   - `task_one_part` still makes one task for each part.
   - The policy `task_ingest_part` now requires `ask`, and p446 refuses `event`.
   - `follow_up_allowed` refuses a part as a parent, so p445 holds the Reader to once a file.
   - Nothing in the services or the contract reads `trigger = 'ask'`, and the record service takes its tasks by worker, not by trigger.

   The only cost is the word. `ask` with no `asked_by` reads oddly. Add one line to `data.md` saying what each `trigger` means now (for `ask`: "made on request: a person's, a round's, or a long file's").
10. **Note. Probes the view needs.** Nothing tests that `hq_ingest` and a share link are refused `tally_sum` (`42501`). Nothing tests that the view keeps `security_invoker`: a view recreated without it would run under the owner's rule, which `hq.all_brains` opens. Nothing tests that `hq_app` with `hq.all_brains` on still sees only its own Brain through the view. I checked that last one by hand, and it holds. Add the three.
11. **Note.** `data.md:252` still gives `queue_open_brain (brain_id, created_at desc)` without `id`. The migration and `api.md` have the new form.
12. **Note. Compaction is exact.** I found no way for it to lose or double a delta under a concurrent writer:
   - Writers only insert, and a delta that is not committed is not in the fold's snapshot, so it stays for the next fold.
   - A negative delta can only commit after the positive it undoes.
   - The per-Brain try-lock keeps two folds apart, and the folding statement takes its snapshot after the lock.
   - A caller at "repeatable read" gets `40001`, not a double count.

   Three small things remain:
   - (a) `tally_rebuild` does not take the same try-lock, so a rebuild during a compaction can double count. It is owner-only; take the lock there too.
   - (b) `greatest(g.n + s.n, 0)`, and a negative sum with no `tally` row (deleted, never applied), both hide drift. `data.md:296` says "nothing hides it".
   - (c) `tally_sum` can return a negative `n`, and `tallyRow` refuses one. Say what a reader does with it (log it, and show 0).
13. **Note. Change sets.**
   - (a) Undo puts back `before_state` even when a person has changed the fact since (confirmed it, or another set retired it). Say whether undo skips such a line and reports it, or overwrites.
   - (b) The approve rule "retire puts the fact `rejected`, or `superseded` when a replace line names it" reads as if two lines touch one fact, which `(set_id, claim_id)` forbids. Say instead: a `replace` line makes its old fact `superseded` and its new fact `live`.
   - (c) T4: a worker with no active gold case passes "all of them" with none. Say whether that counts as a pass.
14. **Note.** `data.md`, "When a level changes", says "a data module offers one helper" for retrying the whole piece of work, but does not name it. Review 1 asked for a name, so the next job builds one.
15. **Note.** `drift.test.ts` now reads base tables only, which is right for a view. `tally_sum` has no zod row of its own. That is fine, since `tallyRow` describes what a reader gets.
16. **Note.** The fixes edit migrations 0019 to 0023 in place. They are not on main, so that is allowed. I checked that the shared database at 54329 stops at 0018, so no worktree there holds the old text.

## Summary

Review 1's three must-fixes are fixed. The change from shared rows to deltas solves the deadlock, and its test now proves it. The sharded counter is exact under concurrent writers. One new must-fix comes with it: `tally_compact` trusts a setting that any caller can turn on, so the access service can fold another Brain's counts (finding 1, proven). Of the should-fixes: the erase order (2) and the compaction caller (3) come from the new design. The weakened removed-file rule (4) has a stricter fix that I tested and that works. Findings 5 to 8 are gaps in the new contract wording. The seal probes all pass (448), and no probe of main was weakened.
