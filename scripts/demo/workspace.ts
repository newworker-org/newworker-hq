// The workspace of the demo's agency (/c/alan): its team, sixteen invented brands in every stage, and what the runs left
// behind. Everything goes in through the service's own functions, as a runner and a person would write it. They stamp each
// row with the clock of the database, so after each piece of work its rows are moved to when the story says it happened.
// That is why this needs the owner of the tables, and why it is only ever pointed at a database of its own.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type pg from "pg";
import { readTeam } from "../../services/access/src/customer/folder.js";
import {
  askedOf,
  type ClaimsFile,
  type ReadingFile,
  type TeamFile,
  type VersionFile,
} from "../../services/access/src/customer/forms.js";
import {
  type Customers,
  customers,
  type RunPart,
  type RunStep,
  type TakenRun,
} from "../../services/access/src/data/customer/index.js";
import { type CustomerTx, inCustomer } from "../../services/access/src/data/customer/tx.js";
import type { Look } from "../../services/access/src/pages/types.js";
import type { DbPool } from "../../services/access/src/platform/types.js";
import { addressAt, type Brand, brand, dayOf, pageAddress } from "./brand-files.js";
import { addNewCompany, NEW_COMPANY } from "./new-company.js";

const TEAM = join(import.meta.dirname, "team", "2026-11-10-1");
const LOGOS = join(import.meta.dirname, "logos");
const SHORT = "ornek-ajans";
/** Who opens the workspace, and what they may do there. */
export const WORK_PEOPLE = [
  { email: "derya@ornek-ajans.example", role: "manager", says: "Yönetici" },
  { email: "kerem@ornek-ajans.example", role: "decider", says: "Karar veren" },
  { email: "nil@ornek-ajans.example", role: "viewer", says: "İzleyen" },
] as const;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** So many days ago, at this hour in Istanbul. */
function ago(days: number, clock: string): Date {
  const day = new Date(Date.now() - days * DAY).toISOString().slice(0, 10);
  return new Date(`${day}T${clock}:00+03:00`);
}
const later = (at: Date, ms: number) => new Date(at.getTime() + ms);

type Models = { gather: string; check: string; write: string };
type Stage = {
  client: pg.Client;
  pool: DbPool;
  models: Models;
  searchPriced: string;
  /**
   * Without the runs that wait or are at work. Where a real runner stands beside the page (the test copy), it would take
   * them up one day and look for invented brands with real money.
   */
  ended?: boolean;
};
type Set_ = Stage & {
  db: Customers;
  /** The clock the functions read: the moment of the story. */
  clock: { at: Date };
  customerId: string;
  productId: string;
  team: VersionFile;
  who: Record<"derya" | "kerem" | "nil" | "ours", string>;
};

// ---------- time ----------
/**
 * One piece of work at a moment of the story. Whatever it wrote for this customer is moved from now to then, each row by
 * the same step, so what came first stays first.
 */
async function at<T>(s: Set_, when: Date, run: () => Promise<T>): Promise<T> {
  s.clock.at = when;
  const { rows } = await s.client.query<{ now: Date }>("select clock_timestamp() as now");
  const since = rows[0]?.now as Date;
  const done = await run();
  for (const { t, columns } of await moments(s.client)) {
    const fresh = `customer_id = $1 and (${columns.map((c) => `${c} >= $2`).join(" or ")})`;
    const values = [s.customerId, since];
    if ((await s.client.query(`select 1 from ${t} where ${fresh} limit 1`, values)).rowCount === 0)
      continue;
    const moved = columns.map(
      (c) =>
        `${c} = case when ${c} >= $2 then ${c} + ($3::timestamptz - $2::timestamptz) else ${c} end`,
    );
    await unwatched(s.client, [t], () =>
      s.client.query(`update ${t} set ${moved.join(", ")} where ${fresh}`, [...values, when]),
    );
  }
  return done;
}
/** What is written once stays so for the service. Here the owner moves it, with the rules of these tables switched off. */
async function unwatched(client: pg.Client, tables: string[], run: () => Promise<unknown>) {
  await client.query("begin");
  for (const t of tables) await client.query(`alter table ${t} disable trigger user`);
  await run();
  for (const t of tables) await client.query(`alter table ${t} enable trigger user`);
  await client.query("commit");
}
let known: { t: string; columns: string[] }[] | null = null;
/** Every column with a moment, in each table that belongs to a customer. The names are the catalogue's own. */
async function moments(client: pg.Client) {
  const { rows } = known
    ? { rows: known }
    : await client.query<{ t: string; columns: string[] }>(
        `select quote_ident(c.table_name) as t, array_agg(quote_ident(c.column_name)::text) as columns
           from information_schema.columns c join information_schema.tables b using (table_schema, table_name)
          where c.table_schema = 'public' and b.table_type = 'BASE TABLE' and c.data_type = 'timestamp with time zone' and c.column_name <> 'lease_until'
            and exists (select from information_schema.columns x where x.table_schema = 'public' and x.table_name = c.table_name and x.column_name = 'customer_id')
          group by 1`,
      );
  known = rows;
  return rows;
}

// ---------- a brand's files, as an agent hands them in ----------
/** The key of each claim in the order of the file: its question, then "question2" for the second one. */
function keysOf(b: Brand): string[] {
  const seen = new Map<string, number>();
  return b.claims.map(([question]) => {
    const n = (seen.get(question) ?? 0) + 1;
    seen.set(question, n);
    return n === 1 ? question : `${question}${n}`;
  });
}

function claimsFile(
  s: Set_,
  b: Brand,
  stage: "card" | "file",
  by: { agent: string; model: string; from: Date; to: Date; lookups: number },
  before: ReadonlyMap<string, number>,
): ClaimsFile {
  const team = s.team.team;
  const quick = new Set(askedOf(team).flatMap((q) => (q.depth === "quick" ? [q.key] : [])));
  const keys = keysOf(b);
  const mine = b.claims.flatMap((c, i) =>
    quick.has(c[0]) === (stage === "card") ? [{ c, key: keys[i] as string }] : [],
  );
  const read = by.to.toISOString();
  // Whoever is named once is labelled wherever the name stands, so an erase finds every line of them.
  const named = b.claims.flatMap(([, , , , m]) =>
    m?.p && m.v ? [{ label: m.p, name: m.v.split(" ").at(-1) ?? m.v }] : [],
  );
  const personIn = (...texts: unknown[]) =>
    named.find((p) => texts.some((t) => typeof t === "string" && t.includes(p.name)))?.label;
  const claims = mine.map(({ c, key }) => {
    const [question, page, text, words, more = {}] = c;
    const base = {
      key,
      question,
      text,
      value: more.v ?? null,
      about_person: more.p ?? personIn(text, words, b.src[page]?.[1]) ?? null,
    };
    const looked = (opened: "content" | "shut") =>
      (words as string[]).map((p) => ({ address: addressAt(b, team, p), opened }));
    if (page === "guess") return { ...base, mark: "guess", basis: words };
    if (page === "yok")
      return {
        ...{ ...base, mark: "sourced", absent: true, read_at: read, looked_at: looked("content") },
      };
    if (page === "bilinmiyor") return { ...base, mark: "unknown", looked_at: looked("content") };
    const from = b.src[page];
    if (!from) throw new Error(`${b.name}: there is no page "${page}"`);
    return {
      ...{ ...base, mark: "sourced", read_at: read, quote: words },
      source: { address: pageAddress(b, from[0]), title: from[1], date: dayOf(from[2]) },
      event: more.e ?? null,
      happened_on: dayOf(more.on ?? null),
    };
  });
  const here = new Set(mine.map((m) => m.key));
  const known = (key: string) => here.has(key) || before.has(key);
  const ref = (key: string) => (here.has(key) ? key : (before.get(key) as number));
  return {
    ...{ format: "claims/1", case: `https://${b.site}`, stage },
    depth: stage === "card" ? "quick" : "standard",
    by: { agent: by.agent, model: by.model },
    work: {
      ...{ started_at: by.from.toISOString(), ended_at: by.to.toISOString() },
      ...{ lookups: by.lookups, cost_usd: null },
    },
    claims: claims.map((c) => ({ absent: false, test: false, ...c })),
    ties: mine.flatMap(({ c, key }) =>
      c[4]?.tie ? [{ from: key, to: ref(c[4].tie), kind: "confirms" }] : [],
    ),
    signals: Object.entries(b.signals).flatMap(([signal, [answer, on, why]]) => {
      const there = on.filter(known);
      // The quick look knows only its own questions: what rests on a later one is not known yet.
      return on.length > 0 && there.length === 0
        ? []
        : [{ signal, answer, claims: there.map(ref), why }];
    }),
    stops: Object.entries(b.stops).flatMap(([rule, [answer, on, why]]) =>
      on.every(known) ? [{ rule, answer, claims: on.map(ref), why }] : [],
    ),
  } as ClaimsFile;
}

const SAW = [
  "Cümle sayfada bugün de aynen duruyor.",
  "Sayfayı yeniden açtım, alıntı başlığın altında yazıyor.",
  "Alıntı ile bulgu aynı şeyi söylüyor.",
  "Sayfadaki tarih ve ifade bulguyla aynı.",
];

// ---------- the steps a run leaves ----------
type Made = Omit<RunStep, "part"> & { who: string; look?: Look; ms: number };
/** A number that is the same on every machine: the demo looks alike each time it is started. */
const dice = (seed: string, n: number, of: number) =>
  createHash("sha256").update(`${seed}/${n}`).digest().readUInt32BE(0) % of;

function lookAt(
  address: string,
  opened: "content" | "shut" | "failed",
  page: { title: string; day: string | null; text: string } | null,
): Look {
  const asked = { address, at: new Date().toISOString() };
  if (opened === "shut") return { ...asked, opened, why: "terms" };
  if (opened === "failed") return { ...asked, opened, why: "time" };
  return {
    ...{ ...asked, opened, final: address, status: 200 },
    ...{ title: page?.title ?? "Sayfa", date: page?.day ?? null, changed: null },
    ...{ text: page?.text ?? "", own: page?.text.length ?? 0 },
    ...{ menu: [], channels: [], films: [], unseen: [], links: [] },
    pictures: { silent: 0, said: [] },
  };
}

/** The pages of these questions, each once, with every sentence that is quoted from it. */
function pagesFor(s: Set_, b: Brand, quick: boolean, only: "read" | "again"): Look[] {
  const team = s.team.team;
  const isQuick = new Set(team.questions.flatMap((q) => (q.depth === "quick" ? [q.key] : [])));
  const looks = new Map<string, Look>();
  for (const [key, [address, title, day]] of Object.entries(b.src)) {
    const said = b.claims.filter((c) => c[1] === key && isQuick.has(c[0]) === quick);
    if (said.length === 0) continue;
    const text = said.map((c) => c[3]).join("\n\n");
    const where = pageAddress(b, address);
    const isLost = only === "again" && said.every((c) => c[4]?.x);
    looks.set(
      where,
      isLost
        ? lookAt(where, "failed", null)
        : lookAt(where, "content", { title, day: dayOf(day), text }),
    );
  }
  const empty = (place: string) => {
    const where = addressAt(b, team, place);
    const name = team.places?.flatMap((f) => f.places).find((p) => p.key === place)?.name ?? place;
    if (!looks.has(where))
      looks.set(where, lookAt(where, "content", { title: name, day: null, text: `${b.name}` }));
  };
  for (const c of b.claims)
    if (Array.isArray(c[3]) && isQuick.has(c[0]) === quick) c[3].forEach(empty);
  if (!quick && only === "read") {
    b.bos.forEach(empty);
    for (const p of b.kapali)
      looks.set(addressAt(b, team, p), lookAt(addressAt(b, team, p), "shut", null));
    for (const p of b.acilmadi)
      looks.set(addressAt(b, team, p), lookAt(addressAt(b, team, p), "failed", null));
  }
  return [...looks.values()];
}

/** The steps of one part: the model thinks, searches and opens, and pays for each. "dear" is about what a call costs. */
function stepsOf(
  s: Set_,
  b: Brand,
  part: "quick" | "gather" | "check" | "write",
  { share = 1, dear: more = 1 } = {},
): Made[] {
  const agent = { quick: "tarayici", gather: "arastirmaci", check: "denetci", write: "yazar" };
  const model = { ...s.models, quick: s.models.gather }[part];
  const dear = { quick: 0.035, gather: 0.085, check: 0.06, write: 0.17 }[part];
  const pages =
    part === "quick"
      ? pagesFor(s, b, true, "read")
      : part === "gather"
        ? pagesFor(s, b, false, "read")
        : part === "check"
          ? [...pagesFor(s, b, true, "again"), ...pagesFor(s, b, false, "again")]
          : [];
  const seed = `${b.file}/${part}`;
  const call = (n: number, who: string): Made => ({
    ...{ who, kind: "model", model, ms: 9000 + dice(seed, n, 21_000) },
    tokens: [4000 + dice(seed, n + 500, 9000), 400 + dice(seed, n + 900, 1400), 21_000, 1800, 0],
    costUsd: (dear * more * (0.7 + dice(seed, n + 1300, 60) / 100)).toFixed(4),
  });
  const who = `agent:${agent[part]}`;
  const asks = askedOf(s.team.team).flatMap((q) =>
    q.depth === (part === "quick" ? "quick" : "standard") && !q.needs ? [q.ask] : [],
  );
  const steps: Made[] = [];
  if (part === "write") {
    // The one who argues against goes first, so the writer has to answer it.
    steps.push(call(0, "agent:karsi"), call(1, who), call(2, who));
  } else {
    pages.forEach((look, i) => {
      if (i % 2 === 0) steps.push(call(i, who));
      if (part !== "check" && i % 3 === 0)
        steps.push({
          ...{ who, kind: "search", ms: 900 + dice(seed, i + 40, 1800), costUsd: "0.005" },
          message: { objective: `${b.name}: ${asks[i % asks.length]}` },
        });
      steps.push({ who, kind: "page", look, ms: 700 + dice(seed, i + 70, 5200) });
    });
    steps.push(call(pages.length + 1, who));
  }
  return steps.slice(0, Math.max(1, Math.round(steps.length * share)));
}
const lasts = (steps: readonly Made[]) => steps.reduce((n, x) => n + x.ms, 0);

async function write(s: Set_, run: TakenRun, part: RunPart, steps: readonly Made[]) {
  for (const { look, who, ...step } of steps)
    if (look)
      await s.db.pageRead(run, { who, look }, (pageId) => ({
        ...{ ...step, part, state: pageId ? "ok" : "failed", pageId },
      }));
    else await s.db.addStep(run, { ...step, part, who });
}

/** The moments of a run's steps, one after the other, and the pages with them. */
const spread = (s: Set_, runId: string, start: Date) =>
  unwatched(s.client, ["case_step", "case_page"], () =>
    s.client.query(
      `with step as (select run_id, n, page_id, $2::timestamptz + sum(coalesce(ms, 0)) over (order by n) * interval '1 millisecond' as at from case_step where run_id = $1),
          page as (update case_page p set at = step.at from step where p.id = step.page_id)
     update case_step s set at = step.at from step where s.run_id = step.run_id and s.n = step.n`,
      [runId, start],
    ),
  );

// ---------- a brand's story ----------
/** How far a run goes. "gate": it stands at the gate of the places. */
type Goes = "whole" | "card" | "stopped" | "gathers" | "checks" | "gate" | "money" | "fails";
type Story = {
  brand: string;
  by: "derya" | "kerem";
  opened: Date;
  goes: Goes | null;
  limit?: string;
  /** What a person did with it afterwards. */
  after?: { at: Date; by: "derya" | "kerem"; to: string; result?: string; reason?: string }[];
};

async function tell(s: Set_, t: Story) {
  const b = brand(t.brand);
  const { id: caseId } = await at(s, t.opened, async () => {
    const made = await s.db.openCase({
      ...{ productId: s.productId, mode: b.mode, name: b.name, fields: b.fields },
      ...{ address: `https://${b.site}`, who: s.who[t.by] },
    });
    await keepLogo(s, made.id, b.file, `https://${b.site}/logo.png`);
    return made;
  });
  if (t.goes === null) return;

  const start = later(t.opened, 70_000);
  const run = await at(s, start, async () => {
    await s.db.orderRun({
      ...{ caseId, goal: t.goes === "card" ? "card" : "file", depth: "standard" },
      ...{ limitUsd: t.limit ?? "6", who: s.who[t.by], models: s.models },
      searchPriced: s.searchPriced,
    });
    // Nobody else takes it meanwhile: the demo's own runner starts when all this stands.
    const taken = await s.db.takeRun(3600);
    if (taken?.caseId !== caseId) throw new Error(`${b.name}: another run was taken`);
    return taken;
  });
  const begun = later(start, 4000);
  let now = begun;
  /** The steps of a part, and what it hands in at its end. */
  const part = async <T>(name: RunPart, steps: Made[], hand: (from: Date) => Promise<T>) => {
    const from = now;
    now = later(now, lasts(steps));
    return at(s, now, async () => {
      await write(s, run, name, steps);
      return hand(from);
    });
  };
  const nothing = async () => {};
  const order = (name: RunPart, who: string) =>
    ({ part: name, kind: "hand_in", ms: 0, who }) satisfies RunStep & { who: string };

  const numbers = new Map<string, number>();
  const handClaims =
    (stage: "card" | "file", agent: string, steps: Made[]) => async (from: Date) => {
      const file = claimsFile(
        s,
        b,
        stage,
        {
          ...{ agent, model: s.models.gather, from, to: now },
          lookups: steps.filter((x) => x.kind === "page" || x.kind === "search").length,
        },
        numbers,
      );
      const no = await lastNo(s, caseId);
      const after = await s.db.handIn(
        run,
        file,
        order(stage === "card" ? "quick" : "gather", agent),
      );
      if (!after) throw new Error(`${b.name}: the claims were not taken`);
      for (const [i, c] of file.claims.entries()) numbers.set(c.key, no + i + 1);
    };

  const quick = stepsOf(s, b, "quick");
  await part("quick", quick, handClaims("card", "tarayici", quick));
  const end = (state: Parameters<Customers["endRun"]>[1]) =>
    at(s, later(now, 1500), () => s.db.endRun(run, state));
  /** A run that is still going keeps the money it spent and the time it began. */
  const goesOn = () =>
    unwatched(s.client, ["case_run"], () =>
      s.client.query(
        "update case_run set lease_until = now() + interval '10 years' where id = $1",
        [run.id],
      ),
    );
  const close = () => spread(s, run.id, begun);

  if (t.goes === "stopped") {
    await end({ state: "stopped", reason: "rule", detail: "yeni_ajansli" });
    return close();
  }
  if (t.goes === "card") {
    const last = await s.db.stands(caseId);
    if (last.score?.outcome === "under_line") await end({ state: "stopped", reason: "below_line" });
    else await at(s, later(now, 1500), () => s.db.finishRun(run));
    return close();
  }
  if (t.goes === "gathers" || t.goes === "money" || t.goes === "fails") {
    const share = { gathers: 0.45, money: 0.8, fails: 0.3 }[t.goes];
    await part(
      "gather",
      stepsOf(s, b, "gather", { share, dear: t.goes === "money" ? 3.9 : 1 }),
      nothing,
    );
    if (t.goes === "gathers") await goesOn();
    else if (t.goes === "money") await end({ state: "stopped", reason: "money" });
    else await end({ state: "failed", reason: "broken", detail: "page_reader" });
    return close();
  }

  /** The engine's own measure, so a story whose gate would stop it can't be told as finished. */
  const gate = async (key: string) => {
    const one = s.team.team.gates?.find((g) => g.key === key);
    if (!one) throw new Error(`the demo's team has no gate "${key}"`);
    await at(s, later(now, 1200), () => s.db.gate(run, { gate: one, again: null }));
    const { state } = await s.db.runStands(run.id);
    if (state !== "running") throw new Error(`${b.name}: the gate "${key}" holds it back`);
  };
  const gather = stepsOf(s, b, "gather");
  await part("gather", gather, handClaims("file", "arastirmaci", gather));
  if (t.goes === "gate") {
    await at(s, later(now, 1500), () => stopAtGate(s, run, b));
    return close();
  }
  await gate("coverage");
  if (t.goes === "checks") {
    await part("check", stepsOf(s, b, "check", { share: 0.6 }), nothing);
    await goesOn();
    return close();
  }

  await part("check", stepsOf(s, b, "check"), async (from) => {
    const keys = keysOf(b);
    const checks = b.claims.flatMap(([, page, , , more], i) => {
      const claim = numbers.get(keys[i] as string);
      if (claim === undefined || page === "guess" || page === "bilinmiyor") return [];
      const verdict = more?.f ? "does_not_hold" : more?.x ? "cannot_open" : "holds";
      const seen =
        page === "yok"
          ? "Kayıtta arama yaptım, bu şirket için sonuç çıkmadı."
          : (SAW[dice(b.file, i, SAW.length)] as string);
      return [{ claim, verdict, saw: more?.f ?? more?.x ?? seen } as const];
    });
    await s.db.handIn(
      run,
      {
        ...{ format: "checks/1", case: `https://${b.site}`, checks },
        by: { agent: "denetci", model: s.models.check },
        work: { ...times(from, now), lookups: checks.length, cost_usd: null },
      },
      order("check", "denetci"),
    );
  });
  await gate("evidence");
  await part("write", stepsOf(s, b, "write"), async (from) => {
    const file: ReadingFile = {
      ...{ format: "reading/1", case: `https://${b.site}` },
      by: { agent: "yazar", model: s.models.write },
      work: { ...times(from, now), lookups: 0, cost_usd: null },
      lines: Object.entries(b.reading).map(([about, [text, because, on]]) => ({
        ...{ about, text, because, profile: [] },
        claims: on.map((k) => numbers.get(k) ?? missing(`${b.name}: no claim "${k}"`)),
      })),
    };
    await s.db.handIn(run, file, order("write", "yazar"));
  });
  await gate("release");
  await at(s, later(now, 1500), () => s.db.finishRun(run));
  await close();

  for (const step of t.after ?? [])
    await at(s, step.at, () =>
      s.db.move({
        ...{ caseId, to: step.to, result: step.result, reason: step.reason },
        who: s.who[step.by],
      }),
    );
}
const times = (from: Date, to: Date) => ({
  ...{ started_at: from.toISOString(), ended_at: to.toISOString() },
});
function missing(what: string): never {
  throw new Error(what);
}

const inside = <T>(s: Set_, who: string, run: (tx: CustomerTx) => Promise<T>) =>
  inCustomer(s.pool, s.customerId, who, run);

async function lastNo(s: Set_, caseId: string): Promise<number> {
  const rows = await inside(s, null as never, (tx) =>
    tx.query<{ no: number }>(
      "select coalesce(max(no), 0)::int as no from case_claim where case_id = $1",
      [caseId],
    ),
  );
  return rows[0]?.no ?? 0;
}

/** The gate of the places asks: too many of them did not open. A person says whether the work goes on as it is. */
async function stopAtGate(s: Set_, run: TakenRun, b: Brand) {
  await inside(s, "rule:runner", async (tx) => {
    await tx.query(
      `insert into work_gate (customer_id, case_id, run_id, gate, ask, facts) values ($1, $2, $3, 'coverage', $4, $5::jsonb)`,
      [
        ...[tx.customerId, run.caseId, run.id],
        `${b.name} için gerekli 20 yerin 12’sine bakılabildi. Bu kadarıyla devam edelim mi?`,
        JSON.stringify([
          {
            label: "Açılmayan",
            value:
              "Ürün sayfaları, tescil kayıtları, haber ajansı, sektör dergisi, arama reklamları, video kanalı, harita yorumları, iş ilanları",
          },
          { label: "Bulunamayan", value: "Pazarlamayı yönetenin adı ve unvanı" },
          { label: "Kalan maliyet", value: "Yaklaşık 1,60 $" },
        ]),
      ],
    );
    await tx.query(
      "update case_run set state = 'stopped', reason = 'gate', detail = 'coverage', lease_until = null, ended_at = clock_timestamp() where id = $1",
      [run.id],
    );
  });
}

/** A picture for a row: of a brand, or of the company itself when there is no case. */
async function keepLogo(s: Set_, caseId: string | null, file: string, source: string | null) {
  const bytes = readFileSync(join(LOGOS, `${file}.png`));
  await inside(s, s.who.ours, (tx) =>
    tx.query(
      "insert into company_logo (customer_id, case_id, type, bytes, sha256, source_address) values ($1, $2, 'image/png', $3, $4, $5)",
      [tx.customerId, caseId, bytes, createHash("sha256").update(bytes).digest("hex"), source],
    ),
  );
}

// ---------- the whole ----------
const MEMORY = [
  [
    "rule",
    "active",
    "Altıdan çok ajansın çağrıldığı sunumlara girmiyoruz.",
    "Derya’nın kuralı",
    40,
  ],
  ["rule", "active", "Bahis, tütün ve silah markaları aday gösterilmez.", "Şirket kararı", 40],
  [
    "preference",
    "active",
    "İlk cümlede ödüllerimizden değil, markanın kendi müşterisinden söz edilsin.",
    "Kerem üç taslağı böyle düzeltti",
    24,
  ],
  [
    "preference",
    "active",
    "Raporda rakip reklamları için bağlantı verilsin, görsel konmasın.",
    "Kerem istedi",
    19,
  ],
  [
    "learned",
    "active",
    "Kararı yurt dışında alınan markalarda görüşme sonuç vermedi: üç denemede üç ret.",
    "Kapanan dosyalardan",
    12,
  ],
  [
    "learned",
    "proposed",
    "Yeni pazarlama direktörü ilk üç ayda aranınca yanıt oranı daha yüksek. Bu markalara öncelik verilsin mi?",
    "Görüşmeye dönen iki markada da direktör yeni gelmişti",
    3,
  ],
  [
    "learned",
    "retired",
    "Aralık ayında aday aramayın, kimse yanıt vermiyor.",
    "Örnek Mama aralıkta sözleşme imzaladı",
    30,
  ],
] as const;

export async function fillWorkspace(stage: Stage): Promise<void> {
  const { client, pool } = stage;
  await client.query("set hq.all_brains = 'on'");
  const one = async <R extends pg.QueryResultRow>(sql: string, values: unknown[] = []) =>
    (await client.query<R>(sql, values)).rows[0] ??
    missing(`demo: nothing for ${sql.slice(0, 60)}`);
  const { id: customerId } = await one<{ id: string }>(
    "select customer_id::text as id from customer_short_name where short = $1",
    [SHORT],
  );
  const person = async (email: string) =>
    `theirs:${(await one<{ id: string }>("select id::text from customer_person where customer_id = $1 and email = $2", [customerId, email])).id}`;
  const { id: ours } = await one<{ id: string }>(
    "select who as id from customer_log where customer_id = $1 and who like 'ours:%' limit 1",
    [customerId],
  );
  const who = {
    ...{ derya: await person(WORK_PEOPLE[0].email), kerem: await person(WORK_PEOPLE[1].email) },
    ...{ nil: await person(WORK_PEOPLE[2].email), ours },
  };
  // This connection is the demo's own and ends with it, so a setting may stay on it.
  await client.query("select set_config('hq.customer_who', $1, false)", [ours]);
  const roles: string[][] = [];
  for (const p of WORK_PEOPLE) roles.push([await person(p.email), p.role]);
  await unwatched(client, ["customer_access"], async () => {
    for (const [id = "", role] of roles)
      await client.query(
        "update customer_access set work_role = $3 where customer_id = $1 and their_person = $2::uuid and until is null",
        [customerId, id.slice(7), role],
      );
  });
  const { id: productId } = await one<{ id: string }>(
    `insert into customer_product (customer_id, product, line, state, since, month_usd)
     values ($1, 'newfleet', 'Marka araştırma', 'active', current_date - 46, 120) returning id::text`,
    [customerId],
  );
  // The plan in the hub shows the team as one of the works of the contract, with how far it is.
  const STAGES = [
    ...[
      ["Hedef ve kapsam", 46, "done", 100] as const,
      ["Kapılar ve puan", 44, "done", 100] as const,
    ],
    ...[
      ["İlk on marka", 20, "done", 100] as const,
      ["Her hafta yeni marka", -30, "working", 40] as const,
    ],
  ];
  await unwatched(client, ["hub_stage", "hub_stage_date"], async () => {
    for (const [i, [name, ago_, state, ready]] of STAGES.entries())
      await client.query(
        `with s as (insert into hub_stage (customer_id, product_id, no, ord, name, state, ready, closed_on, who, at)
                    select $1, $2, coalesce(max(no), 0) + 1, $3::int, $4, $5::text, $6::int, case when $5::text = 'done' then current_date - $7::int end, $8, now()
                      from hub_stage where customer_id = $1 returning id)
         insert into hub_stage_date (customer_id, stage_id, day, state, who, at) select $1, id, current_date - $7::int, 'first', $8, now() from s`,
        [customerId, productId, i + 1, name, state, ready, ago_, who.ours],
      );
  });
  // The story began before the made-up models had a price: they get the same one from its first day.
  await client.query(
    `insert into model_price (model, valid_from, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h)
     select distinct on (model) model, current_date - 60, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h
       from model_price where model = any($1::text[]) order by model, valid_from on conflict do nothing`,
    [Object.values(stage.models)],
  );
  const read = readTeam(TEAM);
  if (!read.ok) throw new Error(`the demo's team has a fault: ${read.faults.join("; ")}`);
  const team = read.value.version;
  const clock = { at: new Date() };
  const s: Set_ = {
    ...{ ...stage, clock, customerId, productId, team, who },
    db: customers(pool, { now: () => clock.at }),
  };

  // The team began with a lower line. After the first brands the manager raised it.
  const first: VersionFile = { ...team, team: withLine(team.team, 60) };
  await at(s, ago(45, "11:20"), () =>
    s.db.loadTeam({ productId, folder: "2026-11-10-1", version: first, who: who.ours }),
  );
  const steps = ["company", "assumptions", "never", "gates", "people", "first_run"];
  for (const [i, step] of steps.entries())
    await at(s, ago(44, `${10 + i}:30`), () =>
      inside(s, who.derya, (tx) =>
        tx.query("insert into work_setup (customer_id, step) values ($1, $2)", [
          tx.customerId,
          step,
        ]),
      ),
    );
  await at(s, ago(44, "10:05"), () => keepLogo(s, null, SHORT, null));
  for (const [kind, state, text, why, days] of MEMORY)
    await at(s, ago(days, "16:10"), () =>
      inside(s, state === "proposed" ? "agent:yazar" : who.kerem, (tx) =>
        tx.query(
          "insert into work_memory (customer_id, kind, state, text, why, product_id) values ($1, $2, $3, $4, $5, $6)",
          [tx.customerId, kind, state, text, why, productId],
        ),
      ),
    );

  const early: Story[] = [
    {
      ...{ brand: "ornek-sigorta", by: "kerem", opened: ago(42, "10:20"), goes: "whole" },
      after: [
        {
          ...{ at: ago(40, "17:45"), by: "derya", to: "kapandi", result: "istenmedi" },
          reason: "Holding satın almasıyla iki kez uğraştık. Bu yıl aynı yola girmiyoruz.",
        },
      ],
    },
    { brand: "ornek-market", by: "kerem", opened: ago(41, "14:05"), goes: "stopped" },
    {
      ...{ brand: "ornek-mama", by: "derya", opened: ago(38, "09:40"), goes: "whole" },
      after: [
        { at: ago(37, "11:10"), by: "derya", to: "gorusmede" },
        { at: ago(26, "15:30"), by: "derya", to: "teklifte" },
        {
          ...{ at: ago(5, "12:15"), by: "derya", to: "kapandi", result: "kazanildi" },
          reason: "Üç aylık marka stratejisi ve etiket yenileme. Başlangıç 11 Ocak.",
        },
      ],
    },
  ];
  for (const t of early) await tell(s, t);
  await at(s, ago(35, "16:20"), () =>
    s.db.loadTeam({ productId, folder: "2026-11-20-1", version: team, who: who.derya }),
  );
  await unwatched(client, ["team_version"], () =>
    client.query(
      "update team_version set note = $2, made_from = (select id from team_version where product_id = $1 and n = 1), patch = $3::jsonb where product_id = $1 and n = 2",
      [productId, "İlk üç dosyadan sonra çıtayı yükselttik", JSON.stringify({ line: 65 })],
    ),
  );

  const now = Date.now();
  const stories: Story[] = [
    { brand: "ornek-sut", by: "kerem", opened: ago(34, "10:15"), goes: "card" },
    { brand: "ornek-havayolu", by: "kerem", opened: ago(31, "13:30"), goes: "whole" },
    {
      ...{ brand: "ornek-mobilya", by: "kerem", opened: ago(20, "09:25"), goes: "whole" },
      after: [{ at: ago(18, "10:05"), by: "derya", to: "gorusmede" }],
    },
    { brand: "ornek-bisiklet", by: "kerem", opened: ago(8, "15:50"), goes: "fails" },
    { brand: "ornek-beyaz-esya", by: "derya", opened: ago(6, "11:05"), goes: "whole" },
    { brand: "ornek-banka", by: "kerem", opened: ago(4, "09:50"), goes: "whole" },
    { brand: "ornek-temizlik", by: "kerem", opened: ago(3, "17:10"), goes: "card" },
    { brand: "ornek-kahve", by: "derya", opened: ago(2, "10:12"), goes: "whole" },
    { brand: "ornek-otel", by: "kerem", opened: ago(1, "16:20"), goes: "money", limit: "1.5" },
    {
      ...{ brand: "ornek-dis-macunu", by: "kerem", goes: "gate" },
      opened: new Date(now - 190 * MINUTE),
    },
    {
      ...{ brand: "ornek-kitabevi", by: "kerem", goes: null },
      opened: new Date(now - 42 * MINUTE),
    },
    {
      ...{ brand: "ornek-ayakkabi", by: "derya", goes: "checks" },
      opened: new Date(now - 21 * MINUTE),
    },
    {
      ...{ brand: "ornek-dondurma", by: "kerem", goes: "gathers" },
      opened: new Date(now - 8 * MINUTE),
    },
  ];
  const open: Story["goes"][] = [null, "checks", "gathers"];
  for (const t of stories) if (!(stage.ended && open.includes(t.goes))) await tell(s, t);

  // A second customer, on its first day: the team is loaded and the set-up waits for its manager.
  const fresh = await addNewCompany(client, ours);
  const renamed: VersionFile = {
    ...first,
    profile: JSON.parse(JSON.stringify(first.profile).replaceAll(SHORT, NEW_COMPANY.short)),
  };
  await s.db.loadTeam({
    ...{ productId: fresh.productId, folder: "2026-11-10-1", version: renamed, who: ours },
  });
}

/** The team with another line: the gates of the quick look and of the score say the same number. */
const withLine = (team: TeamFile, line: number): TeamFile => ({
  ...{ ...team, limits: { ...team.limits, line } },
  gates: team.gates?.map((g) => ({
    ...g,
    checks: g.checks.map((c) =>
      c.key === "line" || c.key === "reachable" ? { ...c, min: line } : c,
    ),
  })),
});
