// A customer made only through the form: everything stands on every page of both sides, or nothing was written.

import {
  hubFrame,
  hubHome,
  hubOursCustomers,
  hubOursHome,
  hubOursPeople,
  hubOursPlan,
  hubOursStage,
  hubPlan,
  hubPlanReply,
  hubTemplates,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedHubTemplates } from "../../../../scripts/lib/hub-templates.js";
import { devSettings } from "../support/platform.js";
import { hubHarness } from "./hub-support.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

let h: Awaited<ReturnType<typeof hubHarness>>;
const PATH = "/api/customers";
const post = (path: string, body: unknown) => h.call(path, { method: "POST", body });
const ours = async (short: string, path: string) => {
  const reply = await h.call(`${PATH}/${short}/hub/${path}`);
  expect(reply.status, `${path}: ${reply.text}`).toBe(200);
  return reply.json;
};
const count = async (table: "customer" | "hub_invitation" | "customer_person") =>
  (
    await asOwner<{ n: number }>(
      {
        customer: "select count(*)::int as n from customer",
        hub_invitation: "select count(*)::int as n from hub_invitation",
        customer_person: "select count(*)::int as n from customer_person",
      }[table],
      [],
      true,
    )
  )[0]?.n;

/** The form, filled. Monday, 1 March 2027: the feast of 8 to 11 March lies in it. */
const filled = () => ({
  name: "Örnek Lojistik",
  short: unique("ornek-lojistik"),
  person: { name: "Örnek Selin", title: "Genel müdür", email: "" },
  start: "2027-03-01",
  products: [
    { product: "newfleet", n: 1 },
    { product: "newmill", n: 1, start: "2027-03-01" },
    { product: "newkeep", n: null, stage: "Kabul", end: "2027-09-04" },
  ],
  note: "Örnek Lojistik ile ilk günümüz. Sefer kayıtlarınızla başlıyoruz.",
});

beforeAll(async () => {
  await seedHubTemplates(OWNER_URL);
  h = await hubHarness();
});
afterAll(() => h.end());

describe("the plan beside the form", () => {
  it("has real days, writes nothing, and takes a form that is not filled yet", async () => {
    const before = await count("customer");
    const ask = async (body: unknown) => {
      const reply = await post(`${PATH}/plan`, body);
      expect(reply.status, reply.text).toBe(200);
      return hubPlanReply.parse(reply.json);
    };
    expect(await ask({ start: "2027-03-01", products: [] })).toEqual({
      products: [],
      years_without: [],
    });
    const plan = await ask({ start: "2027-03-01", products: [{ product: "newfleet" }] });
    expect(plan.products[0]?.n).toBe(1);
    // The template's days are 3, 10 and 13. Four of them would fall on the feast.
    expect(plan.products[0]?.stages.map((s) => s.date)).toEqual([
      "2027-03-04",
      "2027-03-19",
      "2027-03-24",
    ]);
    // Without a template and a last day there is no stage yet, and no error.
    const bare = await ask({ start: "2027-03-01", products: [{ product: "newkeep" }] });
    expect(bare.products).toEqual([
      { product: "newkeep", n: null, start: "2027-03-01", stages: [] },
    ]);
    const early = await ask({ start: "2026-12-28", products: [{ product: "newfleet" }] });
    expect(early.years_without).toEqual([2026]);
    const away = { start: "2027-03-01", time_zone: "Europe/London", products: [] };
    expect(await ask({ ...away, products: [{ product: "newfleet" }] })).toMatchObject({
      years_without: [2027],
    });
    expect(await count("customer")).toBe(before);
  });
});

describe("a new customer", () => {
  const form = filled();
  form.person.email = `Selin.${unique("ornek")}@Ornek-Lojistik.example`;

  it("is made whole with one press, and nobody is invited", async () => {
    const [invited, mails] = [await count("hub_invitation"), h.mail.sent.length];
    const reply = await post(PATH, form);
    expect(reply.status, reply.text).toBe(201);
    expect(reply.json).toEqual({ ok: true, short: form.short });
    expect(await count("hub_invitation")).toBe(invited);
    expect(h.mail.sent.length).toBe(mails);
  });

  it("stands on every page of our side", async () => {
    const all = hubOursCustomers.parse((await h.call(PATH)).json).customers;
    expect(all.find((one) => one.short === form.short)?.name).toBe(form.name);

    const home = hubOursHome.parse(await ours(form.short, "home"));
    expect(home.letter).toMatchObject({ text: form.note, signed_by: { id: h.founder.id } });

    const plan = hubOursPlan.parse(await ours(form.short, "plan"));
    // By their first day, as every plan is read.
    expect(plan.products.map((p) => [p.product, p.start, p.end])).toEqual([
      ["newfleet", "2027-03-01", "2027-03-24"],
      ["newmill", "2027-03-01", expect.any(String)],
      ["newkeep", expect.any(String), "2027-09-06"],
    ]);
    const stages = plan.products.flatMap((p) => p.stages);
    expect(stages.every((s) => s.state === "planned" && s.date === s.first_date)).toBe(true);
    expect(stages.map((s) => s.no).sort((a, b) => a - b)).toEqual(stages.map((_, i) => i + 1));

    const { templates } = hubTemplates.parse((await h.call(`${PATH}/templates`)).json);
    const template = templates.find((t) => t.product === "newfleet");
    for (const [i, short] of (plan.products[0]?.stages ?? []).entries()) {
      const stage = hubOursStage.parse(await ours(form.short, `stages/${short.no}`));
      const from = template?.file.stages[i];
      expect(stage.name).toBe(from?.name);
      expect(stage.deliveries.map((d) => d.name)).toEqual(from?.deliveries);
      expect(stage.tests.map((t) => [t.sentence, t.limit ?? undefined])).toEqual(
        from?.tests.map((t) => [t.sentence, t.limit]),
      );
    }
    // The page of the templates counts this customer from now on, and only for products that have one.
    const uses = templates.filter((t) =>
      t.used.some((u) => u.n === 1 && u.customers.some((c) => c.short === form.short)),
    );
    expect(uses.map((t) => t.product).sort()).toEqual(["newfleet", "newmill"]);

    const people = hubOursPeople.parse(await ours(form.short, "people"));
    expect(JSON.stringify(people)).toContain("Örnek Selin");
    expect(JSON.stringify(people)).toContain(form.person.email.toLowerCase());
  });

  it("is what its first person finds after the invitation, and they may answer", async () => {
    const [person] = await asOwner<{ id: string; name: string; email: string }>(
      "select id::text, name, email from customer_person where email = $1",
      [form.person.email.toLowerCase()],
      true,
    );
    if (!person) throw new Error("no person");
    const cookie = await h.walkIn(form.short, person);
    const theirs = async (path: string) => {
      const reply = await h.call(`/api/c/hub/${path}`, { cookie });
      expect(reply.status, `${path}: ${reply.text}`).toBe(200);
      return reply.json;
    };
    expect(hubFrame.parse(await theirs("frame")).customer.name).toBe(form.name);
    expect(hubHome.parse(await theirs("home")).letter?.text).toBe(form.note);
    expect(hubPlan.parse(await theirs("plan")).products).toHaveLength(3);
    for (const page of ["people", "meetings", "stages/1"]) await theirs(page);
  });

  it("takes a short name nobody has, and else writes nothing", async () => {
    const before = [await count("customer"), await count("customer_person")];
    const again = { ...form, person: { ...form.person, email: "baska@ornek.example" } };
    const refusals = [
      [again, 409, "short_taken"],
      // Somebody saved another version since this plan was seen.
      [
        { ...again, short: unique("ornek"), products: [{ product: "newfleet", n: 7 }] },
        ...[409, "changed"],
      ],
      [
        { ...again, short: unique("ornek"), products: [{ product: "newkeep", n: 1 }] },
        409,
        "changed",
      ],
      ...["yeni", "sablonlar", "api", "Örnek", "a"].map((short) => [
        { ...again, short },
        ...[400, "bad_request"],
      ]),
      ...[
        { products: [] },
        { note: " " },
        { person: { ...again.person, name: "" } },
        { person: { ...again.person, email: "posta" } },
        { products: [{ product: "newkeep", n: null }] },
        { products: [again.products[0], again.products[0]] },
        { time_zone: "Mars/Olympus" },
        { start: "2027-02-30" },
      ].map((part) => [{ ...again, short: unique("ornek"), ...part }, 400, "bad_request"]),
    ] as [unknown, number, string][];
    for (const [body, status, error] of refusals) {
      const reply = await post(PATH, body);
      expect([reply.status, reply.json], JSON.stringify(body)).toEqual([status, { error }]);
    }
    expect([await count("customer"), await count("customer_person")]).toEqual(before);
  });

  it("is nothing for a guest", async () => {
    const email = `${unique("ornek-misafir")}@example.com`;
    await addPerson(h.data, { email, name: "Örnek Misafir", role: "guest" });
    const guest = harness(devSettings(email));
    for (const path of [PATH, `${PATH}/plan`])
      expect((await guest.call(path, { method: "POST", body: form })).status).toBe(403);
    await guest.end();
  });
});
