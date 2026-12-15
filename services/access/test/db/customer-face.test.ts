// Task C1.2 (plan 5): a customer's face. For Sahip and Üye no answer carries USD, an H or F area, a phase, our reports
// on them or exam answers; every write is refused; "Onlar" (one of us with the view header) gets the same bytes as a
// real Üye. There is no customer door yet (C2): a real customer's requests come through a door made here, with the
// data built on their session (memberPool), as C2's door will. Every route the app has is walked, so a new route
// is checked the day it is added. Örnek data only.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  brainReply,
  claimSheet,
  isReportSheet,
  mapFactsReply,
  mapReply,
  meReply,
  newBrainReply,
  packageReply,
  recordPagesReply,
  recordSheet,
  reportListReply,
  reportReply,
  teamJobsReply,
  thingClaimsReply,
  thingSheet,
} from "@hq/contracts";
import { Hono, type MiddlewareHandler } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { US_ID, VIEW_HEADER } from "../../src/auth/face.js";
import type { SignedIn } from "../../src/auth/sign-in.js";
import { createData } from "../../src/data/index.js";
import { memberPool } from "../../src/data/tx.js";
import { folderStore, nodePool } from "../../src/platform/node.js";
import { apiRoutes } from "../../src/routes/api.js";
import type { Team } from "../../src/teams.js";
import { printRound } from "../../src/work/print.js";
import { devSettings } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const founderEmail = `${unique("founder")}@example.com`;
const ORIGIN = "http://localhost:8787";
const SECRET = unique("GIZLI").toUpperCase();
const WORKER = unique("ornek-yuz");
const TEAM_KEY = unique("ornek-ekip");

let h: ReturnType<typeof harness>;
const pool = nodePool(ACCESS_URL, () => {});
const ours = createData(pool);

type Made = { id: string; slug: string };
let a: Made;
let b: Made;
let founderId: string;
/** Ids in Brain A: what they see, and what only we see. */
const seen = {
  thing: "",
  claim: "",
  record: "",
  claim2: "",
  fromNote: "",
  guest: "",
  guest2: "",
  first: "",
  group: "",
};
const ourOnly = { thing: "", claim: "", f: "", record: "", tie: "", note: "", ourView: "" };
const hiddenIds = () => [
  ourOnly.thing,
  ourOnly.claim,
  ourOnly.f,
  ourOnly.record,
  ourOnly.tie,
  ourOnly.note,
  ourOnly.ourView,
];

async function brain(name: string): Promise<Made> {
  const reply = await h.call("/api/brains", {
    method: "POST",
    body: { name, kind: "company", state: "customer" },
  });
  expect(reply.status).toBe(201);
  const made = newBrainReply.parse(reply.json).brain;
  return { id: made.id, slug: made.slug };
}

const one = async (sql: string, values: unknown[]) =>
  (await asOwner<{ id: string }>(sql, values, true))[0]?.id ?? "";

/** A customer's app: the service's routes, behind a door that lets this session in, on data built on it. */
async function customer(role: "owner" | "member") {
  const { person } = await ours.addPerson({
    email: `${unique("ornek-musteri")}@example.com`,
    name: "Örnek Müşteri",
    role: "customer",
  });
  const now = new Date();
  await ours.addMember({ brainId: a.id, personId: person.id, role, addedBy: founderId, now });
  const session = await ours.startSession({
    personId: person.id,
    tokenSha256: unique("token"),
    now,
    expiresAt: new Date(now.getTime() + 60 * 60 * 1000),
    ip: null,
    agent: null,
  });
  const door: MiddlewareHandler<SignedIn> = async (c, next) => {
    c.set("person", person);
    c.set("session", session);
    return next();
  };
  const app = new Hono();
  app.route("/api", apiRoutes(h.platform, createData(memberPool(pool, session)), door));
  return app;
}

type Asker = (path: string, method?: string) => Promise<{ status: number; text: string }>;

const callOf =
  (app: Hono, headers: Record<string, string> = {}): Asker =>
  async (path, method = "GET") => {
    const reply = await app.request(`${ORIGIN}/api${path}`, {
      method,
      headers: {
        accept: "application/json",
        "sec-fetch-site": "same-origin",
        ...(method === "GET" ? {} : { "content-type": "application/json" }),
        ...headers,
      },
      ...(method === "GET" ? {} : { body: "{}" }),
    });
    return { status: reply.status, text: await reply.text() };
  };

let sahip: Asker;
let uye: Asker;
/** One of us, with and without "Onlar". */
let usAs: (role: string) => Asker;
let us: Asker;

/** What must never be in a customer's answer: the words only we see, an H or F area, money, a phase. */
function banned(text: string): string[] {
  const found: string[] = [];
  if (text.includes(SECRET)) found.push("a text only we see");
  if (/"(section_code|code)":"[HF]"/.test(text)) found.push("an H or F area");
  if (/"question_code":"[HF]\d/.test(text)) found.push("a question of H or F");
  for (const id of hiddenIds()) if (text.includes(id)) found.push(`an id only we see (${id})`);
  const walk = (v: unknown, key: string) => {
    // A page cursor is base64 of the last row's key: it must not name a row only we see.
    if (typeof v === "string" && /^[A-Za-z0-9_-]{16,}$/.test(v)) {
      const inside = Buffer.from(v, "base64url").toString("utf8");
      for (const id of hiddenIds()) if (inside.includes(id)) found.push(`a cursor naming ${id}`);
    }
    if (Array.isArray(v)) for (const x of v) walk(x, key);
    else if (typeof v === "object" && v !== null)
      for (const [k, x] of Object.entries(v)) walk(x, k);
    else if (v !== null && /usd/i.test(key)) found.push(`money in ${key}`);
    // Contract list 7, line 13: a month's share of the allowance is money too.
    else if (v !== null && key === "share") found.push("money in share");
    else if (v !== null && /^(phase|from_phase|to_phase|report)$/.test(key)) found.push(key);
  };
  try {
    walk(JSON.parse(text), "");
  } catch {
    // not JSON: the texts above are enough
  }
  return found;
}

/** Each route's path with its parameters filled, once per id the test knows (an id may be any of them). */
function fills(path: string): string[] {
  const ids = [
    seen.thing,
    seen.claim,
    seen.record,
    seen.fromNote,
    seen.guest,
    seen.guest2,
    seen.first,
    seen.group,
    ...hiddenIds(),
  ];
  let out = [path.replace(/^\/api/, "")];
  const named: Record<string, string> = {
    slug: a.slug,
    key: TEAM_KEY,
    team: TEAM_KEY,
    worker: WORKER,
    code: "H",
    n: "1",
    token: "ornek-yok",
  };
  for (const param of path.match(/:[a-z_]+/g) ?? []) {
    const name = param.slice(1);
    const values = named[name] !== undefined ? [named[name] as string] : ids;
    out = out.flatMap((p) => values.map((v) => p.replace(param, v)));
  }
  // A list that pages: one row a page, so a cursor is made after every row.
  return out.flatMap((p) => (/\/(claims|facts|pages)$/.test(p) ? [p, `${p}?limit=1`] : [p]));
}

/** The app's own routes, as Hono lists them: every method and path a request can reach. */
function routes(app: Hono) {
  const all = app.routes.filter(
    (r) => ["GET", "POST", "PUT", "PATCH", "DELETE"].includes(r.method) && !r.path.includes("*"),
  );
  return [...new Map(all.map((r) => [`${r.method} ${r.path}`, r])).values()];
}

let realApp: Hono;

beforeAll(async () => {
  const teams: Team[] = [
    {
      key: TEAM_KEY,
      mark: "OY",
      name: "Örnek yüz",
      starts_on: ["hand"],
      brains: "all",
      steps: [{ id: WORKER, worker: WORKER }],
    },
  ];
  // A folder for kept files: the reports' PDFs (P.3) are kept and read back.
  h = harness(devSettings(founderEmail), {
    teams,
    files: folderStore(mkdtempSync(join(tmpdir(), "hq-face-"))),
  });
  founderId = (await addPerson(h.data, { email: founderEmail, name: "Örnek Kurucu" })).id;
  a = await brain(`Örnek Yapı ${unique("a")}`);
  b = await brain(`Örnek Başka ${unique("b")}`);
  await asOwner("update brain set phase = 'P2' where id = $1", [a.id]);

  // What they see: a thing in B, a fact on it from a file. What only we see: a thing and a fact in H, a fact in F,
  // and a tie from their thing to ours.
  // Their files come as uploads; a note we typed is ours even when it feeds a fact of theirs.
  const upload = (title: string) =>
    one(
      `insert into record (brain_id, kind, origin, title, state, sensitivity, sorted_by)
       values ($1, 'note', 'upload', $2, 'parsed', 1, 'hand') returning id::text`,
      [a.id, title],
    );
  seen.record = await upload("Örnek belge");
  ourOnly.note = await one(
    `insert into record (brain_id, kind, origin, title, state, sensitivity)
     values ($1, 'note', 'typed', $2, 'parsed', 1) returning id::text`,
    [a.id, `Örnek ${SECRET} araştırma notu`],
  );
  seen.thing = await one(
    "insert into thing (brain_id, name, section_code) values ($1, 'Örnek Proje', 'B') returning id::text",
    [a.id],
  );
  ourOnly.thing = await one(
    "insert into thing (brain_id, name, section_code) values ($1, $2, 'H') returning id::text",
    [a.id, `Örnek ${SECRET} sorun`],
  );
  seen.claim = await one(
    `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id, seen_by)
     values ($1, 'fact', $2, 'B', 'Örnek kısa', 'Örnek görünen cümle.', 'hand', $3, 'us') returning id::text`,
    [a.id, seen.thing, seen.record],
  );
  // A file that feeds a fact of theirs and a fact of ours: its text speaks of our matter.
  ourOnly.record = await upload(`Örnek ${SECRET} belge`);
  await asOwner(
    `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
     values ($1, $2, 1, 0, 40, $3, 1)`,
    [ourOnly.record, a.id, `Örnek metin: ${SECRET} sorun burada.`],
    true,
  );
  seen.claim2 = await one(
    `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id, seen_by)
     values ($1, 'fact', $2, 'B', 'Örnek ikinci', 'Örnek ikinci cümle.', 'hand', $3, 'us') returning id::text`,
    [a.id, seen.thing, ourOnly.record],
  );
  // A fact of theirs from our note: the fact shows; the note, its passage and its words do not.
  const notePassage = await one(
    `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
     values ($1, $2, 1, 0, 40, $3, 1) returning id::text`,
    [ourOnly.note, a.id, `Örnek not: ${SECRET} burada.`],
  );
  seen.fromNote = await one(
    `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id, passage_id,
                        quote, seen_by)
     values ($1, 'fact', $2, 'B', 'Örnek üçüncü', 'Örnek üçüncü cümle.', 'hand', $3, $4, $5, 'us')
     returning id::text`,
    [a.id, seen.thing, ourOnly.note, notePassage, `${SECRET} alıntı`],
  );
  ourOnly.claim = await one(
    `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, record_id, seen_by)
     values ($1, 'fact', $2, 'H', $3, $3, 'hand', $4, 'us') returning id::text`,
    [a.id, seen.thing, `Örnek ${SECRET} H`, ourOnly.record],
  );
  ourOnly.f = await one(
    `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, seen_by)
     values ($1, 'fact', $2, 'F', $3, $3, 'hand', 'us') returning id::text`,
    [a.id, ourOnly.thing, `Örnek ${SECRET} F`],
  );
  ourOnly.tie = await one(
    `insert into claim (brain_id, kind, about_id, to_id, relation, section_code, short, body, origin, seen_by)
     values ($1, 'relation', $2, $3, 'part_of', 'H', $4, $4, 'hand', 'us') returning id::text`,
    [a.id, seen.thing, ourOnly.thing, `Örnek ${SECRET} bağ`],
  );
  // Raporlar (P.1): the guest edition, the first report (one line rests on our H fact, one on theirs) and
  // "Bizim görüşümüz", in that order; and a report of a group, which only opens from inside a report.
  const line = (text: string, claims: string[]) => ({ text, claims });
  const report = async (
    room: boolean,
    body: object,
    claims: string[],
    edition: number,
    scope = "brain",
  ) =>
    one(
      `with r as (insert into report (brain_id, scope, scope_key, edition, room, body, sensitivity, written_by)
                  values ($1, $4, case when $4 = 'brain' then '' else 'B' end, $6, $2, $3::jsonb, 1, 'reporter')
                  returning id),
            l as (insert into report_claim (report_id, brain_id, claim_id, used)
                  select r.id, $1, x, true from r, unnest($5::uuid[]) as x)
       select id::text from r`,
      [a.id, room, JSON.stringify(body), scope, claims, edition],
    );
  const empty = { notable: [], people: [], changed: [], gaps: [], next: [] };
  seen.guest = await report(true, { ...empty, lead: line("Örnek misafir özeti", []) }, [], 1);
  seen.first = await report(
    false,
    {
      ...empty,
      // The lead rests on our H fact: a customer gets an empty title and a lead of "—".
      lead: line(`Örnek ${SECRET} ilk rapor`, [seen.claim, ourOnly.claim]),
      notable: [
        line("Örnek görünen satır", [seen.claim]),
        line(`Örnek ${SECRET} satır`, [ourOnly.claim]),
      ],
    },
    [seen.claim, ourOnly.claim],
    1,
  );
  ourOnly.ourView = await report(
    false,
    { ...empty, lead: line(`Örnek ${SECRET} görüş`, []) },
    [],
    2,
  );
  // A later guest edition: after our view, so a customer's numbers would show a gap if they were ours.
  seen.guest2 = await report(true, { ...empty, lead: line("Örnek yeni misafir özeti", []) }, [], 2);
  seen.group = await report(
    false,
    { ...empty, lead: line(`Örnek ${SECRET} grup`, []) },
    [],
    1,
    "group",
  );
  // The reporter freezes each report as it writes it (data/reports.ts): every one here is a finished report.
  await asOwner("update report set frozen = true where brain_id = $1", [a.id], true);

  // Money: a package with USD, and a job of their team that cost something.
  const put = await h.call(`/api/brains/${a.slug}/package`, {
    method: "PUT",
    body: { month_usd: 10, ask_reserve_usd: 1, storage_bytes: 1024 ** 3 },
  });
  expect(put.status).toBe(200);
  const task = await one(
    `insert into task (brain_id, worker, trigger, state, asked_by) values ($1, $2, 'hand', 'done', $3) returning id::text`,
    [a.id, WORKER, founderId],
  );
  await asOwner(
    `insert into run_step (task_id, n, brain_id, worker, kind, verb, cost_usd)
     values ($1, 1, $2, $3, 'model', 'read', 0.5)`,
    [task, a.id, WORKER],
    true,
  );

  realApp = await customer("member");
  uye = callOf(realApp);
  sahip = callOf(await customer("owner"));
  usAs = (role) => callOf(h.app, { [VIEW_HEADER]: role });
  us = callOf(h.app);
});
afterAll(async () => {
  await h.end();
  await pool.end();
});

describe("every read, as Sahip, as Üye and as Onlar", () => {
  it("is refused or carries nothing that only we see", async () => {
    const reads = routes(realApp).filter((r) => r.method === "GET");
    expect(reads.length).toBeGreaterThan(40);
    const leaks: string[] = [];
    let answered = 0;
    for (const route of reads) {
      for (const path of fills(route.path)) {
        for (const [who, asker] of [
          ["Sahip", sahip],
          ["Üye", uye],
          ["Onlar Üye", usAs("member")],
          ["Onlar Sahip", usAs("owner")],
        ] as const) {
          const reply = await asker(path);
          if (reply.status === 200) answered++;
          // 409: a report's PDF not printed yet (P.3), a code and nothing of the Brain.
          else expect([400, 403, 404, 409, 503], `${who} GET ${path}`).toContain(reply.status);
          for (const what of banned(reply.text)) leaks.push(`${who} GET ${path}: ${what}`);
        }
      }
    }
    expect(leaks).toEqual([]);
    // Not an empty face: the reads they need answer.
    expect(answered).toBeGreaterThan(20);
  }, 60_000);

  it("our side still sees what only we see", async () => {
    const map = await us(`/brains/${a.slug}/map`);
    expect(map.text).toContain(SECRET);
    expect(banned((await us(`/brains/${a.slug}/package`)).text)).toContain("money in month_usd");
  });
});

describe("what they see is still there, in the contract's shapes", () => {
  it("the Brain, its Map, their thing, their fact, their file, their team's jobs and the package", async () => {
    const get = async (path: string) => {
      const reply = await uye(path);
      expect(reply.status, path).toBe(200);
      return JSON.parse(reply.text) as unknown;
    };
    const page = brainReply.parse(await get(`/brains/${a.slug}`));
    expect(page.brain.phase).toBeNull();
    expect(page.sections.map((s) => s.code)).not.toContain("H");
    expect(page.sections.map((s) => s.code)).toContain("B");

    const map = mapReply.parse(await get(`/brains/${a.slug}/map`));
    expect(map.things.map((t) => t.id)).toEqual([seen.thing]);
    // Their thing counts only their facts: the one from their file, the one from the mixed file, the one from our note.
    expect(map.things[0]?.claims).toBe(3);
    expect(map.ties).toEqual([]);
    expect(map.total.claims).toBe(map.sections.reduce((n, s) => n + s.claims, 0));
    // The card counts what the Map shows, not the whole Brain.
    expect(page.brain.claims).toBe(3);
    expect(page.brain.holes).toBe(map.total.holes);
    expect(page.summary).toBeNull();

    const sheet = thingSheet.parse(await get(`/brains/${a.slug}/things/${seen.thing}`));
    expect(sheet.claims.map((c) => c.id)).toContain(seen.claim);
    expect(sheet.claims.length).toBe(3);
    expect(sheet.ties).toEqual([]);
    expect(sheet.report).toBeNull();
    thingClaimsReply.parse(await get(`/brains/${a.slug}/things/${seen.thing}/claims`));
    const facts = mapFactsReply.parse(
      await get(`/brains/${a.slug}/map/things/${seen.thing}/facts`),
    );
    expect(facts.facts.length).toBe(3);

    const fact = claimSheet.parse(await get(`/brains/${a.slug}/claims/${seen.claim}`));
    expect(fact.claim.mine).toBeUndefined();
    const fromNote = claimSheet.parse(await get(`/brains/${a.slug}/claims/${seen.fromNote}`));
    expect(fromNote.claim).toMatchObject({ source: null, passage: null, quote: null });
    const record = recordSheet.parse(await get(`/brains/${a.slug}/records/${seen.record}`));
    expect(record.record.claims.map((c) => c.id)).toEqual([seen.claim]);
    recordPagesReply.parse(await get(`/brains/${a.slug}/records/${seen.record}/pages`));

    const jobs = teamJobsReply.parse(await get(`/brains/${a.slug}/teams/${TEAM_KEY}/jobs`));
    expect(jobs.jobs.length).toBe(1);
    expect(jobs.jobs[0]?.cost_usd).toBeNull();
    // C2.3: one of us who started it reads "newworker", never their name.
    expect(jobs.jobs[0]?.started_by).toEqual({ id: US_ID, name: "newworker" });
    expect(JSON.stringify(jobs)).not.toContain("Örnek Kurucu");
    const pack = packageReply.parse(await get(`/brains/${a.slug}/package`));
    expect(pack.package?.month_usd).toBeNull();
    expect(meReply.parse(await get("/me")).own_brain).toBeNull();
  });

  it("Raporlar: the guest edition and the first report, never Bizim görüşümüz, and no line on a fact only we see", async () => {
    for (const asker of [uye, sahip, usAs("member")]) {
      const list = await asker(`/brains/${a.slug}/reports`);
      expect(list.status).toBe(200);
      const reports = reportListReply.parse(JSON.parse(list.text)).reports;
      // Counted only over what they see: our view between them leaves no gap.
      expect(reports.map((r) => [r.number, r.kind])).toEqual([
        [3, "guest"],
        [2, "first"],
        [1, "guest"],
      ]);
      expect(Object.keys(reports[0] ?? {}).sort()).toEqual(
        [
          "frozen",
          "headline",
          "id",
          "kind",
          "number",
          "pdf",
          "printing",
          "title",
          "topic",
          "written_at",
        ].sort(),
      );
      const first = reportReply.parse(
        JSON.parse((await asker(`/brains/${a.slug}/reports/${seen.first}`)).text),
      ).report;
      if (isReportSheet(first.body)) throw new Error("the old form was planted");
      expect(first.body.notable.map((l) => l.text)).toEqual(["Örnek görünen satır"]);
      expect(first.body.lead).toEqual({ text: "—", claims: [] });
      expect(first.written_by).toBe("newworker");
      expect(reports.map((r) => r.title)).toEqual([
        "Örnek yeni misafir özeti",
        "",
        "Örnek misafir özeti",
      ]);
      const later = reportReply.parse(
        JSON.parse((await asker(`/brains/${a.slug}/reports/${seen.guest2}`)).text),
      ).report;
      expect(later.number).toBe(3);
      expect(first.kind).toBe("first");
      for (const path of [
        `/brains/${a.slug}/reports/${ourOnly.ourView}`,
        `/brains/${a.slug}/reports/${seen.group}`,
        `/brains/${a.slug}/reports?scope=brain`,
        `/brains/${a.slug}/reports?scope=group&key=B`,
      ]) {
        expect((await asker(path)).status, path).toBe(404);
      }
      expect((await asker(`/brains/${a.slug}/reports`, "POST")).status).toBe(403);
      expect((await asker(`/brains/${a.slug}/groups`)).status).toBe(403);
    }
    // Our side sees all three, newest first, and every line.
    const ours = reportListReply.parse(JSON.parse((await us(`/brains/${a.slug}/reports`)).text));
    expect(ours.reports.map((r) => [r.number, r.kind])).toEqual([
      [4, "guest"],
      [3, "our_view"],
      [2, "first"],
      [1, "guest"],
    ]);
    const first = reportReply.parse(
      JSON.parse((await us(`/brains/${a.slug}/reports/${seen.first}`)).text),
    ).report;
    if (isReportSheet(first.body)) throw new Error("the old form was planted");
    expect(first.body.notable.length).toBe(2);
  });

  it("Raporlar's PDFs (P.3): not ready until printed; then theirs from what they read, ours whole, and none of ours for them", async () => {
    const pdf = (id: string) => `/brains/${a.slug}/reports/${id}/pdf`;
    expect((await uye(pdf(seen.first))).status).toBe(409);
    const before = reportListReply.parse(JSON.parse((await uye(`/brains/${a.slug}/reports`)).text));
    expect(before.reports.map((r) => [r.pdf, r.printing])).toEqual(
      before.reports.map(() => [null, true]),
    );
    // The loop's round, with a printer that keeps the page's own text, so the test can read what was printed.
    const print = async (html: string) => new TextEncoder().encode(html);
    const log: string[] = [];
    for (let round = 0; round < 200; round++) {
      const n = await printRound({
        data: ours,
        files: h.platform.files,
        clock: h.platform.clock,
        log: (l) => log.push(l),
        print,
        everyMs: 0,
      });
      if (n === 0) break;
    }
    expect(log.filter((l) => l.includes(a.id))).toEqual([]);
    for (const asker of [uye, sahip, usAs("member")]) {
      const first = await asker(pdf(seen.first));
      expect(first.status).toBe(200);
      expect(first.text).toContain("Örnek görünen satır");
      expect(first.text).not.toContain(SECRET);
      expect((await asker(pdf(seen.guest2))).status).toBe(200);
      for (const id of [ourOnly.ourView, ourOnly.ourView.toUpperCase(), seen.group]) {
        expect((await asker(pdf(id))).status, id).toBe(404);
      }
      // An id in capitals is the same report.
      expect((await asker(pdf(seen.first.toUpperCase()))).status).toBe(200);
    }
    const list = reportListReply.parse(JSON.parse((await uye(`/brains/${a.slug}/reports`)).text));
    // Every side printed: the loop marked printed_at, so the list names the address and stops saying "hazırlanıyor".
    expect(list.reports.map((r) => [r.pdf, r.printing])).toEqual(
      list.reports.map((r) => [`/brains/${a.slug}/reports/${r.id}/pdf`, false]),
    );
    // Ours: the whole report, our view too.
    expect((await us(pdf(seen.first))).text).toContain(SECRET);
    expect((await us(pdf(ourOnly.ourView))).status).toBe(200);
    // A kept file is never printed again: the round finds nothing left to print in this Brain.
    const again: string[] = [];
    await printRound({
      data: ours,
      files: h.platform.files,
      clock: h.platform.clock,
      log: (l) => again.push(l),
      print: async () => {
        throw new Error("printed twice");
      },
      everyMs: 0,
    });
    expect(again.filter((l) => l.includes(a.id))).toEqual([]);
  });

  it("a thing or a fact only we see answers 404, as one that is not there", async () => {
    for (const path of [
      `/brains/${a.slug}/things/${ourOnly.thing}`,
      `/brains/${a.slug}/claims/${ourOnly.claim}`,
      `/brains/${a.slug}/claims/${ourOnly.f}`,
      `/brains/${a.slug}/map/things/${ourOnly.thing}/facts`,
      `/brains/${a.slug}/things/${ourOnly.thing.toUpperCase()}/claims`,
      `/brains/${a.slug}/records/${ourOnly.record}`,
      `/brains/${a.slug}/records/${ourOnly.note}/pages`,
    ]) {
      expect((await uye(path)).status, path).toBe(404);
      expect((await usAs("member")(path)).status, path).toBe(404);
    }
  });
});

describe("the storage of their package (C2.3)", () => {
  it("the storage of their package: sizes and a level word, no money", async () => {
    const reply = await uye(`/brains/${a.slug}/storage`);
    expect(reply.status).toBe(200);
    expect(reply.text).not.toMatch(/usd|\$|share|spent|month/i);
    expect(Object.keys(JSON.parse(reply.text)).sort()).toEqual([
      "allowance_bytes",
      "level",
      "used_bytes",
    ]);
  });
});

describe("Onlar is a true view as", () => {
  it("gives the same answer as a real Üye on every read, refused or answered", async () => {
    const reads = routes(realApp).filter((r) => r.method === "GET");
    let same = 0;
    for (const route of reads) {
      for (const path of fills(route.path)) {
        if (path === "/me") continue; // the person differs: Örnek Kurucu is not Örnek Müşteri
        const real = await uye(path);
        const onlar = await usAs("member")(path);
        // Refused where they are refused, answered with the same bytes where they are answered.
        expect(onlar.status, path).toBe(real.status);
        if (real.status === 200) {
          expect(onlar.text, path).toBe(real.text);
          same++;
        }
      }
    }
    expect(same).toBeGreaterThan(10);
  }, 60_000);

  it("refuses a role that is not Sahip or Üye", async () => {
    expect((await usAs("founder")(`/brains/${a.slug}`)).status).toBe(400);
  });
});

describe("a customer reaches only their own Brain", () => {
  it("another Brain's reads answer 404, its lists are refused", async () => {
    expect((await uye(`/brains/${b.slug}`)).status).toBe(404);
    expect((await uye(`/brains/${b.slug}/map`)).status).toBe(404);
    // P.3: their own report's PDF asked through another Brain's address.
    expect((await uye(`/brains/${b.slug}/reports/${seen.first}/pdf`)).status).toBe(404);
    expect((await sahip("/brains")).status).toBe(403);
    expect((await sahip("/live")).status).toBe(403);
  });

  it("a merge's read and its Geri al are refused, even in their own Brain (T8-5c: not in FACE, so 403 before any card is looked up)", async () => {
    const item = crypto.randomUUID();
    for (const asker of [sahip, uye, usAs("owner"), usAs("member")]) {
      expect((await asker(`/brains/${a.slug}/merges/${item}`)).status).toBe(403);
      expect((await asker(`/brains/${a.slug}/merges/${item}/undo`, "POST")).status).toBe(403);
    }
  });
});

describe("a research round as it runs (R2.1)", () => {
  it("is ours: its live read is refused to Sahip, Üye and Onlar, even in their own Brain (not in FACE)", async () => {
    const round = crypto.randomUUID();
    for (const asker of [sahip, uye, usAs("owner"), usAs("member")]) {
      const reply = await asker(`/brains/${a.slug}/research/${round}/live`);
      expect(reply.status).toBe(403);
      expect(reply.text).toContain("not_allowed");
    }
  });
});

describe("every write, as Sahip, as Üye and as Onlar", () => {
  it("is refused (the lead's list: pause, resume, archive, unarchive and every route with no role check)", async () => {
    // C2.4: POST ask is the one write open to a real customer (customer-ask.test.ts); Onlar is still refused below.
    const asks = "/api/brains/:slug/ask";
    const writes = routes(realApp).filter(
      (r) =>
        r.method !== "GET" &&
        r.path !== "/api/sign-out" &&
        !r.path.startsWith("/api/p/") &&
        r.path !== asks,
    );
    expect(writes.length).toBeGreaterThan(40);
    const paths = writes.map((r) => r.path);
    for (const listed of [
      "/api/brains/:slug/pause",
      "/api/brains/:slug/resume",
      "/api/brains/:slug/archive",
      "/api/brains/:slug/unarchive",
      "/api/workers/:worker/pause",
      "/api/brains/:slug/links",
      "/api/links/:id/extend",
      "/api/brains/:slug/phase/move",
      "/api/brains",
      "/api/brains/:slug/research",
      "/api/jobs/:id/end",
      "/api/jobs/:id/retry",
      "/api/brains/:slug/files/:id/remove",
    ]) {
      expect(paths).toContain(listed);
    }
    const open: string[] = [];
    for (const route of writes) {
      const path = fills(route.path)[0] as string;
      for (const asker of [sahip, uye, usAs("member"), usAs("owner")]) {
        const reply = await asker(path, route.method);
        if (reply.status !== 403 || !reply.text.includes("not_allowed")) {
          open.push(`${route.method} ${path}: ${reply.status}`);
        }
      }
    }
    for (const asker of [usAs("member"), usAs("owner")]) {
      const reply = await asker(`/brains/${a.slug}/ask`, "POST");
      if (reply.status !== 403) open.push(`POST ask as Onlar: ${reply.status}`);
    }
    expect(open).toEqual([]);
    // Nothing changed: the Brain is still live and in its phase.
    const rows = await asOwner<{ life: string; phase: string }>(
      "select life, phase from brain where id = $1",
      [a.id],
    );
    expect(rows[0]).toEqual({ life: "active", phase: "P2" });
  });
});
