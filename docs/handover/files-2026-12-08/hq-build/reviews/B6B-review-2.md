# Second look at PR 204, `t/B6B-reporter-scopes` (B6B): the fixes for findings 1, 2, 3, 6 and 7

Read: `reviews/B6B-review.md`, and the fix commits between abb33d7 and 21f4431 (b32330f, 25b01a0, 813baa9, 5eb2b17, 6287ac7, e57d59a, 21f4431), each through `git show`. Surrounding code was read at 21f4431: `data/reports.ts`, `work/scope-report.ts`, `work/loop.ts` and `db/migrations/0017_reports_outputs_share.sql` (`report_level`). The merge of main was not read, and neither were the tests being added on top. Nothing was run.

## Must-fix

1. **must-fix (levels, finding 2 is only half closed)**. Files: `services/access/src/data/reports.ts` `scopeSql` for the group scope (~line 452 to 459), and `db/migrations/0017_reports_outputs_share.sql` `report_level` (~line 120).
   - **What the fix does.** The group scope now reads each row at `greatest(c.sensitivity, gth.sensitivity)`. So the map call states 3, and a held Brain leaves the rows out. Both are right.
   - **What is still open.** The stored edition does not follow that level. `report_level` sets a report's level from its linked claims only: the claims' own levels and their area floors. The label thing `gth` does not count. Take a Brain that is not held, and a level 3 target with level 1 or 2 facts merged into it, which is exactly the fix's own test. The map gets `GROUP <target name>` at level 3. Its sentences can carry that name, and so can the reduce's output. The edition is then stored at level 2, so a level 2 reader reads it through `REPORTS_SQL` (`x.sensitivity <= $4`). That is a level 3 thing name reaching a lower reader. A thing report cannot leak this way, because `scopeOf` hides a thing the reader cannot see. A group report has no such gate. The fix's test checks only the rows' level and that a call was made. It never checks the level of the stored report.
   - **What should happen.** An edition whose text could name a level 3 thing is stored at 3, or the name never reaches the model.
   - **Smallest fix, without touching the contract.** In the group scope, when `gth.sensitivity > c.sensitivity`, send a neutral label (for example `'Diğer'`) instead of `gth.name`, and keep the row at `c.sensitivity`. Then no name above the facts' level reaches the call or the body. Add to the test: off hold, the stored report's `sensitivity` is at least the level of every name its calls were given. The other route is for `report_level` to count the label thing, but that is a contract change and has to go through the coordinator.

## Should-fix

2. **should-fix (a rerun of the writer gives up its k and loses its handover)**. File: `services/access/src/work/scope-report.ts` ~line 68. Say a task wrote edition n, and then the task was taken again before it was marked done (its lease ran out). `state.newest >= edition` fires before the write's `again` check can run. So the rerun calls `nothing(DAY_NOTE.newer)`: it clears the dedupe of the try that wrote the edition, and it replaces the handover "edition n written (report …)" with "an edition was written meanwhile". The k does no harm, because nothing asks for edition n again. But the handover is wrong, and the fixer's own comment ("again: this very task … keeps its k") is not true on this path. Smallest fix: before the early `newer` return, read `mine`, in the same way `write` does. Or make `releaseTry` skip a task whose handover is `like 'edition % written%'`.

## Checked and fine

- **Fix 1, giving k back.** `releaseTry` is one parameterised update through `reports.ts`. It is scoped to the Brain, to the reporter worker, and to tasks that are not `failed`. Every path that ends done without writing now calls it: gone, newer, nothing to write yet, dry run, and the `skipped` outcomes except `again`. A failed try keeps its k. The 23-tries test plants 23 empty done tries and shows that a new try is queued with k=1.
- **Fix 1, the round's count.** The first-edition check now runs `newSince` from epoch on the whole-Brain scope. That uses the sample's own filter: live, not gap/guess/idea, record not removed, and the hold level. The sample's extra inner join on `section` loses no rows, because `claim.section_code` is `not null` with a foreign key to `section`. So a try the round starts always has a non-empty sample. The rewrite path already used `newSince` with the same filter. There is a test for a held Brain whose facts are all level 3.
- **Fix 1, nothing repeats without bound.**
  - "Nothing to write yet" cannot repeat from the round: see the count above.
  - "Newer" cannot repeat, because the round asks only for newest+1.
  - "Gone" cannot repeat, because `queueIt` checks `scopeState.exists`.
  - Dry run cannot repeat: reporter tasks are queued with `dry_run` false, so only a task marked by hand reaches that path.
  - The one path that gives k back after paid calls is `changed`. The round may queue that edition again. It is bounded by `auto_per_day`, which counts schedule tasks by `created_at` whether or not their dedupe was cleared, and by `round_seconds` and month room. That is at most 6 paid tries per Brain per day, and `changed` is rare.
  - Every model call still goes through `askOnce` → `tools.ask`, and no new call was added.
- **Fix 2, the hold.** The sample, `changed`, `gaps` and `newSince` all filter on the same `level` expression. In a held Brain, a fact under a level 3 label thing, including one sorted into the people group, no longer passes. The new test shows a held Brain writes nothing and makes no call.
- **Fix 3.**
  - `roundScopes` leaves out a scope whose `edition+1` first try exists, in its one statement, before any `newSince` walk.
  - The dedupe string built in SQL matches `reportDedupe` exactly. The key is lowercased by `scopeOf`, `'-'` stands for an empty key, and the dedupe is a unique column, so the lookup is indexed.
  - With fix 1, a try that ended done without writing has no dedupe, so its scope comes back to the round. A failed try keeps its scope out, which matches "an edition number is tried once".
  - The quiet-scope half of the problem is left for the lead, as the review said.
- **Fix 6.** The key and the config field are gone. The parser is `.strict()`, so an old file that still has the key fails loudly. The route goes back to the constant, because the Worker cannot read the file. Nothing references `tries_per_edition` any more. The review offered this option.
- **Fix 7.** `numberOf` reads "2.500" as 2500, "2,5" as 2.5, and "1.250.000,75" as a number. It splits only a run that is not a number, such as the date "12.03.2026". "500" against "2.500", "2" against "2.000" and "500" against "1.250.500" all fail, and tests cover each. Leading and trailing zeros compare as numbers ("2,50" = "2,5", "03" = "3"). One side effect makes the check stricter, not looser: "12.2026" (month.year) is now read as a decimal, so "2026" is no longer held by it.
- **Tests.** No existing test was loosened, deleted or skipped. Every test change in the fix commits adds something, except e57d59a, which only reformats a test.

merge after fixes
