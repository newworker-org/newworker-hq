# W6B review: PR 211, `t/W6B-close-report`

Read: CLAUDE.md, design/README.md, brief W6 (Part B, with Part A and the Questions for context), the diff against `origin/main`, and around it `data/reports.ts` (`queueReport`, `writeScopeEdition`), `work/scope-report.ts`, `work/grader.ts`, `work/reply.ts`, `model/index.ts`, `work/loop.ts` (`reportRound`), `work/run.ts`. Nothing was run.

## What was checked and holds

- **The lock key.** `queueCloseReport` locks `hashtextextended('report:<brain>:brain:', 0)`. The reporter's `writeScopeEdition` locks `report:${brainId}:${w.at.scope}:${w.at.key}`, and `scope-report.ts` takes `key` from the task's input, which `queueReport` writes as `""` for the whole Brain. The two strings are the same. `n` = newest + 1 is read under the lock, and the reporter writes only when newest = n - 1, so the number cannot move.
- **Asking twice.** Step 6 is skipped once a `queued close report` step is there, and the task plus the step are one piece of work behind `holdTask`. A take cut off after the commit finds the step. When `reportRound` already queued edition 1, `queueReport` returns that open task (tested). Step 8 is the same, and `queueGrade` dedupes on `grade:report:<id>` (tested: one grader task, one `close grade` step). A lost lease writes nothing (tested).
- **Money.** The reporter and grader tasks have `parent_id` null and get their own cards' `budget_usd`. The month cap is checked on every call by the wrapper (`model/index.ts`). The test checks that `roundSpend` of the root does not change and that the reporter's and grader's calls are priced steps of their own tasks.
- **The wait in step 7.** "none" (no edition >= n and no try queued, running or waiting) writes the `skipped` step and ends `done` with no grade. "open" past `report_wait_minutes`, timed from the `queued close report` step's `at`, does the same. Both are tested.
- **Words.** Steps, input and handover hold ids and numbers only (tested with a planted word in a fact and in the Brain's name). Every statement is parameterised. No contract files are touched.
- **The builder's four reported changes:**
  - `close-scale.test.ts` written new, with W6A's scale checks in it: honest. It adds coverage W6A should have had, and nothing is weakened. One note: the `explain` that proves `report_latest` is used runs as owner, not under the role the service uses. The timed one-statement reads below 20 ms cover the service's path anyway.
  - `SPENT_SLACK` repeated as `TRY_LOOKUPS` with a comment: honest. `reports.ts` belongs to B6B, and the brief says import only. But nothing pins the two values together (finding 3).
  - The whole-round test adds `report_min_facts` live facts: honest. Without them the close would correctly skip, and the edition path would go untested. It does bring up a real point for the lead: a light round writes 8 facts, under `report_min_facts` 10, so a real first round may end with no edition and no grade (finding 4).
  - Three W6A handover assertions in `close.test.ts` (lines ~380, ~630, ~734) now read the longer handover: honest. The first is still fully anchored, with `edition 0 not asked, grade not queued.`. The other two drop the `\.$` end anchor but still check the group count and `edition 0 not asked`. The full form is pinned elsewhere in the file.

## Findings

1. **should-fix**: `services/access/src/work/research-close.ts` 271-285 and `config/close.yaml` line 12 (`report_tries: 2`).
   - What happens: `report_tries` has no effect. Step 6 calls `queueReport` once, and `queueReport` queues one try. A failed reporter task is not retried by the loop (`run.ts` ends it `failed`). Step 7 then sees no open try ("none") and skips. So the close's edition always gets exactly one try, even though the config says two.
   - The test "every try of the edition fails" (`test/db/close.test.ts` line 973) passes with a single reporter task and never counts them. It asserts less than its name says.
   - What should happen: either a second try is made, or the config and the test stop claiming one.
   - Smallest fix: in step 7's "none" branch, when the edition's failed tries are fewer than `report_tries`, call `data.close.queueReport` again. It queues the next `k` under the same lock and returns `created`. If it created a try, end `later` (record the try in a step whose target differs from `close report`, so step 6's skip still holds). Add `expect(await reporterTasks(brain)).toHaveLength(config.reportTries)` to the test.
   - If the lead prefers one try, set `report_tries: 1` and say so in its comment. The brief's step 7 ("every try ended") does not say who queues the second try, so this needs the lead's ruling.

2. **should-fix**: in a held Brain the close's grade is always held back. This is not a leak. Not reported by the builder, and not tested.
   - What happens: `work/grader.ts` ~123 calls `askForText` with no `level`. `model/index.ts` `levelOf` treats a missing level as 4, and a Brain with `hold_level3` on refuses level 3 or more. So in every held company Brain, the grader task the close queues fails "held back", lands in Sorunlar, and no grade row is written. The brief's "Done means" (every round ends with a grade, nothing of level 3 sent from a held Brain) holds for the first half only.
   - Nothing of level 3 is sent: the reporter samples level 2 or lower in a held Brain (`scopeSample`) and states its level.
   - What should happen: the grader states the report's level (`report.sensitivity`, which in a held Brain is 2 or lower). `grader.ts` is T7's file (brief Seams: no change), so this goes to the lead as a one-line T7 fix.
   - In W6B: add a test in `close.test.ts` that runs a held Brain from close to grade and checks two things: no request states a level of 3 or more or carries a level 3 fact's text, and the grade is written (red until the T7 line lands, or `it.todo` naming it).

3. **should-fix**: `services/access/src/data/close.ts` 215 (`TRY_LOOKUPS = 20`) and 255 (the lock key written out by hand).
   - What happens: both copy private details of `reports.ts` (`SPENT_SLACK`, and the key format of `writeScopeEdition`) with no test tying them together.
     - If B6B ever raises `SPENT_SLACK`, `closeEdition` can miss an open try at a high `k`, answer "none", and skip while the edition is still being written. The edition then lands ungraded.
     - If the reporter's key format changes, the close's lock silently protects nothing.
   - Smallest fix: ask the lead to let `reports.ts` export `SPENT_SLACK` and a `reportLockKey(brainId, at)` helper (two words of B6B's file), and import both. Failing that, add a test that plants a queued try at `k = report_tries + 20` and expects `closeEdition` to answer `open`, and one that compares the close's key with the reporter's for the whole Brain.

4. **should-fix**: `services/access/test/db/rounds.ts` 1136-1180, the whole-round test.
   - What happens: the close, reporter and grader cards are made current only after the round stopped. So `done()` queued nothing, and the test queues the close by hand (`data.close.queue(brain, root)`, line 1163) and drives the three handlers with `take(closing, …)`, not the loop's `tick` with the service's handler map.
   - It proves the close → edition → grade chain. It does not prove that a real round queues its own close end to end, which is what the brief's "after the round stops, tick on until idle; one close task" asks for. W6A's own test covers `done()` queueing, so this is a gap in the whole-round test, not missing behaviour.
   - Smallest fix: put the three cards in place before the round starts, assert that `done()` left exactly one close task, and drop the hand queue.
   - For the lead (from the builder's added facts): a light round writes 8 facts against `report_min_facts: 10`, so on real data a first round may close with no edition. The lead may want 5, or to accept that.

Merge after fixes. 1 and 2 need the lead's ruling, since 2's code fix is in T7's `grader.ts`. 3 and 4 are small test or import changes. No must-fix.
