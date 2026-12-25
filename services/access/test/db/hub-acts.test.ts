// What a customer does in the hub: every act done, refused for each reason the contract names, pressed twice, and by two
// people at once. Two customers of the same shape stand beside each other, so every number is there twice.

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inCustomer } from "../../src/data/customer/tx.js";
import { hubPool } from "../../src/platform/node.js";
import { hubHarness } from "./hub-support.js";
import { asOwner } from "./support.js";

let h: Awaited<ReturnType<typeof hubHarness>>;
let pool: ReturnType<typeof hubPool>;
type Side = Awaited<ReturnType<typeof company>>;
let a: Side;
let b: Side;

/** A customer with two people who may answer for its stages, a third who may not, and one of each thing that waits. */
async function company(name: string) {
  const c = await h.customer(name, 3);
  const cookies = await Promise.all(c.people.map((p) => h.walkIn(c.short, p)));
  const [one, two, three] = cookies as [string, string, string];
  const ids = c.people.map((p) => p.id) as [string, string, string];
  const meeting = randomUUID();
  const held = randomUUID();
  await inCustomer(h.pool, c.id, `ours:${h.founder.id}`, async (tx) => {
    await tx.query(
      `insert into customer_duty (customer_id, side, topic, their_person, their_deputy, since)
       values ($1, 'theirs', 'direction', $2, $3, current_date - 9)`,
      [c.id, ids[0], ids[1]],
    );
    await tx.query(
      `insert into hub_meeting (id, customer_id, title, starts_at, minutes, place, state) values
         ($2, $1, 'Örnek toplantı', now() + interval '2 days', 45, 'meet', 'planned'),
         ($3, $1, 'Örnek eski toplantı', now() - interval '2 days', 45, 'meet', 'held')`,
      [c.id, meeting, held],
    );
    await tx.query(
      "insert into hub_letter (customer_id, text, signed_by) values ($1, 'Örnek not', $2)",
      [c.id, h.founder.id],
    );
  });
  let ord = 0;
  /** A stage in work, with a question of the day and one of the approval, or with neither. */
  const stage = () =>
    inCustomer(h.pool, c.id, `ours:${h.founder.id}`, async (tx) => {
      const id = randomUUID();
      const date = randomUUID();
      const approval = randomUUID();
      ord++;
      await tx.query(
        "insert into hub_stage (id, customer_id, product_id, ord, name, state) values ($1, $2, $3, $4, $5, 'working')",
        [id, c.id, c.productId, ord, `Örnek aşama ${ord}`],
      );
      await tx.query(
        `insert into hub_stage_date (id, customer_id, stage_id, day, state, reason) values
           (gen_random_uuid(), $1, $2, current_date + 9, 'first', null)`,
        [c.id, id],
      );
      await tx.query(
        `insert into hub_stage_date (id, customer_id, stage_id, day, state, reason) values
           ($3, $1, $2, current_date + 12, 'asked', 'Örnek neden')`,
        [c.id, id, date],
      );
      await tx.query("insert into hub_approval (id, customer_id, stage_id) values ($3, $1, $2)", [
        c.id,
        id,
        approval,
      ]);
      return { id, no: ord, date, approval };
    });
  const task = async (theirs: number | null) => {
    const id = randomUUID();
    await inCustomer(h.pool, c.id, `ours:${h.founder.id}`, (tx) =>
      tx.query(
        "insert into hub_task (id, customer_id, text, their_person, our_person) values ($1, $2, 'Örnek görev', $3, $4)",
        [id, c.id, theirs === null ? null : ids[theirs], theirs === null ? h.founder.id : null],
      ),
    );
    return id;
  };
  return { ...c, one, two, three, ids, meeting, held, stage, task, first: await stage() };
}

const act = async (cookie: string | undefined, name: string, body: unknown) => {
  const reply = await h.call(`/api/c/hub/acts/${name}`, {
    method: "POST",
    body,
    ...(cookie && { cookie }),
  });
  return { status: reply.status, json: reply.json as Record<string, unknown> };
};
const said = (status: number, error: string) => ({ status, json: { error } });
const OK = { status: 200, json: { ok: true } };
const read = async (cookie: string, path: string) =>
  // biome-ignore lint/suspicious/noExplicitAny: the shapes are held in hub-reads.test.ts
  (await h.call(`/api/c/hub/${path}`, { cookie })).json as any;
const requests = (customerId: string, title: string) =>
  asOwner<Record<string, unknown>>(
    "select * from hub_request where customer_id = $1 and title = $2 order by no",
    [customerId, title],
    true,
  );

beforeAll(async () => {
  pool = hubPool(process.env.HUB_DATABASE_URL as string, () => {});
  h = await hubHarness({ hubDb: pool });
  // The customers know the one of us they may ask for: whoever has a card.
  await inCustomer(h.pool, randomUUID(), `ours:${h.founder.id}`, (tx) =>
    tx.query("insert into our_card (person_id, name) values ($1, 'Örnek Bizden')", [h.founder.id]),
  );
  a = await company("Örnek Birinci");
  b = await company("Örnek İkinci");
}, 60_000);
afterAll(async () => {
  await h.end();
  await pool.end();
});

describe("a new day", () => {
  it("is accepted, and the plan stands on it. The second answer finds it answered, also from somebody else", async () => {
    const s = await a.stage();
    expect(await act(a.one, "answer_date", { date_id: s.date, answer: "accepted" })).toEqual(OK);
    const stage = await read(a.one, `stages/${s.no}`);
    const [day] = await asOwner<{ day: string }>("select (current_date + 12)::text as day");
    expect(stage).toMatchObject({ date: day?.day, asked_date: null });
    for (const who of [a.one, a.two, a.three]) {
      const again = await act(who, "answer_date", { date_id: s.date, answer: "accepted" });
      expect(again).toEqual(said(409, "already_answered"));
    }
  });

  it("is declined with a reason only", async () => {
    const s = await a.stage();
    expect(await act(a.one, "answer_date", { date_id: s.date, answer: "declined" })).toEqual(
      said(400, "bad_request"),
    );
    const no = { date_id: s.date, answer: "declined", note: "O hafta kapalıyız." };
    expect(await act(a.two, "answer_date", no)).toEqual(OK);
    const [row] = await asOwner(
      "select state, note, answered_by from hub_stage_date where id = $1",
      [s.date],
      true,
    );
    expect(row).toEqual({ state: "declined", note: no.note, answered_by: `theirs:${a.ids[1]}` });
  });

  it("is not for a person who does not answer for the stage", async () => {
    const s = await a.stage();
    expect(await act(a.three, "answer_date", { date_id: s.date, answer: "accepted" })).toEqual(
      said(403, "not_yours"),
    );
  });

  it("answered by two people at the same moment: one answer stands", async () => {
    for (let round = 0; round < 5; round++) {
      const s = await a.stage();
      const both = await Promise.all([
        act(a.one, "answer_date", { date_id: s.date, answer: "accepted" }),
        act(a.two, "answer_date", { date_id: s.date, answer: "declined", note: "Örnek" }),
      ]);
      expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(both.find((r) => r.status === 409)?.json).toEqual({ error: "already_answered" });
    }
  });
});

describe("an approval", () => {
  it("is given once, and the stage is done", async () => {
    const s = await a.stage();
    expect(
      await act(a.three, "answer_approval", { approval_id: s.approval, answer: "approved" }),
    ).toEqual(said(403, "not_yours"));
    const both = await Promise.all([
      act(a.one, "answer_approval", { approval_id: s.approval, answer: "approved" }),
      act(a.two, "answer_approval", { approval_id: s.approval, answer: "approved" }),
    ]);
    expect(both).toContainEqual(OK);
    expect(both).toContainEqual(said(409, "already_answered"));
    const [row] = await asOwner("select state from hub_stage where id = $1", [s.id], true);
    expect(row).toEqual({ state: "done" });
  });

  it("is sent back with what to correct only, and the stage goes on", async () => {
    const s = await a.stage();
    const back = { approval_id: s.approval, answer: "sent_back" };
    // No reason, one of spaces, and one of letters nobody sees.
    for (const more of [{}, { note: " \t\n" }, { note: "\u200b\u00a0\u2060\u00ad" }]) {
      expect(await act(a.one, "answer_approval", { ...back, ...more })).toEqual(
        said(400, "bad_request"),
      );
    }
    expect(await act(a.one, "answer_approval", { ...back, note: "Üçüncü sayfa eksik." })).toEqual(
      OK,
    );
    const [row] = await asOwner("select state from hub_stage where id = $1", [s.id], true);
    expect(row).toEqual({ state: "working" });
  });

  it("we took back is not there any more", async () => {
    const s = await a.stage();
    await inCustomer(h.pool, a.id, `ours:${h.founder.id}`, (tx) =>
      tx.query("update hub_approval set taken_back_at = now() where id = $1", [s.approval]),
    );
    expect(
      await act(a.one, "answer_approval", { approval_id: s.approval, answer: "approved" }),
    ).toEqual(said(404, "not_found"));
  });
});

describe("a task", () => {
  it("is ticked by its own person, once", async () => {
    const task_id = await a.task(0);
    expect(await act(a.two, "tick_task", { task_id })).toEqual(said(403, "not_yours"));
    const twice = await Promise.all([
      act(a.one, "tick_task", { task_id }),
      act(a.one, "tick_task", { task_id }),
    ]);
    expect(twice).toContainEqual(OK);
    expect(twice).toContainEqual(said(409, "already_done"));
  });

  it("of ours is seen and not theirs to tick", async () => {
    expect(await act(a.one, "tick_task", { task_id: await a.task(null) })).toEqual(
      said(403, "not_yours"),
    );
  });
});

describe("the letter of the first day", () => {
  it("is put away for this person only, and twice says the same", async () => {
    // The second person puts it away before the main page was ever opened.
    for (const who of [a.two, a.two]) expect(await act(who, "put_letter_away", {})).toEqual(OK);
    expect((await read(a.two, "home")).letter).toBeNull();
    expect((await read(a.one, "home")).letter.text).toBe("Örnek not");
  });
});

describe("a request", () => {
  it("is written whole, with its number and the time of the answer", async () => {
    const body = {
      kind: "problem",
      title: "Örnek sayfa açılmıyor",
      text: "Dünden beri.",
      product_id: a.productId,
      page: "/c/is-birligi",
    };
    const done = await act(a.one, "send_request", body);
    expect(done.status).toBe(200);
    const [row, ...more] = await requests(a.id, body.title);
    expect(more).toEqual([]);
    expect(row).toMatchObject({
      ...body,
      no: done.json.no,
      from_person: a.ids[0],
      state: "sent",
      owner: null,
    });
    expect(Number(row?.answer_due)).toBeGreaterThan(Number(row?.at));
  });

  it("sent twice, also at the same moment, is one request with one number", async () => {
    const body = { kind: "ask", title: "Örnek çift basış" };
    const sent = await Promise.all(
      Array.from({ length: 4 }, () => act(a.one, "send_request", body)),
    );
    expect(new Set(sent.map((r) => r.json.no)).size).toBe(1);
    expect(await requests(a.id, body.title)).toHaveLength(1);
    // Another person with the same words, and the same person with others, mean it.
    expect((await act(a.two, "send_request", body)).json.no).not.toBe(sent[0]?.json.no);
    expect((await act(a.one, "send_request", { ...body, kind: "complaint" })).status).toBe(200);
    // And so does the same person later.
    // One transaction, so no other test ever meets the table without its rules.
    await asOwner(
      `do $$ begin
         alter table hub_request disable trigger user;
         update hub_request set at = at - interval '6 minutes' where title = 'Örnek çift basış';
         alter table hub_request enable trigger user;
       end $$`,
      [],
      true,
    );
    expect((await act(a.one, "send_request", body)).status).toBe(200);
    expect(await requests(a.id, body.title)).toHaveLength(4);
  });

  it("with a product, a file or a page that is not theirs writes nothing", async () => {
    const body = { kind: "ask", title: "Örnek yabancı" };
    for (const [more, status, word] of [
      [{ product_id: b.productId }, 404, "not_found"],
      [{ product_id: randomUUID() }, 404, "not_found"],
      [{ files: [randomUUID()] }, 404, "not_found"],
      [{ page: "https://ornek.example/" }, 400, "bad_request"],
      [{ text: "sıfır \u0000 bayt" }, 400, "bad_request"],
      [{ owner: a.ids[0] }, 400, "bad_request"],
      [{ customer_id: b.id }, 400, "bad_request"],
    ] as const) {
      expect(await act(a.one, "send_request", { ...body, ...more })).toEqual(said(status, word));
    }
    expect(await requests(a.id, body.title)).toEqual([]);
  });

  it("for a meeting names times, people of both sides, and the meeting it follows or replaces", async () => {
    const body = {
      title: "Örnek görüşme isteği",
      times: ["2027-01-11T10:00:00+03:00", "2027-01-12T14:30:00+03:00"],
      people: [a.ids[1], h.founder.id],
      after: a.held,
      instead_of: a.meeting,
    };
    const done = await act(a.one, "ask_meeting", body);
    expect(done, JSON.stringify(done)).toMatchObject({ status: 200 });
    const row = (await requests(a.id, body.title))[0] as Record<string, unknown>;
    expect(row).toMatchObject({
      kind: "ask",
      people: body.people,
      after_meeting: a.held,
      instead_of: a.meeting,
    });
    expect((row.times as Date[]).map((t) => t.toISOString())).toEqual([
      "2027-01-11T07:00:00.000Z",
      "2027-01-12T11:30:00.000Z",
    ]);
  });

  it("for another time of a meeting that is over: meeting_over. Of a stranger's: not_found", async () => {
    const title = "Örnek başka saat";
    expect(await act(a.one, "ask_meeting", { title, instead_of: a.held })).toEqual(
      said(409, "meeting_over"),
    );
    for (const more of [
      { instead_of: b.meeting },
      { instead_of: randomUUID() },
      { after: b.held },
      { people: [b.ids[0]] },
      { people: [randomUUID()] },
    ]) {
      expect([more, await act(a.one, "ask_meeting", { title, ...more })]).toEqual([
        more,
        said(404, "not_found"),
      ]);
    }
    expect(await requests(a.id, title)).toEqual([]);
  });
});

describe("who may not act", () => {
  /** One body for each act that would be done by the right person. */
  const bodies = (c: Side) => ({
    answer_date: { date_id: c.first.date, answer: "accepted" },
    answer_approval: { approval_id: c.first.approval, answer: "approved" },
    tick_task: { task_id: c.first.id },
    write_line: { request_id: c.first.id, text: "Örnek yasak" },
    put_letter_away: {},
    send_request: { kind: "ask", title: "Örnek yasak" },
    ask_meeting: { title: "Örnek yasak" },
  });

  it("without a sign-in, after signing out, switched off, and after the access ended", async () => {
    const c = await h.customer("Örnek Kapalı", 4);
    const [out, off, ended, gone] = (await Promise.all(
      c.people.map((p) => h.walkIn(c.short, p)),
    )) as [string, string, string, string];
    await h.call("/api/c/sign-out", { method: "POST", cookie: out });
    await asOwner("update person set disabled_at = now() where email = $1", [c.people[1]?.email]);
    await h.press(c.short, "end-access", { person_id: c.people[2]?.id });
    await h.gone(c.id, c.people[3]?.id as string);
    for (const [name, body] of Object.entries(bodies(a))) {
      for (const cookie of [undefined, out, off, ended]) {
        expect([name, await act(cookie, name, body)]).toEqual([name, said(401, "not_signed_in")]);
      }
      expect([name, await act(gone, name, body)]).toEqual([name, said(403, "not_open")]);
      // The door is shut before anybody looks at what was sent, or whether there is such an act.
      expect(await act(gone, name, { nonsense: true })).toEqual(said(403, "not_open"));
    }
    expect(await act(gone, "no_such_act", {})).toEqual(said(403, "not_open"));
    expect(await requests(c.id, "Örnek yasak")).toEqual([]);
  });

  it("another customer's thing answers as one that is not there, and nothing of it changes", async () => {
    const s = b.first;
    const theirTask = await b.task(0);
    for (const [name, key, id, more] of [
      ["answer_date", "date_id", s.date, { answer: "accepted" }],
      ["answer_approval", "approval_id", s.approval, { answer: "approved" }],
      ["tick_task", "task_id", theirTask, {}],
    ] as const) {
      const foreign = await act(a.one, name, { [key]: id, ...more });
      expect([name, foreign]).toEqual([name, said(404, "not_found")]);
      expect(await act(a.one, name, { [key]: randomUUID(), ...more })).toEqual(foreign);
    }
    const [still] = await asOwner(
      `select (select state from hub_stage_date where id = $1) as date, (select answer from hub_approval where id = $2) as approval,
              (select done_at from hub_task where id = $3) as task`,
      [s.date, s.approval, theirTask],
      true,
    );
    expect(still).toEqual({ date: "asked", approval: null, task: null });
  });

  it("a body that is none, too long or of another act is refused, and so is an act that is not there", async () => {
    for (const body of [
      undefined,
      null,
      [],
      "x",
      { date_id: "1", answer: "accepted" },
      { task_id: a.first.id },
    ]) {
      expect(await act(a.one, "answer_date", body)).toEqual(said(400, "bad_request"));
    }
    const long = { kind: "ask", title: "Örnek uzun", text: "x".repeat(70_000) };
    expect(await act(a.one, "send_request", long)).toEqual(said(400, "bad_request"));
    for (const name of ["no_such_act", "constructor", "__proto__"]) {
      expect([name, await act(a.one, name, {})]).toEqual([name, said(404, "not_found")]);
    }
  });

  it("from another site: refused before the sign-in is looked at", async () => {
    const reply = await h.call("/api/c/hub/acts/put_letter_away", {
      method: "POST",
      body: {},
      cookie: a.one,
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect([reply.status, reply.json]).toEqual([403, { error: "cross_site" }]);
  });
});

describe("two customers at the same moment", () => {
  it("twenty requests of both land where they belong, numbered for themselves", async () => {
    const all = await Promise.all(
      Array.from({ length: 20 }, (_, i) => {
        const c = i % 2 === 0 ? a : b;
        return act(i % 4 < 2 ? c.one : c.two, "send_request", {
          kind: "ask",
          title: `Örnek sıra ${i}`,
        });
      }),
    );
    expect(all.map((r) => r.status)).toEqual(Array(20).fill(200));
    const rows = await asOwner<{
      customer_id: string;
      title: string;
      no: number;
      from_person: string;
    }>(
      "select customer_id, title, no, from_person from hub_request where title like 'Örnek sıra %'",
      [],
      true,
    );
    expect(rows).toHaveLength(20);
    for (const row of rows) {
      const i = Number(row.title.split(" ").at(-1));
      const c = i % 2 === 0 ? a : b;
      expect(row).toMatchObject({
        customer_id: c.id,
        from_person: c.ids[i % 4 < 2 ? 0 : 1],
        no: all[i]?.json.no,
      });
    }
    for (const c of [a, b]) {
      const numbers = rows.filter((r) => r.customer_id === c.id).map((r) => r.no);
      expect(new Set(numbers).size).toBe(10);
    }
  });
});
