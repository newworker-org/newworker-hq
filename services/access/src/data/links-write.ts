// Task P9: writing a link. Only when both records already have a record_seen row with the SAME level and the SAME
// areas, so a link never makes a record visible and never carries a hidden title into a lower claim. The claim and the
// two paper things take one of those areas whose floor is under 3 (never People or Relationships). Otherwise: no
// link, and the caller writes a gap. Nothing is deleted; `meta.paper_thing` is written once.

import { RELATION } from "./links.js";
import { inBrain, type Tx } from "./tx.js";

export type NewLink = {
  oldRecordId: string;
  newRecordId: string;
  proofPassageId: string;
  /** Exact words of the newer paper that prove it (found in the passage by the caller). */
  quote: string;
  /** YYYY-MM-DD the newer paper states, or null. */
  date: string | null;
  worker: string;
  version: number;
  taskId: string | null;
  /** True: the Checker held it (Step B links start false). Code-made links are drafts. */
  by: "date" | "version" | "words" | "model";
};

export type LinkResult =
  | { written: true; claimId: string }
  | {
      written: false;
      why: "no_seen_row" | "seen_differs" | "only_floor_sections" | "exists" | "record_missing";
    };

type SeenRow = {
  id: string;
  title: string;
  level: number;
  areas: string[];
  meta: Record<string, unknown>;
};

export async function writeLink(tx: Tx, brainId: string, l: NewLink): Promise<LinkResult> {
  return inBrain(tx, brainId, async () => {
    // The two record rows are locked (in id order, so two writers cannot wait on each other). A second writer for
    // the same record then reads `meta.paper_thing` after the first has committed it, and makes no second thing.
    // An early row (0045: no fact yet, every area as a stand-in) does not count: a link would be the record's first
    // fact and would pick its area from the stand-in.
    const rows = await tx.query<SeenRow>(
      `select r.id::text as id, r.title, s.level::int as level, s.areas, r.meta
         from record r join record_seen s on s.brain_id = r.brain_id and s.record_id = r.id and not s.early
        where r.brain_id = $1 and r.id = any($2::uuid[])
        order by r.id
        for update of r`,
      [brainId, [l.oldRecordId, l.newRecordId]],
    );
    const present = await tx.query<{ n: number }>(
      `select count(*)::int as n from record where brain_id = $1 and id = any($2::uuid[])`,
      [brainId, [l.oldRecordId, l.newRecordId]],
    );
    if ((present[0]?.n ?? 0) < 2) return { written: false, why: "record_missing" } as const;
    const o = rows.find((r) => r.id === l.oldRecordId);
    const n = rows.find((r) => r.id === l.newRecordId);
    if (!o || !n) return { written: false, why: "no_seen_row" } as const;
    const same = (a: string[], b: string[]) => [...a].sort().join("|") === [...b].sort().join("|");
    if (o.level !== n.level || !same(o.areas, n.areas))
      return { written: false, why: "seen_differs" } as const;
    const ok = await tx.query<{ code: string }>(
      `select s.code from section s join brain b on b.kind = s.brain_kind
        where b.id = $1 and s.code = any($2::text[]) and s.sensitivity_floor < 3 and not s.us_only
        order by s.pos limit 1`,
      [brainId, n.areas],
    );
    const section = ok[0]?.code;
    if (!section) return { written: false, why: "only_floor_sections" } as const;

    const thingOf = async (r: SeenRow): Promise<string> => {
      const have = r.meta?.paper_thing;
      if (typeof have === "string" && have !== "") return have;
      const made = await tx.query<{ id: string }>(
        `insert into thing (brain_id, kind, name, section_code) values ($1, 'other', $2, $3) returning id::text`,
        [brainId, r.title, section],
      );
      const id = made[0]?.id;
      if (!id) throw new Error("the paper thing was not written");
      // Written once: only where it is not there yet. O1 writes `owner` into the same column; this keeps it.
      await tx.query(
        `update record set meta = meta || jsonb_build_object('paper_thing', $3::text)
          where brain_id = $1 and id = $2 and not (meta ? 'paper_thing')`,
        [brainId, r.id, id],
      );
      return id;
    };
    const oldThing = await thingOf(o);
    const newThing = await thingOf(n);
    const dup = await tx.query(
      `select 1 from claim where brain_id = $1 and kind = 'relation' and relation = $2 and about_id = $3 and to_id = $4
          and state = 'live'`,
      [brainId, RELATION, oldThing, newThing],
    );
    if (dup.length > 0) return { written: false, why: "exists" } as const;
    const made = await tx.query<{ id: string }>(
      `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin, record_id,
                          passage_id, task_id, worker, worker_version, true_from, date_basis, quote, trust)
       values ($1, 'relation', $2, $3, $4, $5, $6, $7, 'worker', $8, $9, $10, $11, $12, $13::date, $14, $15, 'draft')
       returning id::text`,
      [
        brainId,
        oldThing,
        newThing,
        RELATION,
        section,
        "replaced by a newer paper",
        `${n.title} replaced ${o.title}${l.date ? ` on ${l.date}` : ""} (found by ${l.by}).`,
        n.id,
        l.proofPassageId,
        l.taskId,
        l.worker,
        l.version,
        l.date,
        l.date ? "stated" : null,
        l.quote,
      ],
    );
    const id = made[0]?.id;
    if (!id) throw new Error("the link was not written");
    return { written: true, claimId: id } as const;
  });
}
