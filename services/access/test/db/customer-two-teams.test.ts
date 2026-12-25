// Two teams with different jobs at one customer, on the same tables: one watches suppliers, one looks for places to open a
// shop. Only their files differ (test/fixtures/customer). Nothing here is written for either of them.

import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { readTeam } from "../../src/customer/folder.js";
import {
  type ChecksFile,
  type ClaimsFile,
  type CustomerFile,
  checksFile,
  claimsFile,
  customerFile,
} from "../../src/customer/forms.js";
import { casePage, writtenCase } from "../../src/customer/page.js";
import { customers } from "../../src/data/customer/index.js";
import { nodePool } from "../../src/platform/node.js";
import { FIXTURES, json, yaml } from "../customer/sample.js";
import { ACCESS_URL, asOwner, inHq, unique } from "./support.js";

const db = customers(
  nodePool(ACCESS_URL, () => {}),
  { now: () => new Date("2026-12-25T12:00:00Z") },
);
const sha = () => randomUUID().replaceAll("-", "").repeat(2);
const work = { started_at: "2026-12-25T10:00:00+03:00", ended_at: "2026-12-25T10:05:00+03:00" };
const read_at = "2026-12-25T10:01:00+03:00";
const page = (path: string) => ({ address: `https://ornek-ilan.example/${path}`, title: "İlan" });

/** What the second team's scout found: 140 square metres, empty since the 10th, and allowed. */
const place = (): ClaimsFile =>
  claimsFile.parse({
    format: "claims/1",
    case: "https://ornek-han.example",
    by: { agent: "scout", model: "ornek-model-a" },
    ...{ work: { ...work, lookups: 3 }, stage: "card", depth: "quick" },
    claims: [
      {
        ...{ key: "a", question: "size", mark: "sourced", value: "140", read_at },
        ...{ text: "140 metrekare.", quote: "140 m2 dükkân", source: page("1") },
      },
      {
        ...{ key: "b", question: "since_when", mark: "sourced", read_at },
        ...{ event: "vacated", happened_on: "2026-12-10", text: "Önceki kiracı çıktı." },
        ...{ quote: "10 Aralık'ta boşaldı", source: page("1") },
      },
      {
        ...{ key: "c", question: "permit", mark: "sourced", value: "yes", read_at },
        ...{ text: "Mağazaya izin var.", quote: "ticari kullanım", source: page("imar") },
      },
    ],
    signals: [
      { signal: "fits", answer: "full", claims: ["a"], why: "120 metrekareden büyük." },
      { signal: "free_now", answer: "full", claims: ["b"], why: "On beş gündür boş." },
    ],
    stops: [{ rule: "no_permit", answer: "no", claims: ["c"], why: "İzin var." }],
  });
const looked = (): ChecksFile =>
  checksFile.parse({
    format: "checks/1",
    case: "https://ornek-han.example",
    by: { agent: "auditor", model: "ornek-model-b" },
    work: { ...work, lookups: 1 },
    checks: [{ claim: 1, verdict: "does_not_hold", saw: "Sayfada 104 yazıyor." }],
  });

const sample = json("claims.json") as object;

describe("two teams with different jobs", () => {
  let customer: CustomerFile;
  let by = "";
  const products = { supplier: "", place: "" };
  const cases = { supplier: "", place: "" };

  beforeAll(async () => {
    let text = JSON.stringify(customerFile.parse(yaml(join(FIXTURES, "customer.yaml"))));
    for (const id of new Set(text.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g)))
      text = text.replaceAll(id, randomUUID());
    customer = JSON.parse(text) as CustomerFile;
    customer.short = unique();
    for (const p of customer.ours) p.email = `${unique()}@example.com`;
    const [one] = customer.products;
    if (!one) throw new Error("the fixture has a product");
    customer.products.push({ ...one, id: randomUUID() });
    [products.supplier = "", products.place = ""] = customer.products.map((p) => p.id);
    by = `ours:${customer.ours[0]?.id}`;
    await inHq(customer.ours);
    await db.load(customer, by);
    for (const [name, folder] of [
      ["supplier", "ornek-tedarik"],
      ["place", "ornek-yer"],
    ] as const) {
      const read = readTeam(join(FIXTURES, folder, "2026-12-25-1"));
      if (!read.ok) throw new Error(read.faults.join("\n"));
      read.value.version.profile.customer = customer.short;
      await db.loadTeam({ productId: products[name], ...read.value, who: by });
      const mode = name === "place" ? "sweep" : "list";
      // The same subject at the same address: each team has its own case of it.
      const same = { name: "Örnek Han", address: "https://ornek-han.example" };
      cases[name] = (await db.openCase({ productId: products[name], mode, ...same, who: by })).id;
    }
  });

  it("each case stands in its own team's state and is scored by its own points", async () => {
    const supplier = claimsFile.parse({ ...sample, case: "https://ornek-han.example" });
    expect(
      await db.addClaims({ caseId: cases.supplier, file: supplier, sha256: sha() }),
    ).toMatchObject({ no: 1, state: "reading", score: { proven: 65, line: 60 } });
    expect(await db.addClaims({ caseId: cases.place, file: place(), sha256: sha() })).toMatchObject(
      {
        ...{ no: 1, state: "visiting", owner: by, score: { proven: 100, line: 50 } },
      },
    );
    // The check takes 70 points here and leaves the other case alone.
    expect(
      await db.addChecks({ caseId: cases.place, file: looked(), sha256: sha() }),
    ).toMatchObject({
      state: "parked",
      score: { proven: 30, possible: 100, outcome: "under_line" },
    });
    expect(await db.stands(cases.supplier)).toMatchObject({ state: "reading" });
  });

  it("what makes two cases the same is each team's own word: a site, or one page of it", async () => {
    const open = (team: "supplier" | "place", name: string, path: string) =>
      db.openCase({
        ...{ productId: products[team], mode: team === "place" ? "sweep" : "list", name, who: by },
        address: `https://ornek-emlak.example${path}`,
      });
    const first = await open("place", "Çarşı köşesi", "/ilan/101");
    const second = await open("place", "Meydan dükkânı", "/ilan/102");
    expect(second.no).toBe(first.no + 1);
    await expect(open("place", "Başka ad", "/ilan/102/?utm_source=x")).rejects.toThrow(
      new RegExp(`This page has a case already: case ${second.no}`),
    );
    // A file for the one is not a file for the other.
    const file = { ...place(), case: "https://ornek-emlak.example/ilan/102" };
    await expect(
      db.addClaims({ caseId: first.id, file: claimsFile.parse(file), sha256: sha() }),
    ).rejects.toThrow(/another page/);
    expect(
      await db.addClaims({ caseId: second.id, file: claimsFile.parse(file), sha256: sha() }),
    ).toMatchObject({ state: "visiting" });

    await open("supplier", "Örnek Emlak", "/ilan/101");
    await expect(open("supplier", "Bambaşka", "/ilan/102")).rejects.toThrow(
      /This site has a case already/,
    );
  });

  it("one team's words mean nothing in the other's case", async () => {
    const theirs = claimsFile.parse({ ...sample, case: "https://ornek-han.example" });
    await expect(
      db.addClaims({ caseId: cases.place, file: theirs, sha256: sha() }),
    ).rejects.toThrow(/no agent "researcher"/);
    await expect(db.move({ caseId: cases.supplier, to: "parked", who: by })).rejects.toThrow(
      /no state "parked"/,
    );
  });

  it("both write the same log, and each case's own page", async () => {
    const rows = await asOwner(
      `select case_id::text as id, array_agg(distinct object order by object) as objects from customer_log
        where case_id = any($1::uuid[]) group by case_id`,
      [[cases.supplier, cases.place]],
      true,
    );
    const both = ["case", "claim", "score", "state", "work"];
    expect(rows.find((r) => r.id === cases.supplier)?.objects).toEqual([...both, "tie"].sort());
    expect(rows.find((r) => r.id === cases.place)?.objects).toEqual([...both, "check"].sort());

    const pageOf = async (id: string) =>
      casePage(writtenCase.parse(JSON.parse(await db.writeOut(id))), customer, {
        ...{ tokens: "", fonts: "" },
      });
    const [supplier, shop] = [await pageOf(cases.supplier), await pageOf(cases.place)];
    for (const words of ["Örnek Yer Ekibi", "Yer uygun mu", "Raflarımız sığar mı?", "Gezgin"]) {
      expect(shop).toContain(words);
      expect(supplier).not.toContain(words);
    }
    // 30 days on is a Sunday, so the day is the Monday after it.
    expect(shop).toContain("25.01.2027’ye kadar ilana yeniden bakılır. Sorumlu: Gezgin");
    // This team has no "front" in its file: no opening, and nobody to call.
    expect(shop).not.toMatch(/Kimi arayalım|Önerimiz/);
  });

  it("a new version of one team changes nothing for the other", async () => {
    const read = readTeam(join(FIXTURES, "ornek-yer", "2026-12-25-1"));
    if (!read.ok) throw new Error("the fixture is right");
    const { version } = read.value;
    version.profile.customer = customer.short;
    version.team.limits.line = 20;
    const saved = { productId: products.place, folder: "2026-12-26-1", version, who: by };
    expect(await db.loadTeam(saved)).toMatchObject({ n: 2 });
    const again = looked();
    for (const k of again.checks) k.claim = 2;
    for (const k of again.checks) k.verdict = "holds";
    expect(await db.addChecks({ caseId: cases.place, file: again, sha256: sha() })).toMatchObject({
      ...{ state: "visiting", score: { proven: 30, line: 20 } },
    });
    expect(await db.stands(cases.supplier)).toMatchObject({ score: { n: 1, line: 60 } });
  });
});
