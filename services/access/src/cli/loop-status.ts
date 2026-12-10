// pnpm loop:status
//
// What the worker loop and the queues are doing, from the database alone: counts and times, never a name, a text or
// an address. Read only. Signs in as hq_access (ACCESS_DATABASE_URL), like the service. It reports and does not judge:
// exit 0 when it could read, 2 when it could not. The deploy workflow runs it as a step (docs/deploy.md).

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import type { LoopStatus } from "../data/status.js";
import { nodePool } from "../platform/node.js";
import { readSlots, slotsDoNotFit } from "../work/pool.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

/** A length of time in plain words: "45 s", "7 min 5 s", "3 h 2 min", "2 d 4 h". */
export function age(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${s % 60} s`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  return `${Math.floor(s / 86400)} d ${Math.floor((s % 86400) / 3600)} h`;
}

/** Only a short code of lowercase letters, digits and "_" is printed. Anything else is "other". */
export function code(value: string | null): string {
  if (value === null) return "no code";
  return /^[a-z][a-z0-9_]{0,39}$/.test(value) ? value : "other";
}

/** An error class from data/status.ts: a class name and a code, each letters, digits and "_" only. */
export function errorWords(value: string): string {
  return /^[A-Za-z][A-Za-z0-9_]{0,39}( [a-z][a-z0-9_]{0,39})?$|^no error written$/.test(value)
    ? value
    : "other";
}

/** Only a worker name of a card (lowercase, digits, "-" and "_") is printed. */
function workerName(value: string): string {
  return /^[a-z][a-z0-9_-]{0,39}$/.test(value) ? value : "(unnamed)";
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The lines of the report. Pure: counts and times in, text out. */
export function statusLines(s: LoopStatus): string[] {
  const out: string[] = [];
  const minutes = Math.round(s.beatWindowSeconds / 60);

  out.push("Worker beats");
  const recent = s.beats.filter((b) => b.secondsSince <= s.beatWindowSeconds);
  if (recent.length === 0) {
    out.push(`  no worker has written a beat in the last ${minutes} minutes`);
  }
  for (const b of s.beats) {
    out.push(
      `  ${workerName(b.worker)}: last beat ${age(b.secondsSince)} ago, ${plural(b.rows, "beat row", "beat rows")}`,
    );
  }

  out.push("Worker cards");
  out.push(`  current cards: ${s.cards.current}`);
  out.push(
    s.cards.queuedWithout === 0
      ? "  every queued or waiting task has a current card"
      : `  ${s.cards.queuedWithout} queued or waiting task(s) have no current card: the loop never takes them (pnpm workers:sync)`,
  );
  out.push("Tasks");
  if (s.tasks.length === 0) out.push("  no task exists");
  const byWorker = new Map<string, string[]>();
  for (const t of s.tasks) {
    const list = byWorker.get(t.worker) ?? [];
    list.push(`${t.state} ${t.count}`);
    byWorker.set(t.worker, list);
  }
  for (const [worker, states] of byWorker)
    out.push(`  ${workerName(worker)}: ${states.join(", ")}`);
  out.push(
    s.queued.count === 0
      ? "  queued: none"
      : `  queued: ${s.queued.count}, ${s.queued.due} due now, the oldest due one is ${age(s.queued.oldestSeconds ?? 0)} old`,
  );
  out.push(
    s.oldestRunning === null
      ? "  running: none"
      : `  running: the oldest is ${age(s.oldestRunning.ageSeconds)} old, its lease ${s.oldestRunning.leaseRanOut ? "has run out" : "has not run out"}`,
  );
  out.push(`  made in the last hour: ${s.createdLastHour}`);
  out.push(`  ended in the last hour (done, failed or stopped, with a step): ${s.endedLastHour}`);

  out.push("Last failed tasks");
  if (s.failed.length === 0) out.push("  none");
  for (const f of s.failed) {
    out.push(
      `  ${workerName(f.worker)} (${code(f.kind)}): ${age(f.ageSeconds)} ago, reason ${code(f.reason)}, error ${errorWords(f.errorClass)}`,
    );
    for (const st of f.steps) {
      out.push(
        `    step: ${code(st.verb)}, ${code(st.kind)}, ${code(st.state)}${st.target ? `, ${st.target}` : ""}`,
      );
    }
  }

  out.push("Files waiting for the file reader");
  if (s.files.states.length === 0) out.push("  no file task exists");
  else {
    out.push(`  ${s.files.states.map((x) => `${x.state} ${x.count}`).join(", ")}`);
    out.push(
      s.files.oldestQueuedSeconds === null
        ? "  none waiting"
        : `  the oldest waiting is ${age(s.files.oldestQueuedSeconds)} old`,
    );
  }

  out.push("Research rounds");
  if (s.rounds.states.length === 0) out.push("  no round exists");
  else {
    out.push(`  ${s.rounds.states.map((x) => `${x.state} ${x.count}`).join(", ")}`);
    out.push(
      s.rounds.oldestOpenSeconds === null
        ? "  none open"
        : `  the oldest open one is ${age(s.rounds.oldestOpenSeconds)} old`,
    );
  }
  out.push("Files read in the last 6 hours, step by step (newest first)");
  if (s.files6h.length === 0) out.push("  none");
  s.files6h.forEach((f, i) => {
    out.push(
      `  file ${i + 1}: ${f.firstFactsSeconds === null ? "no facts written yet in the steps shown, so likely not found by search yet" : `first facts written ${age(f.firstFactsSeconds)} after the file, found by search from then`}`,
    );
    for (const t of f.tasks) {
      const sec = (n: number | null) => (n === null ? "-" : age(n));
      out.push(
        `    ${"  ".repeat(Math.min(t.depth, 4))}${workerName(t.worker)}: ${code(t.state)}, waited ${sec(t.waitSeconds)}, worked ${sec(t.workSeconds)}, ${sec(t.sinceFileSeconds)} after the file${t.modelCalls > 0 ? `; ${t.modelCalls} model calls, ${sec(t.modelSeconds)} of model time added up, ${t.tokensOut ?? 0} tokens written` : ""}`,
      );
    }
  });
  return out;
}

export async function loopStatusCommand(
  env: NodeJS.ProcessEnv,
  say: (line: string) => void,
): Promise<number> {
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set (see .env.example). Nothing was read.");
    return 2;
  }
  const pool = nodePool(url, say, { connectionTimeoutMillis: 15_000 });
  try {
    const data = createData(pool);
    // The loop's own two checks at its start (work-run.ts): a loop that fails one of them ends at
    // once, and the container's log is the only other place that says so.
    await data.checkLogin();
    say("Could the loop start");
    say("  the login passes the loop's check");
    const room = await data.connectionRoom();
    const slots = readSlots(env);
    const n = "why" in slots ? 3 : slots.slots;
    say(`  database connections this login may hold: ${room.total}, free now: ${room.free}`);
    say(`  ${slotsDoNotFit(n, room.total) ?? `${n} tasks at once fit`}`);
    const status = await data.loopStatus();
    for (const line of statusLines(status)) say(line);
    // Loud in a deploy's summary: with no current card the loop is up and takes nothing (10 Dec 2026).
    if (status.cards.queuedWithout > 0 && env.GITHUB_ACTIONS === "true") {
      say(
        `::warning title=Queued tasks with no worker card::${status.cards.queuedWithout} queued or waiting task(s) have no current card. The worker loop never takes them. Run the deploy's step "The worker cards" (pnpm workers:sync).`,
      );
    }
    return 0;
  } catch (cause) {
    // A driver's error may carry a host name or an address: for those only its short code is printed.
    const short = (cause as { code?: unknown } | null)?.code;
    say(
      typeof short === "string" && /^[A-Za-z0-9_]{1,20}$/.test(short)
        ? `The status could not be read (error ${short}).`
        : `The status could not be read: ${cause instanceof Error ? cause.message : "unknown error"}`,
    );
    return 2;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  loopStatusCommand(process.env, (l) => console.log(l)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(2);
    },
  );
}
