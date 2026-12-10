// Contract line C3 (10 Dec 2026): a person's acts on one fact (Onayla, Yanlış, Eski, Başka konuya taşı), each kept
// in claim_act with the values it changed, and Geri al (claim_act_undo). api.md, "Acts on a fact".
//
// Every call names its Brain first (inBrain), so the seal holds; the fact is read at the asker's view (level and
// areas), as the sheet reads it. The order of a piece of work that touches a fact is the one ties.ts gives: the open
// Bekleyen items first, then the fact. SQL takes parameters only.

import {
  type BrainLife,
  CLAIM_ACTS_MAX,
  type ClaimActBody,
  type ClaimActView,
  isClosedLife,
  THING_KINDS_PERSON,
} from "@hq/contracts";
import type { AskerView } from "./answer.js";
import { askedAsOf } from "./ask.js";
import { writeAudit } from "./audit.js";
import { lockOpenItems } from "./ties.js";
import { inBrain, type Tx } from "./tx.js";

export type ActRefusal =
  | "archived"
  | "own_fact"
  | "not_live"
  | "in_queue"
  | "no_change"
  | "bad_date";
export type UndoRefusal = "archived" | "not_undoable";

/** What Yanlış writes in `retired_reason`, per reason that rejects the fact. */
export const WRONG_RETIRED = { misread: "wrong_misread", source_wrong: "wrong_source" } as const;

type Brain = { id: string; life: BrainLife };

/** The fact as an act reads and writes it. */
type Fact = {
  id: string;
  state: string;
  trust: "draft" | "checked" | "confirmed";
  created_by: string | null;
  /** The agent that wrote it; set means an agent's fact, never confirmed by its writer (0047). */
  worker: string | null;
  confirmed_by: string | null;
  confirmed_at: string | null;
  true_from: string | null;
  true_to: string | null;
  date_basis: string | null;
  retired_reason: string | null;
  about_id: string | null;
};

/** One act row with the names the view needs. */
type ActRow = {
  id: string;
  act: ClaimActView["act"];
  reason: ClaimActView["reason"];
  true_to: string | null;
  from_thing: string | null;
  to_thing: string | null;
  by_person: string;
  by_name: string | null;
  at: string;
  /** `at` to the microsecond: Onayla writes the same moment as the fact's confirmed_at. */
  at_us: string;
  undone_by: string | null;
  undone_name: string | null;
  undone_at: string | null;
};

async function brainOf(tx: Tx, slug: string): Promise<Brain | null> {
  const rows = await tx.query<Brain>("select id::text, life from brain where slug = $1", [slug]);
  return rows[0] ?? null;
}

const FACT_COLUMNS = `c.id::text, c.state, c.trust, c.created_by::text, c.worker, c.confirmed_by::text,
  to_char(c.confirmed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as confirmed_at,
  to_char(c.true_from, 'YYYY-MM-DD') as true_from, to_char(c.true_to, 'YYYY-MM-DD') as true_to,
  c.date_basis, c.retired_reason, c.about_id::text`;

/** The fact the asker may see, locked when `lock`; null when there is none. */
async function factOf(
  tx: Tx,
  brainId: string,
  id: string,
  v: AskerView,
  lock: boolean,
): Promise<Fact | null> {
  const rows = await tx.query<Fact>(
    `select ${FACT_COLUMNS} from claim c
      where c.brain_id = $1 and c.id = $2 and c.sensitivity <= $3 and c.section_code = any($4::text[])
      ${lock ? "for update" : ""}`,
    [brainId, id, v.level, v.sections],
  );
  return rows[0] ?? null;
}

/** Today in the database's own day (the same day `true_to` is compared with on the Map). */
async function today(tx: Tx): Promise<string> {
  const rows = await tx.query<{ d: string }>("select to_char(current_date, 'YYYY-MM-DD') as d");
  return rows[0]?.d ?? "";
}

/** Whether the fact still holds what the act wrote (nothing changed it since), so Geri al may put it back. */
export function stillHolds(
  act: Pick<ActRow, "act" | "reason" | "true_to" | "to_thing" | "by_person" | "at_us">,
  fact: Pick<
    Fact,
    | "state"
    | "trust"
    | "confirmed_by"
    | "confirmed_at"
    | "true_to"
    | "date_basis"
    | "retired_reason"
    | "about_id"
  >,
): boolean {
  switch (act.act) {
    case "confirm":
      // The confirmation is still this act's own: same person, same moment, the fact still live.
      return (
        fact.state === "live" &&
        fact.trust === "confirmed" &&
        fact.confirmed_by === act.by_person &&
        fact.confirmed_at === act.at_us
      );
    case "wrong":
      if (act.reason === "no_longer_true") {
        return (
          fact.state === "live" && fact.true_to === act.true_to && fact.date_basis === "stated"
        );
      }
      return (
        fact.state === "rejected" &&
        fact.retired_reason ===
          WRONG_RETIRED[act.reason === "source_wrong" ? "source_wrong" : "misread"]
      );
    case "close":
      return fact.state === "live" && fact.true_to === act.true_to && fact.date_basis === "stated";
    case "move":
      return fact.state === "live" && fact.about_id === act.to_thing;
  }
}

const ACT_SELECT = `select a.id::text, a.act, a.reason, to_char(a.true_to, 'YYYY-MM-DD') as true_to,
    a.from_thing::text, a.to_thing::text, a.by_person::text, p.name as by_name,
    to_char(a.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at,
    to_char(a.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at_us,
    u.by_person::text as undone_by, up.name as undone_name,
    to_char(u.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as undone_at
  from claim_act a
  left join person p on p.id = a.by_person
  left join claim_act_undo u on u.brain_id = a.brain_id and u.act_id = a.id
  left join person up on up.id = u.by_person`;

/** The acts of a fact, newest first, at most `limit`. */
async function actsOf(tx: Tx, brainId: string, claimId: string, limit: number): Promise<ActRow[]> {
  return tx.query<ActRow>(
    `${ACT_SELECT} where a.brain_id = $1 and a.claim_id = $2 order by a.at desc, a.id desc limit $3`,
    [brainId, claimId, limit],
  );
}

/** The newest act of a fact that is not undone, or null. Ties on `at` (one piece of work) go to the larger id. */
async function newestOpenAct(tx: Tx, brainId: string, claimId: string): Promise<ActRow | null> {
  const rows = await tx.query<ActRow>(
    `${ACT_SELECT} where a.brain_id = $1 and a.claim_id = $2 and u.act_id is null
      order by a.at desc, a.id desc limit 1`,
    [brainId, claimId],
  );
  return rows[0] ?? null;
}

/** The names of the things the acts name, only those the asker may see. */
async function thingNames(
  tx: Tx,
  brainId: string,
  ids: string[],
  v: AskerView,
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.query<{
    id: string;
    name: string;
    kind: string;
    sensitivity: number;
    section_code: string;
  }>(
    `select t.id::text, t.name, t.kind, t.sensitivity, t.section_code from thing t
      where t.brain_id = $1 and t.id = any($2::uuid[])`,
    [brainId, [...new Set(ids)]],
  );
  const seen = rows.filter((t) => thingSeen(t, v));
  return new Map(seen.map((t) => [t.id, t.name]));
}

/** A thing the asker may see: its level, its area, and a person thing only from level 3 (as sheets.ts). */
function thingSeen(
  t: { sensitivity: number; section_code: string; kind: string },
  v: AskerView,
): boolean {
  if (t.sensitivity > v.level || !v.sections.includes(t.section_code)) return false;
  return !(THING_KINDS_PERSON as readonly string[]).includes(t.kind) || v.level >= 3;
}

function viewOfRows(
  rows: ActRow[],
  names: Map<string, string>,
  undoableId: string | null,
): ClaimActView[] {
  // A thing the asker may not see is not named at all: null, as a thing that is not there.
  const thing = (tid: string | null) => {
    const name = tid === null ? undefined : names.get(tid);
    return tid === null || name === undefined ? null : { id: tid, name };
  };
  return rows.map((r) => ({
    id: r.id,
    act: r.act,
    reason: r.reason,
    true_to: r.true_to,
    from_thing: thing(r.from_thing),
    to_thing: thing(r.to_thing),
    by: r.by_name === null ? null : { id: r.by_person, name: r.by_name },
    at: r.at,
    undone:
      r.undone_at === null
        ? null
        : {
            by:
              r.undone_by === null || r.undone_name === null
                ? null
                : { id: r.undone_by, name: r.undone_name },
            at: r.undone_at,
          },
    undoable: r.id === undoableId,
  }));
}

/** The one act Geri al may take back now, given the fact as it is. */
async function undoableOf(tx: Tx, brainId: string, fact: Fact): Promise<string | null> {
  const open = await newestOpenAct(tx, brainId, fact.id);
  if (open === null || !stillHolds(open, fact)) return null;
  if (
    (open.act === "confirm" || open.act === "wrong") &&
    (await openItems(tx, brainId, fact.id)) > 0
  )
    return null;
  // A copy that waits to replace the fact (a file moved to another area) carries its confirmation: undone here, the
  // copy would keep it with no act behind it (0047). Geri al waits until the move is decided.
  if (open.act === "confirm" && (await copiesCarrying(tx, brainId, fact.id)) > 0) return null;
  return open.id;
}

/** Copies that replace the fact, not retired, carrying its confirmation. */
async function copiesCarrying(tx: Tx, brainId: string, id: string): Promise<number> {
  const rows = await tx.query<{ n: number }>(
    `select count(*)::int as n from claim n join claim o on o.brain_id = n.brain_id and o.id = n.replaces
      where n.brain_id = $1 and n.replaces = $2 and n.state in ('proposed', 'live')
        and n.confirmed_by is not distinct from o.confirmed_by and n.confirmed_at is not distinct from o.confirmed_at`,
    [brainId, id],
  );
  return rows[0]?.n ?? 0;
}

/** An open session of this person, by the database's clock: the one the trigger asks for (0047). */
async function sessionOpen(tx: Tx, sessionId: string | null, personId: string): Promise<boolean> {
  if (sessionId === null) return false;
  const rows = await tx.query(
    `select 1 from session where id = $1::uuid and person_id = $2::uuid and ended_at is null
        and expires_at > clock_timestamp()`,
    [sessionId, personId],
  );
  return rows.length > 0;
}

/** Open Bekleyen items that name the fact, read after the fact's lock (a writer that added one has committed). */
async function openItems(tx: Tx, brainId: string, id: string): Promise<number> {
  const rows = await tx.query<{ n: number }>(
    `select count(*)::int as n from queue_item q
      where q.brain_id = $1 and q.state = 'open'
        and (q.claim_id = $2 or (q.kind = 'clash' and q.payload->'other_claim_ids' ? $2::text))`,
    [brainId, id],
  );
  return rows[0]?.n ?? 0;
}

async function oneView(
  tx: Tx,
  brainId: string,
  fact: Fact,
  actId: string,
  v: AskerView,
): Promise<ClaimActView> {
  const rows = await tx.query<ActRow>(`${ACT_SELECT} where a.brain_id = $1 and a.id = $2`, [
    brainId,
    actId,
  ]);
  const row = rows[0];
  if (!row) throw new Error("the act was not written");
  const names = await thingNames(
    tx,
    brainId,
    [row.from_thing, row.to_thing].filter((x): x is string => x !== null),
    v,
  );
  const [view] = viewOfRows([row], names, await undoableOf(tx, brainId, fact));
  if (!view) throw new Error("the act was not read");
  return view;
}

/**
 * One act on a fact: the fact changes, the act is kept with what it changed, one audit line. Answers null (no such
 * fact the asker may see, or no such thing to move it to) or a refusal.
 */
export async function actOnClaim(
  tx: Tx,
  slug: string,
  id: string,
  personId: string,
  /** The sign-in session the press came through; null for any path that is not a person's press on the screen. */
  sessionId: string | null,
  input: ClaimActBody,
  view: AskerView | null = null,
): Promise<{ act: ClaimActView } | null | ActRefusal> {
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  if (isClosedLife(brain.life)) return "archived";
  return inBrain(tx, brain.id, async () => {
    const v = view ?? (await askedAsOf(tx, brain.id));
    // The open items first, then the fact (ties.ts): the order every piece of work on a fact takes.
    const items = await lockOpenItems(tx, brain.id, [id]);
    const fact = await factOf(tx, brain.id, id, v, true);
    if (fact === null) return null;
    if (fact.state !== "live") return "not_live";
    // Onayla and Yanlış on a fact an open item names belong to Bekleyen, where that decision already lives.
    // Read again under the fact's lock: a writer that added an item while this one waited has committed by now.
    if (
      (input.act === "confirm" || input.act === "wrong") &&
      (items.length > 0 || (await openItems(tx, brain.id, id)) > 0)
    ) {
      return "in_queue";
    }

    let actId: string;
    if (input.act === "confirm") {
      // 0047: a person may confirm a fact they wrote, by their own press (a session); never a fact an agent wrote.
      // The database holds the same rule (claim_act_not_writer, claim_confirmer_not_writer).
      if (
        fact.created_by === personId &&
        (fact.worker !== null || !(await sessionOpen(tx, sessionId, personId)))
      )
        return "own_fact";
      if (fact.trust === "confirmed") return "no_change";
      actId = await addAct(tx, brain.id, id, personId, sessionId, {
        act: "confirm",
        before_trust: fact.trust,
      });
      await tx.query(
        `update claim set trust = 'confirmed', confirmed_by = $3::uuid,
                          confirmed_at = (select a.at from claim_act a where a.brain_id = $1 and a.id = $4)
          where brain_id = $1 and id = $2`,
        [brain.id, id, personId, actId],
      );
    } else if (input.act === "move") {
      const found = await tx.query<{
        id: string;
        name: string;
        kind: string;
        sensitivity: number;
        section_code: string;
      }>(
        `select t.id::text, t.name, t.kind, t.sensitivity, t.section_code from thing t
          where t.brain_id = $1 and t.id = $2 and t.merged_into is null`,
        [brain.id, input.thing_id],
      );
      const to = found[0];
      if (!to || !thingSeen(to, v)) return null;
      if (fact.about_id === to.id) return "no_change";
      actId = await addAct(tx, brain.id, id, personId, sessionId, {
        act: "move",
        before_state: "live",
        from_thing: fact.about_id,
        to_thing: to.id,
      });
      await tx.query("update claim set about_id = $3 where brain_id = $1 and id = $2", [
        brain.id,
        id,
        to.id,
      ]);
    } else if (
      input.act === "close" ||
      (input.act === "wrong" && input.reason === "no_longer_true")
    ) {
      const day = input.true_to;
      if ((fact.true_from !== null && day < fact.true_from) || day > (await today(tx)))
        return "bad_date";
      if (fact.true_to === day && fact.date_basis === "stated") return "no_change";
      actId = await addAct(tx, brain.id, id, personId, sessionId, {
        act: input.act,
        reason: input.act === "wrong" ? "no_longer_true" : null,
        true_to: day,
        before_state: "live",
        before_true_to: fact.true_to,
        before_date_basis: fact.date_basis,
      });
      await tx.query(
        "update claim set true_to = $3::date, date_basis = 'stated' where brain_id = $1 and id = $2",
        [brain.id, id, day],
      );
    } else {
      actId = await addAct(tx, brain.id, id, personId, sessionId, {
        act: "wrong",
        reason: input.reason,
        before_state: "live",
        before_retired_reason: fact.retired_reason,
      });
      await tx.query(
        "update claim set state = 'rejected', retired_reason = $3 where brain_id = $1 and id = $2",
        [brain.id, id, WRONG_RETIRED[input.reason]],
      );
    }
    await writeAudit(tx, personId, `claim.${input.act}`, `claim:${id}`, {
      act_id: actId,
      reason: "reason" in input ? input.reason : null,
    });
    const after = await factOf(tx, brain.id, id, v, false);
    if (after === null) throw new Error("the fact is gone");
    return { act: await oneView(tx, brain.id, after, actId, v) };
  });
}

type NewAct = {
  act: ClaimActView["act"];
  reason?: string | null;
  true_to?: string | null;
  from_thing?: string | null;
  to_thing?: string | null;
  before_trust?: string | null;
  before_state?: string | null;
  before_true_to?: string | null;
  before_date_basis?: string | null;
  before_retired_reason?: string | null;
};

async function addAct(
  tx: Tx,
  brainId: string,
  claimId: string,
  personId: string,
  sessionId: string | null,
  a: NewAct,
): Promise<string> {
  const rows = await tx.query<{ id: string }>(
    `insert into claim_act (brain_id, claim_id, act, reason, true_to, from_thing, to_thing, before_trust,
                            before_state, before_true_to, before_date_basis, before_retired_reason, by_person, at,
                            session_id)
     values ($1, $2, $3, $4, $5::date, $6, $7, $8, $9, $10::date, $11, $12, $13, clock_timestamp(), $14::uuid)
     returning id::text`,
    [
      brainId,
      claimId,
      a.act,
      a.reason ?? null,
      a.true_to ?? null,
      a.from_thing ?? null,
      a.to_thing ?? null,
      a.before_trust ?? null,
      a.before_state ?? null,
      a.before_true_to ?? null,
      a.before_date_basis ?? null,
      a.before_retired_reason ?? null,
      personId,
      sessionId,
    ],
  );
  const row = rows[0];
  if (!row) throw new Error("the act was not written");
  return row.id;
}

/**
 * Geri al: the newest act on the fact that is not undone, while the fact still holds what it wrote. The values it
 * changed go back, an undo row and an audit line are written. Answers null (no such fact or act) or a refusal.
 */
export async function undoClaimAct(
  tx: Tx,
  slug: string,
  id: string,
  actId: string,
  personId: string,
  view: AskerView | null = null,
): Promise<{ act: ClaimActView } | null | UndoRefusal> {
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  if (isClosedLife(brain.life)) return "archived";
  return inBrain(tx, brain.id, async () => {
    const v = view ?? (await askedAsOf(tx, brain.id));
    await lockOpenItems(tx, brain.id, [id]);
    const fact = await factOf(tx, brain.id, id, v, true);
    if (fact === null) return null;
    const known = await tx.query<{ id: string }>(
      "select id::text from claim_act where brain_id = $1 and id = $2 and claim_id = $3",
      [brain.id, actId, id],
    );
    if (known.length === 0) return null;
    const open = await newestOpenAct(tx, brain.id, id);
    // The act's `at` is written after the fact's lock (clock_timestamp), so the newest act is the last one written.
    if (open === null || open.id !== actId || (await undoableOf(tx, brain.id, fact)) !== actId) {
      return "not_undoable";
    }
    const before = await tx.query<{
      before_trust: string | null;
      before_true_to: string | null;
      before_date_basis: string | null;
      before_retired_reason: string | null;
      from_thing: string | null;
    }>(
      `select before_trust, to_char(before_true_to, 'YYYY-MM-DD') as before_true_to, before_date_basis,
              before_retired_reason, from_thing::text
         from claim_act where brain_id = $1 and id = $2`,
      [brain.id, actId],
    );
    const b = before[0];
    if (!b) return null;
    switch (open.act) {
      case "confirm":
        await tx.query(
          `update claim set trust = $3, confirmed_by = null, confirmed_at = null where brain_id = $1 and id = $2`,
          [brain.id, id, b.before_trust],
        );
        break;
      case "move":
        await tx.query("update claim set about_id = $3 where brain_id = $1 and id = $2", [
          brain.id,
          id,
          b.from_thing,
        ]);
        break;
      case "close":
        await restoreDate(tx, brain.id, id, b);
        break;
      case "wrong":
        if (open.reason === "no_longer_true") await restoreDate(tx, brain.id, id, b);
        else
          await tx.query(
            "update claim set state = 'live', retired_reason = $3 where brain_id = $1 and id = $2",
            [brain.id, id, b.before_retired_reason],
          );
        break;
    }
    await tx.query("insert into claim_act_undo (brain_id, act_id, by_person) values ($1, $2, $3)", [
      brain.id,
      actId,
      personId,
    ]);
    await writeAudit(tx, personId, "claim.undo", `claim:${id}`, { act_id: actId, act: open.act });
    const after = await factOf(tx, brain.id, id, v, false);
    if (after === null) throw new Error("the fact is gone");
    return { act: await oneView(tx, brain.id, after, actId, v) };
  });
}

async function restoreDate(
  tx: Tx,
  brainId: string,
  id: string,
  b: { before_true_to: string | null; before_date_basis: string | null },
): Promise<void> {
  await tx.query(
    "update claim set true_to = $3::date, date_basis = $4 where brain_id = $1 and id = $2",
    [brainId, id, b.before_true_to, b.before_date_basis],
  );
}

/** GET claims/:id/acts: the fact's Geçmişi, newest first. Null when there is no such fact the asker may see. */
export async function claimActs(
  tx: Tx,
  slug: string,
  id: string,
  view: AskerView | null = null,
): Promise<{ acts: ClaimActView[] } | null> {
  const brain = await brainOf(tx, slug);
  if (brain === null) return null;
  return inBrain(tx, brain.id, async () => {
    const v = view ?? (await askedAsOf(tx, brain.id));
    const fact = await factOf(tx, brain.id, id, v, false);
    if (fact === null) return null;
    const rows = await actsOf(tx, brain.id, id, CLAIM_ACTS_MAX);
    const ids = rows
      .flatMap((r) => [r.from_thing, r.to_thing])
      .filter((x): x is string => x !== null);
    const names = await thingNames(tx, brain.id, ids, v);
    return { acts: viewOfRows(rows, names, await undoableOf(tx, brain.id, fact)) };
  });
}
