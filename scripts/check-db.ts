// The database part of "pnpm check". On a fresh database it proves that:
//   1. every migration applies, and a second run changes nothing
//   2. a migration that fails leaves nothing behind, and an edited old migration is refused
//   3. the seed loads, and a second run changes nothing
//   4. the schemas in packages/contracts match the tables (the drift test)

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG_DIR, loadConfig } from "./lib/config.js";
import { createScratchDatabase, databaseUrl, withClient } from "./lib/db.js";
import { MIGRATIONS_DIR, migrate, migrationFiles } from "./lib/migrate.js";
import { seed } from "./lib/seed.js";

const ok = (line: string) => console.log(`  ok  ${line}`);
const fails = async (work: () => Promise<unknown>, pattern: RegExp) =>
  assert.rejects(work, (e: unknown) => e instanceof Error && pattern.test(e.message));

const scratch = await createScratchDatabase(databaseUrl());
try {
  // 1. migrations
  const files = migrationFiles();
  const first = await migrate(scratch.url);
  assert.deepEqual(first, { applied: files, skipped: [] });
  ok(`${files.length} migration(s) applied to a fresh database: ${files.join(", ")}`);
  const second = await migrate(scratch.url);
  assert.deepEqual(second, { applied: [], skipped: files });
  ok("second run applied nothing");

  // Two runners at the same moment, on another fresh database: each file is applied once.
  const race = await createScratchDatabase(databaseUrl());
  try {
    const both = await Promise.all([migrate(race.url), migrate(race.url)]);
    assert.deepEqual(both.flatMap((r) => r.applied).sort(), files);
    assert.deepEqual(both.flatMap((r) => r.skipped).sort(), files);
  } finally {
    await race.drop();
  }
  ok("two runs at the same moment applied each migration once");

  // 2. the runner's own rules, on a copy of the folder
  const copy = mkdtempSync(join(tmpdir(), "hq-migrations-"));
  cpSync(MIGRATIONS_DIR, copy, { recursive: true });
  writeFileSync(
    join(copy, "9998_broken.sql"),
    "create table ornek_half (id int);\nselect no_such_function();\n",
  );
  await fails(() => migrate(scratch.url, copy), /9998_broken\.sql failed and was rolled back/);
  const left = await withClient(scratch.url, (c) =>
    c.query(
      `select (select count(*)::int from schema_migrations where name like '9998%') as recorded,
              to_regclass('public.ornek_half') is not null as table_exists`,
    ),
  );
  assert.deepEqual(left.rows[0], { recorded: 0, table_exists: false });
  ok("a failing migration is rolled back whole and not recorded");

  const edited = mkdtempSync(join(tmpdir(), "hq-migrations-"));
  cpSync(MIGRATIONS_DIR, edited, { recursive: true });
  const firstFile = files[0];
  assert.ok(firstFile);
  writeFileSync(join(edited, firstFile), "-- edited\n", { flag: "a" });
  await fails(() => migrate(scratch.url, edited), /changed after it was applied/);
  ok("an edited old migration is refused");

  // 3. seed
  const config = loadConfig();
  const expected = {
    section: config.sections.length,
    question: config.questions.length,
    model_route: config.routes.length,
    model_price: config.prices.length,
    budget: config.budgets.length,
    own_brain: 1,
  };
  assert.deepEqual(await seed(scratch.url), expected);
  assert.deepEqual(await seed(scratch.url), expected);
  ok(
    `seed loaded twice with the same result: ${expected.section} sections, ${expected.question} questions, ` +
      `${expected.model_route} routes, ${expected.model_price} prices, ${expected.budget} budgets, 1 own Brain`,
  );

  await withClient(scratch.url, (c) =>
    c.query("update model_route set model = 'ornek-model' where job = 'read'"),
  );
  await seed(scratch.url);
  const kept = await withClient(scratch.url, (c) =>
    c.query<{ model: string }>("select model from model_route where job = 'read'"),
  );
  assert.equal(kept.rows[0]?.model, "ornek-model");
  await seed(scratch.url, { overwrite: true });
  const reset = await withClient(scratch.url, (c) =>
    c.query<{ model: string }>("select model from model_route where job = 'read'"),
  );
  assert.equal(reset.rows[0]?.model, config.routes.find((r) => r.job === "read")?.model);
  ok("seed keeps a route a person changed, --overwrite resets it");

  // The price list is empty today. Prove the path works with one sample price.
  const priced = mkdtempSync(join(tmpdir(), "hq-config-"));
  cpSync(CONFIG_DIR, priced, { recursive: true });
  const models = readFileSync(join(priced, "models.yaml"), "utf8").replace(
    /^prices: \[\]$/m,
    [
      "prices:",
      "  - model: ornek-model",
      '    valid_from: "2026-11-26"',
      "    source: https://example.com/ornek-prices",
      "    usd_in: 1.5",
      "    usd_out: 7.5",
    ].join("\n"),
  );
  writeFileSync(join(priced, "models.yaml"), models);
  await seed(scratch.url, { configDir: priced });
  await seed(scratch.url, { configDir: priced });
  const prices = await withClient(scratch.url, (c) =>
    c.query(
      "select model, valid_from::text, usd_in::float, usd_out::float, usd_cache_read from model_price",
    ),
  );
  assert.deepEqual(prices.rows, [
    {
      model: "ornek-model",
      valid_from: "2026-11-26",
      usd_in: 1.5,
      usd_out: 7.5,
      usd_cache_read: null,
    },
  ]);
  ok("a sample price loads into model_price, once");

  // 4. drift test
  const drift = spawnSync("pnpm", ["--filter", "@hq/contracts", "test:drift"], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: scratch.url },
  });
  assert.equal(drift.status, 0, "the drift test failed");
  ok("schemas in packages/contracts match the database");
} finally {
  await scratch.drop();
}
