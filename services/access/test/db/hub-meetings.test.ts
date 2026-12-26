// The customer's meetings: what of an unshared note reaches them (nothing), another customer's numbers, a point added to
// an agenda, and what the meetings before left open. Örnek data only.

import { randomUUID } from "node:crypto";
import { type HubMeeting, hubMeeting, hubMeetingSearch, hubMeetings } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inCustomer } from "../../src/data/customer/tx.js";
import { hubPool } from "../../src/platform/node.js";
import { hubHarness } from "./hub-support.js";
import { asOwner } from "./support.js";

let real: ReturnType<typeof hubPool>;
let h: Awaited<ReturnType<typeof hubHarness>>;
let a: Awaited<ReturnType<typeof company>>;
let b: Awaited<ReturnType<typeof company>>;

/** A customer with a held meeting whose notes are shared, one whose notes are a draft, and one to come. */
async function company(name: string) {
  const c = await h.customer(name, 2);
  const cookie = await h.walkIn(c.short, c.first);
  const [shared, draft, planned] = [randomUUID(), randomUUID(), randomUUID()];
  const [done, open] = [randomUUID(), randomUUID()];
  const ours = <T>(run: Parameters<typeof inCustomer<T>>[3]) =>
    inCustomer(h.pool, c.id, `ours:${h.founder.id}`, run);
  await ours(async (tx) => {
    await tx.query(
      `insert into hub_meeting (id, customer_id, title, starts_at, minutes, place, state, note_state) values
         ($2, $1, 'Örnek ilk', now() - interval '14 days', 45, 'meet', 'held', 'draft'),
         ($3, $1, 'Örnek ikinci', now() - interval '7 days', 45, 'meet', 'held', 'draft'),
         ($4, $1, 'Örnek gelecek', now() + interval '7 days', 45, 'meet', 'planned', 'none')`,
      [c.id, shared, draft, planned],
    );
    for (const [meeting, word] of [
      [shared, "açık"],
      [draft, "gizli"],
    ]) {
      await tx.query(
        `insert into hub_meeting_point (customer_id, meeting_id, text) values ($1, $2, $3)`,
        [c.id, meeting, `Örnek madde ${word}`],
      );
      await tx.query(
        `insert into hub_meeting_note (customer_id, meeting_id, topic, text) values
           ($1, $2, null, $3), ($1, $2, 'Örnek konu', $4)`,
        [c.id, meeting, `Örnek özet ${word}`, `Örnek not ${word}`],
      );
      await tx.query(
        "insert into hub_decision (customer_id, meeting_id, text) values ($1, $2, $3)",
        [c.id, meeting, `Örnek karar ${word}`],
      );
    }
    await tx.query(
      `insert into hub_task (id, customer_id, meeting_id, text, our_person) values
         ($2, $1, $4, 'Örnek görev açık', $5), ($3, $1, $4, 'Örnek görev biten', $5),
         (gen_random_uuid(), $1, $6, 'Örnek görev gizli', $5)`,
      [c.id, open, done, shared, h.founder.id, draft],
    );
    await tx.query("update hub_task set done_at = now() - interval '13 days' where id = $1", [
      done,
    ]);
    await tx.query("update hub_meeting set note_state = 'shared' where id = $1", [shared]);
  });
  const nos = await asOwner<{ id: string; no: number }>(
    "select id, no from hub_meeting where customer_id = $1",
    [c.id],
    true,
  );
  const noOf = (id: string) => nos.find((m) => m.id === id)?.no as number;
  return { ...c, cookie, ours, shared, draft, planned, noOf };
}

const get = (cookie: string | undefined, path: string) =>
  h.call(`/api/c/hub/${path}`, cookie ? { cookie } : {});
const meetingOf = async (cookie: string, no: number): Promise<HubMeeting> => {
  const reply = await get(cookie, `meetings/${no}`);
  expect(reply.status, reply.text).toBe(200);
  return hubMeeting.parse(reply.json);
};
const act = async (cookie: string, name: string, body: unknown) => {
  const reply = await h.call(`/api/c/hub/acts/${name}`, { method: "POST", body, cookie });
  return { status: reply.status, json: reply.json as Record<string, unknown> };
};
const OK = { status: 200, json: { ok: true } };
const said = (status: number, error: string) => ({ status, json: { error } });

beforeAll(async () => {
  real = hubPool(process.env.HUB_DATABASE_URL as string, () => {});
  h = await hubHarness({ hubDb: real });
  a = await company("Örnek Bir");
  b = await company("Örnek İki");
}, 60_000);
afterAll(async () => {
  await h.end();
  await real.end();
});

describe("a note that is not shared", () => {
  it("is in no answer: not its words, not its decisions, not even their count", async () => {
    const list = await get(a.cookie, "meetings");
    const home = await get(a.cookie, "home");
    const draft = await get(a.cookie, `meetings/${a.noOf(a.draft)}`);
    const next = await get(a.cookie, `meetings/${a.noOf(a.planned)}`);
    for (const reply of [list, home, draft, next]) {
      expect(reply.status, reply.text).toBe(200);
      expect(reply.text).not.toMatch(/özet gizli|not gizli|karar gizli|görev gizli/);
    }
    const [, second] = hubMeetings.parse(list.json).meetings;
    expect(second).toMatchObject({ notes: "draft", about: null, decisions: 0, points: 1 });
    const whole = hubMeeting.parse(draft.json);
    expect(whole.notes).toMatchObject({ state: "draft", shared_at: null, items: [] });
    expect([whole.decisions, whole.tasks]).toEqual([[], []]);
  });

  it("once shared: the summary tells what it was about, and all of it is there", async () => {
    const [, , first] = hubMeetings.parse((await get(a.cookie, "meetings")).json).meetings;
    expect(first).toMatchObject({ notes: "shared", about: "Örnek özet açık", decisions: 1 });
    const whole = await meetingOf(a.cookie, a.noOf(a.shared));
    expect(whole.notes.items.map((n) => [n.topic, n.text])).toEqual([
      [null, "Örnek özet açık"],
      ["Örnek konu", "Örnek not açık"],
    ]);
    expect(whole.decisions.map((d) => d.text)).toEqual(["Örnek karar açık"]);
    expect(whole.tasks).toHaveLength(2);
  });
});

describe("searching the notes", () => {
  const find = async (words: string, cookie = a.cookie) => {
    const reply = await get(cookie, `meetings/search?q=${encodeURIComponent(words)}`);
    expect(reply.status, reply.text).toBe(200);
    return hubMeetingSearch.parse(reply.json).found.map((f) => [f.kind, f.text]);
  };

  it("finds a decision, a note by its topic, and never a word of a draft", async () => {
    expect(await find("KARAR")).toEqual([["decision", "Örnek karar açık"]]);
    expect(await find("konu")).toEqual([["note", "Örnek not açık"]]);
    expect(await find("gizli")).toEqual([]);
  });

  it("tells a decision's reason when the word stands there, and leaves out what is removed", async () => {
    await a.ours((tx) =>
      tx.query(
        `insert into hub_decision (customer_id, meeting_id, text, reason)
         values ($1, $2, 'Örnek rapor cuma günü', 'Perşembe sayım yapılıyor')`,
        [a.id, a.shared],
      ),
    );
    const found = async (words: string) => {
      const reply = await get(a.cookie, `meetings/search?q=${encodeURIComponent(words)}`);
      return hubMeetingSearch.parse(reply.json).found.map((f) => [f.text, f.reason]);
    };
    expect(await found("sayım")).toEqual([["Örnek rapor cuma günü", "Perşembe sayım yapılıyor"]]);
    expect(await found("rapor")).toEqual([["Örnek rapor cuma günü", null]]);
    // Taken out of a draft before it was shared: it was never said to the customer.
    // A customer of its own: the numbers of the other two stay as they are.
    const c = await company("Örnek Üç");
    const meeting = randomUUID();
    await c.ours(async (tx) => {
      await tx.query(
        `insert into hub_meeting (id, customer_id, title, starts_at, minutes, place, state, note_state)
         values ($2, $1, 'Örnek üçüncü', now() - interval '3 days', 45, 'meet', 'held', 'draft')`,
        [c.id, meeting],
      );
      await tx.query(
        "insert into hub_decision (customer_id, meeting_id, text) values ($1, $2, 'Örnek silinen karar')",
        [c.id, meeting],
      );
      await tx.query("update hub_decision set removed_at = now() where meeting_id = $1", [meeting]);
      await tx.query("update hub_meeting set note_state = 'shared' where id = $1", [meeting]);
    });
    const gone = await get(c.cookie, "meetings/search?q=silinen");
    expect(gone.text).toBe('{"found":[]}');
  });

  it("finds a word with and without its Turkish letters, and takes a sign as a letter", async () => {
    for (const words of ["açık", "AÇIK", "AÇİK", "acik"]) {
      expect([words, (await find(words)).length]).toEqual([words, 3]);
    }
    for (const words of ["%%", "__", "\\\\", "a%k", "a_ık"]) {
      expect([words, await find(words)]).toEqual([words, []]);
    }
  });

  it("answers for a word of a draft, of a corrected note and of a stranger as for one that is nowhere", async () => {
    await a.ours((tx) =>
      tx.query(
        `insert into hub_meeting_note (customer_id, meeting_id, topic, text, corrects)
         select customer_id, meeting_id, topic, 'Örnek düzeltilmiş', id from hub_meeting_note
          where meeting_id = $1 and topic is not null`,
        [a.shared],
      ),
    );
    await b.ours((tx) =>
      tx.query(
        `insert into hub_meeting_note (customer_id, meeting_id, topic, text, corrects)
         select customer_id, meeting_id, topic, 'Örnek yabancıkelime', id from hub_meeting_note
          where meeting_id = $1 and topic is not null`,
        [b.shared],
      ),
    );
    const nowhere = await get(a.cookie, "meetings/search?q=hiçyok");
    expect(nowhere.text).toBe('{"found":[]}');
    for (const words of ["gizli", "not açık", "yabancıkelime"]) {
      const reply = await get(a.cookie, `meetings/search?q=${encodeURIComponent(words)}`);
      expect([words, reply.status, reply.text]).toEqual([words, 200, nowhere.text]);
    }
    expect(await find("düzeltilmiş")).toEqual([["note", "Örnek düzeltilmiş"]]);
  });

  it("asks for two letters, and for a sign-in", async () => {
    expect((await get(a.cookie, "meetings/search?q=a")).status).toBe(400);
    expect((await get(a.cookie, "meetings/search")).status).toBe(400);
    expect((await get(undefined, "meetings/search?q=karar")).status).toBe(401);
  });

  it("finds nothing of another customer", async () => {
    const theirs = await find("karar", b.cookie);
    expect(theirs).toEqual([["decision", "Örnek karar açık"]]);
    const all = await get(b.cookie, "meetings/search?q=%C3%B6rnek");
    expect(all.text).not.toContain("Örnek Bir");
  });
});

describe("the meeting to come", () => {
  it("brings what the earlier meetings with shared notes left open, and says that the last note is coming", async () => {
    const next = await meetingOf(a.cookie, a.noOf(a.planned));
    expect(next.last_time).toMatchObject({ no: a.noOf(a.draft), notes: "draft" });
    expect(next.last_time?.points.map((p) => p.text)).toEqual(["Örnek madde açık"]);
    expect(next.last_time?.tasks.map((t) => t.text)).toEqual(["Örnek görev açık"]);
    expect(next.can).toEqual({ add_point: true, add_file: true });
  });

  it("takes a point, once for one double press, and shows who added it", async () => {
    const body = { meeting_id: a.planned, text: "Örnek yeni madde" };
    expect(await act(a.cookie, "add_point", body)).toEqual(OK);
    expect(await act(a.cookie, "add_point", body)).toEqual(OK);
    const points = (await meetingOf(a.cookie, a.noOf(a.planned))).points;
    expect(points.map((p) => [p.text, p.by?.name, p.state])).toEqual([
      ["Örnek yeni madde", a.first.name, "open"],
    ]);
  });

  it("takes a file with the point, and lists a sent file of the meeting", async () => {
    const bytes = new TextEncoder().encode("Örnek dosya");
    const sha256 = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
    const fileId = randomUUID();
    await a.ours((tx) =>
      tx.query(
        `insert into hub_file (id, customer_id, name, type, bytes, sha256, storage_key, shown, meeting_id)
         values ($1, $2, 'Örnek ek.pdf', 'application/pdf', 5, $3, $4, true, $5)`,
        [fileId, a.id, sha256, `${a.id}/hub/${fileId}`, a.planned],
      ),
    );
    const listed = await meetingOf(a.cookie, a.noOf(a.planned));
    expect(listed.files.map((f) => [f.name, f.by?.id])).toEqual([["Örnek ek.pdf", h.founder.id]]);
    const body = { meeting_id: a.planned, text: "Örnek ekli madde", file_id: fileId };
    expect(await act(a.cookie, "add_point", body)).toEqual(OK);
    const after = await meetingOf(a.cookie, a.noOf(a.planned));
    expect(after.points.at(-1)?.file?.name).toBe("Örnek ek.pdf");
    expect(after.files).toEqual([]);
  });

  it("takes no point once it is over, and none from another customer", async () => {
    const late = { meeting_id: a.shared, text: "Örnek geç" };
    expect(await act(a.cookie, "add_point", late)).toEqual(said(409, "meeting_over"));
    const foreign = { meeting_id: b.planned, text: "Örnek yabancı" };
    expect(await act(a.cookie, "add_point", foreign)).toEqual(said(404, "not_found"));
    const file = { meeting_id: a.planned, text: "Örnek", file_id: randomUUID() };
    expect(await act(a.cookie, "add_point", file)).toEqual(said(404, "not_found"));
  });
});

describe("another customer", () => {
  it("answers as a meeting that is not there, and none of theirs is in the list", async () => {
    // Both have numbers 1 to 3. A fourth for the first only, to ask for by its number from the second.
    await a.ours((tx) =>
      tx.query(
        `insert into hub_meeting (customer_id, title, starts_at, minutes, place) values
           ($1, 'Örnek yalnız bir', now() + interval '20 days', 30, 'phone')`,
        [a.id],
      ),
    );
    const theirs = await get(b.cookie, "meetings/4");
    const nowhere = await get(b.cookie, "meetings/999");
    expect([theirs.status, theirs.text]).toEqual([404, '{"error":"not_found"}']);
    expect(nowhere.text).toBe(theirs.text);
    for (const no of ["0", "01", "gorusme-1", "1%27"]) {
      expect([no, (await get(b.cookie, `meetings/${no}`)).status]).toEqual([no, 404]);
    }
    const list = await get(b.cookie, "meetings");
    expect(list.text).not.toContain("Örnek yalnız bir");
    expect(list.text).not.toContain(a.planned);
  });
});
