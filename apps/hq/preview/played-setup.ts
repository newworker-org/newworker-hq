// The played server's templates and its form for a new customer, the way the service does it: a save is the next version,
// and a customer is made whole. The one made last stands in the place of the customer without a plan.

import {
  type HubPerson,
  type HubPersonCard,
  type HubStage,
  type HubStageShort,
  type HubTemplateFile,
  type HubTemplates,
  hubNewCustomerBody,
  hubPlanBody,
  hubTemplateBody,
} from "@hq/contracts";
import sample from "@hq/contracts/samples/hub/screens/ornek-ajans.json";
import start from "../../../config/hub-templates.json";
import { layPlan, yearsWithout } from "../../../services/access/src/customer/working-days.js";
import type { Customer } from "./played.js";

type Template = HubTemplates["templates"][number];
type New = ReturnType<typeof hubNewCustomerBody.parse>;
type Laid = ReturnType<typeof lay>["products"];

/** Örnek Üretim's plan was laid from this one. */
const USED = [{ n: 1, customers: [{ short: "ornek-uretim", name: "Örnek Üretim" }] }];
const first = (): Template[] =>
  start.templates.map(({ product, stages }) => ({
    ...{ product, n: 1, file: { stages } as HubTemplateFile, by: null },
    ...{ at: "2026-12-01T09:00:00+03:00", used: product === "newengine" ? USED : [] },
  }));
let templates = first();
let made: { body: New; products: Laid } | null = null;
/** From the beginning: nothing saved, nobody made. */
export function forgetSetup() {
  templates = first();
  made = null;
}
export const madeCustomer = () => made?.body ?? null;

/** Türkiye's days off of 2027 that fall on a working day. The service has them until 2030. */
const OFF = new Set(
  "01-01 03-08 03-09 03-10 03-11 04-23 05-17 05-18 05-19 07-15 08-30 10-28 10-29"
    .split(" ")
    .map((day) => `2027-${day}`),
);

function lay(ask: ReturnType<typeof hubPlanBody.parse>) {
  const found = ask.products.map((one) => templates.find((t) => t.product === one.product));
  const days = layPlan(
    ask.start,
    ask.products.map((one, i) => ({
      start: one.start ?? null,
      stages: found[i]?.file.stages ?? [],
      end: !found[i] && one.end ? { name: one.stage ?? "", date: one.end } : null,
    })),
    OFF,
  );
  return {
    products: days.map((one, i) => ({
      ...{ product: ask.products[i]?.product ?? "", n: found[i]?.n ?? null, start: one.start },
      stages: one.stages.map((stage, s) => ({
        ...stage,
        deliveries: found[i]?.file.stages[s]?.deliveries ?? [],
        tests: found[i]?.file.stages[s]?.tests ?? [],
      })),
    })),
    years_without: yearsWithout(
      days.flatMap((one) => [one.start, ...one.stages.map((s) => s.date)]),
      OFF,
    ),
  };
}

const id = () => crypto.randomUUID();
/** The customer the form made, over the empty one. */
export function fillMade(data: Customer): Customer {
  if (!made) return data;
  const { body, products } = made;
  const at = `${data.frame.today}T09:00:00+03:00`;
  const card = data.people.ours[0] as HubPersonCard;
  const by: HubPerson = { id: card.id, name: card.name, title: card.title, side: "ours" };
  const person = { ...body.person, id: id(), side: "theirs" as const };
  const duties = (["direction", "daily"] as const).map((topic) => ({ topic, deputy: false }));
  const bare = { address_as: null, about: null, phone: null, hours: null, prefers: null };
  data.people = {
    theirs: [{ ...bare, ...person, duties }],
    ours: [{ ...card, duties }],
    access: [],
  };
  data.frame.company = { name: body.name, mark: null, first_day: products[0]?.start ?? null };
  data.frame.me = { ...data.frame.me, id: person.id, name: person.name, title: person.title };
  let no = 0;
  data.plan.products = products.map((one) => {
    const product = { id: id(), product: one.product, line: null };
    const stages = one.stages.map((laid, i) => {
      const short: HubStageShort = {
        ...{ id: id(), no: ++no, order: i + 1, name: laid.name, state: "planned", ready: 0 },
        ...{ date: laid.date, first_date: laid.date, asked_date: null, closed_on: null },
        approver: null,
      };
      const asked = { reason: null, note: null, answered_by: null, answered_at: null };
      const deliveries: HubStage["deliveries"] = laid.deliveries.map((name) => ({
        ...{ id: id(), name, state: "planned", line: null, file: null, link: null, page: null },
      }));
      data.stage[no] = {
        ...{ ...short, product, deliveries, dropped_reason: null, approvals: [], decisions: [] },
        dates: [
          { id: id(), date: laid.date, state: "first", asked_by: by, asked_at: at, ...asked },
        ],
        tests: laid.tests.map((t) => ({
          ...{ id: id(), sentence: t.sentence, limit: t.limit ?? null, results: [] },
        })),
        can: { answer_date: false, answer_approval: false },
      };
      return { ...short, deliveries };
    });
    const end = stages.at(-1)?.date ?? null;
    return { ...product, state: "preparing", start: one.start, end, stages };
  });
  data.home.products = data.plan.products.map((one) => ({
    ...one,
    stages: one.stages.map(({ deliveries: _, ...short }) => short),
  }));
  data.home.letter = { text: body.note, signed_by: by, at };
  return data;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** `path` stands under /customers. `taken`: the short names that are in use. Null: not one of these calls. */
export function playSetup(path: string, body: string | undefined, day: string, taken: string[]) {
  const sent = () => JSON.parse(body ?? "null") as unknown;
  if (path === "/templates" && body === undefined) return json({ templates });
  if (path === "/templates") {
    const { product, from, file } = hubTemplateBody.parse(sent());
    const now = templates.find((one) => one.product === product);
    if (!now) return json({ error: "not_found" }, 404);
    if (now.n !== from) return json({ error: "changed" }, 409);
    const by = sample.people.ours[0] as Template["by"];
    const next = { ...now, n: from + 1, file, by, at: `${day}T09:00:00+03:00` };
    templates = templates.map((one) => (one === now ? next : one));
    return json({ ok: true, n: next.n });
  }
  if (path === "/plan") return json(lay(hubPlanBody.parse(sent())));
  if (path !== "" || body === undefined) return null;
  const asked = hubNewCustomerBody.parse(sent());
  if (taken.includes(asked.short)) return json({ error: "short_taken" }, 409);
  const { products } = lay({
    ...asked,
    products: asked.products.map(({ n: _, ...one }) => one),
  });
  if (products.some((one, i) => one.n !== asked.products[i]?.n))
    return json({ error: "changed" }, 409);
  made = { body: asked, products };
  const customer = { short: asked.short, name: asked.name };
  templates = templates.map((one) => {
    if (!products.some((p) => p.product === one.product)) return one;
    const [newest, ...rest] = one.used;
    if (newest?.n !== one.n)
      return { ...one, used: [{ n: one.n, customers: [customer] }, ...one.used] };
    return { ...one, used: [{ n: one.n, customers: [...newest.customers, customer] }, ...rest] };
  });
  return json({ ok: true, short: asked.short }, 201);
}
