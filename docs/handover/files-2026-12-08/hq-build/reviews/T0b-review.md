# Review of T0b, pull request 183, branch `t/T0b-queue-timing` (head 131cfef)

Job: tests only. Make the queue's scale test honest under load without raising a budget or making the case easier, lose no test, and stop the upload "polls" test sleeping a fixed 500 ms.

## What I checked, and what holds

- **No product file changed.** The diff touches `upload.test.tsx`, `queue.test.ts`, the new `queue-scale.test.ts` and `queue-plant.ts` (test helpers), and `services/access/vitest.config.ts` (test config). No contract file, no migration.
- **Budgets and counts are unchanged.** The body of "at scale" in `queue-scale.test.ts` is the one from `queue.test.ts` on main, line for line once comments are taken out (checked with a diff): pages < 100 ms (fastest of five), 80 pages, the two plans, 3 × 3,000 clash items, `closed` 3,000, `statements < 25`, 3,000 superseded, `noDrift`, fastest decide < 3,000 ms, the 120 s limit. The helpers in `queue-plant.ts` are the old ones, moved without a change.
- **Test counts.** `queue.test.ts`: 25 on main, 24 on the branch, plus 1 in `queue-scale.test.ts`. No `.skip`, `.only` or `.todo` added.
- **Where the scale test runs.** `shared` leaves it out (`!` glob, the same way as `OWN_DATABASE`). It is the only file in the new `alone` project (own database, one worker, `groupOrder: 1`). `test:db` (`vitest run test/db/`) picks it up there, and the unit `test` script (`--exclude "test/db/**"`) leaves it out. So it runs in exactly one group under `pnpm with-db pnpm --filter @hq/access exec vitest run test/db/`, in `scripts/check-db.ts` (which runs `test:db`), and so in CI (`pnpm check`). The CI log at 131cfef shows it once, under `alone`, last: pages 4/4/6 ms, decides 1,836/1,738/1,745 ms with 22 statements, and the check passed.
- **"polls" test.** The guard is `if (polling) return;` in `apps/hq/src/upload/queue.ts` (`poll`, about line 1313). Take it out and 15 ms ticks against a 120 ms answer pile about 8 asks onto the first answer, so the peak is far above 1 and the test fails (the builder measured 8). The test now waits for 4 answers of its own drop, not 500 ms, and asserts the same peak of 1. The fake now lowers its open count from the live value, which is the right count when answers overlap.

## Findings

1. **should-fix**, `apps/hq/src/upload/upload.test.tsx:649` and `:659`. The new `waitFor` waits up to 10,000 ms, but the test has no limit of its own, so vitest's default of 5 s ends it first (`apps/hq/vite.config.ts` sets no `testTimeout`). On a loaded machine the run fails with a plain "Test timed out in 5000ms", and that hides which wait was slow. That is the kind of failure this pull request sets out to remove. **Fix:** give the `it` a limit above the wait, `}, 15_000);`, as the file already does for its other 10 s waits. Or bring the `waitFor` under 5 s.

2. **should-fix**, `services/access/test/db/queue-scale.test.ts:66-79`. In a database of its own, "the 100th page of the global list" pages over 4 Brains. The pull request body says that over the 319 Brains the other files leave, the same page took 144 to 150 ms, against 100 ms. The cause is `openTotal` running one count per Brain. The case the test names (10,000 items over 3 Brains) is honestly the same, so this is not a loosened test. But a real product fault (the global list's cost grows with the number of Brains) is now out of sight of every test. The builder was right not to touch product code. **Fix:** make sure a board task exists for `openTotal`, and that it adds a test of the global page over a few hundred Brains when it lands. Also note it on this pull request so it is not lost.

(The builder's other note, that `ClashGroup.tsx` does not clear its pointer-rest timer on unmount, is outside this pull request. It should become a task of its own.)

No must-fix. No test was loosened, deleted or skipped. Every budget, count and statement limit is the same.

merge after fixes
