// The runs of all customers, one after the other, for the loop that HQ's own tasks run in (src/work/pool.ts): it knows how
// many run at once, stops with a grace, and slows down when the model asks to wait. What it says holds ids, keys and
// numbers only.

import type { RunStands } from "../data/customer/index.js";
import type { Tick } from "../work/pool.js";
import type { RunEnd } from "../work/run.js";
import { LEASE_SECONDS, type Runs, workRun } from "./run.js";

/** Takes the next run that is due, whoever's it is. */
export const nextRun =
  (r: Runs): Tick =>
  async (background) => {
    const run = await r.db.takeRun(LEASE_SECONDS);
    if (run === null) return { kind: "idle" };
    const worked = async (): Promise<RunEnd> => {
      const base = { task: run.id, followUps: [] as [] };
      try {
        await workRun(r, run);
      } catch (cause) {
        // One broken run doesn't take the others with it. This one is taken again when its lease is over.
        return { ...base, state: "lost", why: `broke off (${placeOf(cause)}), and is taken again` };
      }
      const s = await r.db.runStands(run.id);
      if (s.tries !== run.tries) return { ...base, state: "lost", why: "another runner has it" };
      const why = inWords(s);
      if (s.state === "done" || s.state === "failed") return { ...base, state: s.state, why };
      const waits = s.state === "waiting" && s.reason === "model_down";
      return { ...base, state: "stopped", why, ...(waits ? { modelWait: "model_down" } : {}) };
    };
    background(worked());
    return { kind: "started", task: run.id };
  };

/** How a run stands, in one line. */
export function inWords(s: RunStands): string {
  const why = [s.reason, s.detail].filter((x) => x !== null).join(", ");
  const since = s.waitsSince ? ` since ${s.waitsSince}` : "";
  const minutes = s.seconds === null ? "" : `, ${Math.ceil(s.seconds / 60)} min`;
  return (
    `${s.state}${why ? `, ${why}` : ""}${since}. ` +
    `${s.calls} calls, ${s.lookups} lookups, ${dollars(s.usd)} of ${dollars(s.limitUsd)} dollars${minutes}`
  );
}
const dollars = (usd: string) => String(Math.round(Number(usd) * 10_000) / 10_000);

/** What kind of fault, and the line of ours it came from. Its words may hold a page's, so they are not said. */
export function placeOf(cause: unknown): string {
  if (!(cause instanceof Error)) return "no error";
  const at = /([\w.-]+\.m?[jt]s:\d+)(?::\d+)?\)?$/m.exec(
    cause.stack?.split("\n    at ").slice(1).join("\n") ?? "",
  );
  return `${cause.name}${at ? ` at ${at[1]}` : ""}`;
}
