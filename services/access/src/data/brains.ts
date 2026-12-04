// Brains and the counts on their cards.
// Names and states come from the "brain" table, which is not sealed. Counts come from "claim",
// which is: each Brain is named in turn (inBrain), and every count also says its brain_id.

import {
  type BrainCard,
  type BrainKind,
  type BrainState,
  brainCard,
  type MapReply,
  PHASE_OF_STATE,
  type Phase,
  sectionCount,
} from "@hq/contracts";
import { writeAudit } from "./audit.js";
import { inBrain, type Tx } from "./tx.js";

type SectionCount = ReturnType<typeof sectionCount.parse>;

type BrainRow = {
  id: string;
  kind: BrainKind;
  slug: string;
  name: string;
  state: BrainState;
  sector: string | null;
  next_meeting: string | null;
  summary: string | null;
  created_at: Date;
  phase: Phase | null;
};

const BRAIN_COLUMNS = `id, kind, slug, name, state, sector,
  to_char(next_meeting, 'YYYY-MM-DD') as next_meeting, summary, created_at, phase`;

export type Counts = { claims: number; gaps: number; newest: Date | null };

/**
 * The counts of one Brain's card. The caller names the Brain first (inBrain): without it the
 * seal gives no rows, and every count is 0. The test "the seal from the service's side" calls
 * it that way on purpose.
 */
export async function claimCounts(tx: Tx, brainId: string): Promise<Counts> {
  const rows = await tx.query<Counts>(
    `select count(*) filter (where state = 'live')::int as claims,
            count(*) filter (where state = 'live' and kind = 'gap')::int as gaps,
            max(created_at) as newest
       from claim where brain_id = $1`,
    [brainId],
  );
  return rows[0] ?? { claims: 0, gaps: 0, newest: null };
}

/** Live claims per section of this Brain's kind, in screen order. The caller names the Brain. */
export async function sectionCounts(
  tx: Tx,
  brainId: string,
  kind: BrainKind,
): Promise<SectionCount[]> {
  const rows = await tx.query(
    `select s.code, s.name, s.color, s.us_only, s.pos,
            (select count(*)::int from claim c
              where c.brain_id = $1 and c.section_code = s.code and c.state = 'live') as claims
       from section s where s.brain_kind = $2 order by s.pos, s.code`,
    [brainId, kind],
  );
  return rows.map((r) => sectionCount.parse(r));
}

function card(row: BrainRow, counts: Counts): BrainCard {
  return brainCard.parse({
    id: row.id,
    kind: row.kind,
    slug: row.slug,
    name: row.name,
    state: row.state,
    sector: row.sector,
    phase: row.phase,
    next_meeting: row.next_meeting,
    claims: counts.claims,
    gaps: counts.gaps,
    // The newest claim's moment, of any state, or the Brain's own when it has none.
    updated_at: (counts.newest ?? row.created_at).toISOString(),
  });
}

const byName = new Intl.Collator("tr", { sensitivity: "base", numeric: true });

/** Our own Brain first, then by name as a Turkish reader sorts it. */
export function brainOrder(a: Pick<BrainCard, "kind" | "name" | "id">, b: typeof a): number {
  if ((a.kind === "own") !== (b.kind === "own")) return a.kind === "own" ? -1 : 1;
  return byName.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Every Brain's card. One transaction: each Brain is named in turn for its counts. */
export async function brainCards(tx: Tx): Promise<BrainCard[]> {
  const brains = await tx.query<BrainRow>(`select ${BRAIN_COLUMNS} from brain`);
  const cards: BrainCard[] = [];
  for (const row of brains) {
    cards.push(card(row, await inBrain(tx, row.id, () => claimCounts(tx, row.id))));
  }
  return cards.sort(brainOrder);
}

export type BrainPage = { brain: BrainCard; summary: string | null; sections: SectionCount[] };

/** One Brain by its slug, with its sections. Null when there is none. */
export async function brainPage(tx: Tx, slug: string): Promise<BrainPage | null> {
  const rows = await tx.query<BrainRow>(`select ${BRAIN_COLUMNS} from brain where slug = $1`, [
    slug,
  ]);
  const row = rows[0];
  if (!row) return null;
  return inBrain(tx, row.id, async () => ({
    brain: card(row, await claimCounts(tx, row.id)),
    summary: row.summary,
    sections: await sectionCounts(tx, row.id, row.kind),
  }));
}

/**
 * Makes a Brain. Answers "slug_taken" when another Brain has the slug, also when two are made
 * at the same moment: the second waits for the first and then writes nothing.
 */
export async function makeBrain(
  tx: Tx,
  input: {
    slug: string;
    name: string;
    kind: Exclude<BrainKind, "own">;
    state: BrainState;
    sector: string | null;
    madeBy: string;
  },
): Promise<BrainCard | "slug_taken"> {
  const rows = await tx.query<BrainRow>(
    `insert into brain (kind, slug, name, state, sector, phase) values ($1, $2, $3, $4, $5, $6)
     on conflict (slug) do nothing
     returning ${BRAIN_COLUMNS}`,
    [input.kind, input.slug, input.name, input.state, input.sector, PHASE_OF_STATE[input.state]],
  );
  const row = rows[0];
  if (!row) return "slug_taken";
  await writeAudit(tx, input.madeBy, "brain.create", `brain:${row.id}`, { slug: row.slug });
  return card(row, { claims: 0, gaps: 0, newest: null });
}

// ---------- Phase 3: the Map and the frame (migration 0015) ----------

/**
 * The Map of the Brain named first (inBrain): areas, things, ties and holes. Ids, names and counts
 * only, never a claim's text or a question's body. A thing merged into another is left out, with
 * its claims and its ties. Only live claims count.
 */
export async function brainMap(
  tx: Tx,
  brainId: string,
  kind: BrainKind,
): Promise<Omit<MapReply, "brain">> {
  const holes = await tx.query<MapReply["holes"][number]>(
    `select q.section_code, q.code as question_code, q.label
       from question q join section s on s.brain_kind = q.brain_kind and s.code = q.section_code
      where q.brain_kind = $2
        and not exists (select 1 from claim c
                         where c.brain_id = $1 and c.state = 'live' and c.question_code = q.code)
      order by s.pos, s.code, q.pos, q.code`,
    [brainId, kind],
  );
  const sections = (await sectionCounts(tx, brainId, kind)).map((s) => ({
    code: s.code,
    name: s.name,
    color: s.color,
    pos: s.pos,
    us_only: s.us_only,
    claims: s.claims,
    holes: holes.filter((h) => h.section_code === s.code).length,
  }));
  const things = await tx.query<{
    id: string;
    name: string;
    section_code: string;
    kind: string;
    claims: number;
    latest: Date | null;
  }>(
    `select t.id::text, t.name, t.section_code, t.kind,
            count(c.id)::int as claims, max(c.created_at) as latest
       from thing t
       left join claim c on c.brain_id = t.brain_id and c.about_id = t.id and c.state = 'live'
      where t.brain_id = $1 and t.merged_into is null
      group by t.id
      order by count(c.id) desc, t.name, t.id`,
    [brainId],
  );
  const ties = await tx.query<MapReply["ties"][number]>(
    `select least(c.about_id, c.to_id)::text as a, greatest(c.about_id, c.to_id)::text as b,
            count(*)::int as n
       from claim c
       join thing x on x.brain_id = c.brain_id and x.id = c.about_id and x.merged_into is null
       join thing y on y.brain_id = c.brain_id and y.id = c.to_id and y.merged_into is null
      where c.brain_id = $1 and c.state = 'live' and c.kind = 'relation' and c.about_id <> c.to_id
      group by 1, 2
      order by 1, 2`,
    [brainId],
  );
  return {
    sections,
    things: things.map(({ latest, ...t }) => ({ ...t, latest_at: latest?.toISOString() ?? null })),
    ties,
    holes,
    total: {
      claims: sections.reduce((n, s) => n + s.claims, 0),
      ties: ties.reduce((n, t) => n + t.n, 0),
      holes: holes.length,
    },
  };
}

/** The Map of the Brain with this slug, or null when there is none. */
export async function brainMapOf(tx: Tx, slug: string): Promise<MapReply | null> {
  const rows = await tx.query<BrainRow>(`select ${BRAIN_COLUMNS} from brain where slug = $1`, [
    slug,
  ]);
  const row = rows[0];
  if (!row) return null;
  const map = await inBrain(tx, row.id, () => brainMap(tx, row.id, row.kind));
  return { brain: { slug: row.slug, name: row.name, kind: row.kind, phase: row.phase }, ...map };
}

/**
 * The phase and the stored company card of the Brain with this slug, or null when there is none.
 * The card comes as stored: the route checks its shape. "brain" holds no knowledge, so no Brain is named.
 */
export async function brainCardOf(
  tx: Tx,
  slug: string,
): Promise<{ phase: Phase | null; card: unknown } | null> {
  const rows = await tx.query<{ phase: Phase | null; card: unknown }>(
    "select phase, card from brain where slug = $1",
    [slug],
  );
  return rows[0] ?? null;
}
