import { defineConfig } from "vitest/config";

// The database tests share one scratch database and run side by side (pnpm with-db, and
// scripts/check-db.ts for "pnpm check"). A file runs in a database of its own instead
// (test/db/own-database.ts), still beside the others, when what it does or checks spans every
// Brain, so that its result would depend on what other files wrote at the same moment:
//   - it changes rows every other file reads: the month's cap in budget, model_route, model_price
//     (model.test.ts, meaning.test.ts);
//   - it asserts sums or sweeps over every task: the month's money, the holds (model.test.ts);
//   - it runs the loop's rounds, through tick() without { rounds: false } or a round itself: they
//     read every Brain, and the owner round once took 30 s over the records other files left.
// A new file that does any of these joins this list.
//
// The default limit of 5 s is for tests that do no database work. A database test that took more
// than a third of it in a whole run of test/db/ carries its own limit, about three times its
// slowest run there (rounded up to 10 s or 15 s), so a loaded machine does not fail it.
export const OWN_DATABASE = [
  "test/db/model.test.ts",
  "test/db/hold-level3.test.ts",
  "test/db/meaning.test.ts",
  "test/db/changes.test.ts",
  "test/db/file-actions.test.ts",
  "test/db/loop-upkeep.test.ts",
  "test/db/loop-wait.test.ts",
  "test/db/match.test.ts",
  "test/db/phases.test.ts",
  "test/db/review.test.ts",
  "test/db/types.test.ts",
];

export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "shared",
          include: ["test/**/*.test.ts", ...OWN_DATABASE.map((f) => `!${f}`)],
        },
      },
      {
        extends: true,
        test: {
          name: "own-database",
          include: OWN_DATABASE,
          setupFiles: ["test/db/own-database.ts"],
        },
      },
    ],
  },
});
