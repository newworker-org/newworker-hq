// Editing before anything is published (contracts/hub-ours-drafts.ts): every change is written into a draft, and no row the
// customer reads is touched. One row has at most one open draft; the database holds that for a row, this file for a new day,
// a new question and a new value, which name what they are about in `change`.

import type { HubOursEdit, hubOursEditBody } from "@hq/contracts";
import { rowsOf } from "../tx.js";
import { OursRefused, type OursTx } from "./tx.js";

type Edit = ReturnType<typeof hubOursEditBody.parse>;
type Object_ = HubOursEdit["object"];
type Change = Record<string, unknown>;
export type Draft = {
  id: string;
  object: Object_;
  object_id: string | null;
  change: Change;
  was: Change | null;
  state: "waiting" | "clashed";
};

const refuse = (word: ConstructorParameters<typeof OursRefused>[0]): never => {
  throw new OursRefused(word);
};
/** Two of us who write at once go one after the other, so that one row never gets two drafts. */
export const oneAtATime = (tx: OursTx) =>
  tx.query("select pg_advisory_xact_lock(hashtextextended('hub_draft:' || $1, 0))", [
    tx.customerId,
  ]);

const OPEN = "state in ('waiting', 'clashed')";
export const openDrafts = (tx: OursTx, where = "true", values: unknown[] = []) =>
  rowsOf<Draft>(
    tx,
    `select id, object, object_id, change, was, state from hub_draft where ${OPEN} and ${where} order by at, id`,
    values,
  );

async function begin(
  tx: OursTx,
  object: Object_,
  change: Change,
  of?: { id: string; was: Change },
) {
  const [made] = await tx.query<{ id: string }>(
    `insert into hub_draft (customer_id, object, object_id, change, was) values ($1, $2, $3, $4, $5) returning id::text`,
    [tx.customerId, object, of?.id, JSON.stringify(change), of && JSON.stringify(of.was)],
  );
  return made?.id as string;
}
async function rewrite(tx: OursTx, draft: Draft, change: Change, was: Change | null = draft.was) {
  await tx.query("update hub_draft set change = $2, was = $3, state = 'waiting' where id = $1", [
    draft.id,
    JSON.stringify(change),
    was && JSON.stringify(was),
  ]);
  return draft.id;
}
export const drop = (tx: OursTx, ids: string[]) =>
  tx.query(`update hub_draft set state = 'dropped' where id = any($1::uuid[]) and ${OPEN}`, [ids]);

// ---------- what stands there now, in the words of a change ----------
const before = (table: string, parent: string, there = "true") =>
  `(select p.id from ${table} p where p.${parent} = x.${parent} and p.ord < x.ord and ${there} order by p.ord desc limit 1) as after`;
const THERE = "p.removed_at is null";
const CLOSED = "s.state in ('done', 'dropped') as closed";
export const NOW = {
  stage: `select x.id, x.name, x.approver, x.state, x.reason, x.ready, x.state in ('done', 'dropped') as closed,
                 ${before("hub_stage", "product_id")} from hub_stage x`,
  delivery: `select x.id, x.name, x.state, x.line, x.link, false as removed, ${CLOSED}, ${before("hub_delivery", "stage_id", THERE)}
               from hub_delivery x join hub_stage s on s.id = x.stage_id and x.removed_at is null`,
  test: `select x.id, x.sentence, x.limit_value as limit, false as removed, null as result, ${CLOSED}, ${before("hub_test", "stage_id", THERE)},
                exists (select from hub_test_result r where r.test_id = x.id) as tried
           from hub_test x join hub_stage s on s.id = x.stage_id and x.removed_at is null`,
  stage_date: `select x.id, false as taken_back, false as closed from hub_stage_date x where x.state = 'asked'`,
  approval: `select x.id, false as taken_back, false as closed from hub_approval x where x.answer is null and x.taken_back_at is null`,
  system_access: `select x.id, x.until, false as closed from hub_system_access x where x.until is null`,
} as const;
export const isRow = (object: string): object is keyof typeof NOW => Object.hasOwn(NOW, object);

export type Now = Change & { id: string; closed: boolean; tried?: boolean };
/** What stands there now of these rows. One that is not in the answer is gone, or its question was answered. */
export const nowOf = (tx: OursTx, object: keyof typeof NOW, ids: string[]) =>
  rowsOf<Now>(tx, `select * from (${NOW[object]}) n where n.id = any($1::uuid[])`, [ids]);

export const same = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Writes a change of a row that is there. What is as it stands leaves the draft; an empty draft is dropped. */
async function changeRow(tx: OursTx, object: keyof typeof NOW, id: string, change: Change) {
  const [now] = await nowOf(tx, object, [id]);
  if (!now) return refuse("not_found");
  const keys = Object.keys(change);
  if (now.closed && keys.some((key) => key !== "after")) refuse("stage_closed");
  const words = ["sentence", "limit"].some((key) => key in change && !same(change[key], now[key]));
  if (now.tried && words) refuse("test_tried");
  if (
    object === "stage" &&
    now.state === "asked" &&
    ["planned", "working"].includes(`${change.state}`)
  )
    refuse("waits_for_answer");
  const [draft] = await openDrafts(tx, "object = $1 and object_id = $2", [object, id]);
  const next: Change = { ...draft?.change, ...change };
  const was: Change = { ...draft?.was };
  // What is written now was written over what stands there now.
  for (const key of keys) was[key] = now[key] ?? null;
  settle(object, next, was);
  for (const key of Object.keys(next)) {
    if (!same(next[key], now[key])) continue;
    delete next[key];
    delete was[key];
  }
  if (Object.keys(next).length === 0) {
    if (draft) await drop(tx, [draft.id]);
    return null;
  }
  return draft ? rewrite(tx, draft, next, was) : begin(tx, object, next, { id, was });
}

/** A stage that is given up says why, and one that is not has no reason. */
function settle(object: string, change: Change, was?: Change) {
  if (object !== "stage") return;
  if (change.state === "dropped") {
    if (!change.reason) refuse("reason_missing");
    return;
  }
  delete change.reason;
  if (was) delete was.reason;
}

const theirs = async (tx: OursTx, sql: string, id: unknown) => {
  if (id === undefined || id === null) return;
  if (!(await tx.query(sql, [id]))[0]) refuse("not_found");
};
const approverIsThere = (tx: OursTx, change: Change) =>
  theirs(tx, "select 1 from customer_person where id = $1 and name is not null", change.approver);

/** The stage a new row hangs on: one that is there and open, or one that is new itself. */
async function openStage(tx: OursTx, id: string) {
  const [stage] = await tx.query<{ closed: boolean }>(
    `select state in ('done', 'dropped') as closed from hub_stage where id = $1
      union all select false from hub_draft where id = $1 and object = 'stage' and object_id is null and ${OPEN}`,
    [id],
  );
  if (!stage) return refuse("not_found");
  if (stage.closed) refuse("stage_closed");
}

/** Another day for a stage of the plan. Moved back to the day that is agreed, nothing is asked. */
async function askDay(tx: OursTx, change: { stage_id: string; day: string; reason: string }) {
  const [stage] = await rowsOf<{ agreed: string; asked: string | null; closed: boolean }>(
    tx,
    `select d.agreed, d.asked, ${CLOSED} from hub_stage s join hub_stage_day d on d.stage_id = s.id where s.id = $1`,
    [change.stage_id],
  );
  if (!stage) return refuse("not_found");
  if (stage.closed) refuse("stage_closed");
  const { agreed, asked } = stage;
  const [draft] = await openDrafts(
    tx,
    "object = 'stage_date' and object_id is null and change ->> 'stage_id' = $1",
    [change.stage_id],
  );
  if (change.day === agreed || change.day === asked) {
    if (!draft) refuse("same_day");
    await drop(tx, [draft?.id as string]);
    return null;
  }
  const next = { ...change, seen: { agreed, asked } };
  return draft ? rewrite(tx, draft, next) : begin(tx, "stage_date", next);
}

async function askApproval(tx: OursTx, stage_id: string) {
  await openStage(tx, stage_id);
  const [open] = await tx.query(
    "select 1 from hub_approval where stage_id = $1 and answer is null and taken_back_at is null",
    [stage_id],
  );
  if (open) refuse("waits_for_answer");
  const [draft] = await openDrafts(
    tx,
    "object = 'approval' and object_id is null and change ->> 'stage_id' = $1",
    [stage_id],
  );
  return draft?.id ?? begin(tx, "approval", { stage_id });
}

/** The value a measure has on a day: the last word on it, or null. */
export const VALUE = `select v.id, v.value from hub_measure_value v
   where v.measure_id = $1 and v.day = $2 and not exists (select from hub_measure_value c where c.corrects = v.id)`;
async function setValue(tx: OursTx, change: { measure_id: string; day: string; value: number }) {
  const of = [change.measure_id, change.day];
  await theirs(tx, "select 1 from hub_measure where id = $1 and removed_at is null", of[0]);
  const [now] = await rowsOf<{ value: number }>(tx, VALUE, of);
  const [draft] = await openDrafts(
    tx,
    "object = 'measure_value' and change ->> 'measure_id' = $1 and change ->> 'day' = $2",
    of,
  );
  if (now?.value === change.value) {
    if (draft) await drop(tx, [draft.id]);
    return null;
  }
  const next = { ...change, seen: now?.value ?? null };
  return draft ? rewrite(tx, draft, next) : begin(tx, "measure_value", next);
}

/** The first day's note: another text takes the place of the one that stands, under the same name. */
async function setLetter(tx: OursTx, text: string) {
  const [now] = await rowsOf<{ id: string; text: string; signed_by: string }>(
    tx,
    "select id, text, signed_by from hub_letter where removed_at is null",
  );
  const [draft] = await openDrafts(tx, "object = 'letter'");
  if (now?.text === text) {
    if (draft) await drop(tx, [draft.id]);
    return null;
  }
  const next = { text, signed_by: now?.signed_by ?? draft?.change.signed_by ?? tx.me };
  // The one it was written over is another one, or there is none any more: a new draft for what stands there now.
  if (draft && draft.object_id === (now?.id ?? null))
    return rewrite(tx, draft, next, now ? { text: now.text } : null);
  if (draft) await drop(tx, [draft.id]);
  return begin(tx, "letter", next, now && { id: now.id, was: { text: now.text } });
}

async function newRow(tx: OursTx, edit: Edit) {
  const change = edit.change as Change;
  if (edit.object === "stage") {
    await theirs(tx, "select 1 from customer_product where id = $1", change.product_id);
    await approverIsThere(tx, change);
  }
  if (edit.object === "delivery" || edit.object === "test")
    await openStage(tx, change.stage_id as string);
  if (edit.object === "system_access") {
    await theirs(tx, "select 1 from customer_product where id = $1", change.product_id);
    await theirs(
      tx,
      "select 1 from person where id = $1 and role <> 'customer'",
      change.our_person,
    );
  }
  return begin(tx, edit.object, change);
}

async function edit(tx: OursTx, e: Edit): Promise<string | null> {
  if (e.id === undefined || e.id === null) {
    if (e.object === "stage_date") return askDay(tx, e.change);
    if (e.object === "approval") return askApproval(tx, e.change.stage_id);
    if (e.object === "measure_value") return setValue(tx, e.change);
    if (e.object === "letter") return setLetter(tx, e.change.text);
    return newRow(tx, e);
  }
  if (e.object === "stage") await approverIsThere(tx, e.change);
  const [made] = await openDrafts(tx, "object = $1 and object_id is null and id = $2", [
    e.object,
    e.id,
  ]);
  if (made) {
    // A new row that is taken out again was never there, and nobody heard the question or knew of the stage.
    const { removed, taken_back, state } = e.change as Change;
    if (removed || taken_back || state === "dropped") {
      await takeBack(tx, [made.id]);
      return null;
    }
    const next = { ...made.change, ...e.change };
    settle(e.object, next);
    return rewrite(tx, made, next);
  }
  // The day of a stage the customer knows is asked for (stage_date), never set.
  if ("day" in e.change && e.change.day !== undefined) refuse("bad_request");
  return changeRow(tx, e.object as keyof typeof NOW, e.id, e.change);
}

/** Drops them, and with a new stage what was to hang on it. `only`: one word of a changed row, the rest waits on. */
export async function takeBack(tx: OursTx, ids: string[], only?: string) {
  const found = await openDrafts(tx, "id = any($1::uuid[])", [ids]);
  if (found.length < new Set(ids).size) refuse("not_found");
  const [one] = found;
  if (only !== undefined && one && isRow(one.object) && one.object_id !== null) {
    if (!Object.hasOwn(one.change, only)) refuse("not_found");
    const { [only]: _, ...rest } = one.change;
    const { [only]: __, ...was } = one.was ?? {};
    settle(one.object, rest, was);
    if (Object.keys(rest).length > 0) {
      await rewrite(tx, one, rest, was);
      return;
    }
  }
  await drop(tx, ids);
  await tx.query(
    `update hub_draft set state = 'dropped' where ${OPEN} and change ->> 'stage_id' = any($1::text[])`,
    [found.filter((one) => one.object === "stage" && one.object_id === null).map((one) => one.id)],
  );
}

export const draftActs = {
  edit: async (tx: OursTx, body: Edit) => {
    await oneAtATime(tx);
    return { ok: true as const, id: await edit(tx, body) };
  },
  take_back: async (tx: OursTx, { drafts, only }: { drafts: string[]; only?: string }) => {
    await oneAtATime(tx);
    await takeBack(tx, drafts, only);
    return { ok: true as const };
  },
};
