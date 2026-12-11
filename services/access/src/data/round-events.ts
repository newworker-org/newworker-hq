// A research round's events, in the order written (migration 0068; plan 1, task R2.1; design 1, part 10).
//
// The writers call noteRoundEvents in the same piece of work as what they record, so an event exists exactly when
// its fact, topic, link or verdict does:
//   writeClaims (./knowledge.ts)        a fact (any kind but gap and relation) or a link (kind relation)
//   findOrMakeThing (./reading.ts)      a topic, when it makes a new thing
//   writeVerdicts (./checks.ts)         a fact passed (holds) or thrown out (broken) by the Checker
// Only a task under a research round writes any (its root is worker research-plan, kind research, no parent; task.root_id
// since 0040). Any other task's work writes nothing here and costs one look-up by key.
//
// A row holds ids, a kind, a host and a time, never a name or a text. The host is the record's address's host in small
// letters, without "www.", as the screen shows it; anything else is left empty. round_event is sealed: every statement
// here runs with the Brain named (inBrain).

import type { RoundEventKind } from "@hq/contracts";
import { ROUND_KIND, ROUND_WORKER } from "./rounds.js";
import { inBrain, type Tx } from "./tx.js";

export type NewRoundEvent =
  | { kind: Exclude<RoundEventKind, "topic">; claimId: string; recordId?: string | null }
  | { kind: "topic"; thingId: string };

/** The longest host kept (a name in DNS is at most 253 letters). */
const HOST_MAX = 253;
const HOST = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;

/** The host the screen shows for an address: small letters, no "www.". Null for anything that is not a plain host. */
export function hostOf(address: string | null | undefined): string | null {
  if (!address) return null;
  let host: string;
  try {
    host = new URL(address).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (host.startsWith("www.")) host = host.slice(4);
  return host.length <= HOST_MAX && HOST.test(host) ? host : null;
}

// One look-up per task per piece of work: a Reader writes its batches in one piece of work each.
const roots = new WeakMap<Tx, Map<string, string | null>>();

/** The research round a task is under: its root's id, or null. Read by keys only (task.root_id, 0040). */
export async function roundRootOf(tx: Tx, brainId: string, taskId: string): Promise<string | null> {
  let seen = roots.get(tx);
  if (!seen) {
    seen = new Map();
    roots.set(tx, seen);
  }
  if (seen.has(taskId)) return seen.get(taskId) ?? null;
  const rows = await tx.query<{ id: string }>(
    `select r.id::text from task t join task r on r.id = t.root_id
      where t.id = $1 and t.brain_id = $2 and r.brain_id = $2
        and r.parent_id is null and r.worker = $3 and r.kind = $4`,
    [taskId, brainId, ROUND_WORKER, ROUND_KIND],
  );
  const root = rows[0]?.id ?? null;
  seen.set(taskId, root);
  return root;
}

/**
 * Writes the events of one piece of work of a task, in the order given, when the task is under a research round.
 * The host of each event with a record is read from the record, in this Brain. Answers how many rows were written.
 */
export async function noteRoundEvents(
  tx: Tx,
  brainId: string,
  taskId: string | null | undefined,
  events: NewRoundEvent[],
): Promise<number> {
  if (!taskId || events.length === 0) return 0;
  const root = await roundRootOf(tx, brainId, taskId);
  if (root === null) return 0;
  return inBrain(tx, brainId, async () => {
    const records = [
      ...new Set(events.flatMap((e) => ("recordId" in e && e.recordId ? [e.recordId] : []))),
    ];
    const hosts = new Map<string, string | null>();
    if (records.length > 0) {
      const rows = await tx.query<{ id: string; address: string | null }>(
        `select id::text, coalesce(meta ->> 'final_url', url) as address from record
          where brain_id = $1 and id = any($2::uuid[])`,
        [brainId, records],
      );
      for (const r of rows) hosts.set(r.id, hostOf(r.address));
    }
    const col = <T>(pick: (e: NewRoundEvent) => T) => events.map(pick);
    const recordOf = (e: NewRoundEvent) => ("recordId" in e ? (e.recordId ?? null) : null);
    // One statement, in the order given ("with ordinality"): seq follows it.
    const rows = await tx.query<{ n: number }>(
      `with x as (
         select * from unnest($4::text[], $5::uuid[], $6::uuid[], $7::uuid[], $8::text[])
           with ordinality as u(kind, claim_id, thing_id, record_id, host, n)),
       kept as (
         insert into round_event (brain_id, root_id, task_id, kind, claim_id, thing_id, record_id, host)
         select $1::uuid, $2::uuid, $3::uuid, x.kind, x.claim_id, x.thing_id, x.record_id, x.host
           from x order by x.n
         returning 1)
       select count(*)::int as n from kept`,
      [
        brainId,
        root,
        taskId,
        col((e) => e.kind),
        col((e) => (e.kind === "topic" ? null : e.claimId)),
        col((e) => (e.kind === "topic" ? e.thingId : null)),
        col(recordOf),
        col((e) => {
          const r = recordOf(e);
          return r === null ? null : (hosts.get(r) ?? null);
        }),
      ],
    );
    return rows[0]?.n ?? 0;
  });
}
