// A request after it was sent: everybody of its customer reads it and may write under it, nobody of another customer does
// either, and one person sends so many in an hour and no more. Örnek data only.

import { randomUUID } from "node:crypto";
import {
  HUB_LINES_AN_HOUR,
  HUB_POINTS_AN_HOUR,
  HUB_REQUESTS_AN_HOUR,
  type HubRequest,
  hubRequest,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inCustomer } from "../../src/data/customer/tx.js";
import { hubPool } from "../../src/platform/node.js";
import { hubHarness } from "./hub-support.js";
import { asOwner } from "./support.js";

let pool: ReturnType<typeof hubPool>;
let h: Awaited<ReturnType<typeof hubHarness>>;
let a: Awaited<ReturnType<typeof company>>;
let b: Awaited<ReturnType<typeof company>>;

async function company(name: string) {
  const c = await h.customer(name, 3);
  const cookies = await Promise.all(c.people.map((p) => h.walkIn(c.short, p)));
  const [one, two, three] = cookies as [string, string, string];
  const ours = <T>(run: Parameters<typeof inCustomer<T>>[3]) =>
    inCustomer(h.pool, c.id, `ours:${h.founder.id}`, run);
  /** A new request of the first person, with its id. */
  const ask = async (title: string) => {
    const { status, json } = await act(one, "send_request", { kind: "ask", title });
    expect(status).toBe(200);
    return whole(one, json.no as number);
  };
  /** Our answer, and that it waits for them now. */
  const answer = (id: string, text: string) =>
    ours(async (tx) => {
      await tx.query(
        "insert into hub_request_line (customer_id, request_id, text) values ($1, $2, $3)",
        [c.id, id, text],
      );
      await tx.query("update hub_request set state = 'waits_for_you', owner = $2 where id = $1", [
        id,
        h.founder.id,
      ]);
    });
  /** A file one of ours put here, shown or not. */
  const file = async (shown: boolean, requestId: string | null = null) => {
    const id = randomUUID();
    await ours((tx) =>
      tx.query(
        `insert into hub_file (id, customer_id, name, type, bytes, sha256, storage_key, shown, request_id)
         values ($1, $2, 'Örnek ek.pdf', 'application/pdf', 5, $3, $4, $5, $6)`,
        [id, c.id, "0".repeat(64), `${c.id}/hub/${id}`, shown, requestId],
      ),
    );
    return id;
  };
  return { ...c, one, two, three, ours, ask, answer, file };
}

const get = (cookie: string, path: string) => h.call(`/api/c/hub/${path}`, { cookie });
const whole = async (cookie: string, no: number): Promise<HubRequest> => {
  const reply = await get(cookie, `requests/${no}`);
  expect(reply.status, reply.text).toBe(200);
  return hubRequest.parse(reply.json);
};
const act = async (cookie: string, name: string, body: unknown) => {
  const reply = await h.call(`/api/c/hub/acts/${name}`, { method: "POST", body, cookie });
  return { status: reply.status, json: reply.json as Record<string, unknown> };
};
const OK = { status: 200, json: { ok: true } };
const said = (status: number, error: string) => ({ status, json: { error } });

beforeAll(async () => {
  pool = hubPool(process.env.HUB_DATABASE_URL as string, () => {});
  h = await hubHarness({ hubDb: pool });
  a = await company("Örnek Soran");
  b = await company("Örnek Öteki");
}, 60_000);
afterAll(async () => {
  await h.end();
  await pool.end();
});

describe("a request that waits for the customer", () => {
  it("is read and answered by anybody of them, and goes on", async () => {
    const { id, no, state } = await a.ask("Örnek rapor");
    expect(state).toBe("sent");
    await a.answer(id, "Örnek: hangi ay?");
    const waits = await whole(a.two, no);
    expect(waits).toMatchObject({
      ...{ state: "waits_for_you", from: { id: a.first.id }, owner: { id: h.founder.id } },
      lines: [{ text: "Örnek: hangi ay?", by: { id: h.founder.id, side: "ours" }, file: null }],
      can: { write: true },
    });
    expect(waits.first_answer_at).toBe(waits.lines[0]?.at);

    // Pressed twice, also at the same moment: one line.
    const line = { request_id: id, text: "Kasım." };
    const both = await Promise.all([
      act(a.two, "write_line", line),
      act(a.two, "write_line", line),
    ]);
    expect([...both, await act(a.two, "write_line", line)]).toEqual([OK, OK, OK]);
    const after = await whole(a.one, no);
    expect(after.state).toBe("working");
    expect(after.lines.map((l) => [l.text, l.by.id])).toEqual([
      ["Örnek: hangi ay?", h.founder.id],
      ["Kasım.", a.people[1]?.id],
    ]);
    expect(after.last_at).toBe(after.lines[1]?.at);

    // The same word to a second question is an answer again. So is it from somebody else.
    await a.answer(id, "Örnek: peki ikinci sayfa?");
    expect(await act(a.two, "write_line", line)).toEqual(OK);
    expect(await act(a.three, "write_line", line)).toEqual(OK);
    expect((await whole(a.one, no)).lines).toHaveLength(5);
  });

  it("that is done is opened again by a line", async () => {
    const { id, no } = await a.ask("Örnek biten");
    await a.ours((tx) => tx.query("update hub_request set state = 'done' where id = $1", [id]));
    expect(await act(a.one, "write_line", { request_id: id, text: "Yine oldu." })).toEqual(OK);
    expect((await whole(a.one, no)).state).toBe("working");
  });

  it("shows a file once: on its line, or beside the request. One that is not shown is nowhere", async () => {
    const { id, no } = await a.ask("Örnek dosyalı");
    const [beside, hidden, onLine] = [
      await a.file(true, id),
      await a.file(false, id),
      await a.file(true, id),
    ];
    const line = { request_id: id, text: "Ekte." };
    expect(await act(a.one, "write_line", { ...line, file_id: hidden })).toEqual(
      said(404, "not_found"),
    );
    expect(await act(a.one, "write_line", { ...line, file_id: onLine })).toEqual(OK);
    const found = await whole(a.one, no);
    expect(found.files.map((f) => f.id)).toEqual([beside]);
    expect(found.lines.map((l) => l.file?.id)).toEqual([onLine]);
  });
});

describe("another customer", () => {
  it("reads nothing, writes nothing, and hears the same as for a request that is not there", async () => {
    let last = await a.ask("Örnek gizli");
    while (last.no < 5) last = await a.ask(`Örnek gizli ${last.no}`);
    const theirs = await get(b.one, `requests/${last.no}`);
    expect([theirs.status, theirs.text]).toEqual([404, '{"error":"not_found"}']);
    for (const no of ["999", "0", "01", "talep-1", "1%27"]) {
      const reply = await get(b.one, `requests/${no}`);
      expect([no, reply.status, reply.text]).toEqual([no, 404, theirs.text]);
    }
    const own = await b.ask("Örnek kendi");
    for (const body of [
      { request_id: last.id, text: "Örnek yabancı" },
      { request_id: randomUUID(), text: "Örnek yabancı" },
      { request_id: own.id, text: "Örnek yabancı", file_id: await a.file(true) },
    ]) {
      expect(await act(b.one, "write_line", body)).toEqual(said(404, "not_found"));
    }
    for (const text of ["", "  \n", "\u200b"]) {
      expect(await act(b.one, "write_line", { request_id: own.id, text })).toEqual(
        said(400, "bad_request"),
      );
    }
    expect(
      await asOwner("select 1 from hub_request_line where text = 'Örnek yabancı'", [], true),
    ).toEqual([]);
  });
});

describe("how many in an hour", () => {
  it("thirty requests of one person, a wish for a meeting among them. A second press is none", async () => {
    const c = await company("Örnek Sık");
    const send = (i: number) =>
      i % 2
        ? act(c.one, "send_request", { kind: "ask", title: `Örnek ${i}` })
        : act(c.one, "ask_meeting", { title: `Örnek ${i}` });
    const all = await Promise.all(Array.from({ length: HUB_REQUESTS_AN_HOUR }, (_, i) => send(i)));
    expect(all.map((r) => r.status)).toEqual(Array(HUB_REQUESTS_AN_HOUR).fill(200));
    expect(await send(100)).toEqual(said(429, "too_many"));
    expect(await send(101)).toEqual(said(429, "too_many"));
    expect(await send(1)).toEqual(all[1]);
    // The next person of the same customer has thirty of their own.
    expect((await act(c.two, "send_request", { kind: "ask", title: "Örnek" })).status).toBe(200);
  });

  it("sixty lines, and sixty points for meetings, of one person", async () => {
    const c = await company("Örnek Yazan");
    const { id } = await c.ask("Örnek uzun");
    const meeting = randomUUID();
    await c.ours((tx) =>
      tx.query(
        `insert into hub_meeting (id, customer_id, title, starts_at, minutes, place, state)
         values ($1, $2, 'Örnek toplantı', now() + interval '2 days', 45, 'meet', 'planned')`,
        [meeting, c.id],
      ),
    );
    for (const [name, to, most] of [
      ["write_line", { request_id: id }, HUB_LINES_AN_HOUR],
      ["add_point", { meeting_id: meeting }, HUB_POINTS_AN_HOUR],
    ] as const) {
      const send = (cookie: string, i: number) => act(cookie, name, { ...to, text: `Örnek ${i}` });
      // All at once: whoever comes sixty-first is told, whatever the order.
      const all = await Promise.all(Array.from({ length: most + 1 }, (_, i) => send(c.one, i)));
      expect(all.filter((r) => r.status === 200)).toHaveLength(most);
      expect(all.filter((r) => r.status !== 200)).toEqual([said(429, "too_many")]);
      expect(await send(c.two, 0)).toEqual(OK);
    }
  }, 30_000);
});
