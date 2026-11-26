// The database part of "pnpm check". On a fresh database it proves that:
//   1. every migration applies, and a second run changes nothing
//   2. a migration that fails leaves nothing behind, and an edited old migration is refused
//   3. the seed loads, and a second run changes nothing
//   4. the schemas in packages/contracts match the tables (the drift test)
//   5. the Brain seal holds: every leak probe in db/probes/seal.sql answers "ok"
// It works in fresh databases and drops them, also when it is stopped with Ctrl-C.

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG_DIR, loadConfig, REPO_ROOT } from "./lib/config.js";
import { createScratchDatabase, databaseUrl, run, withClient } from "./lib/db.js";
import { MIGRATIONS_DIR, migrate, migrationFiles } from "./lib/migrate.js";
import { seed } from "./lib/seed.js";

const ok = (line: string) => console.log(`  ok  ${line}`);
const fails = async (work: () => Promise<unknown>, pattern: RegExp) =>
  assert.rejects(work, (e: unknown) => e instanceof Error && pattern.test(e.message));

// Every temporary folder made below goes into this one, which is removed however this ends.
// Commands started from here keep the outer folder: they must not write into one that goes away.
const outerEnv = { ...process.env };
const temp = mkdtempSync(join(tmpdir(), "hq-check-db-"));
process.env.TMPDIR = temp; // tmpdir() reads it on every call
process.on("exit", () => rmSync(temp, { recursive: true, force: true, maxRetries: 3 }));

// 0. the account: a superuser, or one that skips row policies, would hide access mistakes.
const who = await withClient(databaseUrl(), (c) =>
  c.query("select rolsuper, rolbypassrls from pg_roles where rolname = current_user"),
);
assert.deepEqual(
  who.rows[0],
  { rolsuper: false, rolbypassrls: false },
  "DATABASE_URL must log in as a plain account. For the local server: scripts/db-local.sh fix-roles",
);
ok("the database account is not a superuser and cannot skip row policies");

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

  // More rules, on a database of their own: the last one leaves things behind.
  const spare = await createScratchDatabase(databaseUrl());
  try {
    await migrate(spare.url);

    const early = mkdtempSync(join(tmpdir(), "hq-migrations-"));
    cpSync(MIGRATIONS_DIR, early, { recursive: true });
    writeFileSync(join(early, "0000_early.sql"), "create table ornek_early (id int);\n");
    await fails(() => migrate(spare.url, early), /0000_early\.sql sorts before .* already applied/);
    ok("a new migration that sorts before an applied one is refused");

    // The seed stops when it cannot make the own Brain, and when the files lost a row.
    const one = (sql: string) => withClient(spare.url, (c) => c.query(sql));
    await one("insert into brain (kind, slug, name) values ('company', 'newworker', 'Örnek A.Ş.')");
    await fails(() => seed(spare.url), /own Brain could not be made.*slug "newworker"/);
    assert.equal((await one("select 1 from section")).rowCount, 0, "the seed left rows behind");
    await one("delete from brain");
    await seed(spare.url);
    await one(`insert into section (brain_kind, code, name, color, pos)
               values ('company', 'Z', 'Örnek', '#FFFFFF', 99)`);
    await one(`insert into question (brain_kind, code, section_code, label, body, pos)
               values ('company', 'Z1', 'Z', 'Örnek', 'Örnek?', 99)`);
    await fails(() => seed(spare.url), /config\/ do not: section company Z, question company Z1\./);
    ok("the seed stops when the own Brain's slug is taken, and names rows the files lost");

    const own = mkdtempSync(join(tmpdir(), "hq-migrations-"));
    cpSync(MIGRATIONS_DIR, own, { recursive: true });
    writeFileSync(
      join(own, "9997_commits.sql"),
      "create table ornek_first (id int);\ncommit;\ncreate table ornek_second (id int);\n",
    );
    await fails(() => migrate(spare.url, own), /9997_commits\.sql ended its own transaction/);
    writeFileSync(
      join(own, "9997_commits.sql"),
      "create table ornek_third (id int);\ncommit;\nselect no_such_function();\n",
    );
    await fails(() => migrate(spare.url, own), /9997_commits\.sql ended its own transaction/);
    const recorded = await one("select 1 from schema_migrations where name like '9997%'");
    assert.equal(recorded.rowCount, 0);
    ok("a migration with its own commit is refused and not recorded");
  } finally {
    await spare.drop();
  }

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

  // A new price in the file is loaded once, with every column the provider prints.
  const priced = mkdtempSync(join(tmpdir(), "hq-config-"));
  cpSync(CONFIG_DIR, priced, { recursive: true });
  const before = readFileSync(join(priced, "models.yaml"), "utf8");
  assert.match(before, /^prices:$/m, "config/models.yaml has no prices list");
  const models = before.replace(
    /^prices:$/m,
    [
      "prices:",
      "  - model: ornek-model",
      '    valid_from: "2026-11-26"',
      "    source: https://example.com/ornek-prices",
      "    usd_in: 1.5",
      "    usd_out: 7.5",
      "    usd_cache_write_1h: 3",
      "    long_from_tokens: 100000",
      "    usd_in_long: 4.5",
    ].join("\n"),
  );
  writeFileSync(join(priced, "models.yaml"), models);
  await seed(scratch.url, { configDir: priced });
  await seed(scratch.url, { configDir: priced });
  const prices = await withClient(scratch.url, (c) =>
    c.query(
      `select model, valid_from::text, usd_in::float, usd_out::float, usd_cache_read,
              usd_cache_write_1h::float, long_from_tokens, usd_in_long::float, source
         from model_price where model = 'ornek-model'`,
    ),
  );
  assert.deepEqual(prices.rows, [
    {
      model: "ornek-model",
      valid_from: "2026-11-26",
      usd_in: 1.5,
      usd_out: 7.5,
      usd_cache_read: null,
      usd_cache_write_1h: 3,
      long_from_tokens: 100000,
      usd_in_long: 4.5,
      source: "https://example.com/ornek-prices",
    },
  ]);
  ok("a sample price loads into model_price, once");

  // 4. drift test
  const drift = await run("pnpm", ["--filter", "@hq/contracts", "test:db"], {
    ...outerEnv,
    DATABASE_URL: scratch.url,
  });
  assert.equal(drift, 0, "the drift test failed");
  ok("schemas in packages/contracts match the database");

  // 5. leak probes. One file of plain SQL, run in one go. It rolls itself back.
  const probeSql = readFileSync(join(REPO_ROOT, "db", "probes", "seal.sql"), "utf8");
  const answers = await withClient(scratch.url, async (c) => {
    const results = (await c.query(probeSql)) as unknown as { rows: Record<string, unknown>[] }[];
    return results
      .flatMap((r) => r.rows ?? [])
      .map((row) => Object.values(row)[0])
      .filter((v): v is string => typeof v === "string" && /^p\d\d /.test(v));
  });
  const wanted = [...probeSql.matchAll(/'(p\d\d) /g)].map((m) => m[1]);
  assert.deepEqual(
    answers.map((a) => a.slice(0, 3)).sort(),
    [...new Set(wanted)].sort(),
    "not every leak probe answered",
  );
  const bad = answers.filter((a) => !/: ok( \(.*\))?$/.test(a));
  assert.deepEqual(bad, [], "a leak probe failed");
  ok(`the Brain seal holds: ${answers.length} leak probes answered ok`);
} finally {
  await scratch.drop();
}
