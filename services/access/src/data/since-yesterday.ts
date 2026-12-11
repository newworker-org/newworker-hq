// Contract list 7, line 1: Dünden beri (GET /api/live/since-yesterday). The Geçmiş lines (history_line, 0057) since
// yesterday 00:00 Istanbul: per Brain, how many of each kind and the three newest. history_line is sealed by its Brain,
// so each Brain is named in turn (inBrain); the house's lines (no Brain) are read with no Brain named, where the seal
// gives only those. Never `audit`. No cost is read: the reply holds no money.

import type { HistoryKind } from "@hq/contracts";
import { DAY_ZONE } from "./ask.js";
import { inBrain, type Tx } from "./tx.js";

export type SinceLine = {
  at: string;
  kind: HistoryKind;
  act: string;
  person: { id: string; name: string } | null;
  worker: string | null;
  target: string | null;
  result: "ok" | "failed" | "skipped" | "blocked";
};

export type SinceBrain = {
  brain: { id: string; slug: string; name: string } | null;
  lines: number;
  kinds: Partial<Record<HistoryKind, number>>;
  newest: SinceLine[];
};

/** How many newest lines each Brain shows. */
const NEWEST = 3;

// $1 the Brain (null: the house), $2 the start. The seal already keeps a named Brain's work to its own lines.
const SCOPE = `(case when $1::uuid is null then h.brain_id is null else h.brain_id = $1::uuid end) and h.at >= $2`;

async function scopeOf(tx: Tx, brainId: string | null, from: Date) {
  const kinds = await tx.query<{ kind: HistoryKind; n: number }>(
    `select h.kind, count(*)::int as n from history_line h where ${SCOPE} group by h.kind order by h.kind`,
    [brainId, from],
  );
  const newest = await tx.query<{
    at: string;
    kind: HistoryKind;
    act: string;
    person_id: string | null;
    person_name: string | null;
    worker: string | null;
    target: string | null;
    result: SinceLine["result"];
  }>(
    `select to_char(h.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at, h.kind, h.act,
            h.person_id::text, p.name as person_name, h.worker, h.target, h.result
       from history_line h left join person p on p.id = h.person_id
      where ${SCOPE}
      order by h.at desc, h.id desc limit $3`,
    [brainId, from, NEWEST],
  );
  return {
    lines: kinds.reduce((n, k) => n + k.n, 0),
    kinds: Object.fromEntries(kinds.map((k) => [k.kind, k.n])) as SinceBrain["kinds"],
    newest: newest.map((r) => ({
      at: r.at,
      kind: r.kind,
      act: r.act,
      person: r.person_id === null ? null : { id: r.person_id, name: r.person_name ?? "" },
      worker: r.worker,
      target: r.target,
      result: r.result,
    })),
  };
}

/** Yesterday 00:00 Istanbul, and every Brain (then the house) with a line since, newest activity first. */
export async function sinceYesterday(
  tx: Tx,
  now: Date,
): Promise<{ from: string; brains: SinceBrain[] }> {
  const start = await tx.query<{ from: Date }>(
    `select ((($1::timestamptz at time zone '${DAY_ZONE}')::date - 1)::timestamp at time zone '${DAY_ZONE}') as from`,
    [now],
  );
  const from = start[0]?.from;
  if (!from) throw new Error("yesterday was not worked out");
  const brains = await tx.query<{ id: string; slug: string; name: string }>(
    "select id::text, slug, name from brain order by id",
  );
  const out: (SinceBrain & { last: string })[] = [];
  for (const b of brains) {
    const read = await inBrain(tx, b.id, () => scopeOf(tx, b.id, from));
    if (read.lines > 0) {
      out.push({ brain: b, ...read, last: read.newest[0]?.at ?? "" });
    }
  }
  const house = await scopeOf(tx, null, from);
  if (house.lines > 0) out.push({ brain: null, ...house, last: house.newest[0]?.at ?? "" });
  out.sort((a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : 0));
  return { from: from.toISOString(), brains: out.map(({ last: _, ...rest }) => rest) };
}
