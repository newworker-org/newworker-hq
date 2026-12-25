// Everything of a customer that is not published, in one list: what it is about, what stands there now, and whether that is
// still what the draft was written over (contracts/hub-ours-publish.ts).

import {
  type HubOursChange,
  type HubOursChangeAbout,
  type HubOursChanges,
  placed,
} from "@hq/contracts";
import { type Names, names } from "../people.js";
import { PRODUCT, rowsOf } from "../tx.js";
import { type Draft, isRow, type Now, nowOf, openDrafts, same, VALUE } from "./drafts.js";
import { marks } from "./marks.js";
import type { OursTx } from "./tx.js";

type Clash = HubOursChangeAbout["clash"];
const text = (value: unknown) => (typeof value === "string" ? value : null);
const isNew = (one: Draft) => one.object_id === null;

/** The rows that have an order, by what they stand in. */
export const ORDERED = {
  stage: { table: "hub_stage", parent: "product_id", there: "true" },
  delivery: { table: "hub_delivery", parent: "stage_id", there: "removed_at is null" },
  test: { table: "hub_test", parent: "stage_id", there: "removed_at is null" },
} as const;
export const isOrdered = (object: string): object is keyof typeof ORDERED =>
  Object.hasOwn(ORDERED, object);

/** The order of each group a draft touches, as it is and as it will be. */
export async function orders(tx: OursTx, drafts: Draft[]) {
  const found: { object: keyof typeof ORDERED; before: string[]; after: string[] }[] = [];
  for (const object of Object.keys(ORDERED) as (keyof typeof ORDERED)[]) {
    const { table, parent, there } = ORDERED[object];
    const moves = drafts.filter(
      (one) => one.object === object && (isNew(one) || "after" in one.change),
    );
    if (moves.length === 0) continue;
    const rows = await rowsOf<{ id: string; parent: string }>(
      tx,
      `select id, ${parent} as parent from ${table} where ${there} order by ord, id`,
    );
    const parentOf = new Map(rows.map((one) => [one.id, one.parent]));
    const groups = new Map<string, Draft[]>();
    for (const one of moves) {
      const at = isNew(one) ? text(one.change[parent]) : parentOf.get(one.object_id as string);
      if (at) groups.set(at, [...(groups.get(at) ?? []), one]);
    }
    for (const [at, inIt] of groups) {
      const before = rows.filter((one) => one.parent === at).map((one) => one.id);
      const moved = inIt.map((one) => ({
        id: one.object_id ?? one.id,
        after: one.change.after as string | null | undefined,
      }));
      found.push({ object, before, after: placed(before, moved) });
    }
  }
  return found;
}

type Stage = {
  id: string;
  no: number;
  name: string;
  closed: boolean;
  product: HubOursChange["product"];
};
type Day = { stage_id: string; agreed: string; asked: string | null };

/** What stands in the rows the drafts are about. */
async function standing(tx: OursTx, drafts: Draft[]) {
  const rows = new Map<string, Now>();
  for (const object of new Set(drafts.map((one) => one.object))) {
    const ids = drafts.flatMap((one) =>
      one.object === object && one.object_id !== null ? [one.object_id] : [],
    );
    if (!isRow(object) || ids.length === 0) continue;
    for (const now of await nowOf(tx, object, ids)) rows.set(now.id, now);
  }
  const stages = await rowsOf<Stage>(
    tx,
    `select s.id, s.no, s.name, s.state in ('done', 'dropped') as closed, ${PRODUCT}
       from hub_stage s join customer_product p on p.id = s.product_id`,
  );
  const days = await rowsOf<Day>(tx, "select stage_id, agreed, asked from hub_stage_day");
  const asked = await rowsOf<{ stage_id: string }>(
    tx,
    "select stage_id from hub_approval where answer is null and taken_back_at is null",
  );
  const [letter] = await rowsOf<{ id: string; text: string }>(
    tx,
    "select id, text from hub_letter where removed_at is null",
  );
  const values = new Map<string, number>();
  for (const one of drafts.filter((d) => d.object === "measure_value")) {
    const of = [one.change.measure_id, one.change.day];
    const [now] = await rowsOf<{ value: number }>(tx, VALUE, of);
    if (now) values.set(one.id, now.value);
  }
  return {
    rows,
    stages: new Map(stages.map((one) => [one.id, one])),
    days: new Map(days.map((one) => [one.stage_id, one])),
    asked: new Set(asked.map((one) => one.stage_id)),
    letter,
    values,
  };
}
type Standing = Awaited<ReturnType<typeof standing>>;

const CLOSED: Clash = { why: "closed", keys: [] };
const GONE: Clash = { why: "gone", keys: [] };
const changed = (keys: string[]): Clash => (keys.length > 0 ? { why: "changed", keys } : null);

/** What stands there now in the words of the draft, and whether it is still what the draft was written over. */
function compared(
  one: Draft,
  all: Draft[],
  s: Standing,
): Pick<HubOursChangeAbout, "now" | "clash"> {
  const { change, was } = one;
  if (one.object === "measure_value") {
    const value = s.values.get(one.id) ?? null;
    return { now: { value }, clash: changed(same(value, change.seen) ? [] : ["value"]) };
  }
  if (one.object === "letter") {
    const untouched = (s.letter?.id ?? null) === one.object_id;
    const now = s.letter ? { text: s.letter.text } : null;
    return { now, clash: changed(untouched ? [] : ["text"]) };
  }
  if (one.object_id === null) {
    const stage = s.stages.get(text(change.stage_id) ?? "");
    const onNew = all.some((d) => d.id === change.stage_id);
    if (change.stage_id !== undefined && !stage && !onNew) return { now: null, clash: GONE };
    if (stage?.closed) return { now: null, clash: CLOSED };
    if (one.object === "approval")
      return { now: null, clash: s.asked.has(change.stage_id as string) ? GONE : null };
    if (one.object !== "stage_date") return { now: null, clash: null };
    const { agreed = null, asked = null } = s.days.get(change.stage_id as string) ?? {};
    const now = { agreed, asked };
    const seen = change.seen as Partial<Day> | undefined;
    const untouched = same(seen?.agreed, agreed) && same(seen?.asked, asked);
    return { now, clash: changed(untouched ? [] : ["day"]) };
  }
  const row = s.rows.get(one.object_id);
  if (!row) return { now: null, clash: GONE };
  const keys = Object.keys(change);
  const now = Object.fromEntries(keys.map((key) => [key, row[key] ?? null]));
  // A new place overwrites nobody's words: the row goes behind the one it names, wherever that stands by now.
  const words = keys.filter((key) => key !== "after");
  if (row.closed && words.length > 0) return { now, clash: CLOSED };
  return {
    now,
    clash: changed(
      words.filter((key) => !same(row[key], was?.[key]) && !same(row[key], change[key])),
    ),
  };
}

/** Each open draft with what stands there. Publishing asks the same, so what the list says is what happens. */
export async function comparedDrafts(tx: OursTx) {
  const drafts = await openDrafts(tx);
  const s = await standing(tx, drafts);
  return {
    drafts,
    standing: s,
    found: drafts.map((one) => ({ one, ...compared(one, drafts, s) })),
  };
}

/** Changes with every change of a draft, by whomever. */
export async function seenNow(tx: OursTx): Promise<string> {
  const [row] = await tx.query<{ seen: string }>(
    `select md5(coalesce(string_agg(concat(id, change, was), '|' order by id), '')) as seen
       from hub_draft where state in ('waiting', 'clashed')`,
  );
  return row?.seen as string;
}

/** Whoever wrote a draft last: the log has a line for each time. */
const LAST = `
  select distinct on (l.object_id) l.object_id as id, l.who as by from customer_log l
   where l.object = 'draft' and l.object_id = any($1::uuid[]) order by l.object_id, l.seq desc`;

export async function oursChanges(tx: OursTx): Promise<HubOursChanges> {
  const who = await names(tx);
  const said = new Map((await marks(tx, "all", who)).drafts.map((one) => [one.id, one]));
  const { drafts, standing: s, found } = await comparedDrafts(tx);
  const last = await rowsOf<{ id: string; by: string }>(tx, LAST, [drafts.map((one) => one.id)]);
  const by = new Map(last.map((one) => [one.id, who.by(one.by)]));
  const measures = await rowsOf<{ id: string; name: string; product: Stage["product"] }>(
    tx,
    `select m.id, m.name, ${PRODUCT} from hub_measure m left join customer_product p on p.id = m.product_id`,
  );
  const products = await rowsOf<{ id: string; product: Stage["product"] }>(
    tx,
    `select p.id, ${PRODUCT} from customer_product p`,
  );
  const systems = await rowsOf<{ id: string; system: string }>(
    tx,
    "select id, system from hub_system_access",
  );
  const places = await orders(tx, drafts);

  const about = (one: Draft): Pick<HubOursChangeAbout, "name" | "within" | "product"> => {
    const { change } = one;
    const row = s.rows.get(one.object_id ?? "");
    if (one.object === "measure_value") {
      const measure = measures.find((m) => m.id === change.measure_id);
      return { name: measure?.name ?? "", within: null, product: measure?.product ?? null };
    }
    if (one.object === "letter") return { name: "", within: null, product: null };
    if (one.object === "system_access") {
      const name = text(change.system) ?? systems.find((x) => x.id === one.object_id)?.system ?? "";
      return { name, within: null, product: null };
    }
    // A stage the customer knows, or a new one that is a draft itself.
    const no = said.get(one.id)?.stage ?? null;
    const known = [...s.stages.values()].find((stage) => stage.no === no);
    const fresh = drafts.find(
      (d) => d.object === "stage" && isNew(d) && d.id === (change.stage_id ?? one.id),
    );
    const product =
      known?.product ?? products.find((p) => p.id === fresh?.change.product_id)?.product ?? null;
    const stage = known?.name ?? text(fresh?.change.name) ?? "";
    if (one.object !== "delivery" && one.object !== "test")
      return { name: stage, within: null, product };
    const name = one.object === "delivery" ? "name" : "sentence";
    return {
      name: text(row?.[name]) ?? text(change[name]) ?? text(one.was?.[name]) ?? "",
      within: stage,
      product,
    };
  };
  const place = (one: Draft): HubOursChangeAbout["place"] => {
    if (isNew(one) || !("after" in one.change)) return null;
    const id = one.object_id as string;
    const group = places.find((g) => g.object === one.object && g.before.includes(id));
    return group ? [group.before.indexOf(id) + 1, group.after.indexOf(id) + 1] : null;
  };
  return {
    changes: found.flatMap(({ one, now, clash }) => {
      const mark = said.get(one.id);
      if (!mark) return [];
      return [
        { ...mark, by: by.get(one.id) ?? mark.by, ...about(one), now, clash, place: place(one) },
      ];
    }),
    people: approvers(found, who),
    seen: await seenNow(tx),
  };
}

const approvers = (found: { one: Draft; now: HubOursChangeAbout["now"] }[], who: Names) => {
  const ids = found.flatMap(({ one, now }) =>
    [one.change, one.was, now].flatMap((words) => text(words?.approver) ?? []),
  );
  return [...new Set(ids)].flatMap((id) => who.of(id) ?? []);
};
