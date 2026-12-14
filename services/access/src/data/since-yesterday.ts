// Contract list 7, line 1: Dünden beri (GET /api/live/since-yesterday). The Geçmiş lines (history_line, 0057) since
// yesterday 00:00 Istanbul: per Brain, how many of each kind and the three newest. history_line is sealed by its Brain,
// so each Brain is named in turn (inBrain); the house's lines (no Brain) are read with no Brain named, where the seal
// gives only those. Never `audit`. No cost is read: the reply holds no money. Since F11.3 each Brain also says how many
// times its share links were opened and asked since (share_open, answer.link_id): a Brain with only those is listed too.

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
  /** A section's change (source brain_section): the name the Brain gives that section now. Null on other lines. */
  target_name: string | null;
  result: "ok" | "failed" | "skipped" | "blocked";
};

/**
 * Task F11.3 (gap 7 of the F10 card): what prospects did through the Brain's share links since: page opens (not the
 * parts that stood in view) and questions, and the newest of them. Left out when there was neither.
 */
export type SinceShare = { opens: number; questions: number; last_at: string };

export type SinceBrain = {
  brain: { id: string; slug: string; name: string } | null;
  lines: number;
  kinds: Partial<Record<HistoryKind, number>>;
  newest: SinceLine[];
  share?: SinceShare;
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
    target_name: string | null;
    result: SinceLine["result"];
  }>(
    `select to_char(h.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at, h.kind, h.act,
            h.person_id::text, p.name as person_name, h.worker, h.target, h.result,
            -- A section's line names it by its letter; the screen says its name, the Brain's own or its kind's.
            case when h.source = 'brain_section' then coalesce(bs.name, s.name) end as target_name
       from history_line h left join person p on p.id = h.person_id
       left join brain b on b.id = h.brain_id
       left join section s on h.source = 'brain_section' and s.brain_kind = b.kind and s.code = h.target
       left join brain_section bs on bs.brain_id = h.brain_id and bs.code = s.code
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
      target_name: r.target_name,
      result: r.result,
    })),
  };
}

/** F11.3: the opens and the guest questions of one Brain's links since `from`, in the Brain the caller named. */
async function shareOf(tx: Tx, brainId: string, from: Date): Promise<SinceShare | undefined> {
  const rows = await tx.query<{ opens: number; questions: number; last_at: string | null }>(
    `with o as (select o.at from share_open o join share_link l on l.id = o.link_id
                 where l.brain_id = $1::uuid and o.part is null and o.at >= $2),
          q as (select a.created_at as at from answer a
                 where a.brain_id = $1::uuid and a.link_id is not null and a.created_at >= $2)
     select (select count(*) from o)::int as opens, (select count(*) from q)::int as questions,
            to_char(greatest((select max(at) from o), (select max(at) from q)) at time zone 'UTC',
                    'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as last_at`,
    [brainId, from],
  );
  const r = rows[0];
  if (!r || r.last_at === null || r.opens + r.questions === 0) return undefined;
  return { opens: r.opens, questions: r.questions, last_at: r.last_at };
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
    const [read, share] = await inBrain(
      tx,
      b.id,
      async () => [await scopeOf(tx, b.id, from), await shareOf(tx, b.id, from)] as const,
    );
    if (read.lines > 0 || share) {
      const newest = read.newest[0]?.at ?? "";
      const last = share && share.last_at > newest ? share.last_at : newest;
      out.push({ brain: b, ...read, ...(share ? { share } : {}), last });
    }
  }
  const house = await scopeOf(tx, null, from);
  if (house.lines > 0) out.push({ brain: null, ...house, last: house.newest[0]?.at ?? "" });
  out.sort((a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : 0));
  return { from: from.toISOString(), brains: out.map(({ last: _, ...rest }) => rest) };
}
