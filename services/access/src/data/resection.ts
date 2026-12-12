// The preview of a re-sort (plan 6, S3.1 "Önizle"; migration 0073; api.md, "A re-sort's preview").
//
// A person writes new definitions for one or more sections as a draft. Nothing live changes: brain_section and
// brain.sections_version stay. The draft is priced first (the live facts' count, the price of the job `read`). On
// "Önizle" one task of the worker `resection` reads the Brain's live facts once with the draft's definitions and
// writes the set of moves (fact, from, to) in one piece of work. Nothing live moves.
//
// S3.2 "Uygula" applies exactly this set (applyResection): it reads resection_move, checks `based_on` against
// sections_version and every fact against the section it was read in, after a copy of the Brain. "Geri al"
// (undoResection) puts it back from `from_code` for RESECTION_UNDO_DAYS. Every function names its Brain (inBrain).
// SQL takes parameters only.

import { RESECTION_EXAMPLES, RESECTION_UNDO_DAYS, type ResectionLine } from "@hq/contracts";
import type { PriceRow } from "../model/price.js";
import { type Area, type Estimate, FACT_CHARS, type FactStats } from "../work/resection-rules.js";
import { writeAudit } from "./audit.js";
import { writeHistory } from "./history.js";
import { priceOn } from "./money.js";
import {
  brainSections,
  lockBrain,
  RESECTION_APPLY_ACT,
  RESECTION_UNDO_ACT,
  raiseSectionsVersion,
  writeDefinitions,
} from "./sections.js";
import { inBrain, type Tx } from "./tx.js";

/** The worker whose task runs a preview (workers/resection.yaml). */
export const RESECTION_WORKER = "resection";
/** The model job a preview is priced and run on: the Reader's. */
export const RESECTION_JOB = "read";
/** How many drafts the list shows. */
export const RESECTIONS_SHOWN = 20;

export type ResectionFact = { id: string; section: string; body: string; level: number };
export type ResectionMoveIn = { claimId: string; n: number; from: string; to: string };

type Row = {
  id: string;
  state: ResectionLine["state"];
  definitions: Record<string, string>;
  based_on: number;
  sections_version: number;
  facts: number;
  est_usd: string;
  cost_usd: string | null;
  task_id: string | null;
  made_at: string;
  by_id: string;
  by_name: string | null;
  ready_at: string | null;
  seen: number | null;
  skipped: number | null;
  before_counts: Record<string, number> | null;
  moves: number | null;
  applied_at: string | null;
  undone_at: string | null;
};

const ROW = `
  select r.id::text, r.state, r.definitions, r.based_on, b.sections_version, r.facts, r.est_usd::text,
         (select sum(s.cost_usd)::text from run_step s where s.task_id = r.task_id) as cost_usd,
         r.task_id::text, to_json(r.made_at)#>>'{}' as made_at, r.made_by::text as by_id, p.name as by_name,
         to_json(r.ready_at)#>>'{}' as ready_at, r.seen, r.skipped, r.moves, r.before_counts,
         to_json(r.applied_at)#>>'{}' as applied_at, to_json(r.undone_at)#>>'{}' as undone_at
    from resection r join brain b on b.id = r.brain_id left join person p on p.id = r.made_by
   where r.brain_id = $1`;

/** What the run would read: the live facts and their words as sent (cut to FACT_CHARS). */
async function factStats(tx: Tx, brainId: string): Promise<FactStats> {
  const rows = await tx.query<{ facts: number; chars: string }>(
    `select count(*)::int as facts, coalesce(sum(least(char_length(body), $2::int)), 0)::text as chars
       from claim where brain_id = $1 and state = 'live'`,
    [brainId, FACT_CHARS],
  );
  return { facts: rows[0]?.facts ?? 0, chars: Number(rows[0]?.chars ?? 0) };
}

/** The price row of the job a preview runs on, valid today (UTC). Null: no route or no price. */
async function readPrice(tx: Tx, now: Date): Promise<PriceRow | null> {
  const routes = await tx.query<{ model: string }>("select model from model_route where job = $1", [
    RESECTION_JOB,
  ]);
  const model = routes[0]?.model;
  return model ? priceOn(tx, model, now.toISOString().slice(0, 10)) : null;
}

export type Drafted = { id: string } | "bad_section" | "no_change" | "no_price" | "not_found";

/**
 * Writes a draft: the definitions that differ from what the Brain reads now, its sections_version, the live facts'
 * count and the price before any run. "bad_section": a letter the Brain's kind does not have. "no_change": every
 * definition sent is the one the Brain uses. "no_price": the job `read` has no route or price today.
 */
export async function draftResection(
  tx: Tx,
  brainId: string,
  definitions: Record<string, string>,
  personId: string,
  estimate: (stats: FactStats, definitionChars: number, price: PriceRow) => Estimate,
  now: Date,
): Promise<Drafted> {
  return inBrain(tx, brainId, async () => {
    const view = await brainSections(tx, brainId);
    const live = new Map(view.sections.map((s) => [s.code, s.definition]));
    const kept: Record<string, string> = {};
    for (const [code, text] of Object.entries(definitions)) {
      if (!live.has(code)) return "bad_section" as const;
      const t = text.trim();
      if (t !== (live.get(code) ?? "").trim()) kept[code] = t;
    }
    if (Object.keys(kept).length === 0) return "no_change" as const;
    const price = await readPrice(tx, now);
    if (!price) return "no_price" as const;
    const stats = await factStats(tx, brainId);
    const est = estimate(stats, definitionCharsOf(view.sections, kept), price);
    const rows = await tx.query<{ id: string }>(
      `insert into resection (brain_id, definitions, based_on, facts, est_usd, made_by)
       values ($1, $2::jsonb, $3, $4, $5::numeric, $6) returning id::text`,
      [brainId, JSON.stringify(kept), view.sections_version, stats.facts, est.usd, personId],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error("the draft was not written");
    return { id };
  });
}

export type Previewed =
  | { taskId: string }
  | "not_found"
  | "not_draft"
  | "stale"
  | "no_card"
  | "no_price"
  | "busy"
  | { overCap: number };

/**
 * "Önizle": prices the draft again from today's live facts and price (the draft keeps the new `facts` and `est_usd`,
 * also when refused), then queues the one task of the worker `resection`, its cap `budget(est_usd, card usd)`, and
 * moves the draft to `running`. "not_draft": it ran already or was let go. "stale": the Brain's definitions changed
 * since the draft. "busy": another draft of this Brain is running. `overCap`: the new price is over the card's cap (its figure).
 * "no_card": the worker has no current card. "no_price": the job `read` has no route or price today.
 */
export async function previewResection(
  tx: Tx,
  brainId: string,
  id: string,
  personId: string,
  estimate: (stats: FactStats, definitionChars: number, price: PriceRow) => Estimate,
  budget: (estUsd: string, cardUsd: number) => number,
  now: Date,
): Promise<Previewed> {
  return inBrain(tx, brainId, async () => {
    // One preview of a Brain at a time: a second press waits here for the first, then sees it running.
    await tx.query("select 1 from brain where id = $1 for update", [brainId]);
    const rows = await tx.query<{
      state: string;
      based_on: number;
      definitions: Record<string, string>;
      v: number;
    }>(
      `select r.state, r.based_on, r.definitions, b.sections_version as v
         from resection r join brain b on b.id = r.brain_id
        where r.brain_id = $1 and r.id = $2 for update of r`,
      [brainId, id],
    );
    const row = rows[0];
    if (!row) return "not_found" as const;
    if (row.state !== "draft") return "not_draft" as const;
    if (row.v !== row.based_on) return "stale" as const;
    const running = await tx.query(
      "select 1 from resection where brain_id = $1 and state = 'running' limit 1",
      [brainId],
    );
    if (running.length > 0) return "busy" as const;
    const cards = await tx.query<{ usd: string | null }>(
      "select card->'budget'->>'usd' as usd from worker_card where worker = $1 and status = 'current'",
      [RESECTION_WORKER],
    );
    const cardUsd = Number(cards[0]?.usd ?? Number.NaN);
    if (!cards[0] || !Number.isFinite(cardUsd)) return "no_card" as const;
    const price = await readPrice(tx, now);
    if (!price) return "no_price" as const;
    const stats = await factStats(tx, brainId);
    const view = await brainSections(tx, brainId);
    const est = estimate(stats, definitionCharsOf(view.sections, row.definitions), price);
    await tx.query(
      "update resection set facts = $3, est_usd = $4::numeric where brain_id = $1 and id = $2",
      [brainId, id, stats.facts, est.usd],
    );
    if (Number(est.usd) > cardUsd) return { overCap: cardUsd };
    const tasks = await tx.query<{ id: string }>(
      `insert into task (brain_id, worker, kind, trigger, input, budget_usd, state, asked_by, dedupe)
       values ($1, $2, 'manual', 'hand', $3::jsonb, $4, 'queued', $5::uuid, $6) returning id::text`,
      [
        brainId,
        RESECTION_WORKER,
        JSON.stringify({ resection_id: id }),
        budget(est.usd, cardUsd),
        personId,
        `resection:${id}`,
      ],
    );
    const taskId = tasks[0]?.id;
    if (!taskId) throw new Error("the task was not written");
    await tx.query(
      "update resection set state = 'running', task_id = $3 where brain_id = $1 and id = $2",
      [brainId, id, taskId],
    );
    return { taskId };
  });
}

/** What every call carries of the areas: each name and the definition the run reads (the draft's, else the Brain's). */
function definitionCharsOf(
  sections: { code: string; name: string; definition: string | null }[],
  draft: Record<string, string>,
): number {
  return sections.reduce(
    (n, s) => n + (draft[s.code] ?? s.definition ?? "").length + s.name.length,
    0,
  );
}

export type ResectionRun = {
  state: string;
  taskId: string | null;
  areas: Area[];
  /** What earlier attempts of the run already have: a fact's id to its section, or HELD for a fact held back. */
  answers: Record<string, string>;
};

/**
 * For the run: the draft's state and task, and every area of the Brain's kind with the definition the run reads (the
 * draft's where it has one, else the Brain's own, else the kind's). Null: no such draft in this Brain.
 */
export async function resectionRun(
  tx: Tx,
  brainId: string,
  id: string,
): Promise<ResectionRun | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{
      state: string;
      task_id: string | null;
      definitions: Record<string, string>;
      answers: Record<string, string>;
    }>(
      "select state, task_id::text, definitions, answers from resection where brain_id = $1 and id = $2",
      [brainId, id],
    );
    const row = rows[0];
    if (!row) return null;
    const view = await brainSections(tx, brainId);
    return {
      state: row.state,
      taskId: row.task_id,
      answers: row.answers,
      areas: view.sections.map((s) => ({
        code: s.code,
        name: s.name,
        definition: row.definitions[s.code] ?? s.definition,
        draft: Object.hasOwn(row.definitions, s.code),
      })),
    };
  });
}

/**
 * Keeps one finished call's answers on the draft, so a run taken again sends that call no more. Only for the draft's
 * own running task: false when it is not running under that task any more.
 */
export async function keepResectionAnswers(
  tx: Tx,
  brainId: string,
  id: string,
  taskId: string,
  answers: Record<string, string>,
): Promise<boolean> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query(
      `update resection set answers = answers || $4::jsonb
        where brain_id = $1 and id = $2 and state = 'running' and task_id = $3 returning 1`,
      [brainId, id, taskId, JSON.stringify(answers)],
    );
    return rows.length > 0;
  });
}

/** The live facts of the Brain, the same level together, oldest first: the order the run reads them in. */
export async function resectionFacts(tx: Tx, brainId: string): Promise<ResectionFact[]> {
  return inBrain(tx, brainId, () =>
    tx.query<ResectionFact>(
      `select id::text, section_code as section, body, sensitivity::int as level
         from claim where brain_id = $1 and state = 'live'
        order by sensitivity, created_at, id`,
      [brainId],
    ),
  );
}

/**
 * The run's end, in one piece of work: the set of moves, what it read, and the draft `ready`. Only for the draft's
 * own running task: "gone" when it is not running under that task any more (nothing is written).
 */
export async function finishResection(
  tx: Tx,
  brainId: string,
  id: string,
  taskId: string,
  read: {
    seen: number;
    skipped: number;
    before: Record<string, number>;
    moves: ResectionMoveIn[];
  },
): Promise<"ok" | "gone"> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<{ ok: boolean }>(
      `select true as ok from resection where brain_id = $1 and id = $2 and state = 'running' and task_id = $3
        for update`,
      [brainId, id, taskId],
    );
    if (!rows[0]) return "gone" as const;
    if (read.moves.length > 0) {
      await tx.query(
        `insert into resection_move (brain_id, resection_id, claim_id, n, from_code, to_code)
         select $1, $2, m.claim_id, m.n, m.from_code, m.to_code
           from unnest($3::uuid[], $4::int[], $5::text[], $6::text[]) as m (claim_id, n, from_code, to_code)`,
        [
          brainId,
          id,
          read.moves.map((m) => m.claimId),
          read.moves.map((m) => m.n),
          read.moves.map((m) => m.from),
          read.moves.map((m) => m.to),
        ],
      );
    }
    await tx.query(
      `update resection set state = 'ready', seen = $3, skipped = $4, moves = $5, before_counts = $6::jsonb,
              ready_at = now()
        where brain_id = $1 and id = $2`,
      [brainId, id, read.seen, read.skipped, read.moves.length, JSON.stringify(read.before)],
    );
    return "ok" as const;
  });
}

/** The run ended with no set: the draft is `failed` (a new draft is needed). Only for its own running task. */
export async function failResection(
  tx: Tx,
  brainId: string,
  id: string,
  taskId: string,
): Promise<void> {
  await inBrain(tx, brainId, () =>
    tx.query(
      `update resection set state = 'failed'
        where brain_id = $1 and id = $2 and state = 'running' and task_id = $3`,
      [brainId, id, taskId],
    ),
  );
}

/**
 * Would the next step be refused because the definitions moved? A draft, running or ready set: when sections_version
 * is no longer based_on (Önizle, Uygula). An applied set: when it moved past the apply's raise (Geri al). Otherwise
 * there is no next step.
 */
function staleOf(r: Row): boolean {
  if (r.state === "draft" || r.state === "running" || r.state === "ready")
    return r.based_on !== r.sections_version;
  if (r.state === "applied") return r.sections_version !== r.based_on + 1;
  return false;
}

function lineOf(r: Row): Omit<ResectionLine, "counts" | "examples" | "out_of_ours"> {
  return {
    id: r.id,
    state: r.state,
    definitions: r.definitions,
    based_on: r.based_on,
    sections_version: r.sections_version,
    stale: staleOf(r),
    facts: r.facts,
    est_usd: Number(r.est_usd),
    cost_usd: r.cost_usd === null ? null : Number(r.cost_usd),
    made_at: r.made_at,
    made_by: { id: r.by_id, name: r.by_name ?? "" },
    ready_at: r.ready_at,
    seen: r.seen,
    skipped: r.skipped,
    moves: r.moves,
    applied_at: r.applied_at,
    undone_at: r.undone_at,
    undo_until: r.state === "applied" && r.applied_at !== null ? undoUntil(r.applied_at) : null,
  };
}

type Example = {
  claim_id: string;
  short: string;
  body: string;
  from: string;
  to: string;
  source: { name: string; page: number | null } | null;
};

/**
 * An example's source, for "Kaynak: <name> · <page>. sayfa": the name the file came with (its newest upload), else the
 * record's title; the page of the fact's passage when it has one. Null for a fact that rests on no record.
 */
const SOURCE = `case when c.record_id is null then null else json_build_object(
    'name', coalesce((select u.name from upload u where u.brain_id = c.brain_id and u.record_id = c.record_id
                       order by u.made_at desc, u.id limit 1), r.title),
    'page', p.page) end`;
const SOURCE_JOINS = `left join record r on r.brain_id = c.brain_id and r.id = c.record_id
           left join passage p on p.brain_id = c.brain_id and p.id = c.passage_id`;

/**
 * One draft with its preview: per section the live facts the run read, the facts it would hold after the set, out of
 * it and into it, whether it is ours only and its lowest level, and its first ten moves out and first ten in; and the
 * first ten moves of all. Null: none.
 */
export async function readResection(
  tx: Tx,
  brainId: string,
  id: string,
): Promise<ResectionLine | null> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<Row>(`${ROW} and r.id = $2`, [brainId, id]);
    const row = rows[0];
    if (!row) return null;
    const base = lineOf(row);
    if (row.before_counts === null)
      return { ...base, counts: null, examples: [], out_of_ours: null };
    // Per section: moves out and in, and of those the moves out of ours only (H, F) into a section customers see,
    // which Uygula leaves where they are unless asked (S3.2).
    const flows = await tx.query<{
      code: string;
      out: number;
      in: number;
      held_out: number;
      held_in: number;
    }>(
      `with m as (
         select m.from_code, m.to_code, case when ${OUT_OF_OURS} then 1 else 0 end as g
           from resection_move m where m.brain_id = $1 and m.resection_id = $2)
       select code, sum(o)::int as out, sum(i)::int as in, sum(ho)::int as held_out, sum(hi)::int as held_in
         from (select from_code as code, 1 as o, 0 as i, g as ho, 0 as hi from m
               union all
               select to_code, 0, 1, 0, g from m) f
        group by code`,
      [brainId, id],
    );
    const flow = new Map(flows.map((f) => [f.code, f]));
    const floors = await tx.query<{ code: string; floor: number }>(
      `select s.code, s.sensitivity_floor::int as floor
         from section s join brain b on b.kind = s.brain_kind where b.id = $1`,
      [brainId],
    );
    const floor = new Map(floors.map((f) => [f.code, f.floor]));
    // The first ten moves out of each section and the first ten into it, in the order the run read the facts.
    const sides = await tx.query<Example & { way: "out" | "in"; code: string }>(
      `with m as (
         select m.n, m.claim_id::text, c.short, c.body, m.from_code, m.to_code, ${SOURCE} as source,
                row_number() over (partition by m.from_code order by m.n) as o,
                row_number() over (partition by m.to_code order by m.n) as i
           from resection_move m join claim c on c.brain_id = m.brain_id and c.id = m.claim_id
           ${SOURCE_JOINS}
          where m.brain_id = $1 and m.resection_id = $2)
       select 'out' as way, from_code as code, claim_id, short, body, from_code as "from", to_code as "to", source, n
         from m where o <= $3
       union all
       select 'in', to_code, claim_id, short, body, from_code, to_code, source, n from m where i <= $3
       order by n`,
      [brainId, id, RESECTION_EXAMPLES],
    );
    const pick = (way: "out" | "in", code: string): Example[] =>
      sides
        .filter((e) => e.way === way && e.code === code)
        .map(({ claim_id, short, body, from, to, source }) => ({
          claim_id,
          short,
          body,
          from,
          to,
          source,
        }));
    const view = await brainSections(tx, brainId);
    const counts = view.sections.map((s) => {
      const before = row.before_counts?.[s.code] ?? 0;
      const f = flow.get(s.code);
      const out = f?.out ?? 0;
      const into = f?.in ?? 0;
      const heldOut = f?.held_out ?? 0;
      const heldIn = f?.held_in ?? 0;
      return {
        code: s.code,
        name: s.name,
        color: s.color,
        us_only: s.us_only,
        floor: floor.get(s.code) ?? 1,
        before,
        after: before - out + into,
        after_default: before - (out - heldOut) + (into - heldIn),
        out,
        in: into,
        examples_out: pick("out", s.code),
        examples_in: pick("in", s.code),
      };
    });
    const examples = await tx.query<Example>(
      `select m.claim_id::text, c.short, c.body, m.from_code as "from", m.to_code as "to", ${SOURCE} as source
         from resection_move m join claim c on c.brain_id = m.brain_id and c.id = m.claim_id
         ${SOURCE_JOINS}
        where m.brain_id = $1 and m.resection_id = $2
        order by m.n limit $3`,
      [brainId, id, RESECTION_EXAMPLES],
    );
    const ours = await tx.query<Example & { total: number }>(
      `select m.claim_id::text, c.short, c.body, m.from_code as "from", m.to_code as "to", ${SOURCE} as source,
              count(*) over ()::int as total
         from resection_move m join claim c on c.brain_id = m.brain_id and c.id = m.claim_id
         ${SOURCE_JOINS}
        where m.brain_id = $1 and m.resection_id = $2 and ${OUT_OF_OURS}
        order by m.n limit $3`,
      [brainId, id, RESECTION_EXAMPLES],
    );
    const out_of_ours = {
      count: ours[0]?.total ?? 0,
      customer_sees: true as const,
      examples: ours
        .slice(0, RESECTION_EXAMPLES)
        .map(({ claim_id, short, body, from, to, source }) => ({
          claim_id,
          short,
          body,
          from,
          to,
          source,
        })),
    };
    return { ...base, counts, examples, out_of_ours };
  });
}

/** The Brain's newest drafts, without counts or examples. */
export async function listResections(
  tx: Tx,
  brainId: string,
): Promise<
  (Omit<ResectionLine, "counts" | "examples" | "definitions" | "out_of_ours"> & {
    codes: string[];
  })[]
> {
  return inBrain(tx, brainId, async () => {
    const rows = await tx.query<Row>(`${ROW} order by r.made_at desc, r.id limit $2`, [
      brainId,
      RESECTIONS_SHOWN,
    ]);
    return rows.map((r) => {
      const { definitions, ...line } = lineOf(r);
      return { ...line, codes: Object.keys(definitions).sort() };
    });
  });
}

// ---------- S3.2 "Uygula" and "Geri al" ----------

/** The last moment an applied set can be undone: RESECTION_UNDO_DAYS after it was applied. */
export function undoUntil(appliedAt: string | Date): string {
  const at = new Date(appliedAt);
  return new Date(at.getTime() + RESECTION_UNDO_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

/** What an undo needs and the facts no longer hold (resection.undo). */
type UndoNeeds = {
  /** Each changed section's own definition before the apply; null: the kind's. */
  definitions: Record<string, string | null>;
  /** The facts whose room mark the apply took off. */
  room: string[];
  /** Whether the moves out of ours only (H, F) into a section customers see were applied too. */
  out_of_ours: boolean;
};

/**
 * The moves of a set an apply makes, in a fixed piece of SQL: $1 the Brain, $2 the draft, $3 whether the moves out of
 * a section that is ours only into one that is not (customers would see those facts) are in. They are left out unless
 * a founder asks for them on purpose.
 */
const APPLIED_MOVES = `
  select m.claim_id, m.from_code, m.to_code
    from resection_move m
    join brain b on b.id = m.brain_id
    join section sf on sf.brain_kind = b.kind and sf.code = m.from_code
    join section st on st.brain_kind = b.kind and st.code = m.to_code
   where m.brain_id = $1 and m.resection_id = $2
     and ($3::boolean or not (sf.us_only and not st.us_only))`;

/** A move out of a section that is ours only into one customers see, as a condition on resection_move m. */
const OUT_OF_OURS = `exists (
  select from brain b
    join section sf on sf.brain_kind = b.kind and sf.code = m.from_code
    join section st on st.brain_kind = b.kind and st.code = m.to_code
   where b.id = m.brain_id and sf.us_only and not st.us_only)`;

/** Thrown inside the apply when the set moved under it: the piece of work rolls back, and the answer is set_changed. */
export class SetChanged extends Error {
  constructor() {
    super("the set changed during the apply");
    this.name = "SetChanged";
  }
}

export type ApplyRefusal =
  | "not_found"
  /** Not a ready set: still a draft, running, failed, dropped, or applied already. */
  | "not_ready"
  /** The Brain's definitions changed since the draft (sections_version is not based_on). */
  | "stale"
  /** The set is not the one previewed: a fact of it went, left `live`, or is no longer in the section it was read in. */
  | "set_changed"
  | "copy_failed";

/**
 * Before the copy: is this a ready set that can still be applied as previewed? The same checks run again, under the
 * Brain's lock, in the apply itself.
 */
async function applyCheck(
  tx: Tx,
  brainId: string,
  id: string,
  lock: boolean,
): Promise<{ definitions: Record<string, string>; basedOn: number } | ApplyRefusal> {
  if (lock) await lockBrain(tx, brainId);
  const rows = await tx.query<{
    state: string;
    based_on: number;
    moves: number | null;
    definitions: Record<string, string>;
    v: number;
  }>(
    `select r.state, r.based_on, r.moves, r.definitions, b.sections_version as v
       from resection r join brain b on b.id = r.brain_id
      where r.brain_id = $1 and r.id = $2 for update of r`,
    [brainId, id],
  );
  const row = rows[0];
  if (!row) return "not_found";
  if (row.state !== "ready") return "not_ready";
  if (row.v !== row.based_on) return "stale";
  // Every move the preview wrote is still there, and its fact is live in the section the run read it in. The facts
  // are locked until the end of this piece of work, so no other writer moves one between this check and the apply.
  const set = await tx.query<{ same: boolean }>(
    `select (c.state = 'live' and c.section_code = m.from_code) as same
       from resection_move m join claim c on c.brain_id = m.brain_id and c.id = m.claim_id
      where m.brain_id = $1 and m.resection_id = $2
      order by c.id
        for update of c`,
    [brainId, id],
  );
  if (set.length !== row.moves || set.some((r) => !r.same)) return "set_changed";
  return { definitions: row.definitions, basedOn: row.based_on };
}

/** "Uygula" before the copy is made: the checks only. Nothing changes. */
export async function checkApplyResection(
  tx: Tx,
  brainId: string,
  id: string,
): Promise<"ok" | ApplyRefusal> {
  return inBrain(tx, brainId, async () => {
    const got = await applyCheck(tx, brainId, id, false);
    return typeof got === "string" ? got : "ok";
  });
}

export type Applied = { moved: number; sectionsVersion: number };

/**
 * "Uygula" (plan 6, S3.2), in one piece of work, after the copy (data/index.ts makes it first): moves every fact of
 * the previewed set to its new section, exactly that set; writes the draft's definitions into brain_section; raises
 * sections_version once; the draft `applied`, with what an undo needs; one Geçmiş line. Refused, nothing changes.
 *
 * Moves out of ours only. A move out of a section that is ours only (H, F) into one customers see is left where it
 * is unless `includeOutOfOurs` (a founder ticked it on purpose); the undo then leaves it too.
 *
 * Levels and the room. A fact's level is the database's (claim_level): moved into a section whose floor is 3 (P), it
 * is level 3. A fact moved into a section that is ours only (H, F) or has a floor above 2 loses its room mark: ours
 * only. So does a fact that a share link of this Brain (any not revoked) would read in its new section and not in its
 * old one, so no share link reads more than before. The facts that lost their mark are kept for the undo.
 *
 * Section summaries: no job writes section summaries today (section_summary stays unused, data.md): none is queued.
 */
export async function applyResection(
  tx: Tx,
  brainId: string,
  id: string,
  personId: string,
  now: Date,
  copyId: string,
  includeOutOfOurs = false,
): Promise<Applied | ApplyRefusal> {
  return inBrain(tx, brainId, async () => {
    const ok = await applyCheck(tx, brainId, id, true);
    if (typeof ok === "string") return ok;
    // The facts that lose their room mark: see above. A link's readable sections are those it lists that are not ours
    // only and have a floor of 2 or lower (share_sections()).
    const dropped = await tx.query<{ id: string }>(
      `with m as (
         select m.claim_id, m.from_code, m.to_code
           from (${APPLIED_MOVES}) m join claim c on c.brain_id = $1 and c.id = m.claim_id
          where c.seen_by = 'room'),
       s as (
         select s.code, (not s.us_only and s.sensitivity_floor <= 2) as open
           from section s join brain b on b.kind = s.brain_kind where b.id = $1)
       select m.claim_id::text as id from m join s t on t.code = m.to_code join s f on f.code = m.from_code
        where not t.open
           or exists (select from share_link l
                       where l.brain_id = $1 and l.revoked_at is null
                         and m.to_code = any (l.sections) and not (f.open and m.from_code = any (l.sections)))`,
      [brainId, id, includeOutOfOurs],
    );
    const room = dropped.map((d) => d.id);
    const moved = await tx.query(
      `update claim c set section_code = m.to_code,
              seen_by = case when c.id = any ($4::uuid[]) then 'us' else c.seen_by end
         from (${APPLIED_MOVES}) m
        where c.brain_id = $1 and c.id = m.claim_id and c.section_code = m.from_code and c.state = 'live'
       returning c.id`,
      [brainId, id, includeOutOfOurs, room],
    );
    // The facts are locked since the check, so this holds; if it ever does not, nothing of the apply stays.
    const meant = await tx.query<{ n: number }>(
      `select count(*)::int as n from (${APPLIED_MOVES}) m`,
      [brainId, id, includeOutOfOurs],
    );
    if (moved.length !== (meant[0]?.n ?? -1)) throw new SetChanged();
    const held = await tx.query<{ n: number }>(
      `select count(*)::int as n from resection_move m
        where m.brain_id = $1 and m.resection_id = $2 and ${OUT_OF_OURS}`,
      [brainId, id],
    );
    const outOfOurs = held[0]?.n ?? 0;
    const before = await writeDefinitions(tx, brainId, ok.definitions, personId);
    const version = await raiseSectionsVersion(tx, brainId);
    const undo: UndoNeeds = { definitions: before, room, out_of_ours: includeOutOfOurs };
    await tx.query(
      `update resection set state = 'applied', applied_at = $3, undo = $4::jsonb
        where brain_id = $1 and id = $2`,
      [brainId, id, now, JSON.stringify(undo)],
    );
    const flows = await sectionFlows(tx, brainId, id, includeOutOfOurs);
    // Codes, counts and ids only: never a Brain's name, a definition or a fact's words. A customer never sees a
    // "setting" line (routes/history.ts, CUSTOMER_KINDS), and each section is named by `section_code`, which their
    // scrub drops for H and F (auth/face.ts).
    await writeHistory(tx, {
      brainId,
      kind: "setting",
      act: RESECTION_APPLY_ACT,
      personId,
      target: Object.keys(ok.definitions).sort().join(", "),
      source: "brain_section",
      sourceId: id,
      detail: {
        resection_id: id,
        copy_id: copyId,
        codes: Object.keys(ok.definitions).sort(),
        moved: moved.length,
        room_off: room.length,
        // The moves out of ours only that were made, and those left where they were.
        out_of_ours: includeOutOfOurs ? outOfOurs : 0,
        out_of_ours_left: includeOutOfOurs ? 0 : outOfOurs,
        sections: flows,
        sections_version: { from: ok.basedOn, to: version },
        undo_until: undoUntil(now),
      },
    });
    await writeAudit(tx, personId, "brain.resection_apply", `brain:${brainId}`, {
      resection: id,
      moved: moved.length,
    });
    return { moved: moved.length, sectionsVersion: version };
  });
}

/** Per section of the set: how many facts it moves out and in. */
async function sectionFlows(
  tx: Tx,
  brainId: string,
  id: string,
  includeOutOfOurs: boolean,
): Promise<{ section_code: string; out: number; in: number }[]> {
  return tx.query<{ section_code: string; out: number; in: number }>(
    `with m as (${APPLIED_MOVES})
     select code as section_code, sum(o)::int as out, sum(i)::int as in from (
       select from_code as code, 1 as o, 0 as i from m
       union all
       select to_code, 0, 1 from m) f
      group by code order by code`,
    [brainId, id, includeOutOfOurs],
  );
}

export type UndoRefusal =
  | "not_found"
  /** Not an applied set: never applied, or undone already. */
  | "not_applied"
  /** Applied more than RESECTION_UNDO_DAYS ago. */
  | "undo_expired"
  /** The Brain's definitions changed again after the apply: undoing would undo that change too. */
  | "stale";

export type Undone = { movedBack: number; left: number; sectionsVersion: number };

/**
 * "Geri al" (plan 6, S3.2), for RESECTION_UNDO_DAYS after the apply, in one piece of work: every fact of the set that
 * is still in the section the apply put it in (and may still carry its room mark) goes back to the section it came from, with its room mark when the
 * apply took it off (its level is the database's, so it is what it was); the sections' own definitions are what they
 * were; sections_version goes up again; the draft `undone`; one Geçmiş line. A fact moved again since, or one whose
 * old room mark it may no longer carry, stays where it is, counted as `left`. Refused when the definitions changed again after the apply (stale).
 */
export async function undoResection(
  tx: Tx,
  brainId: string,
  id: string,
  personId: string,
  now: Date,
): Promise<Undone | UndoRefusal> {
  return inBrain(tx, brainId, async () => {
    await lockBrain(tx, brainId);
    const rows = await tx.query<{
      state: string;
      based_on: number;
      applied_at: Date | null;
      undo: UndoNeeds | null;
      moves: number | null;
      v: number;
    }>(
      `select r.state, r.based_on, r.applied_at, r.undo, r.moves, b.sections_version as v
         from resection r join brain b on b.id = r.brain_id
        where r.brain_id = $1 and r.id = $2 for update of r`,
      [brainId, id],
    );
    const row = rows[0];
    if (!row) return "not_found" as const;
    if (row.state !== "applied" || row.applied_at === null || row.undo === null)
      return "not_applied" as const;
    if (now.getTime() > new Date(undoUntil(row.applied_at)).getTime())
      return "undo_expired" as const;
    // The apply raised the version once from based_on. Anything past that is a later change of definitions.
    if (row.v !== row.based_on + 1) return "stale" as const;
    // Only the moves the apply made: the moves out of ours only stay out when the apply left them out.
    const included = row.undo.out_of_ours === true;
    const back = await tx.query(
      `update claim c set section_code = m.from_code,
              seen_by = case when c.id = any ($4::uuid[]) then 'room' else c.seen_by end
         from (${APPLIED_MOVES}) m
        where c.brain_id = $1 and c.id = m.claim_id and c.section_code = m.to_code
          -- A fact that had a room mark and may no longer have one (its kind is now a guess, an idea or an
          -- objection: claim_ours_not_for_room) stays where it is, counted as left.
          and not (c.id = any ($4::uuid[]) and c.kind in ('guess', 'idea', 'objection'))
       returning c.id`,
      [brainId, id, included, row.undo.room],
    );
    const all = await tx.query<{ n: number }>(
      `select count(*)::int as n from (${APPLIED_MOVES}) m`,
      [brainId, id, included],
    );
    const left = (all[0]?.n ?? 0) - back.length;
    await writeDefinitions(tx, brainId, row.undo.definitions, personId);
    const version = await raiseSectionsVersion(tx, brainId);
    await tx.query(
      "update resection set state = 'undone', undone_at = $3 where brain_id = $1 and id = $2",
      [brainId, id, now],
    );
    const codes = Object.keys(row.undo.definitions).sort();
    await writeHistory(tx, {
      brainId,
      kind: "setting",
      act: RESECTION_UNDO_ACT,
      personId,
      target: codes.join(", "),
      source: "brain_section",
      sourceId: id,
      detail: {
        resection_id: id,
        codes,
        moved_back: back.length,
        left,
        sections_version: { from: row.v, to: version },
      },
    });
    await writeAudit(tx, personId, "brain.resection_undo", `brain:${brainId}`, {
      resection: id,
      moved_back: back.length,
    });
    return { movedBack: back.length, left, sectionsVersion: version };
  });
}
