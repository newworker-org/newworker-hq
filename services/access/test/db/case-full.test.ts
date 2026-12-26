// One company through a whole run of the demo's team, and then every screen asked for it over HTTP: each field the workspace
// shows is there, and says what the run found. Nothing is written by hand here. The model, the pages and all names are made up.

import type { WorkPatch } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MODELS } from "../../../../scripts/demo/models.js";
import { readBack } from "../../../../scripts/lib/case-read.js";
import { readCaseRunConfig } from "../../src/case-run/config.js";
import { type Runs, workRun } from "../../src/case-run/run.js";
import { type Customers, customers } from "../../src/data/customer/index.js";
import { createModel } from "../../src/model/index.js";
import { siteList } from "../support/case-play.js";
import { makeWorld, type World } from "../support/case-world.js";
import {
  at,
  FIRIN,
  givesIcon,
  HOSTS,
  PAGES,
  playAll,
  type Script,
  SECOND,
  TEXT,
} from "../support/full-play.js";
import { fakeCards } from "../support/model.js";
import { asOwner, OWNER_URL } from "./support.js";
import { agency, DERYA, TEAM } from "./work-support.js";

let h: Awaited<ReturnType<typeof agency>>;
let db: Customers;
let me = "";
const clock = { now: () => new Date() };
const owner = (sql: string, values: unknown[] = []) => asOwner(sql, values, true);

beforeAll(async () => {
  h = await agency();
  h.platform.caseRuns = {
    setups: { a: MODELS },
    ...{ searchPriced: "2026-12-25", limitUsdMost: 100, missing: null },
  };
  me = (await h.enter(DERYA)).cookie;
  db = customers(h.pool, clock);
  const file = siteList();
  const line = file.sources[0] as (typeof file.sources)[number];
  const sources = [
    ...file.sources.filter((s) => !HOSTS.includes(s.host)),
    ...HOSTS.map((host) => ({ ...line, host })),
  ];
  const [us] = await owner("select id::text from person where role = 'founder' limit 1");
  await db.loadSites({ file: { ...file, sources }, who: `ours:${us?.id}` });
  // The demo's own runs stay as they stand: this test's run is the only one that waits.
  for (const { id } of await owner("select id from case_run where ended_at is null"))
    await db.stopRun(String(id), "rule:test");
}, 120_000);
afterAll(() => h.end());

// biome-ignore lint/suspicious/noExplicitAny: each test reads the answer it asked for, and the route held it against its shape
const ask = async (path: string, body?: unknown): Promise<any> => {
  const reply = await h.call(`/api/c/work${path}`, {
    ...{ method: body === undefined ? "GET" : "POST", cookie: me },
    ...(body === undefined ? {} : { body }),
  });
  expect(reply.status, `${path}: ${reply.text.slice(0, 400)}`).toBeLessThan(300);
  return reply.json;
};
const works = async (w: World) => {
  const run = await db.takeRun(600);
  if (!run) throw new Error("no run waits");
  const runner: Runs = {
    ...{ db, config: readCaseRunConfig(), clock, reader: w.reader, fetch: w.fetch },
    ...{ searchKey: "ornek-anahtar", stops: new AbortController().signal },
    cut: new AbortController().signal,
    modelOf: (data, signal) =>
      createModel({
        ...{ data, signal, provider: w.fake, cards: fakeCards({}), clock, log: () => {} },
        stepRetryMs: [0, 0],
      }),
  };
  await workRun(runner, run);
  return run;
};
/** Starts one company as a person does, and works the run to its end. */
async function through(name: string, patch: WorkPatch, script: Script = {}, site = FIRIN) {
  const w = makeWorld(...at(site, PAGES));
  w.finds = PAGES.slice(4).map((p) => p.address);
  givesIcon(w);
  const orders = playAll(w, script, site);
  const about = [{ name, address: site }];
  const { runs } = await ask(`${TEAM}/runs`, { mode: "one", about, patch });
  const { no, id } = runs[0];
  await works(w);
  const [stands] = await owner("select state, reason, detail from case_run where id = $1", [id]);
  const here = `${TEAM}/cases/${runs[0].about.no}`;
  return { w, orders, id, no, at: here, stands, parts: orders.map((o) => o.part) };
}
const BACK: WorkPatch = { gates: { coverage: { onFail: "repair" } } };

describe("a whole run of the demo's team", () => {
  let r: Awaited<ReturnType<typeof through>>;
  beforeAll(async () => {
    r = await through("Örnek Fırın", BACK, { verdict: "outweighs" });
  }, 60_000);

  it("does every part, and sends the missing places back once", () => {
    expect(r.stands).toEqual({ state: "done", reason: null, detail: null });
    expect([...new Set(r.parts)]).toEqual([
      ...["research", "again", "check", "sceptic", "ideas", "attack", "write"],
    ]);
    expect(r.parts.filter((p) => p === "again")).toHaveLength(1);
    const order = (part: string) => r.orders.find((o) => o.part === part);
    // Nobody who thinks beside the findings hears the points, the line or a person's name.
    for (const part of ["sceptic", "ideas", "attack", "write"]) {
      const o = order(part);
      expect(`${o?.system} ${o?.order}`, part).not.toMatch(/Deniz|taze_olay|"score"/);
    }
    // The idea that stands on a weak finding alone was turned down before anybody argued about it.
    expect(order("attack")?.order).not.toContain("Büyümeyi kutlayan");
    expect(order("write")?.order).toContain("üç günlük ekmek");
  });

  it("fills the page of the company", async () => {
    const c = await ask(r.at);
    expect(c).toMatchObject({ name: "Örnek Fırın", outcome: "one_answer", hasReport: true });
    expect(c.logo).toMatch(/^\/api\/c\/work\/logos\//);
    expect(c.verdict).toBe("Yeni serisi var ve ajansıyla sözleşmesi bitiyor.");
    expect(c.reasons).toHaveLength(3);
    for (const x of [...c.reasons, c.against]) expect(x.claims.length).toBeGreaterThan(0);
    expect(c.against.text).toContain("birini çoktan bulmuş olabilirler");
    expect(c.unknown).toEqual({
      text: "Yeni serinin tanıtımını yapan bir ajans var mı?",
      points: null,
    });
    expect(c.advice).toMatchObject({
      service: "Kampanya: tazeliği anlatan bir filmle gidin.",
      opening: "Ekmeğinizin kaç gün taze kaldığını birlikte anlatalım.",
      contact: { name: "Deniz Örnek", title: "Pazarlama direktörü" },
    });
    expect(c.advice.ideas).toHaveLength(3);
    expect(c.advice.ideas[0]).toMatchObject({
      ...{ service: "Kampanya", because: expect.any(String), couldBreak: expect.any(String) },
      claims: [expect.any(Number)],
    });
    expect(c.advice.refused).toHaveLength(5);
    const why = c.advice.refused.map((x: { why: string }) => x.why).join(" ");
    expect(why).toMatch(/Sağlam bir bulguya dayanmıyor/);
    expect(why).toMatch(/Herhangi bir şirkete uyar/);
    expect(why).toMatch(/Kalanlardan daha zayıf/);
    // The quick look stood under the line. The run went on because a person named the company: no pass, and it says why.
    const quick = c.gates.find((g: { key: string }) => g.key === "quick");
    expect(quick).toMatchObject({ state: "skipped", waved: false });
    expect(quick.line).toMatch(/sınır \d+\. Adıyla istendiği için sürdü$/);
    const others = c.gates.filter((g: { key: string }) => g.key !== "quick");
    expect(others.every((g: { state: string }) => ["passed", "asks"].includes(g.state))).toBe(true);
    expect(c.evidence.read).toBeGreaterThan(0);
    expect(c.waits).toMatchObject({ kind: "answer" });
    expect(c.waits.ask).toContain("Yeni serinin tanıtımını yapan bir ajans var mı?");
  });

  it("gives each finding two grades, and lowers the one that only a copy confirms", async () => {
    const { claims } = await ask(`${r.at}/claims`);
    const find = (text: string) => claims.find((c: { text: string }) => c.text === text);
    expect(find(TEXT.news)).toMatchObject({ check: "holds", certainty: 2, source: { grade: "A" } });
    // The checker said 1. Two newsrooms print the same three sentences, so it is no second source.
    expect(find(TEXT.grows)).toMatchObject({ certainty: 2, source: { grade: "C" } });
    expect(find(TEXT.grows).because).toContain("tek kaynak sayıldı");
    expect(find(TEXT.growsToo)).toMatchObject({ certainty: 3 });
    expect(find(TEXT.news).carries.length).toBeGreaterThan(0);
  });

  it("shows the score with its rule, the questions and the places", async () => {
    const s = await ask(`${r.at}/score`);
    const signals = s.parts.flatMap((p: { signals: { key: string }[] }) => p.signals);
    expect(signals.find((x: { key: string }) => x.key === "taze_olay")).toMatchObject({
      points: 16,
    });
    expect(s.rules.find((x: { key: string }) => x.key === "karsi_agir")).toMatchObject({
      ...{ answer: "yes", effect: "ask" },
    });
    expect(s.moves.length).toBeGreaterThan(0);

    const q = await ask(`${r.at}/questions`);
    const all = q.parts.flatMap((p: { questions: { key: string }[] }) => p.questions);
    expect(all.find((x: { key: string }) => x.key === "olay")).toMatchObject({
      ...{ state: "answered", answer: TEXT.news },
    });
    expect(all.find((x: { key: string }) => x.key === "karar_yolu").state).toBe("not_found");

    const places = await ask(`${r.at}/places`);
    const each = places.families.flatMap((f: { places: { state: string }[] }) => f.places);
    for (const p of each) expect(p.state === "read" || p.reason, JSON.stringify(p)).toBeTruthy();
    const state = (key: string) => each.find((p: { key: string }) => p.key === key);
    expect(state("ana")).toMatchObject({ state: "read", pages: 1, reason: null });
    const told = each.filter((p: { state: string }) => ["not_there", "person"].includes(p.state));
    expect(told.map((p: { reason: string }) => p.reason)).toContain("Şirketin orada bir kaydı yok");
    // One row for each place of the file is kept, with its day.
    const [{ n }] = (await owner(
      "select count(distinct place)::int as n from case_place where run_id = $1",
      [r.id],
    )) as [{ n: number }];
    expect(n).toBe(each.length);
    expect(places.pages).toHaveLength(8);
  });

  it("writes a report with a proposal, a lead, what it means, a table and what isn't known", async () => {
    const d = await ask(`${r.at}/report`);
    expect(d.summary.length).toBeGreaterThanOrEqual(4);
    expect(d.advice.ideas).toHaveLength(3);
    const part = (key: string) => d.parts.find((p: { key: string }) => p.key === key);
    expect(part("musteri")).toMatchObject({
      ...{ lead: "Müşteriler en çok bayatlamadan yakınıyor." },
      means: "Görüşmeyi tazelikle açabilirsiniz.",
    });
    expect(part("pazar").table.head).toEqual(["Şirket", "Ne yapıyor", "Tarih", "Kaynak"]);
    expect(part("pazar").table.rows.map((x: string[]) => x[0])).toEqual([
      ...["Örnek Simit", "Örnek Poğaça"],
    ]);
    expect(part("karsi_gorus").lines).toHaveLength(1);
    expect(part("bilinmeyenler").lines.length).toBeGreaterThan(0);
    expect(d.method).toMatchObject({ pagesRead: 8, held: expect.any(Number) });
    expect(d.method.costUsd).toBeGreaterThan(0);
  });

  it("shows the run and its steps", async () => {
    const run = await ask(`${TEAM}/runs/${r.id}`);
    expect(run.state).toBe("done");
    expect(
      run.stages.filter((s: { kind: string }) => s.kind === "work").at(-1).calls,
    ).toBeGreaterThan(3);
    expect(run.totals.pages).toBeGreaterThan(0);
    const { steps } = await ask(`${TEAM}/runs/${r.id}/steps`);
    const lines = steps.map((s: { line: string }) => s.line).join(" | ");
    for (const w of ["Karşı görüşünü teslim etti", "Fikirleri eledi", "Şirketin logosuna baktı"])
      expect(lines).toContain(w);
  });

  it("counts again when a person answers", async () => {
    const before = await ask(r.at);
    await ask(`/approvals/${before.waits.id}`, { option: "no" });
    const after = await ask(r.at);
    expect(after.outcome).toBe("passed");
    expect(after.score.value).toBe(before.score.value);
    expect(after.waits.kind).toBe("decision");
    // What is still open now: the signal that would move the score most.
    expect(after.unknown.points).toBeGreaterThan(0);
  });

  it("goes out as a file and comes back with its places, its ideas and the grades", async () => {
    const [run] = (await owner("select case_id, customer_id from case_run where id = $1", [
      r.id,
    ])) as {
      case_id: string;
    }[];
    const id = run?.case_id ?? "";
    const text = await db.writeOut(id);
    const file = JSON.parse(text);
    expect(file.places.length).toBeGreaterThan(5);
    expect(file.ideas.map((i: { state: string }) => i.state)).toContain("refused");
    expect(file.checks.some((c: { source_grade: string | null }) => c.source_grade)).toBe(true);
    await owner(`do $$ declare t text; begin
      set local role hq_maint;
      delete from case_step where run_id in (select id from case_run where case_id = '${id}');
      foreach t in array array['case_idea', 'case_place', 'work_gate', 'company_logo', 'customer_log', 'case_state', 'case_score_claim', 'case_score_answer', 'case_score', 'case_answer', 'case_claim_check', 'case_claim_tie', 'case_claim', 'case_run', 'case_page'] loop
        execute format('delete from %I where case_id = %L', t, '${id}');
      end loop;
      delete from customer_case where id = '${id}';
    end $$`);
    const [us] = (await owner("select id from person where role = 'founder' limit 1")) as {
      id: string;
    }[];
    await readBack(OWNER_URL, text, `ours:${us?.id}`);
    const back = JSON.parse(await db.writeOut(id));
    for (const part of ["places", "ideas", "checks"]) expect(back[part]).toEqual(file[part]);
  });
});

describe("a setting changes the run", () => {
  it("leaves out the ideas, the closed service, the place and the rule a person switched off", async () => {
    const r = await through(
      "Örnek Pastane",
      {
        ...{ outputs: { fikirler: false }, rules: { karsi_agir: false } },
        ...{ places: { sikayet: false }, line: 40, depth: "standard" },
        gates: { coverage: { checks: { places: 30 } }, evidence: { onFail: "ask" } },
      },
      { verdict: "outweighs", falls: "birini çoktan bulmuş" },
      SECOND,
    );
    expect(r.parts).not.toContain("ideas");
    expect(r.parts).not.toContain("attack");
    expect(r.w.opened.join(" ")).not.toContain("ornek-sikayet");
    const c = await ask(r.at);
    expect(c.outcome).not.toBe("one_answer");
  }, 60_000);
});
