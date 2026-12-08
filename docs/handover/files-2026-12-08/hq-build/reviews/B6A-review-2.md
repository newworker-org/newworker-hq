# Second review of PR 190, `t/B6A-report-reads`: the fix round only

The fix commits read here are 3406bf5, efc8d42 and 67ecb72, as `git diff 14ab5ec 67ecb72`. The merge commits from main are left out. Nothing was run and nothing was changed.

## Must-fix

None.

## Should-fix

1. should-fix (for the lead, before B6B): `services/access/src/data/reports.ts:23-28` (`SPENT_SLACK = 20`) and `:257-263`.

   **What happens.** The fix stops a try that ended `done` from counting as a used try, but every such try still holds its dedupe. After 23 tries of one edition (3 plus 20), every `k` is taken. Then `next === undefined`, and the branch answers `newestOf(used)` and queues nothing, even when no try failed. That answer is a `done` task that wrote nothing.

   **How it is hit.** Ask 23 times about a group or thing that has no facts yet. Or let B6B's round queue a scope 23 times where its handler ends `done` for "nothing to write yet". After that the scope is blocked for good, as before. The fix makes the hit much rarer, but it does not remove it.

   **What should happen.** A scope whose tries never failed is never blocked.

   **Smallest fix, one of:**
   - In `askReport`, do not queue at all while the scope has nothing to write. Answer the newest done try or a "nothing yet" reply.
   - Have B6B's handler delete or re-key the dedupe of a done-without-writing try, so it frees its `k`.

   **Tests.** The family-full path has no test either. Add one that plants 23 `done` tries and shows what the ask answers.

## Could

2. could: `services/access/test/db/reports.test.ts`, the `ask` helper. With the route taken out, the helper maps `kind` to a status and an error code itself. So "409 brain_archived" and "429 budget_reached" now check the test's own table, not a reply of the server. The data-level `kind` is still asserted, which is what matters until B6B mounts the route. When B6B mounts the route, it should bring route-level tests again.

## The first review's findings

1. Should-fix 1 is fixed in two parts. B6B's handler must still deal with finding 1 above.
   - **(a)** Only `failed` tries count toward the three (3406bf5). The newest failed try is now picked by its `k` as a number. Before, the code relied on `order by dedupe`, which sorts as text and would put 10 before 2. That was a small fault, and it is gone.
   - **(b)** `POST reports` and `api.askReport` are taken out (efc8d42). No other caller is left in `apps/` or `services/`. `data.reports.ask` stays.
   - The new test "only failed tries use the three up" would fail on the old code. With the old code the fourth ask finds every `k` of 1 to 3 taken and answers an id already in `ids`, so `expect(ids).not.toContain(id)` fails. The test also checks that the newest failed id is answered when the edition is blocked, and that edition 2 is queued once edition 1 exists.
2. Should-fix 2 (the plan check) is fixed in efc8d42.
   - `enable_seqscan = off` is gone. The plan is the planner's own, on analyzed data, with 30,000 rows of another Brain planted beside it.
   - The pattern accepts both `Index Scan using …` and `Bitmap Index Scan on …`.
   - `Seq Scan on report\b` is refused.
   - This makes the test stricter, not looser.
3. Could 5 (the tally read had no order) is fixed: `groupsOf` now has `order by key` before its limit. The first review's suggested key filter was not taken. The order alone makes the cut stable, but in a Brain with more than 2,000 types a live group can still lose its counts. That is acceptable for now.
4. Could 7 (dead code) is fixed: the dead code is deleted.

## Changed existing tests

- **"refuses …, no card 500"** now expects the data call to reject with `/no current card/`. Before, it expected the route to answer 500. This is honest, because the route is gone and the throw is what the route would turn into a 500.
- **The plan check** now asserts more than before (see item 2 above).
- **The `ask` helper** now calls the data module instead of the route (see could 2).
- No test was skipped or removed beyond these.

## The red run on 67ecb72 (`sheets-paged.test.ts:396` and `:417`, expects `claim_about_live`)

This test fails by chance, and PR 190 did not cause it.

**Why it fails by chance.** `sheets-paged.test.ts` is not in `OWN_DATABASE`, so it runs in the shared scratch database beside the other files. It runs `analyze claim` over a `claim` table that the other files are writing at the same moment. Then it pins one index name, while the planner may choose between two keyed indexes. `duzeltici.ts:1224` says so and leaves the name unpinned for that reason.

**Why PR 190 cannot be the cause.** PR 190 touches neither `claim` nor the sheets, and its only test file, `reports.test.ts`, runs in a database of its own.

**What would fix the test.** This belongs to the sheets' owner, not to this PR. The test should check that the plan is keyed, as `duzeltici.ts` does, or the file should join `OWN_DATABASE`.

merge after fixes
