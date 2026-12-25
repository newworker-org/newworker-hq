// The templates a plan starts from: loaded once from config/, changed as new versions, and whose plan stands on which.

import { type HubTemplates, hubTemplates } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedHubTemplates } from "../../../../scripts/lib/hub-templates.js";
import { inCustomer } from "../../src/data/customer/tx.js";
import { devSettings } from "../support/platform.js";
import { hubHarness } from "./hub-support.js";
import { addPerson, asOwner, harness, OWNER_URL, unique } from "./support.js";

let h: Awaited<ReturnType<typeof hubHarness>>;
const PATH = "/api/customers/templates";
const read = async () => {
  const reply = await h.call(PATH);
  expect(reply.status, reply.text).toBe(200);
  return hubTemplates.parse(reply.json).templates;
};
const of = async (product: string) =>
  (await read()).find((t) => t.product === product) as HubTemplates["templates"][number];
const save = (body: unknown) => h.call(PATH, { method: "POST", body });

beforeAll(async () => {
  await seedHubTemplates(OWNER_URL);
  h = await hubHarness();
});
afterAll(() => h.end());

describe("the first templates", () => {
  it("are loaded once, and a second load leaves a changed one alone", async () => {
    expect((await read()).map((t) => [t.product, t.n, t.by, t.file.stages.length])).toEqual([
      ["newmill", 1, null, 4],
      ["newengine", 1, null, 4],
      ["newshift", 1, null, 5],
      ["newfleet", 1, null, 3],
    ]);
    expect(await seedHubTemplates(OWNER_URL)).toBe(0);
  });
});

describe("a change", () => {
  it("is a new version by one of us, and the old one stays", async () => {
    const { file } = await of("newfleet");
    const [first, ...rest] = file.stages;
    const changed = { stages: [{ ...first, name: "Örnek kayıtlar" }, ...rest] };
    const reply = await save({ product: "newfleet", from: 1, file: changed });
    expect(reply.json).toEqual({ ok: true, n: 2 });
    const now = await of("newfleet");
    expect([now.n, now.file, now.by?.id]).toEqual([2, changed, h.founder.id]);
    const old = await asOwner<{ file: unknown }>(
      "select file from hub_template where product = 'newfleet' and n = 1",
      [],
      true,
    );
    expect(old[0]?.file).toEqual(file);
    // Its place in the list is the product's, not the last change's.
    expect((await read()).at(-1)?.product).toBe("newfleet");

    // The same words again make no version, and one that began from an older version is told.
    expect((await save({ product: "newfleet", from: 2, file: changed })).json).toMatchObject({
      n: 2,
    });
    const late = await save({ product: "newfleet", from: 1, file });
    expect([late.status, late.json]).toEqual([409, { error: "changed" }]);
    expect((await of("newfleet")).n).toBe(2);
  });

  it("of two people at once takes one", async () => {
    const { file } = await of("newshift");
    const named = (name: string) => ({
      stages: file.stages.map((s, i) => (i === 0 ? { ...s, name } : s)),
    });
    const replies = await Promise.all(
      ["Örnek bir", "Örnek iki"].map((name) =>
        save({ product: "newshift", from: 1, file: named(name) }),
      ),
    );
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await of("newshift")).n).toBe(2);
  });

  it("is refused out of shape, for a product without a template, and for a guest", async () => {
    const { file } = await of("newmill");
    const at = (days: number[]) => ({
      stages: file.stages.slice(0, days.length).map((s, i) => ({ ...s, working_days: days[i] })),
    });
    for (const wrong of [{ stages: [] }, at([4, 3]), at([0]), at([1.5]), at([751]), {}])
      expect((await save({ product: "newmill", from: 1, file: wrong })).status).toBe(400);
    expect((await save({ product: "ornek_urun", from: 1, file })).status).toBe(404);
    expect((await of("newmill")).n).toBe(1);
    const email = `${unique("ornek-misafir")}@example.com`;
    await addPerson(h.data, { email, name: "Örnek Misafir", role: "guest" });
    const guest = harness(devSettings(email));
    expect((await guest.call(PATH)).status).toBe(403);
    const body = { product: "newmill", from: 1, file };
    expect((await guest.call(PATH, { method: "POST", body })).status).toBe(403);
    await guest.end();
  });
});

describe("whose plan stands on which version", () => {
  it("is read from each customer's own log, without a product that ended", async () => {
    const made = await h.customer("Örnek Şablon A.Ş.", 1, 2);
    const inside = (sql: string, values: unknown[] = []) =>
      inCustomer(h.pool, made.id, `ours:${h.founder.id}`, (tx) => tx.query(sql, values));
    await inside(
      `insert into customer_log (customer_id, act, object, object_id, result)
       select customer_id, 'added', 'product', id, case id when $1 then 'template/1' else 'template/2' end from customer_product`,
      [made.productId],
    );
    const customers = [{ short: made.short, name: made.name }];
    expect((await of("newshift")).used).toEqual([
      { n: 2, customers },
      { n: 1, customers },
    ]);
    await inside("update customer_product set state = 'ended' where id = $1", [made.productId]);
    expect((await of("newshift")).used).toEqual([{ n: 2, customers }]);
  });
});
