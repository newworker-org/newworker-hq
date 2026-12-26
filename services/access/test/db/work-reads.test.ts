// The reads of the customer's workspace (/api/c/work) on the demo's agency: who comes in, what each role may do, that
// another company's rows answer like none, and that each page agrees with the others. The routes hold every answer against
// its shape themselves, so a 200 here is an answer of the right shape. Örnek data only.

import { randomUUID } from "node:crypto";
import {
  customerPlaceReply,
  type WorkCase,
  type WorkCaseRow,
  type WorkHome,
  type WorkLog,
  type WorkReport,
  type WorkRun,
  type WorkRunRow,
  workFrame,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readBack } from "../../../../scripts/lib/case-read.js";
import { createScratchDatabase } from "../../../../scripts/lib/db.js";
import { loadHubSamples } from "../../../../scripts/lib/hub-samples.js";
import { seedHubTemplates } from "../../../../scripts/lib/hub-templates.js";
import { ensureLogins, loginUrls } from "../../../../scripts/lib/logins.js";
import { migrate } from "../../../../scripts/lib/migrate.js";
import { readTeam } from "../../src/customer/folder.js";
import { customers } from "../../src/data/customer/index.js";
import { inCustomer } from "../../src/data/customer/tx.js";
import { atDoor, inWorkspace, WorkRefused } from "../../src/data/work/tx.js";
import { nodePool } from "../../src/platform/node.js";
import { TEAM_FOLDER } from "../customer/sample.js";
import { asOwner, OWNER_URL } from "./support.js";
import { agency, DERYA, KEREM, NIL, ORHAN, TEAM, workRole } from "./work-support.js";

let h: Awaited<ReturnType<typeof agency>>;
let derya = "";
let nil = "";

beforeAll(async () => {
  h = await agency();
  derya = (await h.enter(DERYA)).cookie;
  nil = (await h.enter(NIL)).cookie;
}, 90_000);
afterAll(() => h.end());

const read = async <T>(path: string, cookie = nil): Promise<T> => {
  const reply = await h.get(path, cookie);
  expect(reply.status, `${path}: ${reply.text.slice(0, 300)}`).toBe(200);
  return reply.json as T;
};
const refused = async (path: string, cookie: string | null) => {
  const { status, json } = await h.get(path, cookie);
  return [status, json];
};
type Cases = {
  rows: WorkCaseRow[];
  total: number;
  facets: Record<string, { key: string; n: number }[]>;
};
type Runs = { rows: WorkRunRow[]; total: number };
const caseNamed = async (name: string) => {
  const { rows } = await read<Cases>(`${TEAM}/cases?q=${encodeURIComponent(name)}`);
  expect(rows.map((r) => r.name)).toEqual([name]);
  return read<WorkCase>(`${TEAM}/cases/${rows[0]?.no}`);
};

describe("the door", () => {
  it("takes the customer's own sign-in and says that the workspace is open", async () => {
    await h.forgetCodes(KEREM);
    const { cookie, place } = await h.enter(KEREM);
    expect(customerPlaceReply.parse(place)).toMatchObject({ hub: true, work: true });
    expect((await h.get("/frame", cookie)).status).toBe(200);
    for (const none of [null, "hq_customer=ornek"])
      expect(await refused("/frame", none)).toEqual([401, { error: "not_signed_in" }]);
  });

  it("keeps out a person who may open the hub and not the workspace, on every address", async () => {
    const { cookie, place } = await h.enter(ORHAN);
    expect(customerPlaceReply.parse(place)).toEqual({ brain: null, role: null, hub: true });
    for (const path of [
      "/frame",
      "/home",
      "/log",
      TEAM,
      `${TEAM}/cases/1`,
      `/logos/${randomUUID()}`,
    ])
      expect(await refused(path, cookie)).toEqual([403, { error: "not_open" }]);
  });

  it("opens for a person who has the workspace alone, and closes with the right to it", async () => {
    const who = "nil@ornek-ajans.example";
    await workRole(who, null);
    expect(await refused("/frame", nil)).toEqual([403, { error: "not_open" }]);
    await workRole(who, "viewer");
    expect((await h.get("/frame", nil)).status).toBe(200);
  });

  it("answers an address or a thing that is not there alike, and refuses a filter it does not know", async () => {
    const none = [404, { error: "not_found" }];
    for (const path of [
      "/yok",
      "/teams/yok",
      `${TEAM}/yok`,
      `${TEAM}/cases/999`,
      `${TEAM}/cases/abc`,
    ])
      expect(await refused(path, nil), path).toEqual(none);
    for (const id of [randomUUID(), "abc"])
      for (const path of [`${TEAM}/runs/${id}`, `${TEAM}/runs/${id}/steps`, `/logos/${id}`])
        expect(await refused(path, nil), path).toEqual(none);
    for (const path of [
      `${TEAM}/cases?sort=yok`,
      `${TEAM}/cases?page=0`,
      "/log?kind=yok",
      "/log?q=%00",
    ])
      expect(await refused(path, nil), path).toEqual([400, { error: "bad_request" }]);
  });
});

describe("the roles", () => {
  it("tell the screen what a person may press", async () => {
    const can = async (cookie: string) => workFrame.parse(await read("/frame", cookie)).can;
    expect(await can(nil)).toEqual({
      start: false,
      decide: false,
      configure: false,
      manage: false,
    });
    expect(await can(derya)).toEqual({ start: true, decide: true, configure: true, manage: true });
  });

  it("are held by the one way into the database: too little of a role, or a write in a read, is refused", async () => {
    const [session] = await asOwner<{ id: string }>(
      "select s.id from session s join person p on p.id = s.person_id where p.email = $1 order by s.created_at desc limit 1",
      [NIL],
    );
    const id = session?.id ?? "";
    expect(await atDoor(h.pool, id, (tx) => tx.query("select work_role from work_door()"))).toEqual(
      [{ work_role: "viewer" }],
    );
    const needs = inWorkspace(h.pool, id, { needs: "decider" }, async () => "in");
    await expect(needs).rejects.toMatchObject({ word: "not_yours" });
    await expect(needs).rejects.toBeInstanceOf(WorkRefused);
    const write = inWorkspace(h.pool, id, {}, (tx) =>
      tx.query(
        "insert into work_memory (customer_id, kind, state, text) values ($1, 'rule', 'active', 'Örnek')",
        [tx.customerId],
      ),
    );
    await expect(write).rejects.toThrow();
  });
});

describe("another company", () => {
  it("with the same team and a workspace of its own sees nothing of this one", async () => {
    const [theirs] = await asOwner<{ id: string }>(
      "select customer_id as id from customer_short_name where short = 'ornek-uretim'",
      [],
      true,
    );
    const other = theirs?.id ?? "";
    const who = `ours:${h.founder.id}`;
    const productId = randomUUID();
    await inCustomer(h.pool, other, who, (tx) =>
      tx.query(
        "insert into customer_product (id, customer_id, product, line, state, since) values ($1, $2, 'newfleet', 'Örnek hat', 'active', current_date)",
        [productId, other],
      ),
    );
    const folder = readTeam(TEAM_FOLDER);
    if (!folder.ok) throw new Error(folder.faults.join("; "));
    // The same key as the agency's team, so only the wall tells the two apart.
    const version = structuredClone(folder.value.version);
    version.team.team = "marka-arastirma";
    version.profile.customer = "ornek-uretim";
    const db = customers(h.pool, h.clock);
    await db.loadTeam({ productId, folder: folder.value.folder, version, who });
    await workRole(ORHAN, "manager");
    await h.forgetCodes(ORHAN);
    const { cookie } = await h.enter(ORHAN);

    const runs = (await read<Runs>(`${TEAM}/runs`)).rows;
    const first = await read<WorkCase>(`${TEAM}/cases/1`);
    for (const path of [
      ...[
        `${TEAM}/cases/1`,
        `${TEAM}/cases/1/claims`,
        `${TEAM}/cases/1/report`,
        `${TEAM}/cases/1/log`,
      ],
      ...[`${TEAM}/runs/${runs[0]?.id}`, `${TEAM}/runs/${runs[0]?.id}/steps`],
      `${first.logo?.replace("/api/c/work", "")}`,
    ])
      expect(await refused(path, cookie), path).toEqual([404, { error: "not_found" }]);
    expect(await read<Cases>(`${TEAM}/cases`, cookie)).toMatchObject({ rows: [], total: 0 });
    expect(await read<Runs>(`${TEAM}/runs`, cookie)).toMatchObject({ rows: [], total: 0 });
    const home = await read<WorkHome>("/home", cookie);
    const log = await read<WorkLog>("/log", cookie);
    for (const said of [home, log]) expect(JSON.stringify(said)).not.toMatch(/Örnek Kahve|Kerem/);
    expect(workFrame.parse(await read("/frame", cookie)).workspace.name).toBe("Örnek Üretim");

    // A header or a word of the address that names the other company changes nothing.
    const forged = await h.get(`/frame?customer=${other}`, nil, { "x-customer": other });
    expect(workFrame.parse(forged.json).workspace.name).toBe("Örnek Ajans");
  });
});

describe("the pages", () => {
  it("answer for every case and every run, and say the same of each as the list", async () => {
    const cases = await read<Cases>(`${TEAM}/cases`);
    expect(cases.total).toBe(16);
    expect(cases.rows).toHaveLength(16);
    for (const row of cases.rows) {
      const at = `${TEAM}/cases/${row.no}`;
      const whole = await read<WorkCase>(at);
      expect(
        [whole.name, whole.stage, whole.outcome, whole.evidence],
        `the list and the page of ${row.name}`,
      ).toEqual([row.name, row.stage, row.outcome, row.evidence ?? whole.evidence]);
      expect(whole.score?.value).toBe(row.score?.value);
      for (const part of ["claims", "score", "questions", "places", "log"])
        await read(`${at}/${part}`);
      const report = await h.get(`${at}/report`, nil);
      expect(report.status, `${row.name}: a report is there, or it is not`).toBe(
        whole.hasReport ? 200 : 404,
      );
    }
    const runs = await read<Runs>(`${TEAM}/runs`);
    expect(new Set(runs.rows.map((r) => r.state))).toEqual(
      new Set(["running", "asks", "done", "stopped", "failed"]),
    );
    for (const { id } of runs.rows) {
      const run = await read<WorkRun>(`${TEAM}/runs/${id}`);
      const { steps } = await read<{ steps: { costUsd: number }[] }>(`${TEAM}/runs/${id}/steps`);
      const paid = steps.reduce((sum, s) => sum + s.costUsd, 0);
      expect(run.costUsd, "a run costs what its steps cost").toBeCloseTo(paid, 1);
    }
  });

  it("find by words, stage and outcome, count each choice, and order what waits first", async () => {
    const all = await read<Cases>(`${TEAM}/cases`);
    for (const { key, n } of all.facets.outcome ?? [])
      expect((await read<Cases>(`${TEAM}/cases?outcome=${key}`)).total, key).toBe(n);
    for (const { key, n } of all.facets.stage ?? [])
      expect((await read<Cases>(`${TEAM}/cases?stage=${key}`)).total, key).toBe(n);
    // As a person types it: without the marks, and in the middle of a name.
    expect((await read<Cases>(`${TEAM}/cases?q=dis%20mac`)).rows.map((r) => r.name)).toEqual([
      "Örnek Diş Macunu",
    ]);
    expect((await read<Cases>(`${TEAM}/cases?q=%25`)).total).toBe(0);
    const asks = all.rows.map((r) => r.asks);
    expect(asks.filter(Boolean)).toHaveLength(5);
    expect(asks.slice(0, 5)).not.toContain(false);
    expect((await read<WorkLog>("/log?q=dis%20mac")).total).toBeGreaterThan(2);
  });

  it("write a report whose every number leads to a source, with what speaks against it and what is unknown", async () => {
    const { rows } = await read<{ rows: { about: { no: number }; held: number }[] }>(
      `${TEAM}/outputs`,
    );
    expect(rows).toHaveLength(7);
    for (const { about, held } of rows) {
      const report = await read<WorkReport>(`${TEAM}/cases/${about.no}/report`);
      const known = new Map(report.claims.map((c) => [c.no, c]));
      const lines = [...report.summary, ...report.parts.flatMap((p) => p.lines)];
      const cited = lines.flatMap((l) => l.claims);
      expect(cited.length).toBeGreaterThan(20);
      for (const no of cited) expect(known.has(no), `${report.title}: ${no}`).toBe(true);
      // What was looked for and is not there has no page to quote: it says where it was looked for.
      for (const c of report.claims.filter((x) => x.check === "holds")) {
        if (!c.quote) expect(c.because, c.text).toMatch(/sayfaya bakıldı/);
        if (!c.quote) continue;
        expect(c.quote.length, c.text).toBeGreaterThan(10);
        expect(c.source?.address).toMatch(/^https:\/\/[a-z0-9.-]+\.example(\/|$)/);
      }
      expect(report.method.held).toBe(held);
      expect(report.method.costUsd).toBeGreaterThan(2);
      expect(report.method.costUsd).toBeLessThan(5);
      expect(report.score?.parts.reduce((n, p) => n + p.points, 0)).toBe(report.score?.value);
      const page = await read<WorkCase>(`${TEAM}/cases/${about.no}`);
      expect(page.reasons.length).toBeGreaterThan(1);
      expect(page.against?.text).toBeTruthy();
      // How to begin is said where the team advises to go on, and nowhere else.
      if (["passed", "one_answer"].includes(page.outcome ?? ""))
        expect(page.advice?.opening, page.name).toBeTruthy();
    }
  });

  it("show what waits for a person the same way at home, in the case and in the run", async () => {
    const home = await read<WorkHome>("/home");
    const { open } = await read<{ open: { id: string }[] }>("/approvals");
    expect(home.waits.every((w) => open.some((o) => o.id === w.id))).toBe(true);
    expect(new Set(open.map((o) => o.id.split(".")[0]))).toEqual(
      new Set(["decision", "answer", "gate", "limit", "memory"]),
    );
    const gate = await caseNamed("Örnek Diş Macunu");
    expect(gate.waits?.kind).toBe("gate");
    expect(gate.waits?.options.map((o) => o.key)).toEqual(["go_on", "stop"]);
    const states = gate.gates.map((g) => [g.key, g.state]);
    expect(states).toEqual([
      ...[
        ["scope", "passed"],
        ["quick", "passed"],
        ["coverage", "asks"],
      ],
      ...[
        ["evidence", "ahead"],
        ["score", "ahead"],
        ["release", "ahead"],
        ["spend", "passed"],
      ],
    ]);
    const limit = await caseNamed("Örnek Otel");
    expect(limit.waits?.options.map((o) => [o.key, o.gives])).toEqual([
      ["raise", "usd"],
      ["end", null],
    ]);
    const run = await read<WorkRun>(`${TEAM}/runs/${limit.runs[0]?.id}`);
    expect(run.waits?.id).toBe(limit.waits?.id);
  });

  it("keep a log of whole sentences, each with a person's name and a place it leads to", async () => {
    const log = await read<WorkLog>("/log");
    expect(log.total).toBeGreaterThan(50);
    expect(log.rows).toHaveLength(50);
    const rest = await read<WorkLog>("/log?page=2");
    expect(rest.rows).toHaveLength(log.total - 50);
    for (const row of [...log.rows, ...rest.rows]) {
      expect(row.line, row.line).not.toMatch(/—|undefined|null|[0-9a-f]{8}-/);
      expect(row.who, row.line).not.toMatch(/:/);
      expect(row.to ?? "/", row.line).toMatch(/^\/(ekipler|hafiza|kisiler|kurulum|$)/);
    }
    for (const { key, n } of log.facets.kind)
      expect((await read<WorkLog>(`/log?kind=${key}`)).total, key).toBe(n);
  });

  it("give a picture to who may come in, to keep and not to share", async () => {
    const { logo } = await caseNamed("Örnek Kahve");
    const path = (logo ?? "").replace("/api/c/work", "");
    const picture = await h.get(path, nil);
    expect(picture.status).toBe(200);
    expect(picture.headers.get("content-type")).toBe("image/png");
    expect(picture.headers.get("cache-control")).toBe("private, max-age=86400");
    expect(picture.headers.get("x-content-type-options")).toBe("nosniff");
    const tag = picture.headers.get("etag") ?? "";
    expect((await h.get(path, nil, { "if-none-match": tag })).status).toBe(304);
    expect((await h.get(path, null)).status).toBe(401);
    // Everything else is asked for again each time.
    expect((await h.get("/home", nil)).headers.get("cache-control")).toBe("no-store");
  });
});

it("a case with a gate, on a version made from another, is written out and read back whole", async () => {
  const db = customers(h.pool, h.clock);
  const [found] = await asOwner<{ id: string; product: string; who: string }>(
    `select c.id, c.product_id as product, (select who from customer_log l where l.customer_id = c.customer_id and who like 'ours:%' limit 1) as who
       from customer_case c where c.name = 'Örnek Diş Macunu'`,
    [],
    true,
  );
  const { id = "", product = "", who = "" } = found ?? {};
  const written = await db.writeOut(id);
  expect(JSON.parse(written).gates).toHaveLength(1);
  const { versions } = JSON.parse(written) as { versions: { made_from: string | null }[] };
  expect(versions.map((v) => v.made_from !== null)).toEqual([false, true]);
  const other = await createScratchDatabase(OWNER_URL);
  try {
    await migrate(other.url);
    await ensureLogins(other.url);
    await seedHubTemplates(other.url);
    await loadHubSamples(other.url);
    const there = nodePool(loginUrls(other.url).ACCESS_DATABASE_URL, () => {});
    try {
      const { customer } = JSON.parse(written) as { customer: string };
      await inCustomer(there, customer, who, (tx) =>
        tx.query(
          "insert into customer_product (id, customer_id, product, line, state, since) values ($1, $2, 'newfleet', 'Örnek hat', 'active', current_date - 46)",
          [product, customer],
        ),
      );
      await readBack(other.url, written, who);
      expect(await customers(there, h.clock).writeOut(id)).toBe(written);
    } finally {
      await there.end();
    }
  } finally {
    await other.drop();
  }
}, 60_000);
