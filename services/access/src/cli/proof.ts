// pnpm proof read [--days <n>] [--brain <slug>] [--out <file>]
// pnpm proof run --cap <usd> [--wait <minutes>] [--ask] [--keep] [--out <file>]
// pnpm proof empty
//
// Engine line, step 1: the numbers of the reading of files on the live HQ, and the same numbers after every deploy.
// It prints numbers only (the repository is public, so the run logs are too): Brains are "Beyin 1, 2, ..." by age,
// files "dosya 1, 2, ...", and no name, title, slug or text is ever printed.
//
//   read  is free: it reads only, as hq_access (ACCESS_DATABASE_URL), and makes no model call.
//   run   is paid and refuses without --cap. It works in one Brain only, slug olcum-testi, which it makes when it is
//         missing and empties (the Boşalt door, danger_clear) when it holds anything. It puts the three files of
//         eval/proof/files/ in as the upload route does, waits for the worker loop and the file reader to read them
//         (those two are the paid part, and run in the live containers), and matches the facts against
//         eval/proof/key.yaml. The model calls of the loop go through the money wrapper, under a run opened with the cap.
//         When the numbers are taken it empties the Brain again, so the test's cards never wait in a person's Bugün;
//         --keep leaves the files and facts in, to be looked at on the screen.
//   empty is free: it empties that one Brain through the same door and does nothing else.

import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createData, type Data } from "../data/index.js";
import type { FileRaw } from "../data/proof.js";
import { realProvider } from "../model/real.js";
import { folderStore, nodeClock, nodePool } from "../platform/node.js";
import { keySettings, keyStore } from "../platform/r2-keys.js";
import type { FileStore, ModelProvider } from "../platform/types.js";
import { clashFound, matches, matchKey, type ProofKey, parseKey } from "../proof/fold.js";
import {
  askLines,
  code,
  type FileNumbers,
  fileLine,
  fileNumbers,
  num,
  roundLines,
  totalLines,
  totals,
} from "../proof/numbers.js";
import { readModelSettings } from "../settings.js";
import { upKey } from "../storage-keys.js";
import { readLoopCard } from "../work/card.js";
import { HANDLERS } from "../work/handlers.js";
import { refuseWhenRunFull, stopIfNotTaken, tick } from "../work/run.js";
import { meaningFromEnv, readSearchConfig } from "../work/search-config.js";
import { readRunCaps } from "./engine-run.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
export const PROOF_SLUG = "olcum-testi";
// The invented company of eval/proof/key.yaml (brain_name): the Reader takes the Brain's name as "our company".
export const PROOF_NAME = "Örnek Lojistik A.Ş.";
export const PROOF_EMAIL = "proof@invalid.example";
const USE = [
  "Use: pnpm proof read [--days <n>] [--brain <slug>] [--out <file>]",
  "     pnpm proof run --cap <usd> [--wait <minutes>] [--ask] [--keep] [--out <file>]",
  "     pnpm proof empty",
].join("\n");
const CAP = /^(0|[1-9][0-9]{0,5})(\.[0-9]{1,6})?$/;

/** The proof writes in one Brain only. Anything else is refused before a row is touched. */
export function guardSlug(slug: string): void {
  if (slug !== PROOF_SLUG) {
    throw new Error(`pnpm proof writes only in the Brain "${PROOF_SLUG}". Nothing was changed.`);
  }
}

export type ProofArgs =
  | { mode: "read"; days: number; brain: string | null; out: string | null }
  | { mode: "run"; cap: string; wait: number; ask: boolean; keep: boolean; out: string | null }
  | { mode: "empty" };

/** The arguments, or the reason they are refused. A run without a cap is refused here, before anything else. */
export function parseProofArgs(args: string[]): ProofArgs | { refused: string } {
  const [mode, ...rest] = args;
  const flags = new Map<string, string>();
  let ask = false;
  let keep = false;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i] as string;
    if (a === "--ask") ask = true;
    else if (a === "--keep") keep = true;
    else if (["--days", "--brain", "--out", "--cap", "--wait"].includes(a)) {
      const v = rest[i + 1];
      if (v === undefined || v.startsWith("--")) return { refused: USE };
      flags.set(a, v);
      i++;
    } else return { refused: USE };
  }
  const out = flags.get("--out") ?? null;
  if (mode === "empty") {
    if (ask || keep || flags.size > 0) return { refused: USE };
    return { mode };
  }
  if (mode === "read") {
    if (ask || keep || flags.has("--cap") || flags.has("--wait")) return { refused: USE };
    const days = Number(flags.get("--days") ?? 2);
    if (!Number.isInteger(days) || days < 1 || days > 365)
      return { refused: "--days is 1 to 365." };
    return { mode, days, brain: flags.get("--brain") ?? null, out };
  }
  if (mode === "run") {
    if (flags.has("--days") || flags.has("--brain")) return { refused: USE };
    const cap = flags.get("--cap");
    if (cap === undefined) {
      return {
        refused: "pnpm proof run needs --cap <usd>: it pays for model calls. Nothing was done.",
      };
    }
    if (!CAP.test(cap) || Number(cap) <= 0) {
      return {
        refused: "--cap must be a plain number of dollars above 0, like 2.50. Nothing was done.",
      };
    }
    const wait = Number(flags.get("--wait") ?? 40);
    if (!Number.isFinite(wait) || wait < 0 || wait > 240)
      return { refused: "--wait is 0 to 240 minutes." };
    return { mode, cap, wait, ask, keep, out };
  }
  return { refused: USE };
}

function writeOut(file: string | null, report: unknown, say: (l: string) => void) {
  if (file === null) return;
  writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  say("The numbers were written to the output file.");
}

async function numbersFor(data: Data, brainIds: string[], only: string | null, days: number) {
  const rows: FileNumbers[] = [];
  for (const [i, id] of brainIds.entries()) {
    if (only !== null && id !== only) continue;
    const files = await data.proofFiles(id, { days });
    for (const [k, f] of files.entries()) rows.push(fileNumbers(f, i + 1, k + 1));
  }
  return rows;
}

export async function proofRead(
  data: Data,
  args: Extract<ProofArgs, { mode: "read" }>,
  say: (line: string) => void,
): Promise<number> {
  const ids = await data.proofBrainIds();
  let only: string | null = null;
  if (args.brain !== null) {
    only = (await data.brainBySlug(args.brain))?.id ?? null;
    if (only === null) {
      say("There is no such Brain.");
      return 1;
    }
  }
  const rows = await numbersFor(data, ids, only, args.days);
  say(`Files kept in the last ${args.days} days: ${rows.length}`);
  for (const r of rows) say(fileLine(r));
  const t = totals(rows);
  for (const l of totalLines(t)) say(l);
  const asks = await data.proofAsks(20);
  const rounds = await data.proofRounds(5);
  for (const l of askLines(asks)) say(l);
  for (const l of roundLines(rounds)) say(l);
  writeOut(args.out, { days: args.days, files: rows, totals: t, asks, rounds }, say);
  return 0;
}

export type ProofDeps = {
  files?: FileStore;
  copies?: FileStore;
  keyFile?: string;
  filesDir?: string;
  provider?: (apiKey: string) => ModelProvider;
  pollMs?: number;
  sleep?: (ms: number) => Promise<void>;
  runsFile?: string;
};

function fileStoreOf(env: NodeJS.ProcessEnv): FileStore | null {
  const e = { ...env };
  // The deploy gives the loop R2_ENDPOINT built from the account id; do the same here.
  if (!e.R2_ENDPOINT?.trim() && e.CLOUDFLARE_ACCOUNT_ID?.trim()) {
    e.R2_ENDPOINT = `https://${e.CLOUDFLARE_ACCOUNT_ID.trim()}.eu.r2.cloudflarestorage.com`;
  }
  if (!e.R2_BUCKET?.trim()) e.R2_BUCKET = "hq-files";
  const settings = keySettings(e);
  return settings === null ? null : keyStore(settings);
}

const stream = (bytes: Uint8Array) => new Blob([bytes]).stream();

/**
 * The proof person. Made as a founder when missing: the database lets only a founder sign Boşalt (migration 0041).
 * The address cannot receive mail or sign in, so the row opens no door (esad's yes to line E6, 14 Dec 2026). One that
 * exists keeps its role.
 */
async function proofPerson(data: Data) {
  return (
    (await data.personByEmail(PROOF_EMAIL)) ??
    (await data.addPerson({ email: PROOF_EMAIL, name: "Proof runner", role: "founder" })).person
  );
}

/**
 * Empties the proof Brain through the Boşalt door, signed as the proof person: its files, facts, things and cards
 * go, and its kept files leave the store. "empty": it held nothing. "emptied": it holds nothing now. "refused": the
 * door refused or something was left, and a line says so.
 */
async function emptyProof(
  data: Data,
  stores: { files: FileStore; copies: FileStore },
  person: { id: string; role: string },
  brainId: string,
  say: (line: string) => void,
): Promise<"empty" | "emptied" | "refused"> {
  guardSlug(PROOF_SLUG);
  if ((await data.proofHolds(brainId)) === 0) return "empty";
  const danger = await data.danger.brain(PROOF_SLUG);
  if (danger === null || danger.id !== brainId) {
    say("The proof Brain was not found at the Boşalt door. Nothing was changed.");
    return "refused";
  }
  const done = await data.danger.ask(stores.copies, danger, {
    action: "flush",
    typedName: danger.name,
    personId: person.id,
  });
  if (typeof done === "string") {
    say(
      `Boşalt was refused (${code(done)}). Nothing was changed.${done === "copy_failed" && person.role !== "founder" ? " (The database lets only a founder sign this act, and the proof person is not one.)" : ""}`,
    );
    return "refused";
  }
  if (done.after) await done.after({ files: stores.files });
  if ((await data.proofHolds(brainId)) > 0) {
    say("The proof Brain was not empty after Boşalt.");
    return "refused";
  }
  say("The proof Brain was emptied through Boşalt.");
  return "emptied";
}

const NO_STORE =
  "No file store: set R2_ENDPOINT (or CLOUDFLARE_ACCOUNT_ID), R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY. Nothing was done.";

/** pnpm proof empty: the proof Brain is emptied through the Boşalt door, and nothing else is done. Free. */
export async function proofEmpty(
  env: NodeJS.ProcessEnv,
  data: Data,
  say: (line: string) => void,
  deps: ProofDeps = {},
): Promise<number> {
  const files = deps.files ?? fileStoreOf(env);
  if (files === null) {
    say(NO_STORE);
    return 2;
  }
  guardSlug(PROOF_SLUG);
  const brain = await data.brainBySlug(PROOF_SLUG);
  if (brain === null) {
    say("There is no proof Brain. Nothing was changed.");
    return 0;
  }
  if ((await data.openRun()) !== null) {
    say("A run is open. Wait for it to end and try again. Nothing was changed.");
    return 1;
  }
  const copies = deps.copies ?? folderStore(mkdtempSync(join(tmpdir(), "proof-copies-")));
  const got = await emptyProof(data, { files, copies }, await proofPerson(data), brain.id, say);
  if (got === "empty") say("The proof Brain holds nothing already.");
  return got === "refused" ? 1 : 0;
}

export async function proofRun(
  env: NodeJS.ProcessEnv,
  data: Data,
  args: Extract<ProofArgs, { mode: "run" }>,
  say: (line: string) => void,
  deps: ProofDeps = {},
): Promise<number> {
  const caps = readRunCaps(deps.runsFile);
  const line = caps.proof;
  if (line !== undefined && Number(args.cap) > Number(line)) {
    say(
      `--cap $${args.cap} is higher than the $${line} line for "proof" in config/runs.yaml. Nothing was done.`,
    );
    return 2;
  }
  const settings = readModelSettings(env);
  if (args.ask && settings.anthropicApiKey === null) {
    say(`${settings.missing} --ask needs the key. Nothing was done.`);
    return 2;
  }
  const files = deps.files ?? fileStoreOf(env);
  if (files === null) {
    say(NO_STORE);
    return 2;
  }
  const copies = deps.copies ?? folderStore(mkdtempSync(join(tmpdir(), "proof-copies-")));
  const key: ProofKey = parseKey(
    readFileSync(deps.keyFile ?? join(REPO_ROOT, "eval", "proof", "key.yaml"), "utf8"),
  );
  const filesDir = deps.filesDir ?? join(REPO_ROOT, "eval", "proof", "files");
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const pollMs = deps.pollMs ?? 20_000;

  // 1. the person, the Brain
  const person = await proofPerson(data);
  guardSlug(PROOF_SLUG);
  let brain = await data.brainBySlug(PROOF_SLUG);
  if (brain === null) {
    const made = await data.makeBrain({
      slug: PROOF_SLUG,
      name: PROOF_NAME,
      kind: "company",
      state: "target",
      sector: null,
      madeBy: person.id,
    });
    if (made === "slug_taken" || "domain_taken" in made) {
      say("The proof Brain could not be made.");
      return 1;
    }
    brain = await data.brainBySlug(PROOF_SLUG);
    say("The proof Brain was made.");
  }
  if (brain === null || brain.kind !== "company") {
    say("The proof Brain is not a company Brain. Nothing was changed.");
    return 1;
  }
  const brainId = brain.id;

  // 2. empty it through the Boşalt door
  if ((await emptyProof(data, { files, copies }, person, brainId, say)) === "refused") return 1;

  // 3. the run and its cap
  if ((await data.openRun()) !== null) {
    say("A run is open already. Stop it (pnpm engine:run stop) and try again. Nothing was put in.");
    return 1;
  }
  const stamp = nodeClock.now().toISOString().replace(/[-:T]/g, "").slice(0, 12);
  const runName = `proof-${stamp}`;
  const opened = await data.startRun({
    name: runName,
    capUsd: args.cap,
    personId: person.id,
    lockWaitMs: 15_000,
  });
  if (opened.kind === "refused") {
    say(`The run was not opened: ${opened.why}.`);
    return 1;
  }
  say(`Run opened with a cap of $${args.cap}.`);
  // True once every task of the three files has ended: only then is the Brain emptied at the end.
  let chainEnded = false;
  let status = 1;
  try {
    // 4. the three files in, as the upload route does
    const batchId = randomUUID();
    await data.ensureBatch(brainId, batchId, person.id);
    const recordIds: string[] = [];
    for (const name of key.files) {
      const bytes = new Uint8Array(readFileSync(join(filesDir, name)));
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const id = randomUUID();
      const storageKey = upKey(brainId, id);
      await files.put(storageKey, stream(bytes), bytes.byteLength);
      try {
        await data.startedUpload(
          brainId,
          id,
          {
            batchId,
            name,
            path: "",
            bytes: bytes.byteLength,
            lastModified: nodeClock.now(),
            sha256,
            docKind: null,
            madeBy: person.id,
          },
          { storageKey, r2UploadId: "proof-direct" },
        );
      } catch (cause) {
        await files.remove(storageKey).catch(() => {});
        throw cause;
      }
      const kept = await data.keepFinished(brainId, id, nodeClock.now());
      if (!kept.kept) throw new Error("A file of the proof was not kept.");
      recordIds.push(kept.recordId);
    }
    say(`Files kept: ${recordIds.length}.`);
    say(
      "Wake: the loop and the file reader have no address of their own (a service binding only), so nothing outside the HQ can wake them; the 5-minute timer takes the files. The delay is printed as wake.",
    );

    // 5. wait for the chain
    const started = nodeClock.now().getTime();
    let stable = 0;
    let rawFiles: FileRaw[] = [];
    let capPassed = false;
    for (;;) {
      rawFiles = await data.proofFiles(brainId, { recordIds });
      const finished =
        rawFiles.length === recordIds.length &&
        rawFiles.every(
          (f) =>
            f.stages.parser.tasks > 0 &&
            Object.values(f.stages).every((s) => s.open === 0) &&
            !["received", "parsed"].includes(f.state),
        );
      stable = finished ? stable + 1 : 0;
      if (stable >= 2) {
        chainEnded = true;
        break;
      }
      const report = await data.runReport(runName);
      if (report && Number(report.spentUsd) + Number(report.heldUsd) > Number(args.cap)) {
        capPassed = true;
        say(
          "The cap was passed. Nothing can stop the loop in the middle of a task; the wait ends here.",
        );
        break;
      }
      if (nodeClock.now().getTime() - started >= args.wait * 60_000) {
        say(`The wait of ${args.wait} minutes ended before the chain did.`);
        break;
      }
      await sleep(pollMs);
    }

    // 6. numbers, and the key
    // Files in the order they were kept: dosya n is the key's n-th file.
    const order = recordIds
      .map((id) => rawFiles.find((f) => f.id === id))
      .filter((f): f is FileRaw => f !== undefined);
    const numbered = order.map((f, k) => fileNumbers(f, 1, k + 1));
    for (const r of numbered) say(fileLine(r));
    const t = totals(numbered);
    for (const l of totalLines(t)) say(l);

    const { facts, clashes } = await data.proofFacts(brainId, recordIds);
    const texts = new Map(facts.map((f) => [f.id, `${f.statement} ${f.quote}`]));
    const result = matchKey(
      key,
      facts.map((f) => ({ id: f.id, text: texts.get(f.id) ?? "" })),
    );
    const held = facts.filter((f) => f.state === "proposed").length;
    const clashIds = key.clashes.map((c) => ({ id: c.id, found: clashFound(c, texts, clashes) }));
    const perFile = order.map((_, k) => {
      const mine = new Set(facts.filter((f) => f.recordId === order[k]?.id).map((f) => f.id));
      const mineFacts = facts.filter((f) => mine.has(f.id));
      const r = matchKey(
        key,
        mineFacts.map((f) => ({ id: f.id, text: texts.get(f.id) ?? "" })),
      );
      const lines = key.facts.filter((l) => l.file === k + 1).map((l) => l.id);
      return {
        file: k + 1,
        wantedFound: lines.filter((id) => result.wantedFound.includes(id)).length,
        wantedTotal: lines.length,
        junk: r.junk.total,
      };
    });
    say("Against the key");
    for (const p of perFile) {
      say(`  dosya ${p.file}: wanted found ${p.wantedFound} of ${p.wantedTotal}, junk ${p.junk}`);
    }
    say(
      `  total: wanted found ${result.wantedFound.length} of ${key.facts.length}; missing ${result.wantedMissing.join(" ") || "none"}`,
    );
    say(
      `  junk ${result.junk.total} (matching a junk line ${result.junk.matchedJunkLine}, matching no line ${result.junk.matchedNoLine}); junk lines hit ${result.junkLinesHit.join(" ") || "none"}`,
    );
    const cards: Record<string, number> = {};
    for (const r of numbered)
      for (const [k, v] of Object.entries(r.cards)) cards[k] = (cards[k] ?? 0) + v;
    say(
      `  held for a person ${held} of ${facts.length}; cards made ${Object.values(cards).reduce((a, b) => a + b, 0)}`,
    );
    for (const c of clashIds) say(`  clash ${c.id}: ${c.found ? "found" : "not found"}`);
    say(
      `  usd ${num(
        numbered.reduce((a, r) => a + r.usd, 0),
        4,
      )}`,
    );

    // 7. the questions
    const asked: { id: string; seconds: number; usd: number; right: boolean }[] = [];
    if (args.ask && !capPassed) {
      const key2 = settings.anthropicApiKey as string;
      const row = await data.currentCard("answerer");
      if (!row) {
        say("The Answerer's card is not in the database. The questions were not asked.");
      } else {
        const card = readLoopCard("answerer", row.card, row.n);
        const sections = (await data.sectionsOfBrain(brainId)).map((s) => s.code);
        for (const q of key.questions) {
          if (await refuseWhenRunFull(data, say)) break;
          const t0 = Date.now();
          const queued = await data.queueAnswer(
            brainId,
            { question: q.ask, asked_by: null, asked_as: { level: 4, sections } },
            String(card.budgetUsd ?? "0"),
          );
          const done = await tick(
            {
              data,
              provider: deps.provider ? deps.provider(key2) : realProvider(key2),
              clock: nodeClock,
              log: () => {},
              handlers: HANDLERS,
              meaning: meaningFromEnv(env),
              search: readSearchConfig(),
            },
            queued.task,
          );
          await stopIfNotTaken(data, queued.task, done);
          const a = await data.answerOfTask(brainId, queued.task);
          const known = a ? a.known.map((k) => k.sentence).join(" ") : "";
          asked.push({
            id: q.id,
            seconds: Math.round((Date.now() - t0) / 100) / 10,
            usd: a ? Number(a.cost_usd) : 0,
            right: matches(known, q.must),
          });
        }
        say("Questions");
        for (const a of asked)
          say(
            `  ${a.id}: ${a.right ? "right" : "wrong"}, ${num(a.seconds, 1)} s, usd ${num(a.usd, 4)}`,
          );
        say(`  right ${asked.filter((a) => a.right).length} of ${key.questions.length}`);
      }
    }
    writeOut(
      args.out,
      {
        files: numbered,
        totals: t,
        key: {
          perFile,
          wantedFound: result.wantedFound,
          wantedMissing: result.wantedMissing,
          junk: result.junk,
          junkLinesHit: result.junkLinesHit,
          held,
          facts: facts.length,
          clashes: clashIds,
        },
        questions: asked,
        capPassed,
      },
      say,
    );
    status = 0;
  } finally {
    const closed = await data.stopRun({ personId: person.id, lockWaitMs: 15_000 });
    if (closed.kind === "closed") say(`Run closed. Spent $${closed.run.spentUsd}.`);
  }
  // 8. the numbers are taken: empty the Brain, so the test's cards do not wait in a person's Bugün.
  if (args.keep) {
    say("--keep: the proof Brain is left as it is. pnpm proof empty empties it.");
  } else if (!chainEnded) {
    say(
      "The reading had not ended, so the proof Brain is left as it is: emptying it under a running task would fail that task. pnpm proof empty empties it later.",
    );
  } else if ((await emptyProof(data, { files, copies }, person, brainId, say)) === "refused") {
    return 1;
  }
  return status;
}

export async function proofCommand(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  deps: ProofDeps = {},
): Promise<number> {
  const parsed = parseProofArgs(args);
  if ("refused" in parsed) {
    say(parsed.refused);
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. Nothing was done.");
    return 2;
  }
  const pool = nodePool(url, () => {}, { connectionTimeoutMillis: 15_000 });
  try {
    const data = createData(pool);
    await data.checkLogin();
    if (parsed.mode === "read") return await proofRead(data, parsed, say);
    if (parsed.mode === "empty") return await proofEmpty(env, data, say, deps);
    return await proofRun(env, data, parsed, say, deps);
  } catch (cause) {
    const short = (cause as { code?: unknown } | null)?.code;
    say(
      typeof short === "string" && /^[A-Za-z0-9_]{1,20}$/.test(short)
        ? `The proof stopped (error ${short}).`
        : `The proof stopped: ${cause instanceof Error ? cause.name : "error"}.`,
    );
    return 2;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  proofCommand(process.env, process.argv.slice(2), (l) => console.log(l)).then(
    (status) => process.exit(status),
    () => process.exit(2),
  );
}
