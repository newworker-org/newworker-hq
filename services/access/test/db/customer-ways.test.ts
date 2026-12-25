// The two ways into a customer's work from a screen (src/routes/cases.ts): files, and a new piece of work. And the pages
// one looks at. The same files, the same lines and the same refusals as the commands (customer-cli.test.ts).

import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RunOffer } from "../../src/customer/run-order.js";
import { customers } from "../../src/data/customer/index.js";
import type { Assets } from "../../src/platform/types.js";
import { readSettings } from "../../src/settings.js";
import { FIXTURES, TEAM_FOLDER } from "../customer/sample.js";
import { AUD, accessKeyPair, TEAM } from "../support/platform.js";
import { addPerson, asOwner, harness, unique } from "./support.js";

type Harness = ReturnType<typeof harness>;
type Sent = Record<string, string | string[]>;
type Reply = { ok?: boolean; error?: string; lines?: string[]; case?: string; run?: string };

const fixture = (name: string) => readFileSync(join(FIXTURES, name), "utf8");
const css =
  "@font-face{font-family:Örnek;src:url(/assets/ornek.woff2)}:root{color-scheme:dark}:root{--nw-paper:#f2f2ee}";
const assets: Assets = {
  get: async (path) =>
    path === "/index.html"
      ? new Response('<link rel="stylesheet" crossorigin href="/assets/src-ornek.css">')
      : path === "/assets/src-ornek.css"
        ? new Response(css)
        : null,
};

/** What this HQ can start. The models are nobody's. A test takes a key away with "missing". */
const models = { gather: unique(), check: unique(), write: unique() };
const caseRuns: { missing: string | null } & RunOffer = {
  ...{ setups: { a: models }, searchPriced: "2026-12-25", limitUsdMost: 10, missing: null },
};

let pair: Awaited<ReturnType<typeof accessKeyPair>>;
let hq: Harness;
/** The same HQ, but it has no set-up robot. */
let live: Harness;
let founder = "";
let robot = "";
const ids = { customer: "", ours: "", theirs: "", product: "" };
let customerYaml = "";
const team = new Map<string, string>();

beforeAll(async () => {
  pair = await accessKeyPair();
  const settings = (more: Record<string, string>) =>
    readSettings({
      HQ_ENV: "production",
      CF_ACCESS_TEAM_DOMAIN: TEAM,
      CF_ACCESS_AUD: AUD,
      ...more,
    });
  const email = `${unique()}@example.com`;
  const parts = { accessKeys: pair.keys, assets };
  hq = harness(settings({ HQ_SETUP_ROBOT: "on", HQ_ROBOT_PERSON_EMAIL: email }), {
    ...parts,
    caseRuns,
  });
  live = harness(
    settings({ HQ_ROBOT_ACCESS_CLIENT_ID: "ornek.access", HQ_ROBOT_PERSON_EMAIL: email }),
    parts,
  );
  // The example's work was done on the morning of this day.
  for (const { clock } of [hq, live])
    clock.move(new Date("2026-12-25T12:00:00Z").getTime() - clock.now().getTime());
  const setUp = await addPerson(hq.data, { name: "Örnek Kurulum", role: "engineer", email });
  const boss = await addPerson(hq.data, { name: "Örnek Kurucu", role: "founder" });
  founder = await pair.token({ email: boss.email }, hq.clock.now());
  robot = await pair.token({ email: null, commonName: "ornek.access" }, hq.clock.now());

  // The example's customer with ids of its own; "ours" is the set-up team, whom this HQ knows.
  customerYaml = fixture("customer.yaml");
  const found = [...new Set(customerYaml.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g))];
  const fresh = [randomUUID(), setUp.id, randomUUID(), randomUUID()];
  for (const [i, id] of found.entries()) customerYaml = customerYaml.replaceAll(id, fresh[i] ?? "");
  [ids.customer = "", ids.ours = "", ids.theirs = "", ids.product = ""] = fresh;
  const short = unique();
  customerYaml = customerYaml
    .replace("ornek-mutfak", short)
    .replace("kurucu@ornek.example", email)
    .replace("name: Örnek Kurucu", "name: Örnek Kurulum");
  for (const name of readdirSync(TEAM_FOLDER))
    team.set(name, readFileSync(join(TEAM_FOLDER, name), "utf8"));
  team.set(
    "profile.yaml",
    (team.get("profile.yaml") ?? "").replace("customer: ornek-mutfak", `customer: ${short}`),
  );
});
afterAll(() => Promise.all([hq.end(), live.end()]));

async function send(
  way: "files" | "start" | "open-again" | "run" | "run/stop" | "run/go-on",
  fields: Sent,
  files: Iterable<readonly [string, string]> = [],
  { at = hq, token = robot, accept = "application/json" } = {},
) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields))
    for (const v of [value].flat()) form.append(name, v);
  for (const [name, text] of files) form.append("file", new File([text], name));
  const response = await at.app.request(`https://hq.example.com/api/cases/${way}`, {
    method: "POST",
    headers: { "cf-access-jwt-assertion": token, "sec-fetch-site": "same-origin", accept },
    body: form,
  });
  const text = await response.text();
  const json = (text.startsWith("{") ? JSON.parse(text) : {}) as Reply;
  return { status: response.status, text, json, lines: (json.lines ?? []).join("\n") };
}
const look = (path: string, token = robot, at = hq) => at.call(path, { token });

let id = "";
describe("files from a screen", () => {
  it("a customer, its team, a new case and what the agents wrote: the lines the commands print", async () => {
    const loaded = await send("files", {}, [["customer.yaml", customerYaml]]);
    expect(loaded.lines).toMatch(`customer ${ids.customer}: `);
    expect(loaded.status).toBe(200);
    const version = await send("files", { to: ids.product, folder: "2026-12-25-1" }, team);
    expect(version.lines).toMatch(/^version 1, /);

    const opened = await send("start", {
      ...{ product: ids.product, mode: "list", name: "Örnek Ambalaj", "field.country": "Türkiye" },
      ...{ address: "https://ornek-ambalaj.example", other_name: ["Örnek Kavanoz", ""] },
    });
    id = opened.json.case ?? "";
    expect(opened.lines).toMatch(`case 1, ${id}`);
    const card = await send("files", { to: id }, [["claims.json", fixture("claims.json")]]);
    expect(card.lines).toMatch(/65 proven, 100 possible, the line is 60/);
    expect(card.lines).toMatch(/a = 1, b = 2, c = 3, d = 4, e = 5/);
    const checks = JSON.parse(fixture("checks.json"));
    for (const c of checks.checks) c.verdict = "holds";
    const checked = await send("files", { to: id }, [["checks.json", JSON.stringify(checks)]]);
    expect(checked.lines).toMatch(/claims behind the points are checked/);
  });

  it("the log names the set-up team for the hand of ours, and the agent for its own work", async () => {
    const rows = await asOwner<{ who: string; act: string }>(
      "select distinct who, act from customer_log where customer_id = $1 and object in ('version', 'case', 'work')",
      [ids.customer],
      true,
    );
    expect(rows).toEqual(
      expect.arrayContaining([
        { who: `ours:${ids.ours}`, act: "added" },
        { who: "agent:researcher", act: "handed_in" },
        { who: "agent:checker", act: "handed_in" },
      ]),
    );
  });

  it("a case that rests goes back to work, and one that is closed does not: somebody decided that", async () => {
    const { json } = await send("start", { product: ids.product, mode: "list", name: "Örnek Cam" });
    const other = json.case ?? "";
    const db = customers(hq.platform.db, hq.clock);
    const who = `ours:${ids.ours}`;
    await db.move({ caseId: other, to: "later", who });
    expect((await send("start", { case: other })).lines).toMatch(/state: reading/);
    // Sent again, it stays where it is.
    expect((await send("start", { case: other })).lines).toMatch(/state: reading/);
    await db.move({ caseId: other, to: "closed", result: "dropped", who });
    const again = await send("start", { case: other });
    expect([again.status, again.lines]).toEqual([
      422,
      expect.stringMatching(/This case is closed/),
    ]);
  });

  it.each<[string, () => Parameters<typeof send>, RegExp]>([
    ["a file that is none of ours", () => ["files", { to: id }, [["x.json", "{}"]]], /format/],
    ["no file", () => ["files", { to: id }, []], /No file came/],
    [
      "a claims file for no case",
      () => ["files", {}, [["claims.json", fixture("claims.json")]]],
      /which case/,
    ],
    ["a team for no product", () => ["files", { folder: "2026-12-25-2" }, team], /which product/],
    ["a team without its day", () => ["files", { to: ids.product }, team], /named by its day/],
    [
      "a team's folder with one file missing",
      () => [
        "files",
        { to: ids.product, folder: "2026-12-25-2" },
        [...team].filter(([name]) => name !== "writer.md"),
      ],
      /writer\.md/,
    ],
    [
      "the same file twice",
      () => ["files", { to: id }, [["claims.json", fixture("claims.json")]]],
      /handed in already/,
    ],
    [
      "a case the team has a name for already",
      () => ["start", { product: ids.product, mode: "list", name: "Örnek Ambalaj" }],
      /This name has a case already/,
    ],
    [
      "a product nobody has",
      () => ["start", { product: randomUUID(), mode: "list", name: "x" }],
      /no such product/,
    ],
  ])("%s: refused in words, and nothing is written", async (_, sent, why) => {
    const count = () =>
      asOwner("select count(*) from customer_log where customer_id = $1", [ids.customer], true);
    const before = await count();
    const reply = await send(...sent());
    expect(reply.lines).toMatch(why);
    expect([reply.status, reply.json.error]).toEqual([422, "refused"]);
    expect(await count()).toEqual(before);
  });

  it("a file lets nobody new of ours into HQ", async () => {
    const other = customerYaml
      .replaceAll(ids.ours, randomUUID())
      .replace(/email: \S+@/, "email: yeni@");
    for (const token of [robot, founder]) {
      const reply = await send("files", {}, [["customer.yaml", other]], { token });
      expect(reply.lines).toMatch(/HQ does not know this person/);
      expect(reply.status).toBe(422);
    }
  });

  it("a person in a browser reads the same lines on a page", async () => {
    const reply = await send("files", { to: id }, [["x.json", "{}"]], {
      ...{ token: founder, accept: "text/html,*/*" },
    });
    expect(reply.status).toBe(422);
    expect(reply.text).toMatch(/<html lang="tr">.*format.*href="\/cases"/s);
  });
});

describe("the set-up robot", () => {
  it("may do nothing else: no Brain, no sign-out of others, no other act", async () => {
    for (const path of [
      "/api/brains",
      "/api/cases",
      `/api/cases/${id}/erase`,
      "/api/cases/open-again",
      "/api/cases/files/x",
    ])
      expect([
        path,
        (await hq.call(path, { method: "POST", body: {}, token: robot })).status,
      ]).toEqual([path, 403]);
    expect((await hq.call("/api/cases/files", { method: "DELETE", token: robot })).status).toBe(
      403,
    );
  });

  it("is not there in an HQ that did not turn it on: its robot only reads", async () => {
    const reply = await send("start", { product: ids.product, mode: "list", name: "Örnek" }, [], {
      at: live,
    });
    expect(reply.status).toBe(403);
    expect((await look("/api/me", robot, live)).status).toBe(200);
  });

  it("nobody comes in without a sign-in, and no other site can send a file", async () => {
    expect((await hq.call("/cases")).status).toBe(401);
    expect((await hq.call(`/cases/${id}`)).status).toBe(401);
    expect((await send("files", { to: id }, [], { token: "x" })).status).toBe(401);
    const cross = {
      method: "POST",
      token: founder,
      headers: { "sec-fetch-site": "cross-site" },
    } as const;
    expect((await hq.call("/api/cases/files", cross)).status).toBe(403);
  });
});

describe("a run, ordered from a screen", () => {
  let mine = "";
  let run = "";
  beforeAll(async () => {
    for (const model of Object.values(models))
      await asOwner(
        `insert into model_price (model, valid_from, usd_in, usd_out, usd_cache_read, usd_cache_write, usd_cache_write_1h)
         values ($1, '2026-12-01', 1, 1, 1, 1, 1)`,
        [model],
      );
    const made = await send("start", {
      ...{ product: ids.product, mode: "one", name: "Örnek Kapak" },
      address: "https://ornek-kapak.example",
    });
    mine = made.json.case ?? "";
  });
  const runs = () => asOwner("select who, state from case_run where case_id = $1", [mine], true);

  it("the page of the case has the form, with the set-ups and the highest limit", async () => {
    const { text } = await look(`/cases/${mine}`, founder);
    expect(text).toMatch(/Çalışmalar.*action="\/api\/cases\/run"/s);
    expect(text).toContain(models.gather);
    expect(text).toContain('max="10"');
    expect((await hq.call(`/cases/${mine}`, { token: founder })).text).not.toMatch(/<script/);
  });

  it("says what it would start, and orders nothing by that", async () => {
    const said = await send("run", { case: mine, setup: "a", limit: "4", dry: "yes" });
    expect(said.status).toBe(200);
    expect(said.lines).toMatch(
      /set-up a, depth standard: \d+ questions, 40 lookups, at most 4 dol/,
    );
    expect(said.lines).toMatch(new RegExp(`${models.gather} 2026-12-01`));
    expect(await runs()).toEqual([]);
  });

  it.each<[string, Sent, RegExp]>([
    ["no limit", { setup: "a" }, /limit is dollars/],
    ["a limit above the highest", { setup: "a", limit: "11" }, /at most 10 for one run/],
    ["a set-up nobody wrote down", { setup: "z", limit: "4" }, /setup is one of a/],
    ["another end", { setup: "a", limit: "4", goal: "all" }, /goal is one of card, file/],
    ["no case", { setup: "a", limit: "4", case: "x" }, /which case/],
    ["a case that is not there", { setup: "a", limit: "4", case: randomUUID() }, /no such case/i],
  ])("%s: refused in words, and nothing is ordered", async (_, more, why) => {
    const reply = await send("run", { case: mine, ...more });
    expect(reply.lines).toMatch(why);
    expect(reply.status).toBe(422);
    expect(await runs()).toEqual([]);
  });

  it("nothing is ordered where nothing would work on it", async () => {
    const order = { case: mine, setup: "a", limit: "4" };
    const at = { at: live, token: founder };
    expect((await send("run", order, [], at)).lines).toMatch(/No program works on runs in this HQ/);
    caseRuns.missing = "PARALLEL_API_KEY is not set";
    try {
      const reply = await send("run", order);
      expect([reply.status, reply.lines]).toEqual([
        422,
        "No run starts here yet. PARALLEL_API_KEY is not set",
      ]);
      expect((await look(`/cases/${mine}`, founder)).text).toMatch(/PARALLEL_API_KEY is not set/);
    } finally {
      caseRuns.missing = null;
    }
    expect(await runs()).toEqual([]);
  });

  it("the robot of the test copy orders one, stops it and lets it go on. The log says who", async () => {
    const reply = await send("run", { case: mine, setup: "a", limit: "4", goal: "card" });
    run = reply.json.run ?? "";
    expect(reply.lines).toMatch(`run ${run} is ordered`);
    expect(reply.json.case).toBe(mine);
    expect(await runs()).toEqual([{ who: `ours:${ids.ours}`, state: "waiting" }]);
    const second = await send("run", { case: mine, setup: "a", limit: "4" });
    expect(second.lines).toMatch(/has a run already/);

    const page = await look(`/cases/runs/${run}`, founder);
    expect(page.status).toBe(200);
    expect(page.headers.get("content-security-policy")).toMatch(/default-src 'none'/);
    expect(page.text).toMatch(/<h1>Örnek Kapak<\/h1>.*Sırada.*Örnek Kurulum.*Yalnız hızlı bakış/s);
    expect((await look(`/cases/${mine}`, founder)).text).toMatch(
      new RegExp(`href="/cases/runs/${run}".*Sırada`, "s"),
    );

    expect((await send("run/stop", { run })).lines).toMatch(/stopped, person/);
    expect((await send("run/stop", { run })).lines).toMatch(/This run is stopped already/);
    expect((await send("run/go-on", { run, limit: "11" })).lines).toMatch(/at most 10/);
    expect((await send("run/go-on", { run, limit: "5" })).lines).toMatch(/waiting.* of 5 dollars/);
    await send("run/stop", { run });
  });

  it("a page that asked for itself again goes back to its plain address when the run is over", async () => {
    const over = await look(`/cases/runs/${run}?again=1`, founder);
    expect([over.status, over.headers.get("location")]).toEqual([302, `/cases/runs/${run}`]);
    await send("run/go-on", { run });
    expect((await look(`/cases/runs/${run}?again=1`, founder)).status).toBe(200);
    await send("run/stop", { run });
  });

  it("the robot of an HQ that did not turn it on orders and stops nothing", async () => {
    const at = { at: live, token: robot };
    for (const way of ["run", "run/stop", "run/go-on"] as const)
      expect([way, (await send(way, { case: mine, run }, [], at)).status]).toEqual([way, 403]);
  });

  it("a run that is not there: 404 for its page, and words for its forms", async () => {
    expect((await look(`/cases/runs/${randomUUID()}`)).status).toBe(404);
    expect((await look("/cases/runs/ornek")).status).toBe(404);
    expect((await hq.call(`/cases/runs/${run}`)).status).toBe(401);
    expect((await send("run/stop", { run: randomUUID() })).status).toBe(422);
    expect((await send("run/go-on", { run: "x" })).lines).toMatch(/which run/);
  });
});

describe("what one looks at", () => {
  it("the list: the customer, its case with where it stands, and both ways in", async () => {
    const { status, text, headers } = await look("/cases", founder);
    expect(status).toBe(200);
    expect(headers.get("content-security-policy")).toMatch(/default-src 'none'/);
    expect(text).toMatch(new RegExp(`Örnek Mutfak.*href="/cases/${id}">Örnek Ambalaj<`, "s"));
    expect(text).toContain("65 puan kanıtlı");
    expect(text).toMatch(/action="\/api\/cases\/start".*action="\/api\/cases\/files"/s);
  });

  it("the page of a case at its own address, live, in HQ's colours and fonts", async () => {
    const { status, text, headers } = await look(`/cases/${id}`, founder);
    expect(status).toBe(200);
    expect(text).toContain("<h1>Örnek Ambalaj</h1>");
    expect(text).toContain("--nw-paper:#f2f2ee");
    expect(text).toContain("/assets/ornek.woff2");
    expect(text).not.toContain("tarihli bir kopya");
    // A name comes from the database, as in the customer's file.
    expect(text).toContain("Örnek Kurulum");
    expect(headers.get("content-security-policy")).toMatch(/font-src 'self'/);
    expect(headers.get("cache-control")).toBe("no-store");
    expect(text).not.toMatch(/<script/);
  });

  it("a closed case says who closed it, when and why. A person opens it again, with a reason, as a step of its own", async () => {
    const made = await send("start", { product: ids.product, mode: "list", name: "Örnek Seramik" });
    const other = made.json.case ?? "";
    const db = customers(hq.platform.db, hq.clock);
    const again = (more: Sent, token = founder) =>
      send("open-again", { case: other, ...more }, [], { token });
    expect((await again({ reason: "Bakalım" })).lines).toMatch(/This case is not closed/);
    expect((await look(`/cases/${other}`, founder)).text).not.toContain("/api/cases/open-again");

    const why = "Bu yıl <b>yeni</b> tedarikçi almıyoruz";
    const who = `ours:${ids.ours}`;
    await db.move({ caseId: other, to: "closed", result: "dropped", reason: why, who });
    const page = (await look(`/cases/${other}`, founder)).text;
    expect(page).toMatch(
      /Kapatan<.*Örnek Kurulum, \d\d\.\d\d\.\d{4}.*Bu yıl &lt;b&gt;yeni&lt;\/b&gt; tedarikçi almıyoruz/s,
    );
    expect(page).toMatch(/action="\/api\/cases\/open-again"/);

    expect((await again({ reason: "Bakalım" }, robot)).status).toBe(403);
    expect((await again({})).lines).toMatch(/Say why it is opened again/);
    expect((await again({ reason: "Kararını değiştirdi" })).lines).toMatch(/state: reading/);
    const { text } = await look(`/cases/${other}`, founder);
    expect(text).toMatch(/Örnek Kurucu.*Kararını değiştirdi/s);
    expect(text).not.toContain("/api/cases/open-again");
  });

  it("a case that is not there, and an address that is none: 404", async () => {
    expect((await look(`/cases/${randomUUID()}`)).status).toBe(404);
    expect((await look("/cases/ornek")).status).toBe(404);
  });
});
