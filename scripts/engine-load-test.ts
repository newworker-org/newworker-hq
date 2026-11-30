// pnpm engine:load-test --database <name> [--facts 200000] [--small 2000] [--planted 20]
//   [--no-match 5] [--runs 5] [--cut 60] [--seed 1] [--meaning] [--rewrite-words] [--passages 20000] [--keep] [--quick] [--out <file>]
//
// Task L1: measures today's search (findFacts) on a Brain of 200,000 made-up "Örnek" facts and one
// of 2,000, as hq_app. No model call, no money, no change to the search. It makes a database of its
// own (never "hq", never "hq_proof*", never one that exists), migrates and seeds it, loads both
// Brains through the access data module, times every question, counts the planted facts in the
// first 40, runs db/probes/seal.sql on the loaded database, prints one EXPLAIN (ANALYZE, BUFFERS),
// writes the results, and drops the database unless --keep.

import { readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { MEANING_DEPTH } from "../services/access/src/data/fuse.js";
import { createLoadTestData } from "../services/access/src/data/load-test.js";
import {
  load,
  MAX_FACTS,
  type Options,
  plantedRanks,
  sealCheck,
  show,
  timeBrain,
  wordsToCount,
} from "../services/access/src/load-test/run.js";
import { ASKER, wordOfRank } from "../services/access/src/load-test/spread.js";
import { nodePool } from "../services/access/src/platform/node.js";
import { REPO_ROOT } from "./lib/config.js";
import { databaseUrl, dropWhenFree, withClient, withDatabaseName } from "./lib/db.js";
import { ensureLogins, loginUrls } from "./lib/logins.js";
import { migrate } from "./lib/migrate.js";
import { isProbeLine, probePassed } from "./lib/probes.js";
import { seed } from "./lib/seed.js";

const NAME = /^[a-z][a-z0-9_]{2,40}$/;

/** Why a database name is refused, or null. */
export function refusal(name: string): string | null {
  if (!NAME.test(name)) return "use small letters, digits and _ only, 3 to 41 characters";
  if (name === "hq" || name.startsWith("hq_proof"))
    return `"${name}" is never used by this command`;
  if (name === "postgres" || name.startsWith("template")) return `"${name}" is a server database`;
  return null;
}

function args(list: string[]) {
  const values = new Map<string, string>();
  const flags = new Set<string>();
  for (let i = 0; i < list.length; i++) {
    const a = list[i] ?? "";
    if (a === "--keep" || a === "--meaning" || a === "--rewrite-words" || a === "--quick")
      flags.add(a);
    else if (a.startsWith("--") && list[i + 1] !== undefined) values.set(a, list[++i] as string);
    else throw new Error(`cannot read "${a}"`);
  }
  return { values, flags };
}

const num = (v: string | undefined, d: number) => (v === undefined ? d : Number(v));

async function main() {
  const { values, flags } = args(process.argv.slice(2));
  const database = values.get("--database") ?? "";
  const why = refusal(database);
  if (why) {
    console.error(`--database: ${why}. Example: pnpm engine:load-test --database hq_load1`);
    return 2;
  }
  const out = values.get("--out") ?? join(os.tmpdir(), `load-test-${database}.txt`);
  const o: Options = {
    facts: num(values.get("--facts"), 200_000),
    smallFacts: num(values.get("--small"), 2000),
    planted: num(values.get("--planted"), 20),
    noMatch: num(values.get("--no-match"), 5),
    runs: num(values.get("--runs"), 5),
    cutMs: num(values.get("--cut"), 60) * 1000,
    seed: num(values.get("--seed"), 1),
    meaning: flags.has("--meaning"),
    rewriteWords: flags.has("--rewrite-words"),
    passages: num(values.get("--passages"), 0),
    tag: database,
    log: (line) => console.log(line),
  };
  const owner = databaseUrl();
  const admin = withDatabaseName(owner, "postgres");
  const url = withDatabaseName(owner, database);
  const lines: string[] = [];
  const say = (line = "") => {
    console.log(line);
    lines.push(line);
  };

  const exists = await withClient(admin, (c) =>
    c.query("select 1 from pg_database where datname = $1", [database]),
  );
  if (exists.rowCount) {
    console.error(
      `The database "${database}" already exists. Use a new name: this command drops what it makes.`,
    );
    return 2;
  }
  await withClient(admin, (c) => c.query(`create database ${c.escapeIdentifier(database)}`));
  const drop = async () => {
    if (flags.has("--keep")) return say(`kept the database ${database}`);
    await withClient(admin, (c) => dropWhenFree((t, v) => c.query(t, v), database));
    say(`dropped the database ${database}`);
  };
  for (const s of ["SIGINT", "SIGTERM"] as const) {
    process.on(s, () => void drop().finally(() => process.exit(130)));
  }
  let pool: ReturnType<typeof nodePool> | undefined;
  try {
    await migrate(url);
    await seed(url);
    await ensureLogins(url);
    pool = nodePool(loginUrls(url).ACCESS_DATABASE_URL, (l) => console.error(l));
    const data = createLoadTestData(pool);
    const t0 = Date.now();
    const loaded = await load(data, o);
    say(
      `loaded in ${((Date.now() - t0) / 1000).toFixed(0)} s: ${loaded.big.facts + o.planted} facts and ${loaded.big.things} things (big), ${loaded.small.facts} facts and ${loaded.small.things} things (small)`,
    );
    await withClient(url, (c) => c.query("analyze"));

    const info = await withClient(url, async (c) => {
      const r = await c.query(
        "select version() as v, current_setting('shared_buffers') as sb, current_setting('work_mem') as wm, current_setting('max_parallel_workers_per_gather') as pw",
      );
      return r.rows[0] as { v: string; sb: string; wm: string; pw: string };
    });
    const cpu = os.cpus();
    say("");
    say(
      `machine: ${cpu.length} CPUs (${cpu[0]?.model}), ${(os.totalmem() / 2 ** 30).toFixed(1)} GB memory, load average at start ${os
        .loadavg()
        .map((x) => x.toFixed(2))
        .join(" ")}`,
    );
    say(
      `server: ${info.v}; shared_buffers ${info.sb}, work_mem ${info.wm}, max_parallel_workers_per_gather ${info.pw}`,
    );
    say("The local server is shared with other workers: their load is in these times.");

    say("");
    say("the spread (facts of the asker's view that hold the word):");
    const words = [...new Set(wordsToCount(loaded))];
    const counts = await data.wordCounts(loaded.bigId, ASKER, words);
    const df = new Map(counts.map((c) => [c.word, c.df]));
    say(`  view size N = ${counts[0]?.n}`);
    for (const r of [1, 10, 100, 1000, 10000, 60000]) {
      say(`  rank ${r} (${wordOfRank(r)}): ${df.get(wordOfRank(r))} facts`);
    }
    for (const [i, p] of loaded.planted.entries()) {
      say(
        `  planted ${i + 1}${p.broad ? " (broad thing)" : ""}: common words in ${p.common.map((w) => df.get(w.word)).join(", ")} facts; rarer words in ${p.rare.map((w) => df.get(w.word)).join(", ")} facts; question: ${p.search.names.length ? `names ${JSON.stringify(p.search.names)}, ` : ""}words ${JSON.stringify(p.search.words)}`,
      );
    }
    const broad = await data.factsUnder(loaded.bigId, [
      "Örnek Holding",
      "Örnek Bankası",
      "Örnek Enerji",
      "Örnek Lojistik",
      "Örnek Gıda",
    ]);
    say(`  broad things: ${broad.map((b) => `${b.name} ${b.n}`).join(", ")}`);

    say("");
    say(`timing: findFacts as hq_app, ${o.runs} runs a question, cut at ${o.cutMs / 1000} s`);
    say(
      o.meaning
        ? "search by meaning: on, made-up vectors (random points; the planted questions sit near their fact). The question's own meaning call (about 80 ms here) is not in these times."
        : "search by meaning: off (words only). Run with --meaning to add it.",
    );
    say("big Brain:");
    const bigT = await timeBrain(data, loaded.bigId, loaded.questions, o);
    say("small Brain:");
    const smallT = await timeBrain(data, loaded.smallId, loaded.questions, o);

    const summarize = (name: string, ts: typeof bigT) => {
      const all = ts.flatMap((t) => t.runs.map((r) => (r.over ? o.cutMs : r.ms)));
      const medians = ts.map((t) => t.middle);
      const s = [...all].sort((a, b) => a - b);
      const mid = s[Math.floor(s.length / 2)] ?? 0;
      const overs = ts.flatMap((t) => t.runs).filter((r) => r.over).length;
      say(
        `${name}: middle of all ${all.length} calls ${show(mid, false, o.cutMs)}; middle of the ${medians.length} question middles ${show([...medians].sort((a, b) => a - b)[Math.floor(medians.length / 2)] ?? 0, false, o.cutMs)}; slowest ${overs ? `over ${o.cutMs / 1000} s` : show(Math.max(...all), false, o.cutMs)}; calls over the cut: ${overs}`,
      );
    };
    say("");
    let passageT: typeof bigT = [];
    if (o.passages) {
      say("big Brain, passages (findPassages):");
      passageT = await timeBrain(data, loaded.bigId, loaded.questions, o, "passages");
    }
    if (passageT.length > 0) {
      const mid = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
      const sec = (ms: number) => (ms / 1000).toFixed(2);
      say("big Brain, passages, seconds by part (middle of the questions' middles / slowest):");
      for (const part of ["rule", "words", "meaning", "mix"] as const) {
        const per = passageT.map((t) => mid((t.parts ?? []).map((x) => x[part])));
        say(`  ${part}: ${sec(mid(per))} / ${sec(Math.max(...per))}`);
      }
      // Meaning lists with fewer passages than asked: the pass asks MEANING_DEPTH for each vector.
      const short = passageT.flatMap((t) =>
        (t.lists ?? []).filter((l) => l.length < MEANING_DEPTH),
      );
      say(
        `  meaning lists with fewer than ${MEANING_DEPTH} passages (short searches): ${short.length} of ${passageT.reduce((n, t) => n + (t.lists ?? []).length, 0)}`,
      );
      const pp = loaded.plantedPassageIds;
      if (o.meaning && pp.some((x) => x !== null)) {
        const found = loaded.planted.map((_, i) => {
          const id = pp[i];
          const t = passageT[i];
          return (
            id !== null && id !== undefined && t !== undefined && t.ids.slice(0, 40).includes(id)
          );
        });
        const inMeaning = loaded.planted.map((_, i) => {
          const id = pp[i];
          return (
            id !== null &&
            id !== undefined &&
            (passageT[i]?.lists?.[0] ?? []).slice(0, 40).includes(id)
          );
        });
        say(
          `  planted passages in the best 40: mixed ${found.filter(Boolean).length} of ${o.planted}, meaning list of the question ${inMeaning.filter(Boolean).length} of ${o.planted}`,
        );
      }
    }
    summarize("big", bigT);
    if (passageT.length > 0) summarize("big passages", passageT);
    summarize("small", smallT);
    for (const [name, ts] of [
      ["big", bigT],
      ["small", smallT],
    ] as const) {
      say(`${name}, per question (middle / slowest):`);
      for (const t of ts)
        say(
          `  ${t.label}: ${show(t.middle, t.anyOver && t.middle >= o.cutMs, o.cutMs)} / ${show(t.slowest, t.anyOver, o.cutMs)}${t.anyOver ? " (some calls cut)" : ""}`,
        );
    }

    say("");
    const ranks = plantedRanks(loaded, bigT);
    const hit = ranks.filter((r) => r.rank !== null).length;
    say(`planted facts among the first ${MAX_FACTS}: ${hit} of ${o.planted}`);
    say(
      `ranks: ${ranks.map((r, i) => `${i + 1}:${r.rank ?? "no"}`).join(" ")}  (a cut call finds none)`,
    );
    say(`the aim from batch 11: under 0.3 s a question and 19 of 20 planted in the best 40`);

    say("");
    const seal = await sealCheck(data, loaded, smallT);
    say(
      `seal, small Brain: ${seal.smallReturned} different facts came back over all questions; not its own: ${seal.smallNotSmall}; also found in the big Brain: ${seal.smallInBig}; big planted facts in the small Brain: ${seal.bigPlantedInSmall}`,
    );
    if (flags.has("--quick")) {
      // --quick: no seal probes and no EXPLAIN (the probes take over 10 minutes at 100,000 passages).
      say("seal probes and EXPLAIN: not run (--quick)");
      writeFileSync(out, `${lines.join("\n")}\n`);
      console.log(`\nresults written to ${out}`);
      return seal.smallNotSmall + seal.smallInBig + seal.bigPlantedInSmall === 0 ? 0 : 1;
    }
    const probeSql = readFileSync(join(REPO_ROOT, "db", "probes", "seal.sql"), "utf8");
    const answers = await withClient(url, async (c) => {
      const results = (await c.query(probeSql)) as unknown as { rows: Record<string, unknown>[] }[];
      return results
        .flatMap((r) => r.rows ?? [])
        .map((r) => Object.values(r)[0])
        .filter((v): v is string => typeof v === "string" && isProbeLine(v));
    });
    // Probe p07 counts every row and wants the probe's own sample alone (15 facts, 6 things, ...).
    // After a load it can only differ by the loaded rows. It is accepted only when it differs by
    // exactly those, counted here as the owner with hq.all_brains on. Any other probe must be ok.
    const loadedRows = await withClient(url, async (c) => {
      await c.query("begin");
      await c.query("set local hq.all_brains = 'on'");
      const r = await c.query(
        "select (select count(*) from claim)::int as c, (select count(*) from thing)::int as t, (select count(*) from record)::int as r, (select count(*) from passage)::int as p",
      );
      await c.query("rollback");
      return r.rows[0] as { c: number; t: number; r: number; p: number };
    });
    // The sample alone has 5 records and 5 passages; --passages adds records and passages of its own.
    const p07 = `${loadedRows.c + 15} ${loadedRows.r + 5} ${loadedRows.p + 5} ${loadedRows.t + 6} 1 3`;
    const explained = answers.filter(
      (a) => !probePassed(a) && a.startsWith("p07 ") && a.endsWith(`got: ${p07}`),
    );
    const bad = answers.filter((a) => !probePassed(a) && !explained.includes(a));
    say(
      `seal probes on the loaded database: ${answers.length} answered, ${answers.length - bad.length - explained.length} ok, ${explained.length} explained by the loaded rows (p07 counts rows: it got ${p07}, the sample alone is 15 5 5 6 1 3), ${bad.length} not ok`,
    );
    for (const b of bad) say(`  ${b}`);

    say("");
    say("EXPLAIN (ANALYZE, BUFFERS) as hq_app, planted question 1, big Brain:");
    const first = loaded.planted[0]?.search ?? { names: [], words: [] };
    const plan = await data.explain(
      loaded.bigId,
      ASKER,
      { ...first, meaning: o.meaning ? (loaded.questions[0]?.meaning ?? null) : null },
      600_000,
    );
    for (const l of plan.words) say(`  ${l}`);
    if (plan.meaning.length > 0) {
      say("");
      say(
        "EXPLAIN (ANALYZE, BUFFERS) as hq_app, the meaning statement, planted question 1, big Brain:",
      );
      for (const l of plan.meaning) say(`  ${l}`);
    }
    say(
      `load average at the end ${os
        .loadavg()
        .map((x) => x.toFixed(2))
        .join(" ")}`,
    );
    writeFileSync(out, `${lines.join("\n")}\n`);
    console.log(`\nresults written to ${out}`);
    return seal.smallNotSmall + seal.smallInBig + seal.bigPlantedInSmall + bad.length === 0 ? 0 : 1;
  } finally {
    await pool?.end();
    await drop();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(await main());
