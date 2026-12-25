// Publishing on the played server: the list of what waits, and writing it into the sample's rows, so that the customer's
// side of the preview shows it and can answer it. The rules are services/access/src/data/hub/ours/publish.ts.

import {
  type HubHome,
  type HubOursAsked,
  type HubOursChange,
  type HubOursDraft,
  type HubPlan,
  type HubStage,
  placed,
} from "@hq/contracts";
import { homeOver, madeWhole, planOver, stageOverWhole } from "../src/hub/ours/drafts.js";
import type { Customer } from "./played.js";

type Words = Record<string, unknown>;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const over = <T extends object>(answer: T, drafts: HubOursDraft[]) => ({
  ...answer,
  marks: { drafts, hidden: [], notes: [] },
});

/** One draft as the list has it. `now`: what stands there, in the words of a change. Null: it is gone. */
export function asChange(
  one: HubOursDraft,
  all: HubOursDraft[],
  data: Customer,
  now: Words | null,
): HubOursChange {
  const { object, change, stage: no } = one;
  const stage = no === null ? undefined : data.stage[no];
  const fresh = all.find((d) => d.id === (change.stage_id ?? one.id) && d.object === "stage");
  const products = data.plan.products;
  const product =
    stage?.product ??
    products.find((p) => p.id === (fresh?.change.product_id ?? change.product_id));
  const within = (stage?.name ?? fresh?.change.name ?? "") as string;
  const inStage = object === "delivery" || object === "test";
  const name = inStage
    ? (one.was?.name ?? one.was?.sentence ?? change.name ?? change.sentence)
    : object === "system_access"
      ? (change.system ?? data.people.access.find((a) => a.id === one.object_id)?.system)
      : object === "measure_value"
        ? "Örnek süre"
        : object === "letter"
          ? ""
          : within;
  const rows =
    object === "stage"
      ? products.find((p) => p.stages.some((s) => s.id === one.object_id))?.stages
      : object === "delivery"
        ? stage?.deliveries
        : stage?.tests;
  const ids = rows?.map((row) => row.id) ?? [];
  const id = one.object_id ?? "";
  const move = [{ id, after: change.after as string | null }];
  const keys = Object.keys(change).filter((key) => key !== "after");
  const stands =
    object === "stage_date" && !one.object_id
      ? { agreed: stage?.date ?? null, asked: stage?.asked_date ?? null }
      : object === "letter"
        ? { text: data.home.letter?.text ?? null }
        : now && Object.fromEntries(Object.keys(change).map((key) => [key, now[key] ?? null]));
  const moved =
    object === "stage_date" && !one.object_id
      ? same(change.seen, stands)
        ? []
        : ["day"]
      : one.object_id && now
        ? keys.filter((key) => !same(now[key], one.was?.[key]) && !same(now[key], change[key]))
        : [];
  const gone = one.object_id !== null && object !== "system_access" && !now;
  const closed = stage?.state === "done" && object !== "letter";
  return {
    ...one,
    ...(object === "letter" && { was: stands }),
    name: `${name ?? ""}`,
    within: inStage ? within : null,
    product: product ? { id: product.id, product: product.product, line: product.line } : null,
    now: stands,
    place:
      "after" in change && id ? [ids.indexOf(id) + 1, placed(ids, move).indexOf(id) + 1] : null,
    clash: gone
      ? { why: "gone", keys: [] }
      : closed
        ? { why: "closed", keys: [] }
        : moved.length > 0
          ? { why: "changed", keys: moved }
          : null,
  };
}

/** Writes all of it into the customer's rows, and says who finds a question on their main page. */
export function putOut(data: Customer, drafts: HubOursDraft[], day: string): HubOursAsked[] {
  const at = `${day}T12:00:00+03:00`;
  const plan = over(data.plan, drafts);
  let last = Math.max(0, ...Object.keys(data.stage).map(Number));
  const numbers = new Map<string, number>();
  const whole: HubStage[] = [];
  for (const stage of Object.values(data.stage))
    whole.push(
      stageOverWhole(
        over(
          stage,
          drafts.filter((one) => one.stage === stage.no),
        ),
      ),
    );
  for (const one of drafts) {
    const made = one.object === "stage" && !one.object_id && madeWhole(plan, one.id);
    if (!made) continue;
    last += 1;
    numbers.set(one.id, last);
    whole.push({ ...made, no: last });
  }
  const removed = new Set(drafts.flatMap((one) => (one.change.removed ? [one.object_id] : [])));
  const me = data.frame.me.id;
  const asked: HubOursAsked["things"] = [];
  for (const stage of whole) {
    const own = drafts.filter(
      (one) => (one.stage ?? numbers.get(one.change.stage_id as string)) === stage.no,
    );
    const back = new Set(own.flatMap((one) => (one.change.taken_back ? [one.object_id] : [])));
    const asks = own.some((one) => one.object === "approval" && !one.object_id);
    const newDay = own.some((one) => one.object === "stage_date" && !one.object_id);
    const product = {
      id: stage.product.id,
      product: stage.product.product,
      line: stage.product.line,
    };
    const on = { kind: "stage" as const, no: stage.no, name: stage.name };
    const wait = { on, product, since: at, due: null, date: null };
    if (asks) {
      const by = own[0]?.by ?? null;
      const nobody = { answer: null, answered_by: null, answered_at: null, note: null };
      stage.approvals.push({ id: crypto.randomUUID(), asked_by: by, asked_at: at, ...nobody });
      asked.push({ kind: "approval", on, day: stage.date });
      data.home.waits.push({ ...wait, kind: "approval", due: stage.date });
    }
    const question = stage.dates.find((one) => one.state === "asked");
    const waits = data.home.waits.filter(
      (one) => one.on.kind === "stage" && one.on.no === stage.no,
    );
    if (newDay && question) {
      asked.push({ kind: "date", on, day: question.date });
      const date = { from: stage.date, to: question.date, reason: question.reason };
      data.home.waits = data.home.waits.filter(
        (one) => !(waits.includes(one) && one.kind === "date"),
      );
      data.home.waits.push({ ...wait, kind: "date", date });
    }
    if (back.size > 0) {
      const kinds = own.flatMap((one) =>
        one.change.taken_back ? [one.object === "approval" ? "approval" : "date"] : [],
      );
      data.home.waits = data.home.waits.filter(
        (one) => !(waits.includes(one) && kinds.includes(one.kind)),
      );
    }
    stage.approvals = stage.approvals.filter((one) => !back.has(one.id));
    stage.deliveries = stage.deliveries.filter((one) => !removed.has(one.id));
    stage.tests = stage.tests.filter((one) => !removed.has(one.id));
    if (stage.state === "dropped") stage.closed_on ??= day;
    const mine = stage.approver?.id === me || data.people.theirs.some((p) => p.id === me);
    const open = stage.approvals.some((one) => one.answer === null) && stage.state === "asked";
    stage.can = {
      answer_date: mine && stage.dates.some((one) => one.state === "asked"),
      answer_approval: mine && open,
    };
  }
  data.stage = Object.fromEntries(whole.map((one) => [one.no, bare(one)]));
  const numbered = <S extends { id: string; no: number }>(one: S) => ({
    ...one,
    no: numbers.get(one.id) ?? one.no,
  });
  const withNumbers = <P extends { stages: { id: string; no: number }[] }>(products: P[]) =>
    products.map((one) => ({ ...one, stages: one.stages.map(numbered) })) as P[];
  const plans: HubPlan = planOver(plan);
  const home: HubHome = homeOver(over(data.home, drafts));
  data.plan = bare({ ...plans, products: withNumbers(plans.products) });
  data.home = bare({ ...home, waits: data.home.waits, products: withNumbers(home.products) });
  if (data.frame.sides.hub) data.frame.sides.hub.waits = data.home.waits.length;
  for (const one of drafts) if (one.object === "system_access") access(data, one, at.slice(0, 10));
  if (asked.length === 0) return [];
  const { address_as: _, ...person } = data.frame.me;
  return [{ person, things: asked }];
}

function access(data: Customer, { object_id, change, person }: HubOursDraft, day: string) {
  const old = data.people.access.find((one) => one.id === object_id);
  if (old) old.until = change.until as string;
  else
    data.people.access.unshift({
      ...{ id: crypto.randomUUID(), person, product: null, system: `${change.system}` },
      ...{ right: `${change.may}`, since: `${change.since ?? day}`, until: null },
      ...{ last_used: null, stops: null },
    });
}

/** Without what only we see. */
function bare<T extends object>(answer: T): T {
  const { marks: _, ...rest } = answer as T & { marks?: unknown };
  return rest as T;
}
