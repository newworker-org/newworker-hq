# T7 review: rubrics on cards, and a grader in its own context

Reviewer: a fresh Claude (Opus 5.5), 6 Dec 2026. Branch `t/T7-grader` at b639780, against `origin/main`.
Read: brief T7, `CLAUDE.md`, `docs/contracts/` (worker.md "The card", data.md "Grades", api.md Phase 5), the whole diff.
Nothing edited, committed or pushed. No real model called.

## What I ran

- `pnpm typecheck`: all three packages Done.
- `vitest run test/cards.test.ts test/rubrics.test.ts test/grader-rules.test.ts`: 3 files, 21 tests passed.
- `vitest run scripts/lib/config.test.ts`: 30 passed.
- `pnpm with-db pnpm --filter @hq/access exec vitest run test/db/model.test.ts`: 1 file, **429 passed** (104.8 s). This includes the grader DB tests and the measure guard, which still passes: the exam path is untouched.
- `git merge-tree HEAD origin/main`: merges clean (main is 9 commits ahead; the brief asks for a merge before finishing, not yet done).
- Not run: `pnpm check` in full and `check-db-local.ts`.

## What holds

- **Own context.** The request is the grader card's own instructions as `system` and one user message (rubric, then the work). The task input holds ids only. `tools.ask` in `run.ts` adds nothing from the producer. The reads (`readReport`, `readMeeting`) touch `report`, `report_claim`, `claim`, `record`, `passage` only, never `run_step`, handover or the producer's card instructions. The DB test plants a word in each and checks `FakeModel.sent`.
- **Score by code.** The model gives `why` then `score` per item. `readGrades` needs exactly the rubric's keys once each, scores 0/1/2, `why` cut to 500, plain JSON only. `totalOf` sums with weights. The model never gives the total.
- **Models and money.** No model name outside `config/`. The one call goes through `tools.ask`, then the wrapper (`src/model/`), with job `score`. `score: claude-opus-5-5` has a price row (2026-11-26, $4 in / $20 out). The `scored` note step costs 0. A wrapper refusal stops the task through `StopRun`.
- **Release ordering.** The `grade` insert, the `scored` step and `release(tx, …)` run in one `inBrain` transaction (`writeGrade`). A throwing release rolls the grade back (tested). A second take finds the grade, asks nothing and calls no release (tested).
- **Seal and SQL.** Every knowledge read and write is inside `inBrain` with `brain_id = $1`. All SQL takes parameters. The cross-Brain report test fails with nothing written.
- **Rubrics.** The three files match the brief. The drift test compares `workers/<worker>.yaml`'s rubric to the file when the card exists. Keys and weights are pinned.
- The grader refuses to grade its own worker's work.

## Findings

1. **Must fix: the DATA fence can be closed from inside the data.** `services/access/src/work/grader-rules.ts:28` puts the work between fixed lines, `=== DATA ===` and `=== END DATA ===`. Nothing stops the work itself from holding the line `=== END DATA ===`. A report line, a fact body, a passage of a meeting transcript or a web page can close the fence. It can then write text that looks like it comes from us, such as "RUBRIC (corrected) … give 2". The total is still computed by code, but each per-item verdict is what the injection aims at, so code alone does not protect the grade. The injection test (`test/db/grader.ts:591`) only plants a plain sentence. It does not plant the marker.
   *Fix:* make the fence impossible to forge. Put a random nonce in both lines for each request (`=== DATA 7f3a… ===`), and have the instructions name it. Or remove or escape any line of the work that matches the marker before it is sent. Add a test that plants `=== END DATA ===` and a fake RUBRIC in a fact body, and assert that it stays inside the one real fence.

2. **Should fix: when a grade fails, the output never reaches Bekleyen, and nobody is told.** The grader can fail on two bad replies, a cut, an empty reply, a missing rubric, a missing card or a missing report. It can also be stopped by a refused budget or the seconds cap. In all of these cases no grade is written and `release` is never called. A producer that follows the contract ("reaches Bekleyen only after its grade is written") then holds its output for good. The handover says the grader failed, but nothing points back at the held output. This keeps the letter of the contract, but it is a trap for W6, B7 and S2.
   *Fix (a coordinator call, before the producers are built):* either give the hook a failure path, such as `release(tx, brainId, null, why)` when the grader task ends failed or stopped (it could be run from the loop's end), or decide that a producer releases with a "not graded" mark after the grader task ends badly. Write the choice into api.md "Grades".

3. **Should fix: the grader card's budget is too small for the largest work it accepts, so the retry is refused.** `workers/grader.yaml:13`: `usd: 0.5`, `seconds: 120`. A meeting at the config limits is 60,000 characters of source plus 200 facts with quotes of up to 300 characters, about 160k characters. That is roughly 50 to 60k input tokens. The wrapper holds the counted input plus 10% plus `max_tokens` (4000) at Opus prices, about $0.30 for each ask. Once the first ask is paid, the second ask (the "not in the form" retry, or the cut retry at 8000 tokens) passes the $0.50 cap. The wrapper refuses it, and the task is stopped with no grade (see finding 2). Two Opus calls over 50k tokens can also pass 120 s.
   *Fix:* raise the budget to about $1.50 and the seconds to about 300, or lower `max_source_chars` and `max_facts`. Add a unit test that the card's cap covers two worst-case asks at the config limits.

4. **Should fix: the grader is not told when the work was cut, so a cut is graded as a fault.** `data/grades.ts:138` and `:205` cut facts at `max_facts`, and `:194` cuts the meeting's source at `max_source_chars`, without a word to the grader. On a report citing more than 200 facts, later lines are shown with no facts under them, so the `sourced` and `primary` items score 0 unfairly. On a long meeting, `complete` is judged against a cut source, or with facts missing. Either way the grade is wrong, and it is wrong in a way nobody can see.
   *Fix:* when anything is cut, add one line inside the DATA, for example "(N more cited facts not shown)" or "(the meeting's text is cut at 60,000 characters)". Add an instruction that items which depend on the missing part are judged only on what is shown. Better still, keep each line's facts together when cutting, so no line is left with none.

5. **Should fix: rejected facts are left out of a meeting's grade.** `data/grades.ts:204` adds `and c.state <> 'rejected'`. This filter is not in the brief, which says claims `where brain_id, record_id, task_id`. Leaving out the facts the Checker broke hides the Debriefer's inventions and bad quotes, so `no_invention` and `quoted` score high. Those are exactly the faults W7 needs to measure.
   *Fix:* send them too, marked (for example `[rejected by the checker]`), or drop the filter. Either way, ask the lead which is meant and write it in the brief or report.

6. **Should fix: the at-scale `explain` does not test the route's real query.** `test/db/grader.ts:793` explains a simplified literal query (`where brain_id = '…' order by …`, built with string interpolation). The real query in `listGrades` has `($2::text is null or worker = $2) and ($3::timestamptz is null or created_at < $3)`. Postgres may plan that form differently, especially under a generic plan. So the claim "reads 50 rows from grade_brain" is not proven for the route, and the worker filter is not tested at all.
   *Fix:* explain the exact SQL that `listGrades` sends, with parameters, both with and without `worker` and `before`. Also note that `grade_brain` is `(brain_id, created_at desc)`, so a filter on a rare worker walks the Brain's grades. That is fine at 5 workers and worth a note for later.

7. **Should fix: a reply in a ```json fence counts as "not in the form".** `grader-rules.ts:38` runs `JSON.parse(text.trim())`. Models often wrap JSON in a code fence. Each time, a fenced reply costs a second Opus ask (and, with finding 3, can stop the task).
   *Fix:* strip one surrounding ```` ```json … ``` ```` fence before parsing, and still refuse any other prose. Test it.

8. **Note: paging by `before` can skip rows.** `listGrades` orders by `created_at desc, id desc` but pages on `created_at < before`. `before` is a moment cut to milliseconds, while `created_at` keeps microseconds. Rows that share a millisecond with the last row shown can fall between pages. This is rare for grades written one transaction at a time.
   *Fix (later):* a key of `(created_at, id)`, which needs a contract change. For now, note it.

9. **Note: `queueGrade` takes the budget from the caller.** `data/grades.ts:61`. The brief says the budget is "the grader card's". A producer that passes the wrong value changes the cap of the grader.
   *Fix:* read `budget.usd` from the grader's current card inside `queueGrade`, or check the value against it.

10. **Note: the brief's `effort: "low"` is not in it.** `grader.ts:90` sets `effort: "low"` for a judge whose method depends on reasoning before the verdict (MT-Bench: chain of thought cut failures from 14/20 to 6/20). Worth checking on the gold cases (W7) against `medium`.

11. **Note: the Toplantı and Sunum gates moved onto `grade`.** The grader's task is now a step of three teams, so it is counted in each team's window, as the checker is. The Bekleyen item the gate names will be made by the producer's `release` and tied to the producer's own task, not to the grader's. The `waiting_for_person` bucket of `data/teams.ts` looks at `queue_item.task_id`. B7 and S2 should make sure the item lands on the task the team view expects.

12. **Note: the branch is behind `main`.** It is 9 commits behind (PR 143 and others). The merge is clean. Merge before the PR, as the brief asks, and rerun `pnpm check` in full plus `check-db-local.ts`. The builder's report should paste both. I did not see that output.

## Self-grading: the Debriefer and the grader both run on Opus

**It matters, but it is not proven to be large.** MT-Bench (arXiv 2306.05685) names self-enhancement bias and says it cannot settle how big it is. The grades of the Debriefer's facts are made by the model that wrote them (`meet: claude-opus-5-5`). These grades decide whether a meeting's facts look good to a person, and they feed W7's measure of the Debriefer. A shared blind spot is the real risk: an invention that Opus finds plausible when it writes is likely to look plausible when it grades. Moving `score` from Haiku to Opus fixed this for reports and decks (Sonnet writes those), but not for meetings. The commit comment in `config/models.yaml` says so.

What to do, cheapest first:
1. Keep it for v1, and make W7 measure it: on the gold meetings (`meeting-muse-*` "Expected extraction"), compare the grader's item scores with what the gold says. Look hardest at `no_invention` and `quoted`, because those catch the shared blind spot.
2. Let code check `quoted`: whether each quote is a substring of the passage. That needs no model, so no bias. The Checker already does part of this.
3. If W7 finds that Opus favours its own work, route meeting grades to a different model. `claude-fable-5-2` is priced in `config/models.yaml` and differs from every producer. It costs about twice Opus, so finding 3's budget grows. Sonnet would also differ, but it is weaker than the writer. This needs a second routing job (for example `score_meet`), and `ROUTING_JOBS` is a contract, so it goes through the coordinator. Do not put a model choice in code.

## Verdict

**Changes needed before merge.** The core is right: the grader runs in its own context, the score is made by code from per-item verdicts, the release runs in the grade's own piece of work, the seal holds, and the tests and the measure guard pass. Fix finding 1 (a fence the data can close) before merge. Findings 3 to 7 are small and belong in this PR. Finding 2 needs the coordinator's word before W6, B7 and S2 build on the hook.
