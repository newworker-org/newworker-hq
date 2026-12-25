// The sites whose terms somebody read: one list for all teams, and what it does to the claims of a case
// (docs/contracts/customer-files.md, "The list of sites"). In a database of its own: the list is every team's.

import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { customerCommand } from "../../src/cli/customer.js";
import type { ClaimsFile, CustomerFile } from "../../src/customer/forms.js";
import { customers, Refused } from "../../src/data/customer/index.js";
import { nodePool } from "../../src/platform/node.js";
import { FIXTURES, json, version, yaml } from "../customer/sample.js";
import { ACCESS_URL, asOwner, inHq, unique } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const db = customers(pool, { now: () => new Date("2026-12-25T12:00:00Z") });
const owner = (sql: string, values: unknown[] = []) => asOwner(sql, values, true);
const LIST = readFileSync(join(FIXTURES, "sources.json"), "utf8");
const dir = mkdtempSync(join(tmpdir(), "ornek-sites-"));
afterAll(async () => {
  rmSync(dir, { recursive: true });
  await pool.end();
});

let customer: CustomerFile;
let by = "";
let productId = "";
beforeAll(async () => {
  let text = JSON.stringify(yaml(join(FIXTURES, "customer.yaml")));
  for (const id of new Set(text.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g)))
    text = text.replaceAll(id, randomUUID());
  customer = { people: [], ...JSON.parse(text), short: unique() };
  for (const p of customer.ours) p.email = `${unique()}@example.com`;
  await inHq(customer.ours);
  by = `ours:${customer.ours[0]?.id}`;
  productId = customer.products[0]?.id ?? "";
  writeFileSync(join(dir, "customer.yaml"), JSON.stringify(customer));
  await run("customer:load", dir, "--by", by);
  const file = version();
  file.profile.customer = customer.short;
  await db.loadTeam({ productId, folder: "2026-12-25-1", version: file, who: by });
});

async function run(...args: string[]) {
  const lines: string[] = [];
  const env = { ACCESS_DATABASE_URL: ACCESS_URL };
  const status = await customerCommand(args, env, (l) => lines.push(l));
  return { status, out: lines.join("\n") };
}
const load = async (text: string, who = by) => {
  const file = join(dir, "sources.json");
  writeFileSync(file, text);
  return run("sites:load", file, "--by", who);
};
const rows = () => owner("select n, who from site_list order by n");

describe("the list of sites", () => {
  it("is loaded whole, kept each time it changes, and named without a site", async () => {
    const first = await load(LIST);
    expect(first.status, first.out).toBe(0);
    expect(first.out).toMatch(
      /^list of sites 1, [0-9a-f-]{36}: 1 open, 1 that wants to be asked first, 1 closed$/,
    );
    expect((await load(LIST)).out).toMatch(/^list of sites 1, .*nothing written$/);
    const changed = LIST.replace('"verdict": "ask"', '"verdict": "open"');
    expect((await load(changed)).out).toMatch(/^list of sites 2, .*: 2 open, 0 that want/);
    // An older list that comes back is the newest word on the terms, so it is a list of its own.
    expect((await load(LIST)).out).toMatch(/^list of sites 3, /);
    expect(await rows()).toEqual([1, 2, 3].map((n) => ({ n, who: by })));
  });

  it.each<[string, (text: string) => string, RegExp]>([
    [
      "a sentence without the page it stands on",
      (t) => t.replace('"says": "Programlara kapalı."', '"says": "x", "quote": "Robot giremez."'),
      /sources\.2\.quote: a sentence needs the page/,
    ],
    [
      "a site twice",
      (t) => t.replace("ornek-pazar.example", "ornek-dergi.example"),
      /sources\.1: .*twice/,
    ],
    ["a site with www", (t) => t.replace("ornek-pazar.ex", "www.ornek-pazar.ex"), /1.host.*www/],
    [
      "an address for a site",
      (t) => t.replace('"ornek-pazar.example"', '"https://ornek-pazar.example/x"'),
      /1.host/,
    ],
    ["a word nobody knows", (t) => t.replace('"verdict": "ask"', '"verdict": "maybe"'), /verdict/],
    ["no day", (t) => t.replaceAll('"read_on": "2026-12-20",', ""), /read_on/],
    ["no format", (t) => t.replace('"format": "sources/1",', ""), /format/],
    [
      "the customer's own site",
      (t) => t.replace("ornek-pazar.example", "ornek-mutfak.example"),
      /sources\.1: .*customer's own site.*customer\.yaml/,
    ],
  ])("is refused with %s, names no site, and nothing is saved", async (_, change, why) => {
    const before = await rows();
    const { status, out } = await load(change(LIST));
    expect(status).toBe(1);
    expect(out).toMatch(why);
    expect(out).not.toMatch(/ornek-/);
    expect(await rows()).toEqual(before);
  });

  it("holds no customer's own site: a customer.yaml that names one of the list is refused, and nothing is saved", async () => {
    await load(LIST);
    const before = await owner("select site from customer where id = $1", [customer.id]);
    const file = join(mkdtempSync(join(dir, "again-")), "customer.yaml");
    writeFileSync(file, JSON.stringify({ ...customer, site: "ornek-pazar.example" }));
    const { status, out } = await run("customer:load", dirname(file), "--by", by);
    expect(status).toBe(1);
    expect(out).toMatch(/site: .*list of sites/);
    expect(out).not.toMatch(/ornek-/);
    expect(await owner("select site from customer where id = $1", [customer.id])).toEqual(before);
  });

  it("is ours to load, and nobody's to change", async () => {
    const before = await rows();
    const theirs = await load(LIST.replace("Yazılı", "Artık yazılı"), `theirs:${randomUUID()}`);
    expect(theirs.status).toBe(1);
    expect(theirs.out).toMatch(/one of us/);
    expect(await rows()).toEqual(before);
    await expect(owner("update site_list set n = 9")).rejects.toThrow(/written once/);
  });
});

describe("a claim and the list of sites", () => {
  const sourced = (at: string): ClaimsFile => {
    const file = json("claims.json");
    const claim = file.claims.find((c: { source?: unknown }) => c.source);
    claim.source.address = at;
    return file;
  };
  const hand = async (file: ClaimsFile) => {
    const name = `Örnek ${unique()}`;
    const c = await db.openCase({
      ...{ productId, mode: "list", name, address: null, sameName: true, who: by },
    });
    file.case = name;
    const saved = await db
      .addClaims({ caseId: c.id, file, sha256: "a".repeat(64) })
      .catch((cause: unknown) => cause);
    const written = await owner("select 1 from case_claim where case_id = $1", [c.id]);
    return { saved, written: written.length };
  };
  beforeAll(async () => {
    await load(LIST);
  });

  it.each([
    ["wants to be asked first", "https://www.ornek-pazar.example/x", /asked first/],
    ["is closed to programs", "https://alt.ornek-kapali.example/", /closed/],
  ])("is refused when its page is on a site that %s", async (_, address, why) => {
    const { saved, written } = await hand(sourced(address));
    expect(saved).toBeInstanceOf(Refused);
    expect(String(saved)).toMatch(why);
    expect(written).toBe(0);
  });

  it("is taken from a site that is open, and from one nobody has read the terms of yet", async () => {
    for (const at of ["https://ornek-dergi.example/a", "https://ornek-yeni.example/a"]) {
      const { saved, written } = await hand(sourced(at));
      expect(saved).not.toBeInstanceOf(Error);
      expect(written).toBeGreaterThan(0);
    }
  });

  it("may say that it stayed out of such a site, and not that it read there", async () => {
    const looked = (opened: "refused" | "content") => {
      const file = json("claims.json") as ClaimsFile;
      const claim = file.claims.find((c) => c.mark === "unknown");
      if (!claim) throw new Error("the sample has no unknown claim");
      claim.looked_at = [{ address: "https://ornek-pazar.example/x", opened }];
      return file;
    };
    expect((await hand(looked("refused"))).saved).not.toBeInstanceOf(Error);
    expect(String((await hand(looked("content"))).saved)).toMatch(/asked first/);
  });
});

describe("the customer's own site", () => {
  it("stands in the customer's file, and a change of it is one line in the log", async () => {
    const site = () =>
      owner("select site from customer where id = $1", [customer.id]).then((r) => r[0]?.site);
    expect(await site()).toBe("ornek-mutfak.example");
    writeFileSync(join(dir, "customer.yaml"), JSON.stringify({ ...customer, site: undefined }));
    expect((await run("customer:load", dir, "--by", by)).out).toMatch(/: 1 rows written/);
    expect(await site()).toBeNull();
    writeFileSync(
      join(dir, "customer.yaml"),
      JSON.stringify({ ...customer, site: "https://www.ornek-mutfak.example" }),
    );
    const refused = await run("customer:load", dir, "--by", by);
    expect(refused.status).toBe(1);
    expect(refused.out).toMatch(/site/);
  });
});
