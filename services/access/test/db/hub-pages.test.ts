// The pages of requests, papers and results: what a customer finds there, that our side reads the same, and that nothing
// of another customer or of ours stands in it. Örnek data only.

import { randomUUID } from "node:crypto";
import { hubDocuments, hubRequests, hubResults } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inCustomer } from "../../src/data/customer/tx.js";
import { hubPool } from "../../src/platform/node.js";
import { hubHarness } from "./hub-support.js";

let pool: ReturnType<typeof hubPool>;
let h: Awaited<ReturnType<typeof hubHarness>>;
let a: Awaited<ReturnType<typeof company>>;
let b: Awaited<ReturnType<typeof company>>;

async function company(name: string) {
  const c = await h.customer(name, 2);
  const cookie = (await h.walkIn(c.short, c.first)) as string;
  const ours = <T>(run: Parameters<typeof inCustomer<T>>[3]) =>
    inCustomer(h.pool, c.id, `ours:${h.founder.id}`, run);
  const get = async (path: string) => {
    const reply = await h.call(`/api/c/hub/${path}`, { cookie });
    expect(reply.status, reply.text).toBe(200);
    return reply.json;
  };
  const send = async (title: string) => {
    const body = { kind: "ask", title };
    const at = "/api/c/hub/acts/send_request";
    return (await h.call(at, { method: "POST", body, cookie })).json as { no: number };
  };
  const file = (title: string, shown = true) => {
    const id = randomUUID();
    return ours(async (tx) => {
      await tx.query(
        `insert into hub_file (id, customer_id, name, type, bytes, sha256, storage_key, shown)
         values ($1, $2, $3, 'application/pdf', 5, $4, $5, $6)`,
        [id, c.id, title, "0".repeat(64), `${c.id}/hub/${id}`, shown],
      );
      return id;
    });
  };
  const paper = (title: string, more: { state?: string; file?: string; gone?: boolean } = {}) =>
    ours((tx) =>
      tx.query(
        `insert into hub_document (customer_id, shelf, title, state, day, lines, file_id, removed_at)
         values ($1, 'legal', $2, $3, '2026-12-01', array['Örnek satır'], $4, $5)`,
        [c.id, title, more.state ?? "signed", more.file ?? null, more.gone ? new Date() : null],
      ),
    );
  return { ...c, ours, get, send, file, paper };
}

beforeAll(async () => {
  pool = hubPool(process.env.HUB_DATABASE_URL as string, () => {});
  h = await hubHarness({ hubDb: pool });
  a = await company("Örnek Sayfalı");
  b = await company("Örnek Yandaki");
}, 60_000);
afterAll(async () => {
  await h.end();
  await pool.end();
});

describe("the requests", () => {
  it("are empty at first, and say how soon we answer", async () => {
    expect(hubRequests.parse(await a.get("requests"))).toEqual({
      requests: [],
      answer_minutes: { ask: 540, problem: 60, complaint: 270 },
      working_hours: { from: "09:00", until: "18:00" },
    });
  });

  it("stand with the one that waits for them first and the done ones last, and none of another customer", async () => {
    for (const title of ["Örnek bir", "Örnek iki", "Örnek üç"]) await a.send(title);
    await b.send("Örnek başkası");
    await a.ours((tx) =>
      tx.query(
        "update hub_request set state = case title when 'Örnek bir' then 'waits_for_you' else 'done' end where title <> 'Örnek iki'",
      ),
    );
    const { requests } = hubRequests.parse(await a.get("requests"));
    expect(requests.map((r) => [r.title, r.state])).toEqual([
      ["Örnek bir", "waits_for_you"],
      ["Örnek iki", "sent"],
      ["Örnek üç", "done"],
    ]);
    expect(requests[0]).toMatchObject({ from: { id: a.first.id }, owner: null });
  });
});

describe("the papers", () => {
  it("hold what was handed over: a removed one and a file that is not shown are nowhere", async () => {
    const empty = hubDocuments.parse(await a.get("documents"));
    expect([empty.documents, empty.files]).toEqual([[], []]);
    const signed = await a.file("Örnek sözleşme.pdf");
    await a.file("Örnek hazırlanan.pdf", false);
    await a.paper("Örnek sözleşme", { file: signed });
    await a.paper("Örnek imzalanacak", { state: "to_sign" });
    await a.paper("Örnek kaldırılan", { gone: true });
    await b.paper("Örnek başkasının");
    const loose = await a.file("Örnek serbest.pdf");
    const { documents, files } = hubDocuments.parse(await a.get("documents"));
    expect(documents.map((d) => [d.title, d.state, d.file?.name ?? null])).toEqual([
      ["Örnek imzalanacak", "to_sign", null],
      ["Örnek sözleşme", "signed", "Örnek sözleşme.pdf"],
    ]);
    // The file of a paper stands with its paper, not a second time.
    expect(files.map((f) => f.id)).toEqual([loose]);
    expect(files[0]?.by).toMatchObject({ id: h.founder.id, side: "ours" });
  });
});

describe("the results", () => {
  it("have each measure with its values, corrected once, and the hours they give back", async () => {
    expect(hubResults.parse(await a.get("results"))).toEqual({ measures: [], hours: null });
    await a.ours(async (tx) => {
      const [m] = await tx.query<{ id: string }>(
        `insert into hub_measure (customer_id, name, unit, goal, direction, every, times_a_week, minutes_each)
         values ($1, 'Örnek süre', 'dakika', 10, 'down', 'week', 30, 2) returning id`,
        [a.id],
      );
      const add = (day: string, value: number, corrects: string | null = null) =>
        tx.query<{ id: string }>(
          `insert into hub_measure_value (customer_id, measure_id, day, value, corrects)
           values ($1, $2, $3, $4, $5) returning id`,
          [a.id, m?.id, day, value, corrects],
        );
      await add("2026-11-02", 40);
      const [wrong] = await add("2026-11-09", 99);
      await add("2026-11-09", 30, wrong?.id);
    });
    const { measures, hours } = hubResults.parse(await a.get("results"));
    expect(measures).toHaveLength(1);
    expect(measures[0]).toMatchObject({
      ...{ name: "Örnek süre", unit: "dakika", goal: 10, direction: "down", product: null },
      saves: { times_a_week: 30, minutes_each: 2 },
      values: [
        { on: "2026-11-02", value: 40 },
        { on: "2026-11-09", value: 30 },
      ],
    });
    expect(hours).toMatchObject({ total: 10, a_week: 10 });
    expect(hubResults.parse(await b.get("results")).measures).toEqual([]);
  });
});

it("our side reads the same three pages through its own door", async () => {
  for (const path of ["requests", "documents", "results"]) {
    const ours = await h.call(`/api/customers/${a.short}/hub/${path}`, {
      cookie: h.founder.cookie,
    });
    expect(ours.status, ours.text).toBe(200);
    // One of us without a card has a name for us, and none for a customer.
    const words = JSON.stringify(ours.json).replaceAll('"Örnek Kurucu"', "null");
    expect(JSON.parse(words)).toEqual(await a.get(path));
  }
});
