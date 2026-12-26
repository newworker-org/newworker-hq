// The database part of "pnpm check". On a fresh database it proves that:
//   1. every migration applies, and a second run changes nothing
//   2. a migration that fails leaves nothing behind, and an edited old migration is refused
//   3. the seed loads, and a second run changes nothing
//   4. the schemas in packages/contracts match the tables (the drift test), and the access
//      service's own tests that need a database pass, signed in as hq_access (and leave no drift
//      in record_seen, migration 0012), and so do the record service's, signed in as hq_record
//   5. the Brain seal holds: every leak probe in db/probes/seal.sql answers "ok"
//   6. a database that already held rows comes out of migration 0002 closed, and of 0003 and 0004 right
//   7. the three logins of the services cannot leave their own role
//   8. a level holds when two writers meet at the same moment
// It works in fresh databases and drops them, also when it is stopped with Ctrl-C.

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type pg from "pg";
import { CONFIG_DIR, loadConfig, REPO_ROOT } from "./lib/config.js";
import { createScratchDatabase, databaseUrl, run, withClient } from "./lib/db.js";
import { ensureLogins, LOGINS, loginUrls } from "./lib/logins.js";
import { MIGRATIONS_DIR, migrate, migrationFiles } from "./lib/migrate.js";
import { isProbeLine, probeId, probePassed } from "./lib/probes.js";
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

// The leak probes that must answer, p01 to the last one. The list lives here and not in the probe
// file, so that a probe taken out of the file fails the check. A new probe raises this number.
const PROBES = 853;
const PROBE_IDS = Array.from(
  { length: PROBES },
  (_, i) => `p${String(i + 1).padStart(2, "0")}`,
).sort();

// Which part of this step to run. No flag: all of it, as "pnpm check" on a laptop does. CI runs
// the step as parts side by side, each with a database server of its own (--part N/M):
//   part 1      everything below, with the first share of the access service's database tests
//   part 2      one share of those tests, and the record service's database tests
//   part 3..M   one share of those tests each
// Together the M parts run every check and every test of the whole step, once.
const partFlag = process.argv.indexOf("--part");
const partArg = partFlag === -1 ? undefined : process.argv[partFlag + 1];
const partMatch = partArg?.match(/^([1-9]\d*)\/([1-9]\d*)$/);
assert.ok(
  partArg === undefined || (partMatch && Number(partMatch[1]) <= Number(partMatch[2])),
  "usage: tsx scripts/check-db.ts [--part N/M]",
);
const part = partMatch ? { n: Number(partMatch[1]), of: Number(partMatch[2]) } : undefined;

// The access service's tests that need a database. With a shard ("1/2"), only that part of
// its test files: CI runs the parts of the database step side by side (.github/workflows/ci.yml).
async function accessTests(shard: string | undefined): Promise<void> {
  // The access service's tests that need a database, on one of their own, made the way
  // "pnpm with-db" makes one: migrated, seeded, with the three logins.
  const forAccess = await createScratchDatabase(databaseUrl());
  try {
    await migrate(forAccess.url);
    await seed(forAccess.url);
    await ensureLogins(forAccess.url);
    const access = await run(
      "pnpm",
      ["--filter", "@hq/access", "test:db", ...(shard ? [`--shard=${shard}`] : [])],
      {
        ...outerEnv,
        DATABASE_URL: forAccess.url,
        ...loginUrls(forAccess.url),
      },
    );
    assert.equal(access, 0, "the access service's database tests failed");
    // The drift check of 0012 over every Brain those tests left behind: stored rows equal the rule.
    const drift = await run("pnpm", ["--silent", "db:seen-drift"], {
      ...outerEnv,
      DATABASE_URL: forAccess.url,
      ...loginUrls(forAccess.url),
    });
    assert.equal(
      drift,
      0,
      "pnpm db:seen-drift found drift after the access service's database tests",
    );
  } finally {
    await forAccess.drop();
  }
  ok("the access service's database tests pass, signed in as hq_access");
  ok("no drift in record_seen in any Brain the access service's tests left (pnpm db:seen-drift)");
}

async function recordTests(): Promise<void> {
  // The record service's tests that need a database: the runner, on one of its own.
  const forRecord = await createScratchDatabase(databaseUrl());
  try {
    await migrate(forRecord.url);
    await seed(forRecord.url);
    await ensureLogins(forRecord.url);
    const record = await run(
      "uv",
      ["run", "--locked", "pytest", "-q", "tests_db"],
      {
        ...outerEnv,
        DATABASE_URL: forRecord.url,
        ...loginUrls(forRecord.url),
      },
      join(REPO_ROOT, "services", "record"),
    );
    assert.equal(record, 0, "the record service's database tests failed");
  } finally {
    await forRecord.drop();
  }
  ok("the record service's database tests pass, signed in as hq_record");
}

if (part && part.n > 1) {
  await accessTests(`${part.n}/${part.of}`);
  // The record service's tests go with part 2: with four parts, part 4 holds model.test.ts, the longest file
  // (544 tests, about 5 minutes in CI on 10 Dec), and part 2 had the least.
  if (part.n === 2) await recordTests();
  console.log(`\ncheck-db: part ${part.n} of ${part.of} passed`);
  process.exit(0);
}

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

    // A later migration that names a sealed table must say so in its first statement. The owner
    // is held to the seal: without the line it would read and change no row.
    const unsaid = mkdtempSync(join(tmpdir(), "hq-migrations-"));
    cpSync(MIGRATIONS_DIR, unsaid, { recursive: true });
    writeFileSync(
      join(unsaid, "9996_unsaid.sql"),
      'create table ornek_copy as select * from public . "claim";\n',
    );
    await fails(
      () => migrate(spare.url, unsaid),
      /9996_unsaid\.sql names a sealed table \(claim\)\. Its first statement must be/,
    );
    ok("a migration that names a sealed table without saying so first is refused");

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
    await one(`insert into section (brain_kind, code, name, color, pos, sensitivity_floor)
               values ('company', 'Z', 'Örnek', 'data-4', 99, 1)`);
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
    thing_type: config.types.length,
    relation_kind: config.relations.length,
    budget: config.budgets.length,
    own_brain: 1,
    own_package: 1,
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
      "    usd_cache_read_long: 0.75",
    ].join("\n"),
  );
  writeFileSync(join(priced, "models.yaml"), models);
  await seed(scratch.url, { configDir: priced });
  await seed(scratch.url, { configDir: priced });
  const prices = await withClient(scratch.url, (c) =>
    c.query(
      `select model, valid_from::text, usd_in::float, usd_out::float, usd_cache_read,
              usd_cache_write_1h::float, long_from_tokens, usd_in_long::float,
              usd_cache_read_long::float, usd_cache_write_long, source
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
      usd_cache_read_long: 0.75,
      usd_cache_write_long: null,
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

  if (part === undefined) {
    await accessTests(undefined);
    await recordTests();
  } else {
    await accessTests(`1/${part.of}`);
    if (part.of === 1) await recordTests();
  }

  // 5. leak probes. One file of plain SQL, run in one go. It rolls itself back.
  const probeSql = readFileSync(join(REPO_ROOT, "db", "probes", "seal.sql"), "utf8");
  const answers = await withClient(scratch.url, async (c) => {
    const results = (await c.query(probeSql)) as unknown as { rows: Record<string, unknown>[] }[];
    return results
      .flatMap((r) => r.rows ?? [])
      .map((row) => Object.values(row)[0])
      .filter((v): v is string => typeof v === "string" && isProbeLine(v));
  });
  assert.deepEqual(
    answers.map(probeId).sort(),
    PROBE_IDS,
    "the leak probes that answered are not p01 to the last one, each once",
  );
  const bad = answers.filter((a) => !probePassed(a));
  assert.deepEqual(bad, [], "a leak probe failed");
  ok(`the Brain seal holds: ${answers.length} leak probes answered ok`);

  // 6. a database that already holds rows. 0001 only, rows as 0001 allowed them, then 0002 and
  // the seed. What was open by the old defaults must come out closed.
  const old = await createScratchDatabase(databaseUrl());
  try {
    const only0001 = mkdtempSync(join(tmpdir(), "hq-migrations-"));
    const firstName = files[0];
    assert.ok(firstName);
    cpSync(join(MIGRATIONS_DIR, firstName), join(only0001, firstName));
    await migrate(old.url, only0001);
    const A = "00000000-0000-0000-0000-00000000000a";
    const id = (n: string) => `00000000-0000-0000-0000-0000000000${n}`;
    await withClient(old.url, async (c) => {
      await c.query(
        `insert into brain (id, kind, slug, name) values ($1, 'company', 'ornek-eski', 'Örnek Eski')`,
        [A],
      );
      await c.query(`insert into section (brain_kind, code, name, color, pos) values
        ('company', 'B', 'Business', '#C097E6', 1), ('company', 'P', 'People', '#FFFFFF', 2)`);
      // 0001 gave a record level 1 when nothing was said, a dropped file too.
      await c.query(
        `insert into record (id, brain_id, kind, origin, title) values
           ($2, $1, 'web', 'crawl', 'Örnek sayfa'), ($3, $1, 'file', 'upload', 'Örnek dosya')`,
        [A, id("a1"), id("a2")],
      );
      await c.query(
        `insert into passage (id, record_id, body) values ($1, $2, 'Örnek cümle.'), ($3, $4, 'Örnek dosya cümlesi.')`,
        [id("a3"), id("a1"), id("a4"), id("a2")],
      );
      await c.query(
        `insert into thing (id, brain_id, kind, name, section_code) values ($2, $1, 'role', 'Örnek Kişi, CFO', 'B')`,
        [A, id("e1")],
      );
      await c.query(
        `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, passage_id, about_id, seen_by) values
           ($1, 'fact', 'B', 'old business', 'x', 'worker', $2, $3, null, 'room'),
           ($1, 'fact', 'P', 'old people',   'x', 'worker', $2, $3, null, 'room'),
           ($1, 'fact', 'B', 'old person',   'x', 'worker', $2, $3, $6,   'room'),
           ($1, 'fact', 'B', 'old file',     'x', 'worker', $4, $5, null, 'room'),
           ($1, 'fact', 'B', 'old no record','x', 'worker', null, $3, null, 'us')`,
        [A, id("a1"), id("a3"), id("a2"), id("a4"), id("e1")],
      );
      await c.query(
        `insert into section_summary (brain_id, section_code, body) values ($1, 'P', 'Örnek özet')`,
        [A],
      );
      await c.query(
        `insert into share_link (brain_id, token_sha256, sections, expires_at)
         values ($1, 'ornek-token', array['B', 'P'], now() + interval '1 day')`,
        [A],
      );
    });
    await migrate(old.url);
    await seed(old.url);
    // Since 0017 a link reads only with its code. A link made before it has none and reads nothing, so a person
    // gives this one a code. Everything else the link may read stays as the old rows had it.
    // Before it has a code, the old link reads nothing: no sections, no claims.
    const before = await withClient(old.url, async (c) => {
      await c.query("begin");
      await c.query("set local role hq_share");
      await c.query("select set_config('hq.share_token_sha256', 'ornek-token', true)");
      await c.query("select set_config('hq.share_code_sha256', '', true)");
      const claims = await c.query<{ n: string }>("select count(*)::text as n from claim");
      const sections = await c.query<{ n: string }>(
        "select coalesce(cardinality(share_sections()), 0)::text as n",
      );
      await c.query("rollback");
      return { claims: claims.rows[0]?.n, sections: sections.rows[0]?.n };
    });
    assert.deepEqual(
      before,
      { claims: "0", sections: "0" },
      "an old link with no code must read nothing",
    );
    await withClient(old.url, (c) => c.query("update share_link set code_sha256 = 'ornek-code'"));
    const after = await withClient(old.url, async (c) => {
      await c.query("begin");
      await c.query("set local hq.all_brains = 'on'");
      const levels = await c.query<{ what: string }>(`
        select 'claim ' || short || ' ' || sensitivity || case when record_id is null then ' no record' else '' end as what from claim
        union all select 'record ' || title || ' ' || sensitivity from record
        union all select 'passage ' || body || ' ' || sensitivity from passage
        union all select 'thing ' || name || ' ' || sensitivity from thing
        union all select 'summary ' || section_code || ' ' || sensitivity from section_summary
        order by 1`);
      await c.query("rollback");
      const shared = async () => {
        await c.query("begin");
        await c.query("set local role hq_share");
        await c.query("select set_config('hq.share_token_sha256', 'ornek-token', true)");
        await c.query("select set_config('hq.share_code_sha256', 'ornek-code', true)");
        const rows = await c.query<{ what: string }>(`
          select 'claim ' || short as what from claim union all select 'record ' || title from record
          union all select 'passage ' || body from passage union all select 'thing ' || name from thing order by 1`);
        await c.query("rollback");
        return rows.rows.map((r) => r.what);
      };
      // Since 0006 every claim from before it is a draft, and a share link reads only checked facts.
      const drafts = await shared();
      await c.query("begin");
      await c.query("set local hq.all_brains = 'on'");
      const quotes = await c.query<{ what: string }>(
        "select short || ' ' || trust || ' ' || coalesce(quote, '-') as what from claim order by 1",
      );
      await c.query(`update claim set trust = 'checked', check_verdict = 'holds',
                       checked_by_worker = 'checker', checked_at = now()`);
      // Since 0031 a link reads only the facts its frozen room edition cites: a person approves one that cites
      // every fact a link may read today, as the HQ makes every link.
      await c.query(`insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
                     select brain_id, 'brain', '', 1, true, '{"people":[]}', 1, 'reporter' from share_link
                      where token_sha256 = 'ornek-token'`);
      await c.query(`insert into report_claim (report_id, brain_id, claim_id, used)
                     select r.id, r.brain_id, c.id, true from report r join claim c on c.brain_id = r.brain_id
                      where r.room and claim_room_ok(c.brain_id, c.id)`);
      await c.query("update report set frozen = true where room");
      await c.query(`update share_link l set report_id = r.id from report r
                      where r.brain_id = l.brain_id and r.room and l.token_sha256 = 'ornek-token'`);
      await c.query("commit");
      return {
        levels: levels.rows.map((r) => r.what),
        drafts,
        quotes: quotes.rows.map((r) => r.what),
        seen: await shared(),
      };
    });
    assert.deepEqual(after.drafts, []);
    assert.deepEqual(after.quotes, [
      "old business draft Örnek cümle.",
      "old file draft Örnek dosya cümlesi.",
      "old no record draft Örnek cümle.",
      "old people draft Örnek cümle.",
      "old person draft Örnek cümle.",
    ]);
    assert.deepEqual(after.levels, [
      "claim old business 1",
      "claim old file 3",
      "claim old no record 1",
      "claim old people 3",
      "claim old person 3",
      "passage Örnek cümle. 1",
      "passage Örnek dosya cümlesi. 3",
      "record Örnek dosya 3",
      "record Örnek sayfa 1",
      "summary P 3",
      "thing Örnek Kişi, CFO 3",
    ]);
    assert.deepEqual(after.seen, [
      "claim old business",
      "passage Örnek cümle.",
      "record Örnek sayfa",
    ]);
    ok(
      "rows from before 0002 come out closed: People, a person, an unsorted file and the summary " +
        "are level 3. Since 0006 they are drafts with their passage as quote, a share link reads " +
        "none of them, and once checked it reads only the one public claim",
    );

    // The same start, but with rows in sections that their kind of Brain does not have.
    // 0002 must stop, name them and leave nothing behind.
    const odd = await createScratchDatabase(databaseUrl());
    try {
      await migrate(odd.url, only0001);
      await withClient(odd.url, async (c) => {
        await c.query(
          `insert into brain (id, kind, slug, name) values ($1, 'company', 'ornek-eski', 'Örnek Eski')`,
          [A],
        );
        await c.query(
          `insert into section (brain_kind, code, name, color, pos) values ('company', 'B', 'Business', '#C097E6', 1)`,
        );
        await c.query(
          `insert into claim (id, brain_id, kind, section_code, short, body, origin) values
             ($2, $1, 'guess', 'B', 'in a real section', 'x', 'hand'),
             ($3, $1, 'guess', 'b', 'in no section', 'x', 'hand')`,
          [A, id("c1"), id("c2")],
        );
        await c.query(
          `insert into thing (id, brain_id, kind, name, section_code) values ($2, $1, 'org', 'Örnek Kurum', 'X')`,
          [A, id("e9")],
        );
        await c.query(
          `insert into section_summary (brain_id, section_code, body) values ($1, 'Q', 'Örnek özet')`,
          [A],
        );
      });
      const refusal = await migrate(odd.url).then(
        () => "",
        (e: unknown) => (e instanceof Error ? e.message : String(e)),
      );
      assert.match(refusal, /0002_seal_dates_sessions\.sql failed and was rolled back/);
      assert.match(refusal, /3 row\(s\) sit in a section that their kind of Brain does not have/);
      assert.match(
        refusal,
        new RegExp(`claim ${id("c2")} in Brain "ornek-eski" \\(company\\): section "b"`),
      );
      assert.match(
        refusal,
        new RegExp(`thing ${id("e9")} in Brain "ornek-eski" \\(company\\): section "X"`),
      );
      assert.match(
        refusal,
        new RegExp(`summary ${A} in Brain "ornek-eski" \\(company\\): section "Q"`),
      );
      assert.doesNotMatch(refusal, new RegExp(id("c1")));
      const left = await withClient(odd.url, (c) =>
        c.query<{ applied: string; sealed: string }>(
          `select (select count(*) from schema_migrations)::text as applied,
                  (select count(*) from pg_class where relname = 'claim' and relrowsecurity)::text as sealed`,
        ),
      );
      assert.deepEqual(left.rows[0], { applied: "1", sealed: "0" });
      ok(
        "rows in a section their kind of Brain does not have: 0002 stops, names each row and changes nothing",
      );
    } finally {
      await odd.drop();
    }
  } finally {
    await old.drop();
  }

  // 6b. e-mail addresses written in different ways, from before 0003. Twins stop it and change
  // nothing. Without twins every address comes out in small letters with no spaces around it.
  const mails = await createScratchDatabase(databaseUrl());
  try {
    const upTo0002 = mkdtempSync(join(tmpdir(), "hq-migrations-"));
    for (const name of files.filter((f) => f < "0003")) {
      cpSync(join(MIGRATIONS_DIR, name), join(upTo0002, name));
    }
    await migrate(mails.url, upTo0002);
    await withClient(mails.url, (c) =>
      c.query(`insert into person (name, email) values
        ('Örnek Bir', 'Ornek.Bir@example.com'), ('Örnek Bir', 'ornek.bir@example.com '),
        ('Örnek İki', ' Ornek.Iki@Example.com')`),
    );
    const refusal = await migrate(mails.url).then(
      () => "",
      (e: unknown) => (e instanceof Error ? e.message : String(e)),
    );
    assert.match(refusal, /0003_person_email_normal\.sql failed and was rolled back/);
    assert.match(refusal, /'Ornek\.Bir@example\.com', 'ornek\.bir@example\.com '/);
    assert.doesNotMatch(refusal, /Iki/);
    const kept = await withClient(mails.url, (c) =>
      c.query<{ email: string }>("select email from person order by email"),
    );
    assert.deepEqual(
      kept.rows.map((r) => r.email),
      [" Ornek.Iki@Example.com", "Ornek.Bir@example.com", "ornek.bir@example.com "],
    );
    await withClient(mails.url, (c) =>
      c.query("delete from person where email = 'ornek.bir@example.com '"),
    );
    await migrate(mails.url);
    const fixed = await withClient(mails.url, (c) =>
      c.query<{ email: string }>("select email from person order by email"),
    );
    assert.deepEqual(
      fixed.rows.map((r) => r.email),
      ["ornek.bir@example.com", "ornek.iki@example.com"],
    );
    ok(
      "e-mail addresses from before 0003: twins stop it and change nothing, the rest come out in small letters",
    );
  } finally {
    await mails.drop();
  }

  // 6c. rows from before 0004. It turns row rules on for worker_card and worker_switch, which
  // already hold rows. The access service must still see and change all of them, the record
  // service only its own two workers' switches and current cards. Old money and steps stay as
  // they were, with the new columns empty or 0.
  const before0004 = await createScratchDatabase(databaseUrl());
  try {
    const upTo0003 = mkdtempSync(join(tmpdir(), "hq-migrations-"));
    for (const name of files.filter((f) => f < "0004")) {
      cpSync(join(MIGRATIONS_DIR, name), join(upTo0003, name));
    }
    await migrate(before0004.url, upTo0003);
    const A = "00000000-0000-0000-0000-00000000000a";
    const task = (n: string) => `00000000-0000-0000-0000-0000000000${n}`;
    await withClient(before0004.url, async (c) => {
      await c.query("begin");
      await c.query("set local hq.all_brains = 'on'");
      await c.query(
        "insert into brain (id, kind, slug, name) values ($1, 'company', 'ornek-eski', 'Örnek Eski')",
        [A],
      );
      await c.query(
        `insert into record (brain_id, kind, origin, title, sensitivity, meta)
         values ($1, 'file', 'upload', 'Örnek dosya', 3, '{"file_date": "2026-11-20"}')`,
        [A],
      );
      await c.query(
        `insert into task (id, brain_id, worker, kind, trigger, budget_usd, spent_usd) values
           ($2, $1, 'parser', 'intake', 'event', 0, 0), ($3, $1, 'reader', 'research', 'hand', 1, 0.25)`,
        [A, task("71"), task("72")],
      );
      await c.query(
        `insert into run_step (task_id, n, brain_id, worker, kind, verb, model, tokens_cache_write, cost_usd)
         values ($1, 1, $2, 'reader', 'model', 'read', 'ornek-model', 120, 0.25)`,
        [task("72"), A],
      );
      await c.query(`insert into worker_card (worker, n, card, status) values
        ('parser', 1, '{"starts_on": ["hand"]}', 'current'), ('parser', 2, '{}', 'waiting'),
        ('reader', 1, '{"starts_on": ["record.parsed"]}', 'current')`);
      await c.query(
        "insert into worker_switch (worker, paused) values ('parser', true), ('reader', false)",
      );
      await c.query("commit");
    });
    await migrate(before0004.url);
    const seen = await withClient(before0004.url, async (c) => {
      const as = async (role: string, sql: string) => {
        await c.query("begin");
        await c.query(`set local role ${c.escapeIdentifier(role)}`);
        await c.query("select set_config('hq.brain', $1, true)", [A]);
        try {
          return (await c.query(sql)).rows;
        } finally {
          await c.query("rollback");
        }
      };
      return {
        money: await as(
          "hq_app",
          "select worker, held_usd::text as held, spent_usd::text as spent from task order by worker",
        ),
        steps: await as(
          "hq_app",
          "select tokens_cache_write as m5, tokens_cache_write_1h as h1 from run_step",
        ),
        dates: await as("hq_app", "select file_date, meta ->> 'file_date' as in_meta from record"),
        appCards: await as(
          "hq_app",
          "select string_agg(worker || ' ' || n, ', ' order by worker, n) as cards from worker_card",
        ),
        appChanges: await as(
          "hq_app",
          `with s as (update worker_switch set paused = not paused returning 1),
                c as (update worker_card set card = card returning 1)
           select (select count(*) from s)::int as switches, (select count(*) from c)::int as cards`,
        ),
        ingest: await as(
          "hq_ingest",
          `select (select string_agg(worker || ' ' || n, ', ') from worker_card) as cards,
                  (select string_agg(worker, ', ') from worker_switch) as switches`,
        ),
      };
    });
    assert.deepEqual(seen, {
      money: [
        { worker: "parser", held: "0", spent: "0" },
        { worker: "reader", held: "0", spent: "0.25" },
      ],
      steps: [{ m5: 120, h1: null }],
      dates: [{ file_date: null, in_meta: "2026-11-20" }],
      appCards: [{ cards: "parser 1, parser 2, reader 1" }],
      appChanges: [{ switches: 2, cards: 3 }],
      ingest: [{ cards: "parser 1", switches: "parser" }],
    });
    ok(
      "rows from before 0004: old money is kept with nothing held, old steps and records keep " +
        "their values, the access service still sees and changes every card and switch, the " +
        "record service only its own",
    );
  } finally {
    await before0004.drop();
  }

  // 6d. Brains from before 0015. Each gets the phase its state gives; our own Brain and an
  // archived one get none. Our own Brain can never be given one afterwards.
  const before0015 = await createScratchDatabase(databaseUrl());
  try {
    const upTo0014 = mkdtempSync(join(tmpdir(), "hq-migrations-"));
    for (const name of files.filter((f) => f < "0015")) {
      cpSync(join(MIGRATIONS_DIR, name), join(upTo0014, name));
    }
    await migrate(before0015.url, upTo0014);
    await withClient(before0015.url, (c) =>
      c.query(`insert into brain (kind, slug, name, state) values
        ('own', 'ornek-biz', 'Örnek Biz', 'ours'),
        ('company', 'ornek-hedef', 'Örnek Hedef', 'target'),
        ('company', 'ornek-aday', 'Örnek Aday', 'prospect'),
        ('company', 'ornek-musteri', 'Örnek Müşteri', 'customer'),
        ('company', 'ornek-arsiv', 'Örnek Arşiv', 'archived'),
        ('sector', 'ornek-sektor', 'Örnek Sektör', 'sector')`),
    );
    await migrate(before0015.url);
    const phases = await withClient(before0015.url, (c) =>
      c.query<{ slug: string; phase: string | null; card: unknown }>(
        "select slug, phase, card from brain order by slug",
      ),
    );
    assert.deepEqual(phases.rows, [
      { slug: "ornek-aday", phase: "P1", card: null },
      { slug: "ornek-arsiv", phase: "P0", card: null }, // null after 0015, P0 since 0037 (it left archived as a state)
      { slug: "ornek-biz", phase: null, card: null },
      { slug: "ornek-hedef", phase: "P0", card: null },
      { slug: "ornek-musteri", phase: "P3", card: null },
      { slug: "ornek-sektor", phase: "P0", card: null },
    ]);
    await fails(
      () =>
        withClient(before0015.url, (c) =>
          c.query("update brain set phase = 'P2' where slug = 'ornek-biz'"),
        ),
      /brain_own_has_no_phase/,
    );
    await fails(
      () =>
        withClient(before0015.url, (c) =>
          c.query(`update brain set card = '["Örnek"]' where slug = 'ornek-hedef'`),
        ),
      /brain_card_check/,
    );
    // 0037: the archived Brain moved to life "archived" and took the state its phase gives (none: target).
    const lives = await withClient(before0015.url, (c) =>
      c.query<{ slug: string; state: string; life: string; phase: string | null }>(
        "select slug, state, life, phase from brain where slug in ('ornek-arsiv', 'ornek-aday') order by slug",
      ),
    );
    assert.deepEqual(lives.rows, [
      { slug: "ornek-aday", state: "prospect", life: "active", phase: "P1" },
      { slug: "ornek-arsiv", state: "target", life: "archived", phase: "P0" },
    ]);
    ok(
      "Brains from before 0015: each gets the phase its old state gives, our own and an archived " +
        "one none; our own Brain refuses a phase, and a card must be an object; 0037 moves the " +
        "archived one to life archived",
    );
  } finally {
    await before0015.drop();
  }

  // 7. the four logins. Each signs in, holds nothing by itself, steps into its own role and
  // cannot step into any other: not by SET ROLE, not by set_config, not as the owner.
  const made = await ensureLogins(scratch.url);
  assert.deepEqual(
    made.map((m) => `${m.login} in ${m.group}`),
    LOGINS.map((l) => `${l.login} in ${l.group}`),
  );
  const addresses = loginUrls(scratch.url);
  const owner = decodeURIComponent(new URL(scratch.url).username);
  const everyRole = ["hq_app", "hq_ingest", "hq_share", "hq_maint", "hq_hub", owner];
  for (const login of LOGINS) {
    await withClient(addresses[login.urlEnv] ?? "", async (c) => {
      const refused = async (sql: string, values: unknown[] = []) => {
        await c.query("begin");
        try {
          await assert.rejects(
            () => c.query(sql, values),
            (e: unknown) => (e as { code?: string }).code === "42501",
            `${login.login} was not refused: ${sql} ${values.join(" ")}`,
          );
        } finally {
          await c.query("rollback");
        }
      };
      const refusedInside = async (sql: string, values: unknown[] = []) => {
        await c.query("begin");
        try {
          await c.query(`set local role ${c.escapeIdentifier(login.group)}`);
          await assert.rejects(
            () => c.query(sql, values),
            (e: unknown) => (e as { code?: string }).code === "42501",
            `${login.login}, inside ${login.group}, was not refused: ${sql} ${values.join(" ")}`,
          );
        } finally {
          await c.query("rollback");
        }
      };
      await refused("select count(*) from brain");
      await refused("select count(*) from claim");
      await refused("create temp table ornek_gecici (id int)");
      for (const other of everyRole.filter((r) => r !== login.group)) {
        const name = c.escapeIdentifier(other);
        for (const attempt of [refused, refusedInside]) {
          await attempt(`set role ${name}`);
          await attempt(`set local role ${name}`);
          await attempt("select set_config('role', $1, false)", [other]);
          await attempt("select set_config('role', $1, true)", [other]);
          await attempt(`set session authorization ${name}`);
        }
      }
      await refusedInside("create temp table ornek_gecici (id int)");
      await refusedInside("create table public.ornek_tablo (id int)");
      await c.query("begin");
      await c.query(`set local role ${c.escapeIdentifier(login.group)}`);
      const who = await c.query<{ who: string }>("select current_user as who");
      await c.query("rollback");
      assert.equal(who.rows[0]?.who, login.group);
    });
  }
  ok(
    "the four logins hold nothing by themselves, step into their own role, " +
      "and cannot become any other role, the owner or the erase role",
  );

  // Any account can take the migration runner's lock. The runner waits, then stops and says who.
  await withClient(addresses.GUEST_DATABASE_URL, async (guest) => {
    await guest.query("select pg_advisory_lock(4815162342)");
    const stalled = await migrate(scratch.url, MIGRATIONS_DIR, 1000).then(
      () => "",
      (e: unknown) => (e instanceof Error ? e.message : String(e)),
    );
    assert.match(stalled, /The migration lock was not free for 1 seconds\. Nothing was applied\./);
    assert.match(stalled, /held by: pid \d+, account hq_guest, connected since /);
  });
  assert.deepEqual(await migrate(scratch.url), { applied: [], skipped: files });
  ok("a held migration lock: the runner stops after its wait and names the session that holds it");

  // A database restored from a dump comes back with temporary tables open to every role.
  // "pnpm db:logins" closes them again.
  const said: string[] = [];
  await withClient(scratch.url, async (c) => {
    await c.query(`grant temporary on database ${c.escapeIdentifier(scratch.name)} to public`);
  });
  await ensureLogins(scratch.url, process.env, (line) => said.push(line));
  await withClient(scratch.url, async (c) => {
    const open = await c.query<{ open: boolean }>(
      "select has_database_privilege('public', current_database(), 'temporary') as open",
    );
    assert.equal(open.rows[0]?.open, false);
  });
  assert.equal(said.length, 1);
  ok("db:logins closes temporary tables again when a database came back with them open");

  // 8. two writers at the same moment. A level is read from another row (a record, a thing, a
  // section). When that row changes while a claim or a passage is being written, one of the two
  // must wait for the other. Otherwise the new row keeps the old, lower level.
  const brain = "00000000-0000-0000-0000-0000000000c1";
  const page = "00000000-0000-0000-0000-0000000000c2";
  const firm = "00000000-0000-0000-0000-0000000000c3";
  const team = "00000000-0000-0000-0000-0000000000c4"; // in People: level 3. Merged into firm below
  await withClient(scratch.url, async (c) => {
    await c.query("begin");
    await c.query("set local hq.all_brains = 'on'");
    await c.query(
      "insert into brain (id, kind, slug, name) values ($1, 'company', 'ornek-ayni-an', 'Örnek Aynı An')",
      [brain],
    );
    await c.query(
      `insert into record (id, brain_id, kind, origin, title, sensitivity)
       values ($1, $2, 'web', 'crawl', 'Örnek sayfa', 1)`,
      [page, brain],
    );
    await c.query(
      `insert into thing (id, brain_id, kind, name, section_code) values ($1, $2, 'org', 'Örnek Kurum', 'B')`,
      [firm, brain],
    );
    await c.query(
      `insert into thing (id, brain_id, kind, name, section_code) values ($1, $2, 'org', 'Örnek Ekip', 'P')`,
      [team, brain],
    );
    await c.query("commit");
  });

  type Writer = { role: string | null; sql: string; values?: unknown[] };
  const asOwner = (sql: string, values: unknown[] = []): Writer => ({ role: null, sql, values });
  const asRole = (role: string, sql: string, values: unknown[] = []): Writer => ({
    role,
    sql,
    values,
  });
  const begin = async (c: pg.Client, w: Writer) => {
    await c.query("begin");
    if (w.role) {
      await c.query(`set local role ${c.escapeIdentifier(w.role)}`);
      await c.query("select set_config('hq.brain', $1, true)", [brain]);
    } else {
      await c.query("set local hq.all_brains = 'on'");
    }
  };
  // "first" writes and does not end its transaction. "second" then writes and must wait.
  // When "first" ends, "second" goes on. Then the level is read.
  const meet = async (label: string, first: Writer, second: Writer, read: string, want: number) => {
    await withClient(scratch.url, (a) =>
      withClient(scratch.url, (b) =>
        withClient(scratch.url, async (watch) => {
          await begin(a, first);
          await a.query(first.sql, first.values);
          await begin(b, second);
          const pid = (await b.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]
            ?.pid;
          const going = b.query(second.sql, second.values);
          let waits = false;
          for (let i = 0; i < 150 && !waits; i++) {
            const seen = await watch.query<{ kind: string | null }>(
              "select wait_event_type as kind from pg_stat_activity where pid = $1",
              [pid],
            );
            waits = seen.rows[0]?.kind === "Lock";
            if (!waits) await new Promise((resolve) => setTimeout(resolve, 20));
          }
          await a.query("commit");
          await going;
          await b.query("commit");
          assert.ok(waits, `${label}: the second writer did not wait for the first`);
          await watch.query("set hq.all_brains = 'on'");
          const got = await watch.query<{ level: number }>(read);
          assert.deepEqual(
            got.rows.map((r) => r.level),
            [want],
            `${label}: the level came out wrong`,
          );
        }),
      ),
    );
  };
  const putBack = (sql: string, values: unknown[] = []) =>
    withClient(scratch.url, async (c) => {
      await c.query("begin");
      await c.query("set local hq.all_brains = 'on'");
      await c.query(sql, values);
      await c.query("commit");
    });
  const claimOn = (short: string, about: string | null) =>
    asRole(
      "hq_app",
      `insert into claim (brain_id, kind, section_code, short, body, origin, record_id, about_id)
       values ($1, 'fact', 'B', $2, 'Örnek cümle.', 'hand', $3, $4)`,
      [brain, short, about ? null : page, about],
    );
  const levelOf = (short: string) =>
    `select sensitivity as level from claim where short = '${short}'`;
  const raiseRecord = asRole("hq_ingest", "update record set sensitivity = 3 where id = $1", [
    page,
  ]);
  const raiseThing = asRole("hq_app", "update thing set sensitivity_stated = 4 where id = $1", [
    firm,
  ]);
  // Since 0007 a thing is never below the things merged into it.
  const mergeTeam = asRole("hq_app", "update thing set merged_into = $1 where id = $2", [
    firm,
    team,
  ]);
  const undoMerge = "update thing set merged_into = null where id = $1";
  const raiseFloor = asOwner(
    "update section set sensitivity_floor = 3 where brain_kind = 'company' and code = 'B'",
  );
  const passageOn = asRole(
    "hq_ingest",
    "insert into passage (record_id, page, start_char, end_char, body) values ($1, 1, 0, 5, 'Örnek')",
    [page],
  );
  const passageLevel = "select sensitivity as level from passage where body = 'Örnek'";

  await meet("record raised, then a claim", raiseRecord, claimOn("r1", null), levelOf("r1"), 3);
  await putBack("update record set sensitivity = 1 where id = $1", [page]);
  await meet("a claim, then its record raised", claimOn("r2", null), raiseRecord, levelOf("r2"), 3);
  await putBack("update record set sensitivity = 1 where id = $1", [page]);
  await meet("record raised, then a passage", raiseRecord, passageOn, passageLevel, 3);
  await putBack("delete from passage where record_id = $1", [page]);
  await putBack("update record set sensitivity = 1 where id = $1", [page]);
  await meet("a passage, then its record raised", passageOn, raiseRecord, passageLevel, 3);
  await putBack("update record set sensitivity = 1 where id = $1", [page]);
  await meet("thing raised, then a claim", raiseThing, claimOn("t1", firm), levelOf("t1"), 4);
  await putBack("update thing set sensitivity_stated = null where id = $1", [firm]);
  await meet("a claim, then its thing raised", claimOn("t2", firm), raiseThing, levelOf("t2"), 4);
  await putBack("update thing set sensitivity_stated = null where id = $1", [firm]);
  await meet(
    "a level-3 thing merged in, then a claim",
    mergeTeam,
    claimOn("m1", firm),
    levelOf("m1"),
    3,
  );
  await putBack(undoMerge, [team]);
  await meet(
    "a claim, then a level-3 thing merged in",
    claimOn("m2", firm),
    mergeTeam,
    levelOf("m2"),
    3,
  );
  await putBack(undoMerge, [team]);
  await meet("floor raised, then a claim", raiseFloor, claimOn("f1", null), levelOf("f1"), 3);
  await putBack(
    "update section set sensitivity_floor = 1 where brain_kind = 'company' and code = 'B'",
  );
  await meet("a claim, then its floor raised", claimOn("f2", null), raiseFloor, levelOf("f2"), 3);
  await putBack(
    "update section set sensitivity_floor = 1 where brain_kind = 'company' and code = 'B'",
  );
  ok(
    "two writers at the same moment: a claim or a passage written while its record, thing or " +
      "floor is raised, or while a level-3 thing is merged into its thing, comes out at the " +
      "raised level, whichever came first",
  );
} finally {
  await scratch.drop();
}
