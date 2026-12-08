# Review of T0, PR 179 (`t/T0-trusted-tests`, head 632b902)

Read: CLAUDE.md, design/README.md, briefs/T0.md, the PR body, `git diff origin/main...origin/t/T0-trusted-tests` (26 files, +341 -165). GitHub check on 632b902: success.

**Product code: none changed.** The diff touches only `apps/hq/src/**/*.test.ts(x)`, `services/access/test/db/**`, and one new `services/access/vitest.config.ts`. No `src/` file outside tests, no migration, no `packages/contracts`, no `docs/contracts`, no `scripts/`, no `package.json`. `pnpm check` and its steps are unchanged (`scripts/check-db.ts` still runs `test:db` as before).

**Nothing dropped from the run.** I counted it myself with `vitest list --filesOnly` on an export of the branch (no tests run):
- `vitest run test/db/` (what `test:db`, `check-db.ts`, CI and `pnpm with-db ... vitest run test/db/` run): 56 files, 46 in `shared` and 10 in `own-database`. No file is in both projects (the `!` patterns work in vitest 5.1.1), and none is missing. main has 56 `test/db/*.test.ts` too.
- `pnpm --filter @hq/access test` (`--exclude "test/db/**"`): 95 files, the same 95 as on main (main-check.log: "Test Files 95 passed (95)"). The `own-database` project does not leak DB files into the unit run.
- Test counts: main-check.log had 55 DB files and 1225 tests; the PR has 56 and 1236. The difference is `sheets-paged.test.ts`, added to main at 18:05 with 11 tests. 1225 + 11 = 1236, so no test went away. Static count of `it(`/`test(` calls is the same or higher on the branch. No `.skip`, `.todo`, `.only` or `retry` was added.

## Findings

1. **should-fix**, `services/access/test/db/duzeltici.ts:1195` (the plan test). The test now passes when **at least one** scan on `claim` is keyed by `brain_id`. Today `CANDIDATE_PAGE_SQL` reads `claim` once, so that equals "the read is keyed". But if the query later gets a second read of `claim` (a join or a subquery) that is an unkeyed index scan, for example `claim_pkey` by id with `brain_id` only in a `Filter`, the test still passes. The caller's bar is that it fails on any read of claim not keyed by `brain_id`. Smallest fix: in `keyedClaimScans`, also count every scan node on `claim` (`/(Index (Only )?Scan.* on claim\b|Bitmap Heap Scan on claim\b)/`) and assert that the keyed count equals that total and is not 0. Everything else in the helper is right. It handles direct scans, backward and parallel scans, a bitmap heap scan with its Bitmap Index, BitmapAnd and BitmapOr children, and it ignores `Recheck Cond` and `Filter`. The `Seq Scan` checks on page and group stay. (Small slip: the new helper was put between `dataOf` and its `/** The data line ... */` doc comment, so that comment now sits on the wrong function. Move it back down.)

2. **should-fix**, `services/access/test/db/queue.test.ts` (in "10,000 open items over 3 Brains ... a group of 3,000", the `for (const b of [bs[1], bs[2], await brain()])` loop near the end). The 3 s decide budget is now held by the **fastest** of three decides. The third is in a fresh Brain with none of the 3,000 other open items that `bs[1]`/`bs[2]` carry, so the fastest reading may come from easier conditions than the one the test measured before. Every decide still asserts 200, `closed` 3000, under 25 statements, 3000 superseded and no drift, so the count proof is intact. Only the timing proof got softer. Smallest fix: plant the same 3,000 open items in the third Brain (or use a fourth planted Brain from the start), so all three decides run under the same conditions.

3. **should-fix**, `apps/hq/src/map/place.test.ts:354` and `apps/hq/src/map/summarise.test.ts:70`. These use `process.threadCpuUsage()`, which exists only from Node 22.19 / 23.9. `.nvmrc` says `22`, so CI and this machine (22.23.5) have it. But root `package.json` allows `"node": ">=22"`, and on 22.0 to 22.18 both tests fail with a TypeError instead of measuring. Smallest fix in test code: `const cpu = process.threadCpuUsage ?? process.cpuUsage;`, with a comment. Raising `engines` would also work but is outside test plumbing.

4. **should-fix**, `services/access/test/db/own-database.ts:27-31`. The scratch database is created, then `migrate`, `seed` and `ensureLogins` run outside any `try`. If one of them throws, `afterAll` is never registered and the database stays behind until `dropStale` sweeps it by age. Ten files do this on every run, side by side with other builders. Smallest fix: wrap the three calls in `try { ... } catch (e) { await own.drop(); throw e; }`.

No must-fix found.

## Every existing test whose assertion, limit or set-up changed

**The brief's seven**
- duzeltici "4,000 candidates and 2,000 lines": still fails on a `Seq Scan on claim` (page and group), and still fails when the one claim read is not keyed by `brain_id`. It no longer pins an index name. Honest, with the gap in finding 1.
- model "Q1 found: with search by meaning on": the assertion is unchanged. The file now runs in its own database, and so does `meaning.test.ts`, which pulled the meaning route away. Honest: the cause is stated, and it is isolated by design.
- model, the two hold sweep tests: the assertions are unchanged (an exact month sum, the hold kept). The file has its own database, so no other file's steps or sweeps reach it. Honest.
- review "reads a drop of 10,000 bilgi": the assertion is unchanged (exactly 4 model calls). review and model each have their own database, so model's cap of 0 and its routes no longer refuse review's calls. Honest. review now also ends its own pool, which the database drop needs.
- duzeltici "engine:change eval": 5 s became 15 s. The stated reason: 0.5 to 0.7 s alone over five runs, 4.2 s in the suite, 5.0 s when it failed. That is 3 × the slowest suite run, not 3 × the slowest run alone as the brief asked, and the PR says why. Acceptable, because the reason is measured and written down.
- place.test "1,000 things in 400 ms": the budget stays 400 ms. It is now the processor time of the test's own thread, the best of 5 warm runs (before: all threads of the process, the best of 2). It is a little narrower than before: helper GC and compiler threads no longer count, while GC on the main thread still does. Determinism (`a` vs `b`) and overlap are still checked. Honest, with finding 3.

**Others with changed assertions**
- summarise.test "100,000 things", 1,000 ms: the same switch to thread processor time, still one reading. Honest (finding 3).
- wait.test.tsx "under 5 ms with %i steps": now the fastest of 3 wall-clock readings. The budget is unchanged. Honest.
- changes.test "GET changes/:id on 2,000 lines" < 100 ms: now the fastest of 5 warm reads, each still checked for status 200. Honest.
- sheets.test thing sheet < 300 ms and record sheet: now the fastest of 5 warm reads. The other assertions (status, row counts) are unchanged. Honest.
- queue.test, the scale test: the first, 80th and global 100th pages are each the fastest of 5 re-reads (before: one reading taken while walking). The budgets stay 100 ms, `pages === 80` stays, and the plan checks are unchanged. Honest. The decide: see finding 2.

**Limit raised only (34 tests, 10 s or 15 s, about 3 × the slowest whole-suite run, each listed in the PR with its time).** Each has the same assertions as before. None of them used the 5 s default as its speed proof: the tests whose names claim a speed (changes "each page under 3 s", sheets "fast", duzeltici "last piece under 5 s") assert their own times inside the test, and those are unchanged. Honest. Files: answerer (2), changes (1), duzeltici (1), exam-samples (5), file-actions (1), files (1), follow-ups (1), grader (1), match (2), queue (2), record-seen (1), review (4), rounds (3), search-score (1), server (1), sorter (3), turkish-fold (3), types (1). The diff has 34 additions of `}, 10_000)` or `}, 15_000)`, the same number as the PR.

**Set-up changed: 10 files moved to their own database** (model, meaning, changes, file-actions, loop-upkeep, loop-wait, match, phases, review, types). They still run in `pnpm check` (through `check-db.ts` → `test:db`), in CI (`pnpm check`) and under `pnpm with-db ... vitest run test/db/`, because the projects live in the vitest config and not on a command line. Each gets the database `with-db` makes (migrated, seeded, three logins). The 0012 seen-drift check that `check-db.ts` runs over the shared database now also runs inside each own database before it is dropped, so no drift coverage was lost. The rule for which files get their own database is written at the head of `vitest.config.ts`, and the reason is in `model.test.ts` and `meaning.test.ts`.

merge after fixes
