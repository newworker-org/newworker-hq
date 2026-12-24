// pnpm work:run                runs the worker loop (src/work/run.ts) until it is stopped
// pnpm work:run --once         one tick
// pnpm work:run --until-idle   ticks until nothing is due and nothing runs
//
// It runs up to HQ_WORK_SLOTS tasks at once (default 3, 1 to 32; src/work/pool.ts, task L1). Each task keeps its own
// lease; its model calls go one after another, except the Reader's (up to four batches at once, thread L); the caps
// hold as with two loops at once. The database pool holds about five connections a task (poolSizeFor), and the loop refuses to start when the database leaves this login less room.
// When the provider asks to wait, this process goes back to one task at a time for a while; that cool-down lives in
// this process only, so a second work:run beside it does not see it.
//
// SIGINT or SIGTERM: no new task is taken; the tasks running have 30 s to end (STOP_GRACE_MS), then each is stopped and
// queued again with its lease and its take given back, its calls' holds settled.
//
// With the key (ANTHROPIC_API_KEY or HQ_MODEL_KEY) a worker's model calls go through the money wrapper with the real
// provider. Without it the loop starts anyway, with the off provider (src/model/off.ts): only the workers that call no
// model run (change-apply, matcher), and the tasks of the others wait, with a note that says why. It signs in as the access service's own login (ACCESS_DATABASE_URL), never as the
// owner. Only workers with a handler in src/work/handlers.ts are run; every other task waits.
//
// In the container of the Worker hq-work (task G7), two addresses are set. HQ_FILES_URL: the loop's files (the
// searcher's kept result lists, the abort of old uploads) go to R2 through that Worker's file gate
// (src/platform/gate.ts); without it they go to the folder STORAGE_DIR, as on a laptop. HQ_WORK_KEEP_URL: while a task
// runs, the loop says "still busy" there every 5 minutes, so the container is not stopped under it (src/work/keep.ts).

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { atOnce, readAtOnce } from "../model/at-once.js";
import { type BatchLane, createBatchLane } from "../model/batch.js";
import { readMonthZone } from "../model/month-zone.js";
import { offProvider } from "../model/off.js";
import { realProvider } from "../model/real.js";
import { gateStore } from "../platform/gate.js";
import { folderStore, nodeClock, nodePool, storageDir } from "../platform/node.js";
import { keySettings, keyStore } from "../platform/r2-keys.js";
import type { FileStore, ModelProvider } from "../platform/types.js";
import { readSerperKey, readWebSearchConfig } from "../search/config.js";
import { readModelSettings, readTotalNeeded } from "../settings.js";
import { readAskConfig } from "../work/ask-config.js";
import { createHandlers } from "../work/handlers.js";
import { type KeepCall, keepWhileBusy } from "../work/keep.js";
import { poolSizeFor, readSlots, runPool, slotsDoNotFit, slotsTight } from "../work/pool.js";
import type { Handler } from "../work/run.js";
import { meaningFromEnv, readSearchConfig } from "../work/search-config.js";
import { readTeamFirsts } from "../work/team-firsts.js";
import { readLoopTeams } from "../work/teams-config.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
/** How long the loop sleeps when nothing is due. */
export const IDLE_MS = 5_000;

/**
 * The loop's file store, says which, once: R2 with the loop's own key when the four R2_* settings are set (thread J:
 * the key fallback, after the file gate failed on production on 10 Dec), else the file gate when HQ_FILES_URL is set,
 * else the folder STORAGE_DIR.
 */
export function loopFiles(
  env: NodeJS.ProcessEnv,
  say: (line: string) => void,
  fetchFn?: typeof fetch,
): FileStore {
  const keys = keySettings(env);
  if (keys) {
    say("Files: kept in R2 with the loop's own key.");
    return keyStore(keys, fetchFn);
  }
  const gate = env.HQ_FILES_URL?.trim();
  if (gate) {
    say("Files: kept in R2 through the file gate of hq-work.");
    return gateStore(gate, fetchFn);
  }
  say("Files: kept in the folder STORAGE_DIR on this machine.");
  return folderStore(storageDir(env));
}

/** The "still busy" call when HQ_WORK_KEEP_URL is set, else null. */
export function loopKeep(
  env: NodeJS.ProcessEnv,
  say: (line: string) => void,
  fetchFn?: typeof fetch,
): KeepCall | null {
  const url = env.HQ_WORK_KEEP_URL?.trim();
  if (url && !/^http:\/\/[a-z0-9.-]+\.internal\/?$/.test(url)) {
    throw new Error("HQ_WORK_KEEP_URL must be http://<name>.internal (set by the Worker hq-work).");
  }
  return url ? keepWhileBusy(url, say, fetchFn ? { fetch: fetchFn } : {}) : null;
}

export async function workRun(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  options: {
    provider?: (apiKey: string) => ModelProvider;
    handlers?: Record<string, Handler>;
    stopped?: () => boolean;
  } = {},
): Promise<number> {
  const once = args.includes("--once");
  const untilIdle = args.includes("--until-idle");
  const settings = readModelSettings(env);
  const totalNeeded = readTotalNeeded(env);
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  const slots = readSlots(env);
  if ("why" in slots) {
    say(slots.why);
    return 2;
  }
  const key = settings.anthropicApiKey;
  const modelOff = key === null;
  if (modelOff) {
    say(
      `No model key (${settings.missing}): only workers that call no model run (change-apply, matcher). The others' tasks wait, with a note.`,
    );
  }
  const most = readAtOnce(env);
  if ("why" in most) {
    say(most.why);
    return 2;
  }
  // Thread M: the tasks may be many; the calls at the provider at one moment are at most this (model/at-once.ts).
  const provider = modelOff
    ? offProvider("model_down")
    : atOnce(
        options.provider ? options.provider(key) : realProvider(key),
        most.atOnce,
        Date.now,
        say,
      );
  // Room for every task at once (its work and its beat), the tick between them and the rest (review L1, finding 5).
  const pool = nodePool(url, say, { max: poolSizeFor(slots.slots) });
  const stop = new AbortController();
  const onSignal = () => {
    if (stop.signal.aborted) return;
    stop.abort();
    say(
      "Stopping: no new task is taken; the tasks running have 30 s to end, then they are given back.",
    );
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  let keep: KeepCall | null = null;
  let lane: BatchLane | null = null;
  try {
    const data = createData(pool);
    await data.checkLogin();
    const room = await data.connectionRoom();
    const tooMany = slotsDoNotFit(slots.slots, room.total);
    if (tooMany !== null) {
      say(tooMany);
      return 2;
    }
    const tight = slotsTight(slots.slots, room.free);
    if (tight !== null) say(tight);
    const files = loopFiles(env, say);
    keep = loopKeep(env, say);
    // CA4: the batch door, one lane for every task of this process. Only the Reader of a drop larger than
    // batch_lane_from_files, in a Brain on batch_brains, sends by it (config/search.yaml; HQ_BATCH_LANE_FROM_FILES and
    // HQ_BATCH_BRAINS win). Off as shipped: the list is empty. The lane is made whenever the provider has batches, so
    // requests still out from before (the list since emptied) are looked at and settled, never left unpaid or unread.
    const search = readSearchConfig();
    const door = modelOff ? undefined : provider.batches;
    if (door !== undefined) {
      const slugs = search.batchLaneFromFiles === null ? [] : search.batchBrains;
      const brains = await data.modelBatch.brainIdsOf(slugs);
      if (brains.length < slugs.length) {
        say(
          `batch_brains names ${slugs.length} Brain(s); ${brains.length} were found. The others do not batch.`,
        );
      }
      lane = createBatchLane({
        data,
        door,
        clock: nodeClock,
        log: say,
        brains,
        monthZone: readMonthZone(),
      });
      lane.start();
      if (lane.sends) {
        say(
          `The batch door is on for drops of more than ${search.batchLaneFromFiles} files in ${brains.length} Brain(s).`,
        );
      }
    }
    const deps = {
      data,
      provider,
      ...(modelOff ? { modelOff: "model_down" as const } : {}),
      clock: nodeClock,
      log: say,
      handlers: options.handlers ?? createHandlers(data),
      // A3.1: a team with `runner: true` in config/teams.yaml goes on by its file.
      teams: readLoopTeams(),
      meaning: meaningFromEnv(env),
      search,
      ...(lane !== null ? { batchLane: lane } : {}),
      tapNextTurn: readAskConfig().tapNextTurn,
      monthZone: readMonthZone(),
      // S2.1: a team's month counts against the package's per-team allowance.
      teamFirsts: readTeamFirsts(),
      totalNeeded,
      // A card that lists search_web gets the searcher: config/web-search.yaml, HQ_SERPER_KEY, STORAGE_DIR.
      web: {
        config: readWebSearchConfig(),
        serperKey: readSerperKey(env),
        files,
      },
      // Uploads left sending for 7 days are aborted by the loop.
      files,
    };
    const ticks = await runPool(deps, {
      slots: slots.slots,
      mode: once ? "once" : untilIdle ? "until-idle" : "loop",
      stopped: () => stop.signal.aborted || (options.stopped?.() ?? false),
      stop: stop.signal,
      say,
      idleMs: IDLE_MS,
      ...(keep ? { busy: keep.busy } : {}),
    });
    say(`${ticks} tick(s).`);
    return 0;
  } finally {
    // Requests still waiting leave now, so nothing held stays unsent; what is out is found again by the next runner.
    await lane
      ?.stop()
      .catch((cause: unknown) => say(`the batch lane did not stop cleanly: ${String(cause)}`));
    keep?.stop();
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    await pool.end();
  }
}

// Run as a script: pnpm work:run
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  workRun(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
