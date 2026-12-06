import { defineConfig } from "vitest/config";

// The database tests share one scratch database and run side by side (pnpm with-db, and
// scripts/check-db.ts for "pnpm check"). The files named here change rows that every other file
// reads (the month's cap in budget, model_route, model_price) or assert sums and sweeps over every
// task, so each runs in a database of its own (test/db/own-database.ts), still beside the others.
// A new file that does either joins this list.
export const OWN_DATABASE = ["test/db/model.test.ts", "test/db/meaning.test.ts"];

export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: { name: "shared", include: ["test/**/*.test.ts", ...OWN_DATABASE.map((f) => `!${f}`)] },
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
