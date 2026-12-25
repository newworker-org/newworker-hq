// The private calendar address: what a calendar program reads with no sign-in (title, time and link, of one company
// only), that a new address stops the old one, and that it ends with the person's access and last day. Örnek data only.

import { randomUUID } from "node:crypto";
import { HUB_CALENDARS_A_DAY, hubCalendar } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inCustomer } from "../../src/data/customer/tx.js";
import { hubPool } from "../../src/platform/node.js";
import { hubHarness } from "./hub-support.js";

let real: ReturnType<typeof hubPool>;
let h: Awaited<ReturnType<typeof hubHarness>>;

/** A customer of two, with a meeting that has a point and a note, one to come with a link, and one called off. */
async function company(name: string) {
  const c = await h.customer(name, 2);
  const cookie = await h.walkIn(c.short, c.first);
  const [held, planned, off] = [randomUUID(), randomUUID(), randomUUID()];
  await inCustomer(h.pool, c.id, `ours:${h.founder.id}`, async (tx) => {
    await tx.query(
      `insert into hub_meeting (id, customer_id, title, starts_at, minutes, place, link, state, note_state) values
         ($2, $1, $5, '2026-12-01T11:00:00+03:00', 45, 'meet', null, 'held', 'draft'),
         ($3, $1, $6, '2027-01-05T14:00:00+03:00', 30, 'meet', 'https://meet.example/ornek', 'planned', 'none'),
         ($4, $1, $7, '2027-01-07T10:00:00+03:00', 60, 'onsite', null, 'planned', 'none')`,
      [c.id, held, planned, off, `${name} ilk`, `${name} gelecek`, `${name} iptal`],
    );
    await tx.query("update hub_meeting set state = 'cancelled' where id = $1", [off]);
    await tx.query(
      "insert into hub_meeting_point (customer_id, meeting_id, text) values ($1, $2, 'Örnek madde gizli')",
      [c.id, planned],
    );
    await tx.query(
      "insert into hub_meeting_note (customer_id, meeting_id, text) values ($1, $2, 'Örnek özet gizli')",
      [c.id, held],
    );
    await tx.query("update hub_meeting set note_state = 'shared' where id = $1", [held]);
  });
  return { ...c, cookie };
}

const state = async (cookie: string) => {
  const reply = await h.call("/api/c/hub/calendar", { cookie });
  expect(reply.status, reply.text).toBe(200);
  return hubCalendar.parse(reply.json);
};
const make = async (cookie: string | undefined) => {
  const reply = await h.call("/api/c/hub/acts/new_calendar", {
    ...{ method: "POST", body: {} },
    ...(cookie ? { cookie } : {}),
  });
  return { status: reply.status, ...(reply.json as { path?: string; error?: string }) };
};
/** As a calendar program asks: the address and nothing else. */
const read = (path: string | undefined) => h.call(path as string, {});

beforeAll(async () => {
  real = hubPool(process.env.HUB_DATABASE_URL as string, () => {});
  h = await hubHarness({ hubDb: real });
}, 60_000);
afterAll(async () => {
  await h.end();
  await real.end();
});

describe("a private calendar address", () => {
  it("gives every meeting's title, time and link with no sign-in, and nothing of an agenda or a note", async () => {
    const a = await company("Örnek Üç");
    const b = await company("Örnek Dört");
    expect(await state(a.cookie)).toEqual({ since: null });
    const made = await make(a.cookie);
    expect(made.status).toBe(200);
    expect((await state(a.cookie)).since).not.toBeNull();

    const file = await read(made.path);
    expect(file.status, file.text).toBe(200);
    expect(file.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(file.headers.get("cache-control")).toContain("no-store");
    const text = file.text.replaceAll("\r\n ", "");
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(text).toContain("SUMMARY:Örnek Üç ilk\r\n");
    expect(text).toContain(
      "DTSTART:20270105T110000Z\r\nDTEND:20270105T113000Z\r\nSUMMARY:Örnek Üç gelecek\r\nURL:https://meet.example/ornek\r\n",
    );
    expect(text).toContain("SUMMARY:Örnek Üç iptal\r\nSTATUS:CANCELLED\r\n");
    expect(text).not.toMatch(/gizli|DESCRIPTION|ATTENDEE|LOCATION/);
    expect(text).not.toContain(b.name);
  });

  it("stops when a new one is made, and another person's stays", async () => {
    const c = await company("Örnek Beş");
    const colleague = await h.walkIn(c.short, c.people[1] as (typeof c.people)[number]);
    const first = await make(c.cookie);
    const theirs = await make(colleague);
    const second = await make(c.cookie);
    expect(second.path).not.toBe(first.path);
    expect((await read(first.path)).status).toBe(404);
    expect((await read(second.path)).status).toBe(200);
    expect((await read(theirs.path)).status).toBe(200);
  });

  it("ends with the access for good, and gives nothing after the person's last day", async () => {
    const c = await company("Örnek Altı");
    const other = c.people[1] as (typeof c.people)[number];
    const colleague = await h.walkIn(c.short, other);
    const mine = await make(c.cookie);
    const theirs = await make(colleague);
    const ended = await h.press(c.short, "end-access", { person_id: c.first.id });
    expect(ended.status, ended.text).toBe(200);
    expect((await read(mine.path)).status).toBe(404);
    expect((await read(theirs.path)).status).toBe(200);
    // Opened again, the old address stays dead and the person has none.
    await h.forgetCodes(c.first.email);
    const again = await h.walkIn(c.short, c.first);
    expect((await read(mine.path)).status).toBe(404);
    expect(await state(again)).toEqual({ since: null });
    await h.gone(c.id, other.id);
    expect((await read(theirs.path)).status).toBe(404);
  });

  it("answers one word for every address that opens nothing, and only a signed-in person makes one", async () => {
    expect((await make(undefined)).status).toBe(401);
    for (const path of [
      `/api/c/calendar/${"A".repeat(43)}.ics`,
      `/api/c/calendar/${"A".repeat(43)}`,
      "/api/c/calendar/kisa.ics",
    ]) {
      const reply = await read(path);
      expect([reply.status, reply.text]).toEqual([404, "Not found"]);
    }
  });

  it("is made at most so many times a day", async () => {
    const c = await company("Örnek Yedi");
    for (let i = 0; i < HUB_CALENDARS_A_DAY; i += 1)
      expect((await make(c.cookie)).status).toBe(200);
    expect(await make(c.cookie)).toMatchObject({ status: 429, error: "too_many" });
  });
});
