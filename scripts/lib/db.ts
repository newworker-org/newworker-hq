// Small helpers shared by the database scripts.

import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { constants } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { REPO_ROOT } from "./config.js";

/** The local server that scripts/db-local.sh and infra/docker-compose.yml start. */
export const LOCAL_DATABASE_URL = "postgres://hq:hq@localhost:54329/hq";

/** DATABASE_URL from the environment, then from .env, then the local server. */
export function databaseUrl(): string {
  const envFile = join(REPO_ROOT, ".env");
  if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
  return process.env.DATABASE_URL || LOCAL_DATABASE_URL;
}

/** The same server and login, another database. */
export function withDatabaseName(url: string, name: string): string {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
}

/** The address without the password, for printing. */
export function printable(url: string): string {
  const u = new URL(url);
  if (u.password) u.password = "***";
  return u.toString();
}

export async function withClient<T>(url: string, work: (client: pg.Client) => Promise<T>) {
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
  } catch (cause) {
    throw new Error(
      `Cannot reach the database at ${printable(url)}. Start it with: scripts/db-local.sh start`,
      { cause },
    );
  }
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

// ---------- scratch databases ----------
// A scratch database must not outlive the script that made it:
//   - the script drops it when its work ends, also when the work fails
//   - Ctrl-C, "kill" and a closed terminal stop the command first, then drop it
//   - what still slips through (kill -9, a power cut) is dropped by the next script,
//     once it is an hour old and nobody is connected to it

/** hq_scratch_<made at, in seconds>_<12 random hex>. The time is how old ones are found. */
const SCRATCH_NAME = /^hq_scratch_(\d{10})_[0-9a-f]{12}$/;
const STALE_AFTER_SECONDS = 60 * 60;
/** The exit status a shell gives a command stopped by each signal: 128 + its number. */
const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

const live = new Map<string, string>(); // name -> the address used to drop it
let child: ChildProcess | undefined;
let stopping = false;
let watching = false;
let swept = false;

const nowSeconds = () => Math.floor(Date.now() / 1000);
const never = () => new Promise<never>(() => {});

/** The scratch names in the list that are old enough to drop. Others are left alone. */
export function staleScratchNames(names: string[], now: number = nowSeconds()): string[] {
  return names.filter((name) => {
    const made = SCRATCH_NAME.exec(name)?.[1];
    return made !== undefined && now - Number(made) >= STALE_AFTER_SECONDS;
  });
}

async function dropStale(admin: string): Promise<void> {
  await withClient(admin, async (c) => {
    const all = await c.query<{ datname: string }>(
      "select datname from pg_database where datname like 'hq_scratch_%'",
    );
    for (const name of staleScratchNames(all.rows.map((r) => r.datname))) {
      // No "force": one that somebody still uses stays. One that another script drops
      // at the same moment is fine too.
      await c.query(`drop database if exists ${name}`).catch(() => {});
    }
  });
}

type Query = (text: string, values?: unknown[]) => Promise<{ rows: { n: number }[] }>;

/** Errors a drop can give while a session on the database is still closing. */
const BUSY_CODES = new Set(["42501", "55006"]);

/**
 * Drops one scratch database. A login the owner does not inherit (hq_record, for one) can
 * still be closing its session when its tests end, and "with (force)" may not end such a
 * session: it answers "permission denied to terminate process" (42501). So this waits until
 * no session is on the database, then drops it, and tries again while the answer is that one
 * or "in use" (55006), until `withinMs` has passed.
 */
export async function dropWhenFree(
  query: Query,
  name: string,
  withinMs = 15_000,
  pause: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<void> {
  const until = Date.now() + withinMs;
  for (;;) {
    const open = await query(
      "select count(*)::int as n from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()",
      [name],
    );
    if ((open.rows[0]?.n ?? 0) > 0 && Date.now() < until) {
      await pause(100);
      continue;
    }
    try {
      await query(`drop database if exists ${name} with (force)`);
      return;
    } catch (cause) {
      const code = (cause as { code?: unknown } | null)?.code;
      if (typeof code !== "string" || !BUSY_CODES.has(code) || Date.now() >= until) throw cause;
      await pause(250);
    }
  }
}

function closed(running: ChildProcess, withinMs: number): Promise<boolean> {
  if (running.exitCode !== null || running.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), withinMs);
    running.once("close", () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

async function stop(signal: (typeof STOP_SIGNALS)[number]): Promise<never> {
  // The command first, so nothing writes while its database goes away.
  if (child) {
    child.kill(signal);
    if (!(await closed(child, 5000))) child.kill("SIGKILL");
  }
  for (const [name, admin] of live) {
    try {
      await withClient(admin, (c) => c.query(`drop database if exists ${name} with (force)`));
    } catch (cause) {
      const why = cause instanceof Error ? cause.message : String(cause);
      console.error(`Could not drop the scratch database ${name}: ${why}`);
    }
  }
  process.exit(128 + constants.signals[signal]);
}

function watchSignals(): void {
  if (watching) return;
  watching = true;
  for (const signal of STOP_SIGNALS) {
    process.on(signal, () => {
      if (stopping) return; // a second Ctrl-C while the first is still cleaning up
      stopping = true;
      void stop(signal);
    });
  }
}

/**
 * Makes an empty database with a fresh name on the same server, for tests and checks.
 * Many can exist at once, so workers do not step on each other. Call drop() when done.
 */
export async function createScratchDatabase(baseUrl: string) {
  const name = `hq_scratch_${nowSeconds()}_${randomBytes(6).toString("hex")}`;
  const admin = withDatabaseName(baseUrl, "postgres");
  watchSignals();
  if (!swept) {
    swept = true;
    await dropStale(admin);
  }
  live.set(name, admin); // before it exists: a signal in the next line still drops it
  try {
    await withClient(admin, (c) => c.query(`create database ${name}`));
  } catch (cause) {
    if (stopping) return never();
    live.delete(name);
    throw cause;
  }
  if (stopping) return never();
  return {
    name,
    url: withDatabaseName(baseUrl, name),
    drop: async (): Promise<void> => {
      // After a stop signal the handler above drops everything and ends the process.
      if (stopping) return never();
      await withClient(admin, (c) => dropWhenFree((text, values) => c.query(text, values), name));
      live.delete(name);
    },
  };
}

/**
 * Runs a command and waits for it, with the given environment, in `cwd` when one is given.
 * Returns its exit status. Unlike spawnSync it leaves this process able to hear a stop signal
 * and clean up.
 */
export function run(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  cwd?: string,
): Promise<number> {
  return new Promise((resolve) => {
    const started = spawn(command, args, { stdio: "inherit", env, cwd });
    child = started;
    started.once("error", (cause) => {
      console.error(`Could not run ${command}: ${cause.message}`);
      child = undefined;
      resolve(127);
    });
    started.once("close", (code, signal) => {
      child = undefined;
      resolve(code ?? (signal ? 128 + constants.signals[signal] : 1));
    });
  });
}
