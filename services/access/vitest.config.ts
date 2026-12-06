import { defineConfig } from "vitest/config";

// The database tests share one scratch database and run side by side (pnpm with-db, and
// scripts/check-db.ts for "pnpm check"). The files named here change rows that every other file
// reads (the month's cap in budget, model_route, model_price) or assert sums and sweeps over every
// task, so each runs in a database of its own (test/db/own-database.ts), still beside the others.
// A new file that does either joins this list.
//
// The default limit of 5 s is for tests that do no database work. A database test that took more
// than a third of it in a whole run of test/db/ carries its own limit, about three times its
// slowest run there (rounded up to 10 s or 15 s), so a loaded machine does not fail it.
export const OWN_DATABASE = ["test/db/model.test.ts", "test/db/meaning.test.ts"];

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
