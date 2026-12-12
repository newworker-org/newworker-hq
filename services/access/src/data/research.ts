// Starting a research round and listing the rounds (docs/contracts/api.md, "Research rounds (C5)").
//
// A round is one task of the worker "research-plan" and kind "research", with no parent: the root
// (./rounds.ts). It starts here, in one piece of work under the month's lock: the note as a
// record, the card fields in brain.card, the root task with the depth's cap as its budget.

import {
  type BrainLife,
  CARD_GROUPS,
  type CardField,
  type CompanyCard,
  companyCard,
  isClosedLife,
  type RESEARCH_DEPTHS,
  type researchBody,
} from "@hq/contracts";
import type { z } from "zod";
import { writeAudit } from "./audit.js";
import { LockWaitEnded, lockTimedOut, MONTH_LOCK, type MonthWindow, monthSpend } from "./money.js";
import { ROUND_KIND, ROUND_WORKER } from "./rounds.js";
import { inBrain, type Tx } from "./tx.js";

type Depth = (typeof RESEARCH_DEPTHS)[number];
export type ResearchBody = z.infer<typeof researchBody>;

/** A note's passages are cut at this many characters (code points), as the record service cuts text. */
const NOTE_PASSAGE_CHARS = 4000;

export type StartedRound =
  | { kind: "started"; taskId: string; open?: true }
  | { kind: "not_found" }
  | { kind: "archived" }
  /** The stored card does not read as a company card: it is never replaced, so the round does not start. */
  | { kind: "card_unreadable" }
  | { kind: "no_room" };

const emptyCard = (): CompanyCard => ({
  title: null,
  tags: [],
  groups: CARD_GROUPS.map((key) => ({ key, fields: [] })),
  voice: null,
  for_us: [],
});

const same = (a: string, b: string) =>
  a.trim().toLocaleLowerCase("tr-TR") === b.trim().toLocaleLowerCase("tr");

/**
 * The card with these fields written in as ours. Null: there is no card yet, a new one starts.
 * Null is returned as "unreadable" (the string) when a card is stored that does not read as a
 * company card: it is never replaced, so a confirmed field in it is never lost.
 *
 * A label that matches a field in any group (trimmed, case folded) gets the value and the state
 * "ours", unless that field is confirmed: a confirmed field is never overwritten. Any other label
 * becomes a new field of the group "who". A null value, or a label that is empty once trimmed,
 * changes nothing. The stored JSON is changed in place, so a key this code does not know stays
 * as it is. W6 arranges the card.
 */
export function withOurFields(
  stored: unknown,
  fields: Record<string, string | null>,
): CompanyCard | "unreadable" {
  let card: CompanyCard;
  if (stored === null || stored === undefined) card = emptyCard();
  else if (companyCard.safeParse(stored).success) card = structuredClone(stored) as CompanyCard;
  else return "unreadable";
  for (const key of CARD_GROUPS) {
    if (!card.groups.some((g) => g.key === key)) card.groups.push({ key, fields: [] });
  }
  for (const [label, value] of Object.entries(fields)) {
    if (value === null || label.trim() === "") continue;
    let field: CardField | undefined;
    for (const group of card.groups) {
      field = group.fields.find((f) => same(f.label, label));
      if (field) break;
    }
    if (field) {
      if (field.state === "confirmed") continue;
      field.value = value;
      field.state = "ours";
      // A value our team typed rests on nobody's fact (contract line C4): the found value's list goes with it.
      delete field.claims;
      continue;
    }
    card.groups
      .find((g) => g.key === "who")
      ?.fields.push({ label: label.trim(), value, state: "ours" });
  }
  return card;
}

/** The open-round check of a start ($1 the Brain, $2 the round worker). A round waiting for a person is open. The scale test times this text. */
export const OPEN_ROUND_SQL = `select id::text from task
      where brain_id = $1 and worker = $2 and parent_id is null
        and state in ('queued', 'running', 'waiting', 'person')
      order by created_at desc limit 1`;

/**
 * Starts a round. Under the month's lock: the Brain is not archived, the month has room for the
 * depth's cap (money spent and held plus the cap does not pass the month's cap), then the note,
 * the card and the root task are written, all or none.
 */
export async function startRound(
  tx: Tx,
  slug: string,
  input: {
    body: ResearchBody;
    personId: string;
    month: MonthWindow;
    lockWaitMs: number;
  },
): Promise<StartedRound> {
  const brains = await tx.query<{ id: string; life: BrainLife }>(
    "select id::text, life from brain where slug = $1",
    [slug],
  );
  const brain = brains[0];
  if (!brain) return { kind: "not_found" };
  if (isClosedLife(brain.life)) return { kind: "archived" };
  const { depth } = input.body;

  await tx.query("select set_config('lock_timeout', $1, true)", [`${input.lockWaitMs}ms`]);
  try {
    await tx.query("select pg_advisory_xact_lock($1)", [MONTH_LOCK]);
  } catch (cause) {
    if (lockTimedOut(cause)) throw new LockWaitEnded("month", { cause });
    throw cause;
  }
  // A Brain runs one round at a time: while a root round task is open, its id is the answer and
  // nothing is written. Read under the month's lock, so a second start sees the first one's task.
  const open = await tx.query<{ id: string }>(OPEN_ROUND_SQL, [brain.id, ROUND_WORKER]);
  if (open[0]) return { kind: "started", taskId: open[0].id, open: true };

  const caps = await tx.query<{ usd: string }>("select usd::text from budget where scope = $1", [
    `run:${depth}`,
  ]);
  const cap = caps[0]?.usd;
  if (cap === undefined) throw new Error(`the budget table has no row "run:${depth}"`);
  const room = await monthSpend(tx, input.month);
  if (room.monthCapUsd === null) return { kind: "no_room" };
  const fits = await tx.query<{ fits: boolean }>(
    "select $1::numeric + $2::numeric <= $3::numeric as fits",
    [room.month, cap, room.monthCapUsd],
  );
  if (!fits[0]?.fits) return { kind: "no_room" };

  // The card is read under the same lock as it is written: two starts, or a start beside the close
  // of a round, each see the other's card and neither loses a field. A card that is stored and does
  // not read is never replaced: the round does not start, and nothing has been written yet.
  let newCard: CompanyCard | null = null;
  if (input.body.card !== undefined) {
    const held = await tx.query<{ card: unknown }>(
      "select card from brain where id = $1 for update",
      [brain.id],
    );
    const card = withOurFields(held[0]?.card ?? null, input.body.card);
    if (card === "unreadable") return { kind: "card_unreadable" };
    newCard = card;
  }

  // The note: a record of kind note, origin typed, level 2, its text in passages like any parsed text.
  let noteId: string | null = null;
  if (input.body.note !== undefined) {
    const made = await inBrain(tx, brain.id, () =>
      tx.query<{ id: string }>(
        `insert into record (brain_id, kind, origin, title, sensitivity, state, created_by)
         values ($1, 'note', 'typed', 'Araştırma notu', 2, 'parsed', $2) returning id::text`,
        [brain.id, input.personId],
      ),
    );
    noteId = made[0]?.id ?? null;
    if (noteId === null) throw new Error("the note was not written");
    const letters = Array.from(input.body.note);
    await inBrain(tx, brain.id, async () => {
      for (let at = 0, page = 1; at < letters.length; at += NOTE_PASSAGE_CHARS, page += 1) {
        const body = letters.slice(at, at + NOTE_PASSAGE_CHARS).join("");
        await tx.query(
          `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
           values ($1, $2, $3, $4, $5, $6, 2)`,
          [noteId, brain.id, page, at, at + Array.from(body).length, body],
        );
      }
    });
  }

  if (newCard !== null) {
    // R4.1 (0069): a card that adds a fact is read against it inside the seal, so the Brain is named.
    await inBrain(tx, brain.id, () =>
      tx.query("update brain set card = $2::jsonb where id = $1", [
        brain.id,
        JSON.stringify(newCard),
      ]),
    );
  }

  // Ids only in the input (data.md, rule 8). The root's budget is the round's cap, fixed from here on.
  const tasks = await tx.query<{ id: string }>(
    `insert into task (brain_id, worker, kind, trigger, asked_by, input, budget_usd, state)
     values ($1, $2, $3, 'ask', $4, $5::jsonb, $6::numeric, 'queued') returning id::text`,
    [
      brain.id,
      ROUND_WORKER,
      ROUND_KIND,
      input.personId,
      JSON.stringify({
        depth,
        note_record_id: noteId,
        make_deck: input.body.make_deck ?? false,
        ...(input.body.only ? { only: input.body.only } : {}),
      }),
      cap,
    ],
  );
  const taskId = tasks[0]?.id;
  if (!taskId) throw new Error("the round's task was not written");
  await writeAudit(tx, input.personId, "research.start", `task:${taskId}`, { depth });
  return { kind: "started", taskId };
}

/** How many rounds GET research lists. */
export const ROUNDS_LISTED = 20;

export type RoundLine = {
  taskId: string;
  depth: Depth;
  state: string;
  startedAt: Date;
  makeDeck: boolean;
  /** From the newest "checked" step: nothing is counted on load. Zeros before the first check. */
  asked: number;
  answered: number;
  pagesRead: number;
  newClaims: number;
  gapsLeft: number;
  /** R4.2: the questions the round ended without, looked for and not there, and blocked (table looked). */
  lookedNone: number;
  lookedBlocked: number;
  costUsd: string;
};

/** The newest rounds of the Brain with this slug, newest first, read by task_brain. Null: no such Brain. */
export async function listRounds(tx: Tx, slug: string): Promise<RoundLine[] | null> {
  const brains = await tx.query<{ id: string }>("select id::text from brain where slug = $1", [
    slug,
  ]);
  const brain = brains[0];
  if (!brain) return null;
  const roots = await tx.query<{
    id: string;
    state: string;
    created_at: Date;
    input: { depth?: Depth; make_deck?: boolean };
  }>(
    `select id::text, state, created_at, input from task
      where brain_id = $1 and worker = $2 and kind = $3 and parent_id is null
      order by created_at desc limit $4`,
    [brain.id, ROUND_WORKER, ROUND_KIND, ROUNDS_LISTED],
  );
  if (roots.length === 0) return [];
  const checked = await tx.query<{ task_id: string; message: Record<string, unknown> | null }>(
    `select distinct on (task_id) task_id::text, message from run_step
      where task_id = any($1::uuid[]) and verb = 'checked' and target ~ '^round pass [0-9]+$'
      order by task_id, n desc`,
    [roots.map((r) => r.id)],
  );
  const counts = new Map(checked.map((c) => [c.task_id, c.message ?? {}]));
  const looked = await inBrain(tx, brain.id, () =>
    tx.query<{ task_id: string; none: number; blocked: number }>(
      `select task_id::text, count(*) filter (where state = 'none')::int as none,
              count(*) filter (where state = 'blocked')::int as blocked
         from looked where brain_id = $1 and task_id = any($2::uuid[]) group by task_id`,
      [brain.id, roots.map((r) => r.id)],
    ),
  );
  const lookedOf = new Map(looked.map((l) => [l.task_id, l]));
  const num = (m: Record<string, unknown>, key: string) =>
    typeof m[key] === "number" ? (m[key] as number) : 0;
  return roots.map((r) => {
    const m = counts.get(r.id) ?? {};
    return {
      taskId: r.id,
      depth: r.input.depth ?? "light",
      state: r.state,
      startedAt: r.created_at,
      makeDeck: r.input.make_deck === true,
      asked: num(m, "asked"),
      answered: num(m, "answered"),
      pagesRead: num(m, "pages_read"),
      newClaims: num(m, "new_claims"),
      gapsLeft: num(m, "gaps_left"),
      lookedNone: lookedOf.get(r.id)?.none ?? 0,
      lookedBlocked: lookedOf.get(r.id)?.blocked ?? 0,
      costUsd: String(m.cost_usd ?? "0"),
    };
  });
}
