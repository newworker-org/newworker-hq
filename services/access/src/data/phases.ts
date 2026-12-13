// Phases: the ticks on a company Brain's gate and the moves of its phase (migrations 0015 and 0019).
// Ticks and moves are rows of phase_event, only added. The phase itself is brain.phase.

import {
  type BrainLife,
  isClosedLife,
  PHASE_GATES,
  PHASES,
  type Phase,
  type PhaseGateItem,
} from "@hq/contracts";
import { inBrain, type Tx } from "./tx.js";

type Who = { id: string; name: string };
export type PhaseSource = { code: string; id: string };
export type ItemView = {
  id: string;
  auto: boolean;
  exam: boolean;
  tick: { by: Who | null; at: string; source: PhaseSource | null } | null;
};
export type MoveView = {
  id: string;
  at: string;
  from: Phase;
  to: Phase;
  missing: string[];
  by: Who | null;
  note: string | null;
};
export type HistoryView = {
  id: string;
  at: string;
  kind: "tick" | "untick" | "move";
  item: string | null;
  from: Phase | null;
  to: Phase | null;
  missing: string[];
  by: Who | null;
  source: PhaseSource | null;
  note: string | null;
};
export type PhasePage = { before: string | null; beforeId: string | null; limit: number };
export type PhaseView = {
  phase: Phase;
  items: ItemView[];
  moves: MoveView[];
  entered: Record<Phase, string | null>;
  history: HistoryView[];
  next: string | null;
  next_id: string | null;
};

/** Contract line F3.3: the most rows one page of the history holds. */
export const PHASE_HISTORY_MAX = 50;

/**
 * When the Brain last entered each phase: the newest move into it (`moves` newest first, as read), or, for the current
 * phase with no move into it, the day the Brain was made. Any other phase never entered is null.
 */
export function enteredOf(
  moves: { to: Phase; at: string }[],
  current: Phase,
  createdAt: string,
): Record<Phase, string | null> {
  const out = Object.fromEntries(PHASES.map((p) => [p, null])) as Record<Phase, string | null>;
  for (const m of moves) if (out[m.to] === null) out[m.to] = m.at;
  if (out[current] === null) out[current] = createdAt;
  return out;
}

type Latest = {
  item: string;
  kind: "tick" | "untick";
  at: string;
  person_id: string | null;
  person_name: string | null;
  source: PhaseSource | null;
};

const gateOf = (phase: Phase): readonly PhaseGateItem[] =>
  (PHASE_GATES as Record<string, readonly PhaseGateItem[]>)[phase] ?? [];

/** The latest tick or untick of each named item (index phase_event_item), in one keyed read. */
async function latestOf(tx: Tx, brainId: string, items: string[]): Promise<Map<string, Latest>> {
  if (items.length === 0) return new Map();
  const rows = await tx.query<Latest>(
    `select e.item, e.kind, to_char(e.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at,
            e.person_id::text, p.name as person_name, e.source
       from unnest($2::text[]) as w(item)
       cross join lateral (select item, kind, at, id, person_id, source
                             from phase_event
                            where brain_id = $1 and kind <> 'move' and item = w.item
                            order by at desc, id desc limit 1) e
       left join person p on p.id = e.person_id`,
    [brainId, items],
  );
  return new Map(rows.map((r) => [r.item, r]));
}

function viewOf(item: PhaseGateItem, latest: Latest | undefined): ItemView {
  const tick =
    latest?.kind === "tick"
      ? {
          by:
            latest.person_id === null
              ? null
              : { id: latest.person_id, name: latest.person_name ?? "" },
          at: latest.at,
          source: latest.source,
        }
      : null;
  return { id: item.id, auto: item.auto, exam: item.exam, tick };
}

/** GET phase. Null: no such Brain, our own Brain, or a Brain with no phase. */
export async function phaseView(
  tx: Tx,
  slug: string,
  page: PhasePage = { before: null, beforeId: null, limit: PHASE_HISTORY_MAX },
): Promise<PhaseView | null> {
  const found = await brainOf(tx, slug);
  if (found === null || found.kind === "own" || found.phase === null) return null;
  const { id, phase } = found;
  return inBrain(tx, id, async () => {
    const gate = gateOf(phase);
    const latest = await latestOf(
      tx,
      id,
      gate.map((i) => i.id),
    );
    const moves = await tx.query<{
      id: string;
      at: string;
      from: Phase;
      to: Phase;
      missing: string[];
      person_id: string | null;
      person_name: string | null;
      note: string | null;
    }>(
      `select e.id::text, to_char(e.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at,
              e.from_phase as "from", e.to_phase as "to", e.missing,
              e.person_id::text, p.name as person_name, e.note
         from phase_event e left join person p on p.id = e.person_id
        where e.brain_id = $1 and e.kind = 'move'
        order by e.at desc, e.id desc limit 20`,
      [id],
    );
    const moment = `to_char(%s at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
    // Newest move into each phase, one row each. Read by the Brain's key and sorted; a Brain holds few rows.
    const into = await tx.query<{ to: Phase; at: string }>(
      `select distinct on (e.to_phase) e.to_phase as "to", ${moment.replace("%s", "e.at")} as at
         from phase_event e where e.brain_id = $1 and e.kind = 'move'
        order by e.to_phase, e.at desc, e.id desc`,
      [id],
    );
    const made = await tx.query<{ at: string }>(
      `select ${moment.replace("%s", "created_at")} as at from brain where id = $1`,
      [id],
    );
    const limit = Math.min(Math.max(page.limit, 1), PHASE_HISTORY_MAX);
    const rows = await tx.query<{
      id: string;
      at: string;
      kind: "tick" | "untick" | "move";
      item: string | null;
      from: Phase | null;
      to: Phase | null;
      missing: string[];
      person_id: string | null;
      person_name: string | null;
      source: PhaseSource | null;
      note: string | null;
    }>(
      `select e.id::text, ${moment.replace("%s", "e.at")} as at, e.kind, e.item,
              e.from_phase as "from", e.to_phase as "to", e.missing,
              e.person_id::text, p.name as person_name, e.source, e.note
         from phase_event e left join person p on p.id = e.person_id
        where e.brain_id = $1
          and ($2::timestamptz is null or e.at < $2::timestamptz
               or ($3::uuid is not null and e.at = $2::timestamptz and e.id < $3::uuid))
        order by e.at desc, e.id desc
        limit $4`,
      [id, page.before, page.beforeId, limit + 1],
    );
    const last = rows.length > limit ? rows[limit - 1] : undefined;
    return {
      phase,
      entered: enteredOf(into, phase, made[0]?.at ?? ""),
      history: rows.slice(0, limit).map((r) => ({
        id: r.id,
        at: r.at,
        kind: r.kind,
        item: r.item,
        from: r.from,
        to: r.to,
        missing: r.missing,
        by: r.person_id === null ? null : { id: r.person_id, name: r.person_name ?? "" },
        source: r.source,
        note: r.note,
      })),
      next: last?.at ?? null,
      next_id: last?.id ?? null,
      items: gate.map((i) => viewOf(i, latest.get(i.id))),
      moves: moves.map((m) => ({
        id: m.id,
        at: m.at,
        from: m.from,
        to: m.to,
        missing: m.missing,
        by: m.person_id === null ? null : { id: m.person_id, name: m.person_name ?? "" },
        note: m.note,
      })),
    };
  });
}

async function brainOf(tx: Tx, slug: string, lock = false) {
  const rows = await tx.query<{ id: string; kind: string; life: BrainLife; phase: Phase | null }>(
    `select id::text, kind, life, phase from brain where slug = $1${lock ? " for update" : ""}`,
    [slug],
  );
  return rows[0] ?? null;
}

export type TickResult = "not_found" | "archived" | { item: ItemView };

/** One tick or untick row by a person, only for an item of a gate (a hand item: the route's body check holds that). */
export async function tickItem(
  tx: Tx,
  slug: string,
  personId: string,
  input: { item: string; on: boolean; note?: string | undefined },
): Promise<TickResult> {
  const found = await brainOf(tx, slug, true);
  if (found === null || found.kind === "own") return "not_found";
  if (isClosedLife(found.life)) return "archived";
  if (found.phase === null) return "not_found";
  const def = PHASE_GATE_ITEMS_OF.find((i) => i.id === input.item);
  if (def === undefined) throw new Error(`unknown phase item ${input.item}`);
  return inBrain(tx, found.id, async () => {
    const before = (await latestOf(tx, found.id, [input.item])).get(input.item);
    const ticked = before?.kind === "tick";
    if (ticked !== input.on) {
      await tx.query(
        `insert into phase_event (brain_id, at, kind, item, person_id, note)
         values ($1, clock_timestamp(), $2, $3, $4, $5)`,
        [found.id, input.on ? "tick" : "untick", input.item, personId, input.note ?? null],
      );
    }
    const after = (await latestOf(tx, found.id, [input.item])).get(input.item);
    return { item: viewOf(def, after) };
  });
}

const PHASE_GATE_ITEMS_OF: readonly PhaseGateItem[] = Object.values(PHASE_GATES).flat();

export type MoveResult = "not_found" | "archived" | "same" | { phase: Phase; missing: string[] };

/** Sets brain.phase and writes the move row in one piece of work. The Brain row is locked first. */
export async function movePhase(
  tx: Tx,
  slug: string,
  personId: string,
  input: { to: Phase; note?: string | undefined },
): Promise<MoveResult> {
  const found = await brainOf(tx, slug, true);
  if (found === null || found.kind === "own") return "not_found";
  if (isClosedLife(found.life)) return "archived";
  if (found.phase === null) return "not_found";
  const from = found.phase;
  if (input.to === from) return "same";
  return inBrain(tx, found.id, async () => {
    let missing: string[] = [];
    const a = PHASES.indexOf(from);
    const b = PHASES.indexOf(input.to);
    if (b > a) {
      const crossed = PHASES.slice(a, b).flatMap((p) => gateOf(p));
      const latest = await latestOf(
        tx,
        found.id,
        crossed.map((i) => i.id),
      );
      missing = crossed.filter((i) => latest.get(i.id)?.kind !== "tick").map((i) => i.id);
    }
    await tx.query("update brain set phase = $2 where id = $1", [found.id, input.to]);
    await tx.query(
      `insert into phase_event (brain_id, at, kind, from_phase, to_phase, missing, person_id, note)
       values ($1, clock_timestamp(), 'move', $2, $3, $4::text[], $5, $6)`,
      [found.id, from, input.to, missing, personId, input.note ?? null],
    );
    return { phase: input.to, missing };
  });
}

/**
 * A tick by the system for an auto item, with where it came from. Nothing is written when the item is
 * already ticked, or when the Brain is archived or missing. The Brain row is locked first. Later jobs call this; no route does.
 */
export async function systemTick(
  tx: Tx,
  brainId: string,
  item: string,
  source: PhaseSource,
): Promise<boolean> {
  const def = PHASE_GATE_ITEMS_OF.find((i) => i.id === item);
  if (def === undefined || !def.auto) throw new Error(`${item} is not an item the system ticks`);
  const found = await tx.query<{ life: BrainLife }>(
    "select life from brain where id = $1 for update",
    [brainId],
  );
  if (found[0] === undefined || isClosedLife(found[0].life)) return false;
  return inBrain(tx, brainId, async () => {
    const before = (await latestOf(tx, brainId, [item])).get(item);
    if (before?.kind === "tick") return false;
    await tx.query(
      `insert into phase_event (brain_id, at, kind, item, person_id, source)
       values ($1, clock_timestamp(), 'tick', $2, null, $3::jsonb)`,
      [brainId, item, JSON.stringify(source)],
    );
    return true;
  });
}
