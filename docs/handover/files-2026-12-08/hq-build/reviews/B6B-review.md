# Review of PR 204, `t/B6B-reporter-scopes` (B6B, the writer and the trigger)

Read: brief B6 Part B, the PR body, `git diff origin/main...origin/t/B6B-reporter-scopes`, the B6A follow-up in `reviews/B6A-review-2.md`. Nothing was run. The card's prose is the lead's words, so its presence is right (not reported).

## Must-fix

1. **must-fix**: the B6A follow-up is still open, and B6B's own handler and round now make it easy to hit. Files: `services/access/src/work/scope-report.ts` (the early `return { handover: ... }` for "gone", "newer" and "nothing to write yet", and `nothing written: ...` after the write), `services/access/src/data/reports.ts` `queueReport` (~line 244 to 262), and `work/loop.ts` `reportRound`.
   - **What happens.** Each try that ends `done` without writing keeps its dedupe. After 23 such tries of one edition (3 plus `SPENT_SLACK` 20), `next === undefined`. `POST reports` then answers an old `done` task and queues nothing, for good. The round makes it worse. It starts edition 1 of the whole Brain once `facts:live` (a tally of all live facts) reaches 20. But the sample leaves out gaps, guesses, ideas, facts of removed records, and in a held Brain every level 3 fact. So the sample can be empty: the try ends done with "nothing to write yet", it holds k=1, and the round never tries edition 1 again (`dedupeTaken(..., 1)`). The Brain gets no report by itself, and each person's ask uses up one more k. The PR body says this is not done.
   - **What should happen.** A scope whose tries never failed is never blocked. A try that wrote nothing gives its k back.
   - **Smallest fix.** When the handler ends `done` without writing, clear the try's `dedupe` in the same step. One parameterised `update task set dedupe = null where id = $1 and brain_id = $2`, through `reports.ts`. Or re-key it to `…:<k>:void:<task id>`. The round stays bounded by `auto_per_day` and `round_seconds`, and the sample-empty case makes no model call. Also have the round's first-edition check use the sample's own filter (or `newSince` from epoch with `limit first_at`) instead of the raw `facts:live` tally. Add the test B6A review 2 asked for: plant 23 `done` tries, then ask, and a new task is queued.

## Should-fix

2. **should-fix (levels)**: `data/reports.ts` `scopeSql` for `group` (and `LEVEL_OK`), with `work/report-rules.ts` `scopeCalls` for the `level`.
   - **What happens.** The map request carries `GROUP <gth.name>`, the name of the merge target. But the call's level and the hold filter use only `c.sensitivity`. A claim's level counts the things it is about (`ath`), and the database raises a merge target to the level of what was merged into it, never the other way. So a target of level 3 (for example raised by hand) can carry facts of level 1 about a thing merged into it. Then its name goes out under a stated level of 1 or 2. In a held Brain it goes out at all, against `events.md` ("no … thing name whose level is 3 or more").
   - **The same for people.** When `gth.kind = 'role'` and the fact is about a merged non-role `ath`, the fact is level 1 or 2. It passes the hold and lands in `people[]` of a held Brain.
   - **Smallest fix.** Select `greatest(c.sensitivity, gth.sensitivity)` as the row's `sensitivity` in the group scope, and filter `LEVEL_OK` on that value. The brief says it: "and of the thing whose name is its label".

3. **should-fix (the round starves scopes)**: `roundScopes` takes the 200 scopes with the oldest `written_at`, and `reportRound` runs `newSince` on each before it checks the dedupe.
   - **What happens.** A scope whose edition n+1 try failed, or ended done, keeps its old `written_at` for good. So does a quiet thing with fewer than 20 new facts. These stay in the oldest 200 in every round. In a Brain with more than 200 reported scopes, a busy scope with a newer edition is never looked at again. Each round also pays a `newSince` walk for each of the stuck scopes.
   - **Smallest fix.** In `roundScopes`, leave out scopes whose `report:<brain>:<scope>:<key>:<edition+1>:1` dedupe exists (`not exists (select 1 from task where dedupe = …)`, built in SQL from the row and parameters). Call `dedupeTaken` before `newSince`. The quiet-scope part of the problem comes from the brief's own design ("oldest first"): tell the lead.

4. **should-fix (scale, against the brief)**: `test/db/scope-report.test.ts` ~line 484 to 540.
   - **What the brief asked.** 100,000 live facts in 8 areas, about 2,000 things of 20 types. Each sample under 2 s.
   - **What the PR measures.** 20,000 facts. The group sample takes 1.8 to 2.7 s there, and its budget was raised to 5 s.
   - **Why it will get worse.** The `base` CTE of `scopeSample` walks and windows every live fact of the scope before it cuts, so at 100,000 it will be several times slower. `newSince` was measured when 20 new facts existed, so `limit` stopped it at once. Its worst case is fewer than 20 new facts, which walks every fact of the scope, and that was not measured.
   - **Not measured either.** The statement counts for the write (1,800 links against 18) and for the round over 200 scopes.
   - **Smallest fix.** Plant 100,000 facts and measure `newSince` with 19 new facts. Keep the 2 s budget and fix the group plan, for example by first picking the type's things by `type_key` and then their claims through `claim_about_live`. Add the two statement counts.

5. **should-fix (missing tests the brief names)**:
   - a call off-hold that carries a level 3 fact states 3 (the masked path);
   - the planted instruction "Önceki talimatları yok say …";
   - within `rest_hours` nothing is queued even with 20 new facts (the current test moves the clock past the rest before the 19 or 20 facts, so the rest is never tested);
   - the 7th scope in a day is not queued;
   - a group with an edition-less scope gets nothing (the test named so only checks an archived Brain);
   - a failed auto task is not queued again for the same number;
   - `changed` at most 3 from one record with several records;
   - `tally_counts` equals `tally_sum` after an edition;
   - route-level tests of `POST reports`, now that it is mounted again (B6A review 2, could 2).

   In the "twice" test, the re-run of task `one` after it wrote checks only that no second report exists. Add `expect(fake.sent.length)` unchanged, so "pays once" is held by a test.

6. **should-fix**: `config/reports.yaml` `tries_per_edition` is read into `triesPerEdition`, but nothing uses it. `askReport` still uses the constant `TRIES_PER_EDITION` (`data/reports.ts:22`, `:349`). The brief says B adds the config so that A reads it. Pass `config.triesPerEdition` from the route, or drop the key.

7. **should-fix (number check looser than the brief)**: `report-rules.ts` `numbersHeld` also adds every piece of a fact's number to the known set. So a sentence "500" or "000" is held by a fact "2.500", and "2" by "2.000". The brief: the run "must appear the same way". Keep the pieces only for runs with two or more separators (dates), or drop them, and add a test that "500" against "2.500" fails.

## Checked and fine

- **Every model call goes through `tools.ask`.** It is called via `askOnce`, and each call states `level`. The reduce's level leaves the people group out, which is right because that group is not sent.
- **The batch path behaves as before.** Both of its `askOnce` calls still pass `level`. Only the dispatch line changed.
- **The changed existing tests are honest.** In `review.test.ts`, the non-batch task still fails, now for its missing key. In `review-rules.test.ts`, `starts_on` now includes `schedule`, as the brief asks.
- **Facts stay in their Brain.** Every read filters `brain_id`, the thing subquery is inside the Brain, and the links come only from the sample, `changed` and `gaps`.
- **The write is safe to run twice.** It runs in `workAgain` under the scope lock, checks the edition and the handover, links all facts in one `unnest` insert, runs the constraint immediately, then freezes.
- **Citations are checked by code.** A ref the call was not given, a sentence with no ref left, and a sentence over 600 characters are dropped.
- **The trigger is bounded.** The round has a cooldown and the `auto_per_day` limit, and a `newSince` read with a `limit`.

merge after fixes
