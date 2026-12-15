// The walk: the work area's states, the same ones the approved preview draws
// (preview/hq-work-area-3, its tools/shot3.js), pictured on a local Vite server. A founder is signed
// in and every /api call is answered here from the samples (src/test/fixtures.ts and
// src/test/fixtures-work.ts): the walk reads no real data. It checks nothing; it makes pictures to set
// beside the preview's.
//
//   pnpm --filter @hq/app e2e:walk --shots <dir>             every state at 1536 × 864 and 2570 × 1300
//   pnpm --filter @hq/app e2e:walk --shots <dir> --only map  only the states whose name holds "map"
//
// A state that could not be reached is said on the console ("missed …") and the walk goes on.
// Chromium: as bench.ts finds it.

import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Browser, chromium, type Page } from "playwright-core";
import { createServer } from "vite";
import { factDots } from "../src/map/bind.js";
import { place } from "../src/map/place.js";
import { sampleMap } from "../src/map/sample.js";
import { summarise } from "../src/map/summarise.js";
import { LIVE_ROOT, type LiveSample, liveSample } from "../src/research/live/samples.js";
import * as sample from "../src/test/fixtures.js";
import * as w from "../src/test/fixtures-work.js";
import { findChromium } from "./bench-chromium.js";

const here = import.meta.dirname;
const SLUG = w.WORK_BRAIN.slug;
const now = Date.now();
const made = w.work(now);
// The customer is in P2; the brains list says what waits in each Brain (Bugün's four lines).
const cust = {
  ...(sample.brains[4] as (typeof sample.brains)[number]),
  phase: "P2",
  waiting: 3,
  claims: 3400,
  gaps: 17,
};
const energy = { ...(sample.brains[3] as (typeof sample.brains)[number]), phase: "P0", waiting: 1 };

const phaseRead = {
  phase: "P2",
  items: [
    { id: "p0-dis-beyin", auto: true, exam: false, tick: null },
    {
      id: "p0-gorusme",
      auto: false,
      exam: false,
      tick: {
        by: { id: sample.me.person.id, name: "Örnek Kişi" },
        at: "2026-12-05T10:00:00.000Z",
        source: null,
      },
    },
  ],
  moves: [],
};

// The Map of a Brain with no bilgi yet: its sections and their open questions only.
const emptyMap = {
  brain: { slug: SLUG, name: cust.name, kind: "company", phase: "P2" },
  sections: [
    { code: "M", name: "Pazar", color: "data", pos: 1, us_only: false, claims: 0, holes: 3 },
    { code: "O", name: "Teklifler", color: "data", pos: 2, us_only: false, claims: 0, holes: 2 },
    { code: "R", name: "İlişkiler", color: "data", pos: 3, us_only: false, claims: 0, holes: 2 },
  ],
  things: [],
  ties: [],
  holes: [
    { section_code: "M", question_code: "M1", label: "Ciro" },
    { section_code: "M", question_code: "M2", label: "Rakipler" },
    { section_code: "M", question_code: "M3", label: "Yeni pazar" },
    { section_code: "O", question_code: "O1", label: "Ödeme şartı" },
    { section_code: "O", question_code: "O2", label: "Teslim süresi" },
    { section_code: "R", question_code: "R1", label: "Karar veren" },
    { section_code: "R", question_code: "R2", label: "Son görüşme" },
  ],
  total: { claims: 0, ties: 0, holes: 7 },
};

/** B3: the walk's Brain read as a public one (phase P0, an open link), for the tabs and the link in Ayarlar. */
let asPublic = false;
const publicCard = () => ({
  ...cust,
  phase: "P0",
  state: "prospect",
  share: {
    state: "open",
    link_id: "00000000-0000-4000-8000-000000000501",
    expires_at: new Date(now + 3 * 86_400_000).toISOString(),
    opens: 4,
    last_opened_at: new Date(now - 3_600_000).toISOString(),
  },
});
const links = {
  links: [
    {
      id: "00000000-0000-4000-8000-000000000501",
      report_id: "00000000-0000-4000-8000-000000000601",
      sections: [],
      expires_at: new Date(now + 3 * 86_400_000).toISOString(),
      revoked_at: null,
      locked: false,
      tries: 0,
      opens: 4,
      last_opened_at: new Date(now - 3_600_000).toISOString(),
      made_for: "Örnek Kişi",
      questions: 2,
    },
  ],
};

/** The research round the Map shows as it runs (R2.2), or null for none. */
let live: LiveSample | null = null;
/** Whether the round is a new Brain's first (its Map holds only what the round wrote). */
let newBrain = false;
/** The live round's job waits for a person with reason cap: a step the cap stopped below 100%, or a role with no money. */
let halted = false;
/** The live round's root waits for a person (a gate): it stands still. */
let rootPerson = false;
/** SF1: the stopped round's job names the card that lifts its cap (a role that sees money lifts it there). */
let haltItem = false;
/** SF1: a clash line with no fact to point at joins Bekleyen. */
let blindClash = false;
/** R2.3: after the first read, new facts come: one ("fly"), a burst of 60 ("burst"), or one that Denetle throws out. */
let pops: "fly" | "burst" | "throw" | "end" | null = null;
let livePolls = 0;
/** The fake id of the n-th new fact (never a real one). */
const popId = (n: number) => `00000000-0000-4000-8000-${String(900000000000 + n)}`;
/** The facts and checks that came after the page opened, by how many reads it made. */
function popEvents(base: ReturnType<typeof liveReply>["events"], polls: number) {
  if (!pops || polls < 2) return [];
  const topics = (big ? bigMap(500) : newBrain ? newMap(31) : sampleMap).things;
  const hosts = ["orneklojistik.com.tr", "ornek-haber.com.tr", "ornek-ekonomi.com"];
  const count =
    pops === "burst" ? 60 : pops === "throw" || pops === "end" ? 2 + Number(pops === "throw") : 1;
  const top = base.length;
  const at = new Date().toISOString();
  type Kind = "fact" | "thrown" | "passed";
  const fact = (i: number): Omit<(typeof base)[number], "kind"> & { kind: Kind } => {
    // A page gives several facts about one topic: a burst comes in runs of one site and topic.
    const run = pops === "burst" ? Math.floor(i / 10) : i;
    const t = topics[(run * 7) % Math.max(1, topics.length)];
    return {
      seq: String(top + i + 1),
      at,
      kind: "fact" as const,
      claim_id: popId(i),
      topic_id: t?.id ?? null,
      to_topic_id: null,
      area: t?.section_code ?? null,
      question: null,
      host: hosts[run % hosts.length] ?? null,
      name: null,
    };
  };
  const out = Array.from({ length: count }, (_, i) => fact(i));
  if (pops === "throw" && polls >= 3)
    out.push(
      { ...fact(0), seq: String(top + count + 1), kind: "thrown" as const },
      { ...fact(1), seq: String(top + count + 2), kind: "passed" as const },
      { ...fact(2), seq: String(top + count + 3), kind: "passed" as const },
    );
  return out;
}
const liveRound = () => ({
  task_id: LIVE_ROOT,
  depth: "standard",
  state: rootPerson
    ? "person"
    : live === "queued" || live === "stuck"
      ? "queued"
      : live === "cap"
        ? "waiting"
        : "running",
  started_at: new Date(now - 14 * 60_000).toISOString(),
  questions_asked: 9,
  questions_answered: 4,
  pages_read: 23,
  new_claims: 31,
  gaps_left: 5,
  make_deck: false,
  cost_usd: 1.8,
});

/**
 * The Map of a new Brain whose first round runs: only what the round wrote so far, `facts` bilgi over the first
 * topics of three areas (design review 1 of R2.2, point 2). The other samples draw today's full Map: a second round.
 */
/** A Map of n topics, the sample's spread over its areas with fake ids: the 500-topic case of R2.3. */
function bigMap(n: number) {
  const base = sampleMap.things;
  const things = Array.from({ length: n }, (_, i) => {
    const t = base[i % base.length] as (typeof base)[number];
    return {
      ...t,
      id: `00000000-0000-4000-a000-${String(i).padStart(12, "0")}`,
      name: `${t.name} ${Math.floor(i / base.length) + 1}`,
    };
  });
  return { ...sampleMap, things, ties: [], rest_ties: [] };
}
let big = false;

function newMap(facts: number) {
  const codes = sampleMap.sections.slice(0, 3).map((x) => x.code);
  const kept = sampleMap.things.filter((t) => codes.includes(t.section_code)).slice(0, 9);
  const things =
    facts === 0
      ? []
      : kept.map((t, i) => ({
          ...t,
          claims: Math.floor(facts / kept.length) + (i < facts % kept.length ? 1 : 0),
        }));
  const ids = new Set(things.map((t) => t.id));
  const holes = sampleMap.holes.filter((h) => codes.includes(h.section_code));
  const ties = sampleMap.ties.filter((t) => ids.has(t.a) && ids.has(t.b));
  return {
    ...sampleMap,
    sections: sampleMap.sections
      .filter((x) => codes.includes(x.code))
      .map((x) => ({
        ...x,
        claims: things.filter((t) => t.section_code === x.code).reduce((n, t) => n + t.claims, 0),
        holes: holes.filter((h) => h.section_code === x.code).length,
      })),
    things,
    ties,
    rest_ties: [],
    holes,
    total: { claims: facts, ties: ties.length, holes: holes.length },
  };
}
/** The live states drawn on a new Brain's Map, with how many bilgi it holds by then. */
const NEW_BRAIN: Partial<Record<LiveSample, number>> = {
  queued: 0,
  first: 0,
  mid: 31,
  nomoney: 31,
  cap: 31,
  stuck: 0,
};

/** The round's reply, with facts about the sample Map's own topics, so a pressed site lights some of them. */
function liveReply(kind: LiveSample) {
  const reply = liveSample(kind, Date.now());
  const hosts = reply.sites.map((s) => s.host);
  const topics = (newBrain ? newMap(31) : sampleMap).things.slice(0, 40);
  reply.events = topics.map((t, i) => ({
    seq: String(i + 1),
    at: new Date(now - (40 - i) * 10_000).toISOString(),
    kind: "fact" as const,
    claim_id: null,
    topic_id: t.id,
    to_topic_id: null,
    area: t.section_code,
    question: null,
    host: hosts[i % Math.max(1, hosts.length)] ?? null,
    name: null,
  }));
  // One company throughout: the walk's Brain is Örnek Lojistik, so its own site leads.
  return JSON.parse(
    JSON.stringify(reply).replaceAll("ornekhavayolu.com.tr", "orneklojistik.com.tr"),
  ) as typeof reply;
}

/** The answer to one /api call, by its address. */
function reply(url: URL, method: string): { status: number; body: unknown } {
  const p = url.pathname;
  const q = url.searchParams;
  const ok = (body: unknown) => ({ status: 200, body });
  if (p === "/api/me")
    return ok(b4Own ? { ...sample.me, own_brain: { slug: SLUG, name: cust.name } } : sample.me);
  if (p === "/api/month") return ok(sample.month);
  if (p === "/api/brains")
    return ok({
      brains: [
        ...sample.brains.slice(0, 3),
        energy,
        asPublic ? publicCard() : cust,
        ...sample.brains.slice(5),
      ],
    });
  if (asPublic && p === `/api/brains/${SLUG}`) return ok({ ...sample.brain, brain: publicCard() });
  if (asPublic && p === `/api/brains/${SLUG}/links`) return ok(links);
  if (asPublic && p === `/api/brains/${SLUG}/links/seen`) return ok({ seen: [] });
  if (p === `/api/brains/${SLUG}`) return ok({ ...sample.brain, brain: cust });
  if (p.startsWith("/api/live"))
    return ok({
      // While a round runs, the bar's last line is the round's own latest step; while it waits, it has none.
      steps:
        live === "queued" || live === "stuck"
          ? []
          : w
              .liveSteps(Date.now())
              .map((s) =>
                live === "first"
                  ? { ...s, target: "orneklojistik.com.tr", claims: 0 }
                  : live
                    ? { ...s, target: "ornek-haber.com.tr", claims: 3 }
                    : s,
              ),
      cursor: "1",
      reset: false,
    });
  if (p === "/api/jobs") {
    const first = made.jobs[0];
    if (!(halted || rootPerson) || !first) return ok({ jobs: made.jobs });
    const since = new Date(now - 4 * 60_000).toISOString();
    const until = new Date(now + 2 * 86_400_000).toISOString();
    // The round's job, started by someone else: it is no tile on the left strip, so the strip stays as in the others.
    const round = {
      ...first,
      id: LIVE_ROOT,
      state: "person" as const,
      started_by: { id: "00000000-0000-4000-8000-0000000000b2", name: "Örnek Başkası" },
      wait: {
        step_id: LIVE_ROOT,
        reason: halted ? ("cap" as const) : ("question" as const),
        since,
        until,
        item_id: halted && !haltItem ? null : w.IDS.fact,
      },
    };
    return ok({ jobs: [...made.jobs, round] });
  }
  const job = p.match(/^\/api\/jobs\/([^/]+)$/);
  if (job) {
    const line = made.jobs.find((j) => j.id === job[1]);
    if (line) return ok({ job: { ...line, steps: [], more: false, notes: [] } });
  }
  if (p === "/api/teams") return ok(w.teams);
  if (p === "/api/queues")
    return ok({
      queues: [
        {
          worker: "reader",
          queued: 0,
          queued_since: null,
          money: 7,
          money_since: new Date(now - 15 * 60_000).toISOString(),
          person: 0,
          person_since: null,
        },
      ],
      stuck: 1,
    });
  if (p === "/api/queue") {
    const kind = q.get("kind");
    const brain = q.get("brain");
    const blind = made.queue[0]
      ? [
          {
            ...made.queue[0],
            id: "00000000-0000-4000-8000-0000000b1d01",
            kind: "clash" as const,
            title: "Örnek çelişki: karşılaştırılacak bilgi yok",
            points_at: null,
            group_id: null,
          },
        ]
      : [];
    const items = [...(blindClash ? blind : []), ...made.queue].filter(
      (l) => (!kind || l.kind === kind) && (!brain || l.brain?.slug === brain),
    );
    return ok({ items, next: null, total: items.length, next_id: null });
  }
  if (p === `/api/brains/${SLUG}/teams`) return ok(w.brainTeams);
  if (p === `/api/brains/${SLUG}/phase`) return ok(phaseRead);
  if (p === `/api/brains/${SLUG}/research`) return ok({ rounds: live ? [liveRound()] : [] });
  if (live && p === `/api/brains/${SLUG}/research/${LIVE_ROOT}/live`) {
    const r = liveReply(live);
    livePolls += 1;
    const popped = popEvents(r.events, livePolls);
    r.events = [...r.events, ...popped];
    // The read counts the new facts at once; the foot is never held back (10.5).
    // Facts Denetle threw out are not counted (api.md): the round's 31, plus what came, less what went.
    const added =
      popped.filter((e) => e.kind === "fact").length -
      popped.filter((e) => e.kind === "thrown").length;
    if (added > 0)
      r.round = { ...r.round, counts: { ...r.round.counts, facts: r.round.counts.facts + added } };
    // Denetle's turn: the step row marks it.
    if (pops === "throw" && livePolls >= 3) r.round = { ...r.round, step: "check", now: null };
    // A round standing still reads no site: no task of it runs (round-live.ts).
    const still = rootPerson || halted;
    const sites = still
      ? r.sites.map((x) => (x.state === "reading" ? { ...x, state: "done" as const } : x))
      : r.sites;
    return ok({ ...r, sites, round: rootPerson ? { ...r.round, state: "person" } : r.round });
  }
  if (/^\/api\/brains\/[^/]+\/clash-groups\/[^/]+$/.test(p)) return ok(w.clashGroup(now));
  if (/^\/api\/brains\/[^/]+\/claims\/[^/]+\/acts$/.test(p)) return ok(w.acts);
  if (/^\/api\/brains\/[^/]+\/claims\/[^/]+\/rests$/.test(p)) return ok(w.rests);
  const mapFacts = p.match(/^\/api\/brains\/[^/]+\/map\/things\/([^/]+)\/facts$/);
  if (mapFacts) return ok({ facts: b2Facts(), next: null });
  const sheet = p.match(/^\/api\/brains\/[^/]+\/(things|claims|records)\/([^/]+)$/);
  if (sheet && method === "GET") {
    const [, kind, id] = sheet as unknown as [string, string, string];
    if (kind === "things")
      return ok(
        b2Wanted
          ? { ...w.thing, thing: { ...w.thing.thing, id }, claims: b2Claims() }
          : { ...w.thing, thing: { ...w.thing.thing, id } },
      );
    if (kind === "claims") return ok(w.facts[id] ?? w.facts[w.IDS.fact]);
    return ok(w.records[id] ?? w.records[w.IDS.fileNew]);
  }
  return { status: 404, body: { error: { code: "not_found", message: "Walk: no such sample." } } };
}

type Ctx = { page: Page; shot: (name: string) => Promise<void> };
type State = { name: string; run: (c: Ctx) => Promise<void> };

const wait = (page: Page, ms: number) => page.waitForTimeout(ms);
const press = (page: Page, name: string | RegExp, role: "button" | "tab" | "link" = "button") =>
  page
    .getByRole(role, { name, exact: typeof name === "string" })
    .first()
    .click({ timeout: 5000 });
const esc = async (page: Page) => {
  await page.keyboard.press("Escape");
  await wait(page, 400);
};
/** Into the Brain's Map, then a topic picked from the groups and its quick card. */
async function toThing(page: Page) {
  await page.goto(`${base}/brains/${SLUG}`);
  await wait(page, 3500);
  await page.getByRole("button", { name: "Alanlar" }).click({ timeout: 5000 });
  await page
    .getByRole("list", { name: "Gruplar" })
    .getByRole("button")
    .first()
    .click({ timeout: 5000 });
  await wait(page, 800);
  await page
    .getByRole("list", { name: "Gruplar" })
    .getByText("Örnek Kimya")
    .first()
    .click({ timeout: 5000 });
  // A topic picked a moment ago still settles: wait before the next press.
  await wait(page, 2200);
}
async function toFact(page: Page) {
  await toThing(page);
  await press(page, "Ayrıntı");
  await wait(page, 2000);
  await page.getByText("Sözleşme 31.03.2027'de yenilenecek").first().click({ timeout: 5000 });
  await wait(page, 2200);
}

let base = "";

// B2: the Map's links and Görünüm. The sample's topics get dates of every age, and the topic Örnek Kimya
// a fact for each of its dots, with a state, a date and a source of its own, so Durum, Yaş and Kaynak
// show their colours. The Map module is swapped for this page only.
let b2Wanted = false;
const b2Uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const b2Dots = () => {
  const placed = place(summarise(sampleMap));
  const at = placed.things.findIndex((t) => t.name === "Örnek Kimya");
  return at < 0 ? 12 : factDots(placed, at).length;
};
const b2Claims = () =>
  Array.from({ length: Math.min(b2Dots(), 200) }, (_, n) => ({
    id: b2Uuid(7000 + n),
    kind: "fact" as const,
    short: `Örnek bilgi ${n + 1}`,
    trust: (["confirmed", "checked", "draft"] as const)[n % 3] as "draft",
  }));
const AGES = [3, 12, 70, 140, 300, 520];
const b2Facts = () => {
  const day = 86_400_000;
  const sources = [
    { kind: "file" },
    { kind: "web" },
    { kind: "meeting" },
    { kind: "note" },
    null,
    { kind: "registry" },
  ];
  return b2Claims().map((c, n) => ({
    id: c.id,
    kind: "fact",
    trust: c.trust,
    source: sources[n % sources.length]
      ? { ...sources[n % sources.length], origin: "örnek" }
      : null,
    learned_at: new Date(now - (AGES[n % AGES.length] ?? 3) * day).toISOString(),
    flags: n % 7 === 2 ? ["waiting"] : n % 11 === 3 ? ["clash"] : n % 13 === 5 ? ["hand"] : [],
  }));
};
/** The sample Map with dates of every age (so Yaş has its three steps and Tarihsiz). */
function b2Map() {
  const days = [3, 80, 300, 600, null, 20, 150, 400];
  const things = sampleMap.things.map((t, i) => {
    const d = days[i % days.length] ?? null;
    return { ...t, latest_at: d === null ? null : new Date(now - d * 86_400_000).toISOString() };
  });
  return { ...sampleMap, things };
}
async function b2Open(page: Page, url: string) {
  b2Wanted = true;
  await page.route(
    (u) => u.pathname === "/src/map/sample.ts",
    (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/javascript",
        body: `export const sampleMap = ${JSON.stringify(b2Map())};`,
      }),
  );
  await page.goto(url);
  await wait(page, 3500);
}
async function b2Panel(page: Page) {
  await page.getByRole("button", { name: /^Görünüm/ }).click({ timeout: 5000 });
  await wait(page, 500);
}
async function b2Pick(page: Page, name: string) {
  await page.getByRole("radio", { name: new RegExp(`^${name}`) }).click({ timeout: 5000 });
  await wait(page, 600);
}
/** Pick a topic from Gruplar's first area, as toThing does, and wait for its card. */
async function b2Topic(page: Page) {
  await page.getByRole("button", { name: "Alanlar" }).click({ timeout: 5000 });
  await page
    .getByRole("list", { name: "Gruplar" })
    .getByRole("button")
    .first()
    .click({ timeout: 5000 });
  await wait(page, 800);
  await page
    .getByRole("list", { name: "Gruplar" })
    .getByText("Örnek Kimya")
    .first()
    .click({ timeout: 5000 });
  await wait(page, 2500);
}
/** B4: the walk's Brain read as the person's own, so the store's recordings are not swapped for another Brain's. */
let b4Own = false;
/** B4 (sheet 02 of 14 Dec): the chat page, its list of chats, Sohbeti aç on the Sor window and the Map's Harita button. */
const B4_HOME = SLUG;
const b4Chat = (name: string, recording: string, after?: (page: Page) => Promise<void>): State => ({
  name,
  run: async ({ page, shot }) => {
    b4Own = true;
    try {
      await page.goto(`${base}/brains/${B4_HOME}/sor?ask=${recording}`);
      await wait(page, 2500);
      if (after) await after(page);
      await shot(name);
    } finally {
      b4Own = false;
    }
  },
});
// Dosyalar (sheet 13, F1): the page against its sample tree (src/files/fixtures.ts, no server call): at rest, the Gezgin
// at its widest, and the Sorunlar line open with the right section open.
const filesState = (name: string, after?: (page: Page) => Promise<void>): State => ({
  name,
  run: async ({ page, shot }) => {
    await page.goto(`${base}/brains/${SLUG}/files`);
    await wait(page, 2000);
    if (after) await after(page);
    await shot(name);
  },
});
const FILES_STATES: State[] = [
  filesState("f1-dosyalar"),
  filesState("f1-dosyalar-genis", async (page) => {
    const bar = page.getByRole("separator", { name: "Gezgin genişliği" });
    await bar.focus();
    await page.keyboard.press("End");
    await wait(page, 300);
  }),
  filesState("f1-dosyalar-acik", async (page) => {
    await page.getByRole("button", { name: "Yan bölme" }).click({ timeout: 5000 });
    await page.getByRole("button", { name: "Sorunlar'ı aç" }).click({ timeout: 5000 });
    await wait(page, 400);
  }),
];
const B4_STATES: State[] = [
  b4Chat("b4-chat-empty", "empty"),
  b4Chat("b4-chat-one", "turns-1"),
  b4Chat("b4-chat-long", "turns-30"),
  b4Chat("b4-chat-working", "working"),
  b4Chat("b4-chat-noanswer", "unknown"),
  b4Chat("b4-chat-failed", "failed"),
  b4Chat("b4-history-0", "chats-0"),
  b4Chat("b4-history-5", "chats-5"),
  b4Chat("b4-history-60", "chats-60"),
  {
    name: "b4-sor-window",
    run: async ({ page, shot }) => {
      b4Own = true;
      try {
        await page.goto(`${base}/brains/${B4_HOME}?ask=turns-1`);
        await wait(page, 3000);
        await page.keyboard.press(",");
        await wait(page, 1200);
        await shot("b4-sor-window");
      } finally {
        b4Own = false;
      }
    },
  },
  {
    name: "b4-harita-button",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/brains/${SLUG}`);
      await wait(page, 3500);
      await shot("b4-harita-button");
    },
  },
];

const B5_STATES: State[] = [
  // B5: the chat page has a tab, Sohbetler, on the one bar.
  {
    name: "b5-tab-hq",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/sor?ask=turns-1`);
      await wait(page, 2800);
      await shot("b5-tab-hq");
    },
  },
  {
    name: "b5-tab-brain",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/brains/${SLUG}/sor?ask=turns-1`);
      await wait(page, 2800);
      await shot("b5-tab-brain");
    },
  },
  {
    name: "b5-tab-kept",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/sor?ask=turns-1`);
      await wait(page, 2500);
      await page.locator("header [data-part=scope-button]").click({ timeout: 5000 });
      await wait(page, 600);
      await page
        .getByRole("option", { name: new RegExp(`^${cust.name}`) })
        .first()
        .click({ timeout: 5000 });
      await wait(page, 2500);
      if (!new URL(page.url()).pathname.endsWith(`/brains/${SLUG}/sor`))
        throw new Error(`landed on ${page.url()}`);
      await shot("b5-tab-kept");
    },
  },
];

const B2_STATES: State[] = [
  {
    name: "b2-rest",
    run: async ({ page, shot }) => {
      await b2Open(page, `${base}/brains/${SLUG}`);
      await shot("b2-rest");
    },
  },
  {
    name: "b2-chosen",
    run: async ({ page, shot }) => {
      await b2Open(page, `${base}/brains/${SLUG}`);
      await b2Topic(page);
      await shot("b2-chosen");
    },
  },
  {
    name: "b2-durum",
    run: async ({ page, shot }) => {
      await b2Open(page, `${base}/brains/${SLUG}`);
      await b2Panel(page);
      await b2Pick(page, "Durum");
      await page.keyboard.press("Escape");
      await wait(page, 600);
      await shot("b2-durum");
    },
  },
  {
    name: "b2-yas",
    run: async ({ page, shot }) => {
      await b2Open(page, `${base}/brains/${SLUG}`);
      await b2Panel(page);
      await b2Pick(page, "Yaş");
      await page.keyboard.press("Escape");
      await wait(page, 600);
      await shot("b2-yas");
    },
  },
  {
    name: "b2-kaynak-chosen",
    run: async ({ page, shot }) => {
      await b2Open(page, `${base}/brains/${SLUG}`);
      await b2Panel(page);
      await b2Pick(page, "Kaynak");
      await page.keyboard.press("Escape");
      await b2Topic(page);
      await shot("b2-kaynak-chosen");
    },
  },
  {
    name: "b2-filter-old",
    run: async ({ page, shot }) => {
      await b2Open(page, `${base}/brains/${SLUG}`);
      await b2Panel(page);
      await b2Pick(page, "Yaş");
      await page.getByRole("switch", { name: "6 aydan eski" }).click({ timeout: 5000 });
      await wait(page, 600);
      await page.keyboard.press("Escape");
      await wait(page, 600);
      await shot("b2-filter-old");
    },
  },
  {
    name: "b2-legend-one",
    run: async ({ page, shot }) => {
      await b2Open(page, `${base}/brains/${SLUG}`);
      await b2Panel(page);
      await b2Pick(page, "Durum");
      await page.keyboard.press("Escape");
      await wait(page, 400);
      await page
        .getByRole("list", { name: "Renk" })
        .getByRole("button")
        .first()
        .click({ timeout: 5000 });
      await wait(page, 700);
      await shot("b2-legend-one");
    },
  },
  {
    name: "b2-panel",
    run: async ({ page, shot }) => {
      await b2Open(page, `${base}/brains/${SLUG}`);
      await b2Panel(page);
      await b2Pick(page, "Yaş");
      await shot("b2-panel");
    },
  },
];
/** One picture of the Map while a round runs, in each state plan 1 (R2.2) asks for. */
const LIVE_STATES: State[] = (
  [
    ["queued", "sirada", true],
    ["first", "ilk-dakika", true],
    ["mid", "tur-ortasi", true],
    ["cap80", "sinir-80", false],
    ["cap", "sinirda", true],
    ["stuck", "takildi", true],
    ["nomoney", "parasiz-rol", false],
    // A step the cap stopped, seen by a role with no money: the round's job says so (GET /api/jobs).
    ["nomoney", "parasiz-rol-sinirda", true],
    ["many", "120-site", false],
    // The round's root waits for a person: it stands still, Durdur stays.
    ["mid", "sizi-bekliyor", true],
    // A second round over today's full Map: the one case where a full Map is true while a round runs.
    ["mid", "ikinci-tur", false],
  ] as const
).map(([kind, word, fresh], i) => {
  const name = `30-canli-tur-${String(i + 1).padStart(2, "0")}-${word}`;
  return {
    name,
    run: async ({ page, shot }: Ctx) => {
      live = kind;
      newBrain = fresh;
      halted = word === "parasiz-rol-sinirda";
      rootPerson = word === "sizi-bekliyor";
      // A first round draws on a new Brain's Map: only what the round wrote so far.
      const swap = (route: import("playwright-core").Route) =>
        route.fulfill({
          status: 200,
          contentType: "text/javascript",
          body: `export const sampleMap = ${JSON.stringify(newMap(NEW_BRAIN[kind] ?? 0))};`,
        });
      const isSample = (url: URL) => url.pathname === "/src/map/sample.ts";
      if (fresh) await page.route(isSample, swap);
      // The live squares blink; still, so each picture shows them lit.
      await page.emulateMedia({ reducedMotion: "reduce" });
      try {
        await page.goto(`${base}/brains/${SLUG}`);
        await wait(page, 3500);
        await shot(name);
        if (word === "tur-ortasi") {
          // A site pressed: its facts lit on the Map.
          await page
            .getByRole("button", { name: /ornek-haber\.com\.tr/ })
            .first()
            .click({ timeout: 5000 });
          await wait(page, 900);
          await shot(`${name}-site-secili`);
        }
        if (kind === "many") {
          await page
            .getByRole("button", { name: /site daha$/ })
            .first()
            .click({ timeout: 5000 });
          await wait(page, 600);
          await shot(`${name}-hepsi`);
          await page.getByText("İlk 12'yi göster").last().scrollIntoViewIfNeeded();
          await wait(page, 400);
          await shot(`${name}-hepsi-sonu`);
        }
      } finally {
        live = null;
        newBrain = false;
        halted = false;
        rootPerson = false;
        if (fresh) await page.unroute(isSample, swap);
        await page.emulateMedia({ reducedMotion: null });
      }
    },
  };
});
/** R2.3: facts that pop and glide, caught in the air, in a burst, and as Denetle throws one out. */
const POP_STATES: State[] = (
  [
    ["fly", "havada", 2, 520, true],
    ["burst", "yagmur", 2, 1600, true],
    ["throw", "denetle-atti", 3, 0, true],
    ["end", "son", 2, 0, true],
    // A burst over today's full Map, hundreds of topics: the pops still find their places.
    ["burst", "buyuk-harita", 2, 900, true],
  ] as const
).map(([kind, word, poll, after, fresh], i) => {
  const name = `31-bilgi-akisi-${String(i + 1).padStart(2, "0")}-${word}`;
  return {
    name,
    run: async ({ page, shot }: Ctx) => {
      live = "mid";
      big = word === "buyuk-harita";
      newBrain = fresh && !big;
      pops = kind;
      livePolls = 0;
      const swap = (route: import("playwright-core").Route) =>
        route.fulfill({
          status: 200,
          contentType: "text/javascript",
          // The end's Map is read after the round: it holds the round's 33 facts, as the end line says.
          body: `export const sampleMap = ${JSON.stringify(big ? bigMap(500) : newMap(kind === "end" ? 33 : 31))};`,
        });
      const isSample = (url: URL) => url.pathname === "/src/map/sample.ts";
      if (fresh) await page.route(isSample, swap);
      try {
        await page.goto(`${base}/brains/${SLUG}`);
        // The live squares hold lit, as in the other pictures; the pops still move.
        await page.addStyleTag({
          content: ".live-blink{animation:none!important;opacity:1!important}",
        });
        for (let n = 0; n < 100 && livePolls < poll; n++) await wait(page, 50);
        await wait(page, after);
        if (kind === "throw") {
          // Held mid-shrink: the canvas's clock and every CSS motion stop where they are.
          // The canvas's clock runs on for 120 ms more, then stands: the thrown-out dot is caught mid-shrink.
          await page.evaluate(() => {
            const real = performance.now.bind(performance);
            const until = real() + 120;
            performance.now = () => Math.min(real(), until);
          });
          // The top line changes at most once in 600 ms: let it come to Denetle's note.
          await wait(page, 900);
        }
        if (kind === "end") {
          // The round ends: the round list says done at its next read (every 10 s), and the screen gives its place back.
          live = null;
          await page.waitForSelector("[data-live-leaving]", { timeout: 25_000 });
          // Held halfway through its 320 ms, so the picture shows the give-back.
          await page.evaluate(() => {
            for (const a of document.getAnimations()) {
              a.pause();
              a.currentTime = 160;
            }
          });
          await shot(name);
          await page.waitForSelector("[data-live-leaving]", { state: "detached", timeout: 5_000 });
          await wait(page, 400);
          await shot(`${name}-gruplar`);
          return;
        }
        await shot(name);
        if (kind === "burst") {
          await wait(page, 3000);
          await shot(`${name}-sonra`);
        }
      } finally {
        live = null;
        newBrain = false;
        pops = null;
        big = false;
        if (fresh) await page.unroute(isSample, swap);
      }
    },
  };
});
/** SF1: the small gaps of review: the Map's count row, a blind clash, a round stopped at its cap, the start window. */
const SF1_STATES: State[] = [
  {
    // MAP1: one area has nothing, two hold a few: every area keeps its name, the empty one shows 0.
    name: "40-sf1-map-sayilar",
    run: async ({ page, shot }) => {
      const sections = sampleMap.sections.map((x, i) => ({
        ...x,
        claims: i === 0 ? 0 : i === 1 ? 1 : i === 2 ? 3 : x.claims,
      }));
      const swap = (route: import("playwright-core").Route) =>
        route.fulfill({
          status: 200,
          contentType: "text/javascript",
          body: `export const sampleMap = ${JSON.stringify({ ...sampleMap, sections })};`,
        });
      const isSample = (url: URL) => url.pathname === "/src/map/sample.ts";
      await page.route(isSample, swap);
      try {
        await page.goto(`${base}/brains/${SLUG}`);
        await wait(page, 3500);
        await shot("40-sf1-map-sayilar");
      } finally {
        await page.unroute(isSample, swap);
      }
    },
  },
  {
    // BEK1: a clash with no fact to compare shows one plain line, no Eskisi kalsın / Yenisi geçsin.
    name: "41-sf1-bekleyen-kor",
    run: async ({ page, shot }) => {
      blindClash = true;
      try {
        await page.goto(`${base}/today?hepsi=1`);
        await wait(page, 2500);
        await shot("41-sf1-bekleyen-liste");
        await page
          .getByRole("button", { name: /karşılaştırılacak bilgi yok/ })
          .first()
          .click({ timeout: 5000 });
        await wait(page, 900);
        await shot("41-sf1-bekleyen-kor");
      } finally {
        blindClash = false;
      }
    },
  },
  ...([["kapat", false]] as const).map(([word, item], i) => ({
    // RCAP1: a round stopped at its own cap: Sınırı yükselt (the card in Bugün) or Turu kapat.
    name: `42-sf1-sinirda-${word}`,
    run: async ({ page, shot }: Ctx) => {
      live = "cap";
      newBrain = true;
      halted = true;
      haltItem = item;
      const swap = (route: import("playwright-core").Route) =>
        route.fulfill({
          status: 200,
          contentType: "text/javascript",
          body: `export const sampleMap = ${JSON.stringify(newMap(31))};`,
        });
      const isSample = (url: URL) => url.pathname === "/src/map/sample.ts";
      await page.route(isSample, swap);
      await page.emulateMedia({ reducedMotion: "reduce" });
      try {
        await page.goto(`${base}/brains/${SLUG}`);
        await wait(page, 3500);
        await shot(`42-sf1-sinirda-${String(i + 1)}-${word}`);
      } finally {
        live = null;
        newBrain = false;
        halted = false;
        haltItem = false;
        await page.unroute(isSample, swap);
        await page.emulateMedia({ reducedMotion: null });
      }
    },
  })),
  {
    // R2 start window: a round that waits for a person is open: no second start.
    name: "43-sf1-tur-bekliyor-pencere",
    run: async ({ page, shot }) => {
      live = "mid";
      rootPerson = true;
      try {
        await page.goto(`${base}/brains/${SLUG}`);
        await wait(page, 3000);
        await press(page, "Araştır");
        await wait(page, 1200);
        await shot("43-sf1-tur-bekliyor-pencere");
      } finally {
        live = null;
        rootPerson = false;
      }
    },
  },
];

const STATES: State[] = [
  // B3 (sheet 07): a public Brain's six tabs, its Ayarlar with the link first, and the prospect's page with its
  // one button at the bottom right: at rest, the chat open, the questions spent, and 390 wide.
  {
    name: "b3-public-tabs",
    run: async ({ page, shot }) => {
      asPublic = true;
      try {
        await page.goto(`${base}/brains/${SLUG}/today`);
        await wait(page, 2500);
        await shot("b3-public-tabs");
      } finally {
        asPublic = false;
      }
    },
  },
  {
    name: "b3-public-ayarlar",
    run: async ({ page, shot }) => {
      asPublic = true;
      try {
        await page.goto(`${base}/brains/${SLUG}/settings`);
        await wait(page, 2500);
        await shot("b3-public-ayarlar");
      } finally {
        asPublic = false;
      }
    },
  },
  ...(
    [
      ["b3-share-rest", { on: true, cap: 20, left: 17 }, false, null],
      ["b3-share-chat", { on: true, cap: 20, left: 17 }, true, null],
      ["b3-share-spent", { on: true, cap: 20, left: 0 }, false, null],
      ["b3-share-phone", { on: true, cap: 20, left: 17 }, false, 390],
    ] as const
  ).map(
    ([name, ask, chat, narrow]): State => ({
      name,
      run: async ({ page, shot }) => {
        const was = page.viewportSize();
        const line = (text: string) => ({ text, claims: [] as string[] });
        const body = {
          report: {
            id: "00000000-0000-4000-8000-000000000900",
            edition: 2,
            written_at: "2026-12-03T10:00:00.000Z",
            body: {
              lead: line("Örnek Şirket küçük ve hızlı büyüyen bir üreticidir."),
              notable: [line("Örnek öne çıkan bir şey."), line("Başka bir örnek şey.")],
              people: [],
              changed: [line("Örnek değişiklik.")],
              gaps: [line("Örnek bulunamayan bilgi.")],
              next: [line("Örnek sıradaki adım.")],
            },
          },
          map: { ...emptyMap, brain: { ...emptyMap.brain, phase: null, name: "Örnek Market" } },
          card: {
            title: "Örnek Market",
            tags: ["perakende"],
            groups: [
              { key: "shape", fields: [{ label: "Çalışan", value: "120", state: "found" }] },
            ],
          },
          ask,
        };
        const handler = async (route: import("playwright-core").Route) => {
          const url = new URL(route.request().url());
          const json = (status: number, b: unknown) =>
            route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
          if (url.pathname.endsWith("/unlock")) return json(200, { ok: true });
          return json(200, body);
        };
        const mine = (url: URL) => url.pathname.startsWith("/api/p/");
        await page.route(mine, handler);
        try {
          if (narrow) await page.setViewportSize({ width: narrow, height: 844 });
          await page.goto(`${base}/share.html`);
          await page.getByLabel("Kod").fill("042917");
          await page.getByRole("button", { name: "Aç", exact: true }).click({ timeout: 5000 });
          await wait(page, 1500);
          if (chat) {
            await page.getByRole("button", { name: /Beynine sor$/ }).click({ timeout: 5000 });
            await wait(page, 800);
          }
          await shot(name);
        } finally {
          await page.unroute(mine, handler);
          if (was) await page.setViewportSize(was);
        }
      },
    }),
  ),
  // B1 (sheet 01 of 14 Dec): one bar. The switch at the HQ and in a Brain, the picker from each, the tab kept
  // across a level change, and Onlar's name only.
  {
    name: "b1-hq-bar",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/today`);
      await wait(page, 2500);
      await shot("b1-hq-bar");
    },
  },
  {
    name: "b1-brain-bar",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/brains/${SLUG}/today`);
      await wait(page, 2500);
      await shot("b1-brain-bar");
    },
  },
  {
    name: "b1-picker-hq",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/today`);
      await wait(page, 2500);
      await page.locator("header [data-part=scope-button]").click({ timeout: 5000 });
      await wait(page, 900);
      await shot("b1-picker-hq");
    },
  },
  {
    name: "b1-picker-brain",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/brains/${SLUG}/today`);
      await wait(page, 2500);
      await page.locator("header [data-part=scope-button]").click({ timeout: 5000 });
      await wait(page, 900);
      await shot("b1-picker-brain");
    },
  },
  {
    // HQ Geçmiş, then a Brain through the picker: it lands on the Brain's Geçmiş.
    name: "b1-kept-tab",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/live`);
      await wait(page, 2500);
      await page.locator("header [data-part=scope-button]").click({ timeout: 5000 });
      await wait(page, 600);
      await page
        .getByRole("option", { name: new RegExp(`^${cust.name}`) })
        .first()
        .click({ timeout: 5000 });
      await wait(page, 2500);
      if (!page.url().endsWith(`/brains/${SLUG}/live`)) throw new Error(`landed on ${page.url()}`);
      await shot("b1-kept-tab");
    },
  },
  {
    name: "b1-their",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/brains/${SLUG}/today`);
      await wait(page, 2500);
      await press(page, "Onlar");
      await wait(page, 1200);
      await shot("b1-their");
    },
  },
  {
    name: "01-bugun",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/today`);
      await wait(page, 2500);
      await shot("01-bugun");
    },
  },
  {
    // F10.b: the decision window, opened from the head's "Sırayla karar ver", then one step on.
    name: "01b-bugun-karar",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/today`);
      await wait(page, 2500);
      await page
        .getByRole("button", { name: /^Sırayla karar ver/ })
        .first()
        .click();
      await wait(page, 900);
      await shot("01b-bugun-karar");
      await page.keyboard.press("s");
      await wait(page, 700);
      await shot("01c-bugun-karar-sonraki");
    },
  },
  {
    // F11.5: a clash group in the decision window, one row set to Eski by hand.
    name: "01d-bugun-karar-grup",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/today`);
      await wait(page, 2500);
      await page
        .getByRole("button", { name: /^Sırayla karar ver/ })
        .first()
        .click();
      await wait(page, 900);
      const row = page.locator('[data-win-id="karar"] [data-pair] [data-row="keep_old"]');
      for (let i = 0; i < 24 && (await row.count()) === 0; i++) {
        await page.keyboard.press("ArrowRight");
        await wait(page, 400);
      }
      if ((await row.count()) === 0) throw new Error("no clash group in the walk's queue");
      await row.nth(Math.min(1, (await row.count()) - 1)).click();
      await wait(page, 400);
      await shot("01d-bugun-karar-grup");
    },
  },
  {
    name: "02-rail-isler-sabit",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/today`);
      await wait(page, 2000);
      await page.getByRole("region", { name: "Hızlı erişim" }).hover();
      await wait(page, 900);
      await shot("02-rail-isler-sabit");
    },
  },
  {
    name: "03-beyinler",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/brains`);
      await wait(page, 2500);
      await shot("03-beyinler");
    },
  },
  {
    name: "04-map",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/brains/${SLUG}`);
      await wait(page, 3500);
      await shot("04-map");
    },
  },
  {
    name: "05-map-turn",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/brains/${SLUG}`);
      await wait(page, 3500);
      await shot("05-map-turn-a");
      await wait(page, 1000);
      await shot("05-map-turn-b");
      // A drag turns it by hand; a double press levels it again.
      const box = await page.locator("canvas").first().boundingBox();
      if (box) {
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 220, y + 60, { steps: 12 });
        await page.mouse.up();
        await wait(page, 500);
        await shot("05-map-turn-c-drag");
        await page.mouse.dblclick(x, y);
        await wait(page, 1200);
        await shot("05-map-turn-d-level");
      }
    },
  },
  {
    name: "06-map-quick",
    run: async ({ page, shot }) => {
      await toThing(page);
      await shot("06-map-quick");
    },
  },
  {
    name: "07-thing",
    run: async ({ page, shot }) => {
      await toThing(page);
      await press(page, "Ayrıntı");
      await wait(page, 2000);
      await shot("07-thing");
    },
  },
  {
    name: "08-fact-clash",
    run: async ({ page, shot }) => {
      await toFact(page);
      await shot("08-fact-clash");
    },
  },
  {
    // The "?" beside Güven: the word's meaning in plain lines.
    name: "08-fact-meaning",
    run: async ({ page, shot }) => {
      await toFact(page);
      await press(page, "Güven ne demek?");
      await wait(page, 400);
      await shot("08-fact-meaning");
    },
  },
  {
    name: "09-fact-foot",
    run: async ({ page, shot }) => {
      await toFact(page);
      await page
        .getByText("Geçmişi", { exact: true })
        .first()
        .scrollIntoViewIfNeeded({ timeout: 5000 });
      await wait(page, 500);
      await shot("09-fact-foot");
    },
  },
  {
    name: "10-clash-window",
    run: async ({ page, shot }) => {
      await toFact(page);
      await press(page, "Çelişkiyi çöz");
      await wait(page, 1500);
      await shot("10-clash-window");
    },
  },
  {
    name: "11-source-window",
    run: async ({ page, shot }) => {
      await toFact(page);
      await page.getByText("Örnek sözleşme 2026.pdf").first().click({ timeout: 5000 });
      await wait(page, 1500);
      await shot("11-source-window");
    },
  },
  {
    name: "12-flow-ekle",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/brains/${SLUG}`);
      await wait(page, 3000);
      await press(page, "Ekle");
      await wait(page, 900);
      await shot("12-flow-ekle");
    },
  },
  {
    name: "13-flow-isver",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/brains/${SLUG}`);
      await wait(page, 3000);
      await page.locator('[data-starter="send-agent"]').click({ timeout: 5000 });
      await wait(page, 900);
      await shot("13-flow-isver");
    },
  },
  {
    name: "14-flow-yeni-beyin",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/brains`);
      await wait(page, 2500);
      await press(page, "Yeni Beyin");
      await wait(page, 900);
      await shot("14-flow-yeni-beyin");
    },
  },
  {
    name: "15-company-card",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/brains/${SLUG}`);
      await wait(page, 3000);
      await page.getByText("Şirket kartı").first().click({ timeout: 5000 });
      await wait(page, 900);
      await shot("15-company-card");
    },
  },
  {
    // A new Brain whose first round still runs: no bilgi yet, only the questions. The Map's sample
    // module is swapped for an empty one, for this page only.
    name: "17-map-empty",
    run: async ({ page, shot }) => {
      await page.route(
        (url) => url.pathname === "/src/map/sample.ts",
        (route) =>
          route.fulfill({
            status: 200,
            contentType: "text/javascript",
            body: `export const sampleMap = ${JSON.stringify(emptyMap)};`,
          }),
      );
      await page.goto(`${base}/brains/${SLUG}`);
      await wait(page, 3500);
      await shot("17-map-empty");
      // The mark in the middle names the company and opens its card. It is found by the pointer:
      // the canvas says "data-hit" over a dot.
      const canvas = page.locator("canvas").first();
      const box = await canvas.boundingBox();
      const side = await page.getByRole("list", { name: "Gruplar" }).boundingBox();
      if (box) {
        const left = side ? side.x + side.width : box.x;
        const cx = (left + box.x + box.width) / 2;
        const cy = box.y + box.height / 2;
        let found = false;
        for (let dy = -60; dy <= 60 && !found; dy += 6)
          for (let dx = -60; dx <= 60 && !found; dx += 6) {
            await page.mouse.move(cx + dx, cy + dy);
            found = (await canvas.getAttribute("data-hit")) !== null;
          }
        if (found) {
          await wait(page, 400);
          await shot("17-map-empty-hover");
          await page.mouse.down();
          await page.mouse.up();
          await wait(page, 900);
          await shot("17-map-empty-press");
          await page.getByRole("button", { name: "Şirket kartı" }).last().click({ timeout: 5000 });
          await wait(page, 900);
          await shot("17-map-empty-card");
        } else console.log("missed 17-map-empty-press");
      }
    },
  },
  {
    name: "16-yol",
    run: async ({ page, shot }) => {
      await page.goto(`${base}/brains/${SLUG}`);
      await wait(page, 3000);
      await page.getByText("Açıldı").first().click({ timeout: 5000 });
      await wait(page, 900);
      await shot("16-yol");
    },
  },
  ...B2_STATES,
  ...B4_STATES,
  ...FILES_STATES,
  ...B5_STATES,
  ...LIVE_STATES,
  ...POP_STATES,
  ...SF1_STATES,
];

async function openPage(browser: Browser, width: number, height: number) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  // tsx names the functions it compiles with a helper the page does not have.
  await page.addInitScript("globalThis.__name = (f) => f;");
  // The pinned Brain, as the bar's "Sabitle" keeps it.
  await page.addInitScript(
    `localStorage.setItem("hq.pins", ${JSON.stringify(JSON.stringify(w.pins))});`,
  );
  // Only the API: a module such as /src/api/queries.ts also has "api" in its address.
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const { status, body } = reply(new URL(route.request().url()), route.request().method());
      await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    },
  );
  page.on("pageerror", (e) => console.log(`page error: ${e.message}`));
  return page;
}

async function run() {
  const at = process.argv.indexOf("--shots");
  const shots = resolve(at > 0 ? (process.argv[at + 1] ?? "shots") : "shots");
  const onlyAt = process.argv.indexOf("--only");
  const only = onlyAt > 0 ? process.argv[onlyAt + 1] : undefined;
  const executablePath = findChromium();
  if (!executablePath) {
    console.log("walk: skipped, no Chromium (set HQ_E2E_CHROMIUM to a Chromium or Chrome binary)");
    process.exit(3);
  }
  mkdirSync(shots, { recursive: true });
  const server = await createServer({
    root: resolve(here, ".."),
    logLevel: "error",
    server: { port: 5196, strictPort: false },
  });
  await server.listen();
  base = (server.resolvedUrls?.local[0] ?? "http://localhost:5196/").replace(/\/$/, "");
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox", "--headless"],
  });
  let count = 0;
  const missed: string[] = [];
  try {
    for (const [width, height] of [
      [1536, 864],
      [2570, 1300],
    ] as const) {
      const page = await openPage(browser, width, height);
      const shot = async (name: string) => {
        await page.screenshot({ path: join(shots, `${width}-${name}.png`) });
        count++;
      };
      for (const state of STATES) {
        if (only && !state.name.includes(only)) continue;
        try {
          await state.run({ page, shot });
        } catch (e) {
          missed.push(`${width} ${state.name}: ${String((e as Error).message).split("\n")[0]}`);
        }
        await esc(page);
      }
      await page.close();
    }
  } finally {
    await browser.close();
    await server.close();
  }
  for (const m of missed) console.log(`missed ${m}`);
  console.log(`walk: ${count} pictures in ${shots}`);
}

await run();
