// What a person does in the customer's workspace (/api/c/work): answers, a plan and a start, the settings of a team, the
// memory, people, wishes and the set-up. On the demo's agency, so the numbers are those a person sees. Örnek data only.

import type { WorkApproval, WorkConfig, WorkPatch } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MODELS } from "../../../../scripts/demo/models.js";
import { readRunOffer } from "../../src/case-run/config.js";
import { asOwner } from "./support.js";
import { agency, DERYA, KEREM, NIL, ORHAN, TEAM, workRole } from "./work-support.js";

let h: Awaited<ReturnType<typeof agency>>;
let manager = "";
let decider = "";
let viewer = "";

beforeAll(async () => {
  h = await agency();
  h.platform.caseRuns = {
    // The real configuration, so a limit that no run may have is refused here too.
    ...{ ...readRunOffer(), setups: { a: MODELS }, missing: null },
  };
  manager = (await h.enter(DERYA)).cookie;
  decider = (await h.enter(KEREM)).cookie;
  viewer = (await h.enter(NIL)).cookie;
}, 90_000);
afterAll(() => h.end());

const owner = (sql: string, values: unknown[] = []) => asOwner(sql, values, true);
// biome-ignore lint/suspicious/noExplicitAny: each test reads the answer it asked for, and the route held it against its shape
type Reply = { status: number; json: any; text: string };
type Method = "GET" | "POST" | "PUT" | "DELETE";
const send = async (method: Method, path: string, cookie: string, body?: unknown) =>
  (await h.call(`/api/c/work${path}`, {
    ...{ method, cookie },
    ...(body === undefined ? {} : { body }),
  })) as Reply;
const ok = async (method: Method, path: string, cookie: string, body?: unknown) => {
  const reply = await send(method, path, cookie, body);
  expect(reply.status, `${method} ${path}: ${reply.text.slice(0, 300)}`).toBeLessThan(300);
  return reply.json;
};
const open = async (kind: string): Promise<WorkApproval> => {
  const { open } = await ok("GET", "/approvals", manager);
  const found = (open as WorkApproval[]).find((a) => a.kind === kind);
  if (!found) throw new Error(`nothing of the kind ${kind} waits`);
  return found;
};
const answer = (id: string, body: object, cookie = decider) =>
  send("POST", `/approvals/${id}`, cookie, body);

describe("an answer", () => {
  it("is not a viewer's, and money and memory are a manager's", async () => {
    const [d, l, m] = [await open("decision"), await open("limit"), await open("memory")];
    expect((await answer(d.id, { option: "gorus" }, viewer)).json.error).toBe("not_yours");
    expect((await answer(l.id, { option: "end" })).json.error).toBe("not_yours");
    expect((await answer(m.id, { option: "accept" })).json.error).toBe("not_yours");
  });

  it("of another company, or of nothing, is not there", async () => {
    const other = (await h.enter(ORHAN)).cookie;
    const d = await open("decision");
    expect((await answer(d.id, { option: "gorus" }, other)).status).toBeGreaterThanOrEqual(403);
    const nobody = "decision.00000000-0000-4000-8000-000000000000";
    expect((await answer(nobody, { option: "gorus" })).json.error).toBe("not_found");
    expect((await answer("anything", { option: "gorus" })).json.error).toBe("not_found");
  });

  it("asks for a reason where one is needed, takes the case where it leads, and is given once", async () => {
    const d = await open("decision");
    const danger = d.options.find((o) => o.needsReason);
    const bare = await answer(d.id, { option: danger?.key });
    expect([bare.status, bare.json.line]).toEqual([422, "Bu yanıt için nedeninizi yazın."]);
    const { open: left, answered } = await (async () => {
      const r = await answer(d.id, { option: "gorus", reason: "Tanıdığımız biri var." });
      expect(r.status, r.text).toBe(200);
      return r.json;
    })();
    expect(left.map((a: WorkApproval) => a.id)).not.toContain(d.id);
    expect(answered[0]).toMatchObject({ kind: "decision", reason: "Tanıdığımız biri var." });
    const [row] = await owner(
      "select state, who, reason from case_state where case_id = $1 and until is null",
      [d.id.split(".")[1]],
    );
    expect(row).toMatchObject({ state: "gorusmede", reason: "Tanıdığımız biri var." });
    expect(String(row?.who)).toMatch(/^theirs:/);
    const again = await answer(d.id, { option: "gorus" });
    expect([again.status, again.json.error]).toEqual([409, "already_answered"]);
    expect(again.json.line).toContain("artık beklemiyor");
  });

  it("of two at the same moment counts once", async () => {
    const d = await open("decision");
    const both = await Promise.all([1, 2].map(() => answer(d.id, { option: "gorus" })));
    expect(both.map((r) => r.status).toSorted()).toEqual([200, 409]);
  });

  it("to a question changes the score and moves the case", async () => {
    const q = await open("answer");
    const caseId = q.id.split(".")[1];
    const [before] = await owner("select max(n) as n from case_score where case_id = $1", [caseId]);
    const main = q.options[0]?.key;
    const reply = await answer(q.id, { option: main, text: "Evet, bütçeleri var." });
    expect(reply.status, reply.text).toBe(200);
    const [after] = await owner("select max(n) as n from case_score where case_id = $1", [caseId]);
    expect(Number(after?.n)).toBe(Number(before?.n) + 1);
    const [said] = await owner(
      "select text, who from case_claim where case_id = $1 order by no desc limit 1",
      [caseId],
    );
    expect(said?.text).toBe("Evet, bütçeleri var.");
    expect((await answer(q.id, { option: main })).status).toBe(409);
  });

  it("at a gate lets the run go on", async () => {
    const g = await open("gate");
    const reply = await answer(g.id, { option: "go_on" });
    expect(reply.status, reply.text).toBe(200);
    const [run] = await owner("select state, reason from case_run where id = $1", [g.run?.id]);
    expect(run).toEqual({ state: "waiting", reason: null });
    await ok("POST", `${TEAM}/runs/${g.run?.id}/stop`, decider);
    const twice = await send("POST", `${TEAM}/runs/${g.run?.id}/stop`, decider);
    expect(twice.json.error).toBe("already_answered");
    expect((await ok("POST", `${TEAM}/runs/${g.run?.id}/go-on`, decider)).state).toBe("waiting");
  });

  it("at a limit needs a higher one that the month still holds", async () => {
    const l = await open("limit");
    const low = await answer(l.id, { option: "raise", usd: 1 }, manager);
    expect(low.json.line).toContain("yüksek olmalı");
    const high = await answer(l.id, { option: "raise", usd: 999 }, manager);
    expect(high.json.error).toBe("over_limit");
    const reply = await answer(l.id, { option: "raise", usd: 9 }, manager);
    expect(reply.status, reply.text).toBe(200);
    const [run] = await owner(
      "select state, limit_usd::float8 as usd from case_run where id = $1",
      [l.run?.id],
    );
    expect(run).toEqual({ state: "waiting", usd: 9 });
  });

  it("to a proposed line of the memory can put it right first", async () => {
    const m = await open("memory");
    const text = "Örnek markalarda önce pazarlama müdürünü arayın.";
    expect((await answer(m.id, { option: "edit", text }, manager)).status).toBe(200);
    const { rows } = await ok("GET", "/memory?q=pazarlama%20müdürünü", viewer);
    expect(rows[0]).toMatchObject({ text, state: "active" });
    expect(rows[0].history).toHaveLength(2);
  });
});

describe("what an outside look found", () => {
  it("an answer lands only on the question that was seen", async () => {
    const { open: all } = await ok("GET", "/approvals", manager);
    for (const a of all as WorkApproval[]) {
      if (a.kind === "gate" || a.kind === "memory") continue;
      const [kind, row] = a.id.split(".");
      const other = await answer(
        `${kind}.${row}.baska_soru`,
        { option: a.options[0]?.key },
        manager,
      );
      expect([kind, other.status, other.json.error]).toEqual([kind, 409, "already_answered"]);
    }
  });

  it("a gate's approver is the only one who answers, and nobody else counts it", async () => {
    const { open: all } = await ok("GET", "/approvals", decider);
    const theirs = (all as WorkApproval[]).filter((a) => !a.mine);
    for (const a of theirs) expect(a.who).toBe("Yönetici");
    const frame = await ok("GET", "/frame", decider);
    expect(frame.waits).toBe(all.length - theirs.length);
    expect((await ok("GET", "/frame", viewer)).waits).toBe(0);
    expect((await ok("GET", "/home", viewer)).waits).toEqual([]);
    const d = (all as WorkApproval[]).find((a) => a.kind === "decision");
    if (!d) return;
    await owner("alter table team_version disable trigger user");
    const set = (to: string) =>
      owner(
        `update team_version v set file = jsonb_set(v.file, '{team,gates}', (select jsonb_agg(case when g ->> 'key' = 'score' then g || jsonb_build_object('approver', $1::text) else g end) from jsonb_array_elements(v.file #> '{team,gates}') g))
          where jsonb_typeof(v.file #> '{team,gates}') = 'array'`,
        [to],
      );
    await set("manager");
    const no = await answer(d.id, { option: "gorus" });
    expect([no.status, no.json.error]).toEqual([403, "not_yours"]);
    await set("decider");
    await owner("alter table team_version enable trigger user");
  });

  it("a finding a person calls wrong stops counting, and the score is made again", async () => {
    const list = await ok("GET", `${TEAM}/cases`, viewer);
    for (const c of list.rows as { no: number }[]) {
      const { claims } = await ok("GET", `${TEAM}/cases/${c.no}/claims`, viewer);
      const one = claims.find(
        (k: { check: string; carries: string[]; mark: string }) =>
          k.check === "holds" && k.mark === "sourced" && k.carries.length > 0,
      );
      const before = await ok("GET", `${TEAM}/cases/${c.no}`, viewer);
      if (!one || !before.score) continue;
      const path = `${TEAM}/cases/${c.no}/claims/${one.no}/refute`;
      const why = "Bu bilgi geçen yıl değişti.";
      const no = await send("POST", path, viewer, { why });
      expect([no.status, no.json.error]).toEqual([403, "not_yours"]);
      const reply = await send("POST", path, decider, { why });
      if (reply.json.error === "not_possible") continue; // what a person said is put right by another answer
      expect(reply.status, reply.text).toBe(200);
      expect(reply.json.score.value).toBeLessThan(before.score.value);
      const after = await ok("GET", `${TEAM}/cases/${c.no}/claims`, viewer);
      const same = after.claims.find((k: { no: number }) => k.no === one.no);
      expect(same.check).toBe("does_not_hold");
      expect(same.because).toContain(why);
      const log = await ok("GET", `${TEAM}/cases/${c.no}/log`, viewer);
      expect(log.rows.map((r: { line: string }) => r.line).join()).toContain(
        "yanlış olduğunu bildirdi",
      );
      expect((await send("POST", path, decider, { why })).json.error).toBe("already_answered");
      return;
    }
    throw new Error("no finding of the demo carries a point");
  });

  it("a decision can be taken back by who gave it, through the history", async () => {
    const { answered } = await ok("GET", "/approvals", decider);
    const last = answered.find((a: { undoUntil: string | null }) => a.undoUntil);
    expect(last).toBeDefined();
    expect(last.effect).toContain("durumuna geçti");
    const other = await send("POST", `/approvals/${last.id}/undo`, manager);
    expect(other.json.error).toBe("not_yours");
    const back = await ok("POST", `/approvals/${last.id}/undo`, decider);
    const again = back.open.find(
      (a: WorkApproval) => a.kind === "decision" && a.about?.no === last.about.no,
    );
    expect(again).toBeDefined();
    const row = back.answered.find((a: { id: string }) => a.id === last.id);
    expect([row.undoUntil, row.effect.includes("geri alındı")]).toEqual([null, true]);
    const twice = await send("POST", `/approvals/${last.id}/undo`, decider);
    expect(twice.json.error).toBe("not_possible");
  });

  it("a gate nobody answered in time asks no more, and a new run may start", async () => {
    // A second run of a finished case stands at a gate, with one step it said, so that this test never passes for want of one.
    const [old] = await owner(
      `select r.id, r.case_id as case, r.customer_id as customer from case_run r join case_step s on s.run_id = r.id and s.message is not null
        where r.state = 'done' and not exists (select from case_run x where x.case_id = r.case_id and x.ended_at is null)
          and not exists (select from work_gate w where w.case_id = r.case_id and w.state = 'open') limit 1`,
    );
    if (!old) throw new Error("no run of the demo has its talk");
    const { inCustomer } = await import("../../src/data/customer/tx.js");
    const { forgetTalks } = await import("../../src/data/customer/runs.js");
    const g = { run: "", case: old.case, customer: String(old.customer) };
    await inCustomer(h.pool, g.customer, "rule:test", async (tx) => {
      const [made] = await tx.query<{ id: string }>(
        `insert into case_run (customer_id, case_id, version_id, goal, setup, limit_usd)
         select customer_id, case_id, version_id, goal, setup, limit_usd from case_run where id = $1 returning id::text`,
        [old.id],
      );
      g.run = String(made?.id);
      await tx.query(
        `insert into case_step (customer_id, run_id, n, part, kind, state, message) values ($1, $2, 1, 'gather', 'note', 'ok', '{"text": "Örnek"}')`,
        [g.customer, g.run],
      );
      await tx.query(
        "update case_run set state = 'stopped', reason = 'gate', detail = 'coverage', ended_at = now() where id = $1",
        [g.run],
      );
      await tx.query(
        `insert into work_gate (customer_id, case_id, run_id, gate, ask) values ($1, $2, $3, 'coverage', 'Sürsün mü?')`,
        [g.customer, g.case, g.run],
      );
    });
    const at = async (days: number) => {
      const then = new Date(Date.now() + days * 86_400_000);
      await inCustomer(h.pool, String(g.customer), "rule:page_words", (tx) =>
        forgetTalks(tx, 30, then),
      );
      const [w] = await owner(
        "select state, reason from work_gate where run_id = $1 order by at desc limit 1",
        [g.run],
      );
      const [r] = await owner("select state, reason, has_words from case_run where id = $1", [
        g.run,
      ]);
      return { w, r };
    };
    const { w, r } = await at(400);
    expect(r).toMatchObject({ state: "stopped", reason: "words_gone", has_words: false });
    expect(w).toMatchObject({ state: "withdrawn" });
    expect(String(w?.reason)).toMatch(/Yeniden başlatılabilir/);
    // Nothing of it blocks a new start.
    const open = "select count(*) as n from work_gate where case_id = $1 and state = 'open'";
    expect(Number((await owner(open, [g.case]))[0]?.n)).toBe(0);
  });
});

describe("a start", () => {
  it("is refused while the program that works on runs lacks a key, and the plan says so before", async () => {
    const { caseRuns } = h.platform;
    if (!caseRuns) throw new Error("no offer");
    const body = {
      mode: "one",
      about: [{ name: "Örnek Bekler", address: "https://ornekbekler.example" }],
      patch: {},
    };
    const line = "Şu anda çalışma başlatılamıyor. Bize yazın, bakalım.";
    h.platform.caseRuns = { ...caseRuns, missing: "a key" };
    try {
      const plan = await ok("POST", `${TEAM}/plan`, decider, body);
      expect(plan.notes).toContainEqual({ kind: "stops", text: line });
      expect((await send("POST", `${TEAM}/runs`, decider, body)).json).toEqual({
        ...{ error: "not_possible", line },
      });
    } finally {
      h.platform.caseRuns = caseRuns;
    }
  });

  const plan = (about: object[], patch: WorkPatch = {}, mode = "one") => ({ mode, about, patch });
  const fresh = (name: string) => ({
    name,
    address: `https://${name.toLowerCase().replace(/[^a-z]/g, "")}.example`,
  });
  const runs = async () => Number((await owner("select count(*) as n from case_run"))[0]?.n);

  it("is said before anything is paid, from this team's own finished runs", async () => {
    const before = await runs();
    const p = await ok("POST", `${TEAM}/plan`, decider, plan([fresh("Örnek Yeni")]));
    expect(await runs()).toBe(before);
    expect(p.cases).toEqual([
      expect.objectContaining({ name: "Örnek Yeni", state: "ready", about: null }),
    ]);
    const [real] = await owner(
      `select min(x.usd)::float8 as low, max(x.usd)::float8 as high from (select sum(s.cost_usd) as usd from case_run r join case_step s on s.run_id = r.id
        where r.state = 'done' and r.goal = 'file' group by r.id) x`,
    );
    expect(p.costUsd.low).toBeGreaterThanOrEqual(Math.floor(Number(real?.low) * 100) / 100);
    expect(p.costUsd.high).toBeLessThanOrEqual(Math.ceil(Number(real?.high) * 100) / 100);
    expect(p.stages.filter((s: { asks: boolean }) => s.asks).length).toBeGreaterThan(0);
    expect(p.notes.filter((n: { kind: string }) => n.kind === "stops")).toEqual([]);
    const deep = await ok(
      "POST",
      `${TEAM}/plan`,
      decider,
      plan([fresh("Örnek Yeni")], { depth: "deep" }),
    );
    expect(deep.calls).toEqual({ low: 0, high: 0 });
    expect(deep.notes.map((n: { text: string }) => n.text).join(" ")).toContain("Süre bilinmiyor");
  });

  it("knows the lists and the cases that are here, and a viewer plans nothing", async () => {
    const config: WorkConfig = await ok("GET", `${TEAM}/config`, viewer);
    const [never] = config.live.never;
    const [client] = config.live.clients;
    const cases = (await ok("GET", `${TEAM}/cases?stage=karar`, viewer)).rows;
    const p = await ok(
      "POST",
      `${TEAM}/plan`,
      decider,
      plan(
        [
          never,
          client,
          { name: cases[0].name, address: null },
          { name: "Örnek Sitesiz", address: null },
        ].map((x) => ({ name: x?.name, address: x?.address ?? null })),
        {},
        "list",
      ),
    );
    expect(p.cases.map((c: { state: string }) => c.state)).toEqual([
      "never",
      "client",
      "known",
      "no_address",
    ]);
    expect(p.notes.some((n: { kind: string }) => n.kind === "stops")).toBe(true);
    const asViewer = await send("POST", `${TEAM}/plan`, viewer, plan([fresh("Örnek Yeni")]));
    expect(asViewer.json.error).toBe("not_yours");
  });

  it("starts what the plan said, with a version of its own when something differs, and the lines of the memory", async () => {
    const patch: WorkPatch = { gates: { coverage: { onPass: "ask" } }, limits: { runUsd: 4 } };
    const made = await ok("POST", `${TEAM}/runs`, decider, plan([fresh("Örnek Yeni")], patch));
    expect(made.runs).toHaveLength(1);
    const run = await ok("GET", `${TEAM}/runs/${made.runs[0].id}`, viewer);
    expect(run).toMatchObject({ state: "waiting", limitUsd: 4 });
    expect(run.changes.join(" ")).toContain("geçerse size sorsun");
    const [row] = await owner(
      `select v.for_run, v.file #>> '{team,gates,2,on_pass}' as pass, jsonb_array_length(r.setup -> 'memory') as lines,
              (select count(*)::int from work_memory m where m.state = 'active' and m.customer_id = r.customer_id) as active
         from case_run r join team_version v on v.id = r.version_id where r.id = $1`,
      [made.runs[0].id],
    );
    expect(row).toMatchObject({ for_run: true, pass: "ask" });
    expect(row?.lines).toBe(row?.active);
    const { live } = await ok("GET", `${TEAM}/config`, viewer);
    expect(live.gates.find((g: { key: string }) => g.key === "coverage").onPass).toBe("continue");
    // The same company again: it has an open run.
    const again = await send("POST", `${TEAM}/runs`, decider, plan([fresh("Örnek Yeni")]));
    expect([again.status, again.json.error]).toEqual([422, "not_possible"]);
  });

  it("stays inside the month, the lists and the locks", async () => {
    const refused = async (body: object) =>
      (await send("POST", `${TEAM}/runs`, decider, body)).json;
    // The same sentence stops the plan and the start, and it is the number of config/case-run.yaml.
    const dear = plan([fresh("Örnek Pahalı")], { limits: { runUsd: 11 } });
    expect((await refused(dear)).line).toContain("en çok 10,00 $");
    const told = await ok("POST", `${TEAM}/plan`, decider, dear);
    expect(told.notes.find((n: { kind: string }) => n.kind === "stops").text).toContain("10,00 $");
    expect(
      (await refused(plan([fresh("Örnek Kilit")], { gates: { scope: { onFail: "ask" } } }))).line,
    ).toContain("sabittir");
    expect((await refused(plan([fresh("Örnek Liste")], { never: [] }))).line).toContain(
      "çıkarılamaz",
    );
    expect(
      (await send("POST", `${TEAM}/runs`, viewer, plan([fresh("Örnek Yok")]))).json.error,
    ).toBe("not_yours");
  });
});

describe("the settings", () => {
  const config = (): Promise<WorkConfig> => ok("GET", `${TEAM}/config`, manager);
  const put = (patch: unknown, rev: number | null, cookie = manager) =>
    send("PUT", `${TEAM}/config/draft`, cookie, { patch, rev });

  it("change as a draft that two people can't write over each other", async () => {
    expect((await put({ line: 70 }, null, decider)).json.error).toBe("not_yours");
    const first = await put({ line: 70 }, null);
    expect(first.status, first.text).toBe(200);
    expect(first.json.draft.changes).toEqual(["Puan sınırı: 65 yerine 70"]);
    const late = await put({ line: 75 }, null);
    expect([late.status, late.json.error]).toEqual([409, "changed_since"]);
    const next = await put({ line: 75 }, first.json.draft.rev);
    expect(next.json.draft.rev).toBe(first.json.draft.rev + 1);
    expect(next.json.live.score.line).toBe(65);
  });

  it("refuse what may not be, in a sentence", async () => {
    const { draft, live } = await config();
    const rev = draft?.rev ?? null;
    const signal = live.score.parts[0]?.signals[0];
    const must = live.questions.find((q) => q.must);
    const says = async (patch: WorkPatch) => (await put(patch, rev)).json.line;
    expect(await says({ points: { [signal?.key ?? ""]: 1 } })).toContain("toplamı 100 olmalı");
    expect(await says({ questions: { [must?.key ?? ""]: false } })).toContain("zorunlu");
    expect(await says({ gates: { spend: { onFail: "stop" } } })).toContain("sabittir");
    expect(await says({ limits: { monthUsd: 99_000 } })).toContain("sözleşmenizdeki");
    expect((await put({ unknown: true }, rev)).status).toBe(400);
  });

  it("are tried on what is finished, published with a reason, and taken back, and old runs keep theirs", async () => {
    const tried = await ok("POST", `${TEAM}/config/try`, manager);
    expect(tried.cases).toBeGreaterThan(5);
    expect(tried.moved.length).toBeGreaterThan(0);
    for (const m of tried.moved) expect(m.before.value).toBe(m.after.value);
    const { draft, live } = await config();
    const old = await owner("select id, version_id from case_run order by no");
    const publish = (rev: number) =>
      send("POST", `${TEAM}/config/publish`, manager, { note: "Az ama iyi marka istiyoruz.", rev });
    expect((await publish(99)).json.error).toBe("changed_since");
    const done = await publish(draft?.rev ?? 0);
    expect(done.status, done.text).toBe(200);
    expect(done.json.draft).toBeNull();
    expect(done.json.live).toMatchObject({ version: live.version + 1, score: { line: 75 } });
    expect(done.json.versions[0]).toMatchObject({
      live: true,
      note: "Az ama iyi marka istiyoruz.",
    });
    const gate = done.json.live.gates.find((g: { key: string }) => g.key === "score");
    expect(gate.checks[0].min).toBe(75);
    expect(await owner("select id, version_id from case_run order by no")).toEqual(old);

    const back = await ok("POST", `${TEAM}/config/restore/${live.version}`, manager);
    expect(back.draft.patch).toEqual({ line: 65 });
    expect((await send("DELETE", `${TEAM}/config/draft`, manager)).json.error).toBe(
      "changed_since",
    );
    const { rev } = back.draft;
    expect((await ok("DELETE", `${TEAM}/config/draft?rev=${rev}`, manager)).draft).toBeNull();
    const { rows } = await ok("GET", "/log?q=", manager);
    // The version tells that its draft was published. Only a draft that was thrown away is a line of its own.
    expect(rows.filter((r: { line: string }) => r.line.includes("taslağı sildi"))).toHaveLength(1);
  });
});

describe("the pages around the teams", () => {
  it("counts the performance from the rows, and says what was never measured", async () => {
    const p = await ok("GET", `${TEAM}/performance`, viewer);
    const [real] = await owner(
      `select count(*)::int as n from case_run r join customer c on c.id = r.customer_id
        where r.state = 'done' and r.goal = 'file' and r.ended_at::date > (now() at time zone c.time_zone)::date - 28`,
    );
    expect(p.figures[0].value).toBe(String(real?.n));
    expect(p.figures).toHaveLength(4);
    expect(
      p.gates.every((g: Record<string, number>) => g.seen === (g.passed ?? 0) + (g.stopped ?? 0)),
    ).toBe(true);
    // Where a gate asked a person there is a reason to read.
    expect(
      p.gates
        .filter((g: { asked: number }) => g.asked > 0)
        .every((g: { topReason: string | null }) => g.topReason !== null),
    ).toBe(true);
    expect(p.tests.every((t: { value: null }) => t.value === null)).toBe(true);
    expect(p.sources.length).toBeGreaterThan(1);
    expect(p.agreement.decided).toBeGreaterThan(0);
  });

  it("adds up the month the same way everywhere", async () => {
    const usage = await ok("GET", "/usage", viewer);
    const team = await ok("GET", TEAM, viewer);
    expect(usage.teams[0].costUsd).toBe(team.month.costUsd);
    const days = usage.byDay.reduce((n: number, d: { usd: number }) => n + d.usd, 0);
    expect(days).toBeCloseTo(usage.teams[0].costUsd, 1);
  });

  it("keeps the memory: a decider proposes, a manager decides, and every step stays", async () => {
    const text = "Toplantı için salı günü öneriyoruz.";
    const kind = "preference";
    const body = { kind, text, team: null };
    const find = (rows: { id: string; text: string; state: string }[]) =>
      rows.find((r) => r.text === text);
    const mine = find((await ok("POST", "/memory", decider, body)).rows);
    expect(mine?.state).toBe("proposed");
    expect((await send("POST", "/memory", viewer, body)).json.error).toBe("not_yours");
    const path = `/memory/${mine?.id}`;
    expect((await send("POST", path, decider, { state: "active" })).json.error).toBe("not_yours");
    await ok("POST", path, manager, { state: "active" });
    const { rows } = await ok("POST", path, manager, {
      state: "retired",
      why: "Artık gerekmiyor.",
    });
    const line = find(rows) as unknown as { state: string; history: { line: string }[] };
    expect(line.state).toBe("retired");
    expect(line.history.map((x) => x.line.split(/[.:]/)[0])).toEqual([
      "Yürürlükten kaldırdı",
      "Yürürlüğe aldı",
      "Önerdi",
    ]);
  });

  it("sends a wish to the hub, once", async () => {
    for (const _ of [1, 2]) {
      const { products } = await ok("POST", "/system/newmill/ask", decider);
      expect(products.find((p: { key: string }) => p.key === "newmill").asked).toBe(true);
    }
    expect(
      (await owner("select title from hub_request where page = '/c/alan/sistem/newmill'")).length,
    ).toBe(1);
    await ok("POST", "/system/newkeep/ask", decider, { note: "Örnek not: sunucu bizde olmalı." });
    const [told] = await owner(
      "select text from hub_request where page = '/c/alan/sistem/newkeep'",
    );
    expect(told?.text).toContain("Örnek not: sunucu bizde olmalı.");
    expect((await send("POST", "/system/newkeep/ask", viewer)).json.error).toBe("not_yours");
    expect((await send("POST", "/catalogue/yok/ask", decider)).json.error).toBe("not_found");
    const { teams } = await ok("GET", "/catalogue", viewer);
    const [first] = (await ok("GET", "/frame", viewer)).teams;
    const installed = { key: "marka-arastirma", state: "installed", product: first.product };
    expect(teams[0]).toMatchObject(installed);
    expect((await ok("GET", "/connections", viewer)).rows.length).toBeGreaterThan(3);
  });

  it("lets a manager invite and change a role, never their own", async () => {
    const invited = { name: "Örnek Kişi", email: "yeni@ornek-ajans.example", role: "viewer" };
    expect((await send("POST", "/people/invite", decider, invited)).json.error).toBe("not_yours");
    const made = await ok("POST", "/people/invite", manager, invited);
    expect(made.invited).toEqual([
      expect.objectContaining({ email: invited.email, role: "viewer" }),
    ]);
    expect(made.sent).toBe(true);
    // A second one takes the place of the first, and a manager can take it back.
    const second = await ok("POST", "/people/invite", manager, { ...invited, role: "decider" });
    expect(second.invited).toHaveLength(1);
    expect(second.invited[0]).toMatchObject({ role: "decider" });
    const gone = `/people/invite/${second.invited[0].id}/withdraw`;
    expect((await send("POST", gone, decider)).json.error).toBe("not_yours");
    expect((await ok("POST", gone, manager)).invited).toEqual([]);
    expect((await send("POST", gone, manager)).json.error).toBe("not_found");
    const { people } = await ok("GET", "/people", manager);
    const me = people.find((p: { you: boolean }) => p.you);
    const nil = people.find((p: { role: string }) => p.role === "viewer");
    const own = await send("POST", `/people/${me.id}/role`, manager, { role: "viewer" });
    expect(own.json.line).toContain("Kendi rolünüzü");
    const after = await ok("POST", `/people/${nil.id}/role`, manager, { role: "decider" });
    expect(after.people.find((p: { id: string }) => p.id === nil.id).role).toBe("decider");
  });

  it("keeps the first set-up step by step, and lets no run start before it", async () => {
    expect((await ok("GET", "/setup", manager)).done).toBe(true);
    await owner("alter table work_setup disable trigger user");
    await owner("delete from work_setup where step in ('people', 'first_run')");
    await owner("alter table work_setup enable trigger user");
    const body = {
      mode: "one",
      about: [{ name: "Örnek İlk", address: "https://ornekilk.example" }],
      patch: {},
    };
    const early = await send("POST", `${TEAM}/runs`, decider, body);
    expect(early.json.line).toContain("“Kişiler”");
    expect((await send("POST", "/setup/first_run", manager)).json.error).toBe("not_possible");
    expect((await ok("POST", "/setup/people", manager)).done).toBe(false);
    await ok("POST", `${TEAM}/runs`, decider, body);
    expect((await ok("POST", "/setup/first_run", manager)).done).toBe(true);
  });
});

describe("at the very end, because it signs people out", () => {
  it("two managers who take each other's role at once leave one of them", async () => {
    const { people } = await ok("GET", "/people", manager);
    const kerem = people.find((p: { email: string }) => p.email === KEREM);
    const me = people.find((p: { you: boolean }) => p.you);
    await workRole(KEREM, "manager");
    const both = await Promise.all([
      send("POST", `/people/${kerem.id}/role`, manager, { role: "viewer" }),
      send("POST", `/people/${me.id}/role`, decider, { role: "viewer" }),
    ]);
    expect(both.filter((r) => r.status === 200)).toHaveLength(1);
    const [n] = await owner(
      "select count(*)::int as n from customer_access where until is null and work_role = 'manager' and customer_id = (select customer_id from customer_person where id = $1)",
      [me.id],
    );
    expect(n?.n).toBe(1);
  });
});
