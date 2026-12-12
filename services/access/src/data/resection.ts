// The preview of a re-sort (plan 6, S3.1 "Önizle"; migration 0074; api.md, "A re-sort's preview").
//
// A person writes new definitions for one or more sections as a draft. Nothing live changes: brain_section and
// brain.sections_version stay. The draft is priced first (the live facts' count, the price of the job `read`). On
// "Önizle" one task of the worker `resection` reads the Brain's live facts once with the draft's definitions and
// writes the set of moves (fact, from, to) in one piece of work. Nothing live moves.
//
// S3.2 applies exactly this set: it reads resection_move, checks `based_on` against sections_version, and undoes from
// `from_code`. Every function names its Brain (inBrain). SQL takes parameters only.

import { RESECTION_EXAMPLES, type ResectionLine } from "@hq/contracts";
import type { PriceRow } from "../model/price.js";
import { type Area, type Estimate, FACT_CHARS, type FactStats } from "../work/resection-rules.js";
import { priceOn } from "./money.js";
import { brainSections } from "./sections.js";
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
};

const ROW = `
  select r.id::text, r.state, r.definitions, r.based_on, b.sections_version, r.facts, r.est_usd::text,
         (select sum(s.cost_usd)::text from run_step s where s.task_id = r.task_id) as cost_usd,
         r.task_id::text, to_json(r.made_at)#>>'{}' as made_at, r.made_by::text as by_id, p.name as by_name,
         to_json(r.ready_at)#>>'{}' as ready_at, r.seen, r.skipped, r.moves, r.before_counts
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

function lineOf(r: Row): Omit<ResectionLine, "counts" | "examples"> {
  return {
    id: r.id,
    state: r.state,
    definitions: r.definitions,
    based_on: r.based_on,
    sections_version: r.sections_version,
    stale: r.based_on !== r.sections_version,
    facts: r.facts,
    est_usd: Number(r.est_usd),
    cost_usd: r.cost_usd === null ? null : Number(r.cost_usd),
    made_at: r.made_at,
    made_by: { id: r.by_id, name: r.by_name ?? "" },
    ready_at: r.ready_at,
    seen: r.seen,
    skipped: r.skipped,
    moves: r.moves,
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
    if (row.before_counts === null) return { ...base, counts: null, examples: [] };
    const flows = await tx.query<{ code: string; out: number; in: number }>(
      `select code, sum(o)::int as out, sum(i)::int as in from (
         select from_code as code, 1 as o, 0 as i from resection_move where brain_id = $1 and resection_id = $2
         union all
         select to_code, 0, 1 from resection_move where brain_id = $1 and resection_id = $2) f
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
      return {
        code: s.code,
        name: s.name,
        color: s.color,
        us_only: s.us_only,
        floor: floor.get(s.code) ?? 1,
        before,
        after: before - out + into,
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
    return { ...base, counts, examples };
  });
}

/** The Brain's newest drafts, without counts or examples. */
export async function listResections(
  tx: Tx,
  brainId: string,
): Promise<(Omit<ResectionLine, "counts" | "examples" | "definitions"> & { codes: string[] })[]> {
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
