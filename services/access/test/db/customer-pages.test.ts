// What the page reader of a customer's team needs from the database and leaves there: which sites a case may open, the
// sites that wait for somebody to read their terms, and the pages it read, with their words for 14 days
// (docs/page-reader.md). In a database of its own: these sites are every team's, and the 14 days are counted for all.

import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { readBack } from "../../../../scripts/lib/case-read.js";
import { eraseCommand } from "../../../../scripts/lib/customer-erase.js";
import { customerCommand } from "../../src/cli/customer.js";
import type { ClaimsFile, CustomerFile } from "../../src/customer/forms.js";
import { customers } from "../../src/data/customer/index.js";
import { createData } from "../../src/data/index.js";
import type { Look } from "../../src/pages/types.js";
import { nodePool } from "../../src/platform/node.js";
import { sha256 } from "../../src/sha256.js";
import { pageWordsRound } from "../../src/work/page-words.js";
import { FIXTURES, json, version, yaml } from "../customer/sample.js";
import { ACCESS_URL, asOwner, inHq, OWNER_URL, unique } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
const clock = { now: () => new Date("2026-12-25T12:00:00Z") };
const db = customers(pool, clock);
const owner = (sql: string, values: unknown[] = []) => asOwner(sql, values, true);
const LIST = readFileSync(join(FIXTURES, "sources.json"), "utf8");
const dir = mkdtempSync(join(tmpdir(), "ornek-pages-"));
afterAll(async () => {
  rmSync(dir, { recursive: true });
  await pool.end();
});

async function newCustomer(site?: string) {
  let text = JSON.stringify(yaml(join(FIXTURES, "customer.yaml")));
  for (const id of new Set(text.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g)))
    text = text.replaceAll(id, randomUUID());
  const c: CustomerFile = { people: [], ...JSON.parse(text), short: unique(), site };
  for (const p of c.ours) p.email = `${unique()}@example.com`;
  const by = `ours:${c.ours[0]?.id}`;
  await inHq(c.ours);
  await db.load(c, by);
  const productId = c.products[0]?.id ?? "";
  const file = version();
  file.profile.customer = c.short;
  await db.loadTeam({ productId, folder: "2026-12-25-1", version: file, who: by });
  const newCase = async (name: string, address: string | null = null) =>
    (await db.openCase({ productId, mode: "list", name, address, who: by })).id;
  return { customer: c, by, productId, newCase };
}
async function run(...args: string[]) {
  const lines: string[] = [];
  const status = await customerCommand(args, { ACCESS_DATABASE_URL: ACCESS_URL }, (l) =>
    lines.push(l),
  );
  return { status, out: lines.join("\n") };
}

const AT = "2026-12-25T12:00:00.000Z";
const WORDS = "Örnek Ambalaj ikinci fabrikasını açtı.";
const page = (address: string, more: object = {}): Look => ({
  ...{ address, at: AT, opened: "content", final: address, status: 200 },
  ...{ title: "Örnek sayfa", date: "2026-11-03T09:00:00+03:00", changed: null },
  ...{
    text: WORDS,
    menu: [],
    channels: [],
    films: [],
    unseen: [],
    links: [],
    pictures: { silent: 0, said: [] },
    own: 700,
    ...more,
  },
});
const RESEARCHER = "agent:researcher";
const kept = async (id: string | null) =>
  (
    await owner(
      `select address, opened, why, status, final_address, title, page_day::text, text, beside, sha256, list_id, run_id, who
         from case_page where id = $1`,
      [id],
    )
  )[0];

describe("which sites a case may open", () => {
  it("knows the closed ones of its team, the newest list, the brand's own site and the customer's", async () => {
    const { by, newCase } = await newCustomer("ornek-ajans.example");
    const one = await newCase("Örnek Ambalaj", "https://www.ornek-ambalaj.example/tr");
    const before = await db.doors(one);
    expect(before).toMatchObject({
      listId: null,
      ...{ closed: ["instagram.com", "linkedin.com"], sites: [] },
      own: ["www.ornek-ambalaj.example", "ornek-ajans.example"],
    });
    writeFileSync(join(dir, "sources.json"), LIST);
    expect((await run("sites:load", join(dir, "sources.json"), "--by", by)).status).toBe(0);
    const doors = await db.doors(await newCase("Örnek Cam"));
    expect(doors.listId).toMatch(/^[0-9a-f-]{36}$/);
    expect(doors.own).toEqual(["ornek-ajans.example"]);
    expect(doors.sites).toContainEqual({ host: "ornek-pazar.example", verdict: "ask" });
  });

  it("lets one brand open a site without a line, across all customers, also when two ask at the same moment", async () => {
    const [a, b] = [await newCustomer(), await newCustomer()];
    const cases = [
      ...[await a.newCase("Örnek Ambalaj"), await a.newCase("Örnek Cam")],
      ...[await b.newCase("Örnek Ambalaj"), await b.newCase("Örnek Tuz")],
    ];
    const site = `${unique()}.example`;
    const doors = await Promise.all(cases.map((id) => db.doors(id)));
    const said = await Promise.all(doors.map((d) => d.first(site)));
    expect(said.filter(Boolean)).toHaveLength(1);
    const mine = doors[said.indexOf(true)];
    const other = doors[said.indexOf(false)];
    // The first one may go on, on every part of the site. Another may open none of it, above or below.
    expect(await mine?.first(site)).toBe(true);
    expect(await mine?.first(`haber.${site}`)).toBe(true);
    expect(await other?.first(`arsiv.${site}`)).toBe(false);
    const low = `m.${unique()}.example`;
    expect(await mine?.first(low)).toBe(true);
    expect(await other?.first(low.slice(2))).toBe(false);
    // Another house whose name only ends alike.
    expect(await other?.first(`baska-${site}`)).toBe(true);
  });

  it("writes the sites that wait for a reader of their terms into a file, and says only how many", async () => {
    const { by, newCase } = await newCustomer();
    const [one, two] = await Promise.all(
      [await newCase("Örnek Ambalaj"), await newCase("Örnek Cam")].map((id) => db.doors(id)),
    );
    const [plain, wanted] = [`${unique()}.example`, `${unique()}.example`];
    await one?.first(plain);
    await one?.first(wanted);
    await two?.first(wanted);
    await two?.first(wanted);
    const file = join(dir, "to-read.json");
    const { status, out } = await run("sites:to-read", file);
    expect(status).toBe(0);
    expect(out).toMatch(
      /^\d+ sites wait for somebody to read their terms, \d+ of them wanted by a second brand$/,
    );
    expect(out).not.toMatch(/\.example/);
    const listed = JSON.parse(readFileSync(file, "utf8")).sites as { host: string }[];
    // What a second brand wanted stands first: there somebody waits.
    expect(listed.findIndex((s) => s.host === wanted)).toBeLessThan(
      listed.findIndex((s) => s.host === plain),
    );
    expect(listed.find((s) => s.host === wanted)).toEqual({
      ...{ host: wanted, opened_on: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), wanted: 2 },
    });
    // With a line it waits no more, and the line alone decides.
    const line = {
      host: wanted,
      verdict: "open",
      read_on: "2026-12-25",
      terms: null,
      says: "Örnek",
    };
    const list = JSON.parse(LIST);
    writeFileSync(
      join(dir, "sources.json"),
      JSON.stringify({ ...list, sources: [...list.sources, line] }),
    );
    await run("sites:load", join(dir, "sources.json"), "--by", by);
    await run("sites:to-read", file);
    expect(readFileSync(file, "utf8")).not.toContain(wanted);
    expect(readFileSync(file, "utf8")).toContain(plain);
  });

  it("writes that file nowhere inside this repository", async () => {
    const inside = join(import.meta.dirname, "to-read.json");
    const { status, out } = await run("sites:to-read", inside);
    expect(status).toBe(1);
    expect(out).toMatch(/This repository is public/);
    expect(existsSync(inside)).toBe(false);
  });
});

describe("a page that was read for a case", () => {
  it("is kept with its words, and the log says that it was opened without naming it", async () => {
    const { newCase } = await newCustomer();
    const caseId = await newCase("Örnek Ambalaj");
    const { listId } = await db.doors(caseId);
    const beside = {
      menu: [{ words: "Haberler", address: "https://ornek.example/haberler" }],
      channels: ["https://www.youtube.com/@ornek"],
      films: [{ words: "Yeni film", address: "https://ornek.example/f.mp4" }],
      unseen: ["https://ornek.example/2026/12/kis.mp4"],
      links: [{ words: "Basın", address: "https://ornek.example/basin" }],
      pictures: { silent: 2, said: ["Kış indirimi"] },
      changed: "2026-11-04",
    };
    const look = page("https://ornek.example/haber", beside);
    const id = await db.keepPage({ caseId, who: RESEARCHER, look, listId });
    expect(await kept(id)).toEqual({
      ...{ address: "https://ornek.example/haber", opened: "content", why: null, status: 200 },
      ...{ final_address: "https://ornek.example/haber", title: "Örnek sayfa" },
      ...{ page_day: "2026-11-03", text: WORDS, beside, sha256: await sha256(WORDS) },
      ...{ list_id: listId, run_id: null, who: RESEARCHER },
    });
    const lines = await owner(
      "select act, result, run_id, who, l::text as whole from customer_log l where object = 'page' and object_id = $1",
      [id],
    );
    expect(lines).toEqual([
      expect.objectContaining({ act: "added", result: "content", who: RESEARCHER }),
    ]);
    expect(String(lines[0]?.whole)).not.toMatch(/http|haber/);
    // Read twice, a film nobody saw is named once, on the page of the case.
    await db.keepPage({ caseId, who: RESEARCHER, look, listId });
    expect((await db.toLookAt(caseId)).names.films).toEqual([
      { page: "https://ornek.example/haber", film: "https://ornek.example/2026/12/kis.mp4" },
    ]);
  });

  it("that is a file nobody could read is named on the page of its case, until it is read", async () => {
    const { newCase } = await newCustomer();
    const caseId = await newCase("Örnek Ambalaj");
    const at = (name: string) => `https://ornek.example/${name}.pdf`;
    const keep = (look: object) =>
      db.keepPage({ caseId, who: RESEARCHER, look: { at: AT, ...look } as Look });
    const none = { opened: "empty", status: 200 };
    await keep({ ...none, address: at("gazete"), final: at("sayi-7"), why: "picture" });
    await keep({ ...none, address: at("ilan"), final: at("ilan"), why: "not_a_page" });
    await keep(page(at("rapor"), { opened: "part", why: "picture" }));
    await keep({ ...none, address: at("bos"), final: at("bos"), why: "no_words" });
    const files = async () => (await db.toLookAt(caseId)).names.files;
    expect(await files()).toEqual([
      { address: at("sayi-7"), opened: "empty", why: "picture" },
      { address: at("ilan"), opened: "empty", why: "not_a_page" },
      { address: at("rapor"), opened: "part", why: "picture" },
    ]);
    await keep({ ...none, address: at("ilan"), final: at("ilan"), why: "not_a_page" });
    await keep(page(at("ilan")));
    expect((await files())?.map((f) => f.address)).toEqual([at("sayi-7"), at("rapor")]);
  });

  it("names the sites that stayed shut on the page of its case, with what stands in their terms", async () => {
    const { by, newCase } = await newCustomer();
    const quote = "Yazılar izinsiz alıntılanamaz.";
    const list = JSON.parse(LIST);
    for (const s of list.sources) if (s.verdict === "ask") s.quote = quote;
    writeFileSync(join(dir, "quoted.json"), JSON.stringify(list));
    expect((await run("sites:load", join(dir, "quoted.json"), "--by", by)).status).toBe(0);
    const read = `${unique()}.example`;
    await owner(
      `insert into site_terms (host, verdict, why, address, sentence, looked, who, at)
       select $1, 'ask', 'private', 'https://' || $1 || '/yasal', 'Yalnız kişisel kullanım içindir.', '[]',
              set_config('hq.customer_who', 'rule:site_terms', true), now()`,
      [read],
    );
    const caseId = await newCase("Örnek Ambalaj", "https://ornek-ambalaj.example/");
    const other = await newCase("Örnek Cam");
    for (const [host, why] of [
      ["haber.ornek-pazar.example", "ask"],
      [`www.${read}`, "ask"],
      ["linkedin.com", "closed"],
    ]) {
      const look = { address: `https://${host}/a`, at: AT, opened: "shut", why } as Look;
      await db.keepPage({ caseId, who: RESEARCHER, look });
    }
    const none = { own: false, address: null, sentence: null, day: null };
    expect((await db.toLookAt(caseId)).names.sites).toEqual([
      {
        ...{ ...none, host: "ornek-pazar.example", why: "ask", sentence: quote, day: "2026-12-20" },
        address: "https://ornek-pazar.example/kosullar",
      },
      {
        ...{ ...none, host: read, why: "private", sentence: "Yalnız kişisel kullanım içindir." },
        ...{ address: `https://${read}/yasal`, day: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) },
      },
      { ...none, host: "linkedin.com", why: "house" },
    ]);
    expect((await db.toLookAt(other)).names.sites).toEqual([]);
  });

  it("is kept too when we saw a part of it or nothing, with the reason", async () => {
    const { newCase } = await newCustomer();
    const caseId = await newCase("Örnek Ambalaj");
    const address = "https://ornek.example/";
    const keep = async (look: object) =>
      kept(
        await db.keepPage({ caseId, who: RESEARCHER, look: { address, at: AT, ...look } as Look }),
      );
    const none = { text: null, beside: null, sha256: null, title: null };
    expect(await keep(page(address, { opened: "part", why: "script" }))).toMatchObject({
      ...{ opened: "part", why: "script", text: WORDS },
    });
    const there = { final: address, status: 403 };
    for (const [look, row] of [
      [{ opened: "shut", why: "robots" }, { status: null }],
      [{ opened: "shut", why: "pause" }, { status: null }],
      [{ opened: "shut", why: "terms", final: "https://uzun.example/" }, { status: null }],
      [
        { ...there, opened: "refused" },
        { why: null, status: 403 },
      ],
      [{ ...there, status: 200, opened: "empty", why: "needs_browser" }, { status: 200 }],
      [{ opened: "failed", why: "time" }, { status: null }],
    ] as const)
      expect(await keep(look)).toMatchObject({
        ...{ opened: look.opened, why: "why" in look ? look.why : null, ...none, ...row },
        final_address: "final" in look ? look.final : null,
      });
    // What is no address at all may be anybody's words: it is not kept.
    const no: Look = { address: "Sayın Örnek Kişi", at: AT, opened: "shut", why: "address" };
    expect(await db.keepPage({ caseId, who: RESEARCHER, look: no })).toBeNull();
  });

  it("is kept whatever characters stand on it, and a day nobody can read is none", async () => {
    const { newCase } = await newCustomer();
    const caseId = await newCase("Örnek Ambalaj");
    const half = "Örnek \u0000film \ud83d";
    const films = [{ words: half, address: "https://ornek.example/f.mp4" }];
    const save = async (more: object) =>
      kept(
        await db.keepPage({
          ...{ caseId, who: RESEARCHER, look: page("https://ornek.example/x", more) },
        }),
      );
    const row = await save({ text: half, title: half, films, date: "dün" });
    expect(row).toMatchObject({ text: "Örnek film \ufffd", title: "Örnek film \ufffd" });
    expect(row).toMatchObject({
      page_day: null,
      beside: { films: [{ words: "Örnek film \ufffd" }] },
    });
    expect(await save({ title: "", date: "2026-02-31" })).toMatchObject({
      ...{ title: null, page_day: null },
    });
  });

  it("loses its words after 14 days and not before, and the log says so once for the case", async () => {
    const { customer, newCase } = await newCustomer();
    const caseId = await newCase("Örnek Ambalaj");
    const fresh = await db.keepPage({
      ...{ caseId, who: RESEARCHER, look: page("https://ornek.example/yeni") },
    });
    /** A page read so many days ago. Only the owner may give a row a day of its own. */
    const read = async (days: number) => {
      const id = randomUUID();
      await owner(
        `with back as (select set_config('hq.customer_read_back', 'on', true))
         insert into case_page (id, customer_id, case_id, address, opened, status, final_address, title, text, beside, sha256, who, at)
         select $1, $2, $3, 'https://ornek.example/eski', 'content', 200, 'https://ornek.example/eski', 'Eski', 'Eski sözler', '{}',
                repeat('a', 64), 'agent:researcher', $4::timestamptz - make_interval(days => $5) from back`,
        [id, customer.id, caseId, AT, days],
      );
      return id;
    };
    const [old, older, young] = [await read(14), await read(40), await read(13)];
    const said: string[] = [];
    const deps = { data: createData(pool), clock, log: (line: string) => said.push(line) };
    expect(await pageWordsRound(deps)).toBe(2);
    expect(said).toEqual(["pages read 14 days ago: the words of 2 deleted"]);
    for (const id of [old, older])
      expect(await kept(id)).toMatchObject({
        ...{ text: null, beside: null, title: "Eski", sha256: "a".repeat(64), opened: "content" },
        address: "https://ornek.example/eski",
      });
    expect(await kept(young)).toMatchObject({ text: "Eski sözler" });
    // Its own clock says when a page was read, and that is today.
    expect(await kept(fresh)).toMatchObject({ text: WORDS });
    const lines = () =>
      owner(
        "select who, result from customer_log where case_id = $1 and act = 'erased' and object = 'page'",
        [caseId],
      );
    expect(await lines()).toEqual([{ who: "rule:page_words", result: "after_14_days" }]);
    // The round looks once an hour, and finds nothing the next time.
    expect(await pageWordsRound(deps)).toBe(0);
    expect(await deps.data.forgetPages(14, clock.now())).toBe(0);
    expect(await lines()).toHaveLength(1);
  });

  it("is in the written-out case without its words, and comes back from there", async () => {
    const { by, customer, newCase } = await newCustomer();
    const caseId = await newCase("Örnek Ambalaj");
    const { listId, first } = await db.doors(caseId);
    const site = `${unique()}.example`;
    expect(await first(site)).toBe(true);
    await db.keepPage({ caseId, who: RESEARCHER, look: page("https://ornek.example/a"), listId });
    const text = await db.writeOut(caseId);
    expect(text).toContain("https://ornek.example/a");
    expect(text).not.toContain(WORDS);
    const erased = await owner("select id from case_page where case_id = $1", [caseId]);
    expect(erased).toHaveLength(1);
    // Into a database where this case is not: the same one, after the customer was erased and loaded again.
    await db.load({ ...customer, state: "ended" }, by);
    const out: string[] = [];
    const args = ["customer", customer.id, "--short", customer.short, "--by", by];
    expect(await eraseCommand(args, OWNER_URL, (l) => out.push(l))).toBe(0);
    expect(out).toContain("  case_page: 1");
    expect(await owner("select 1 from site_first where host = $1", [site])).toEqual([]);
    await db.load(customer, by);
    await readBack(OWNER_URL, text, by);
    expect(await db.writeOut(caseId)).toBe(text);
  });

  it("loses its words at once when a person is erased from the case, and the name goes from what stays", async () => {
    const { by, newCase } = await newCustomer();
    const caseId = await newCase("Örnek Ambalaj");
    const named = await db.keepPage({
      ...{ caseId, who: RESEARCHER },
      look: page("https://ornek.example/ekip/ornek-kisioglu", { title: "Örnek Kişioğlu kimdir" }),
    });
    const other = await db.keepPage({
      ...{ caseId, who: RESEARCHER, look: page("https://ornek.example/hakkimizda") },
    });
    // The same person on a page of the same customer's next case: that case is named, and erased by itself.
    const next = await newCase("Örnek Cam");
    const text = "Örnek Cam'ın eski müdürü Örnek Kişioğlu ayrıldı.";
    const far = await db.keepPage({
      ...{ caseId: next, who: RESEARCHER, look: page("https://ornek.example/cam", { text }) },
    });
    const out: string[] = [];
    const args = ["person", caseId, "p1", "--name", "Örnek Kişioğlu", "--by", by];
    expect(await eraseCommand(args, OWNER_URL, (l) => out.push(l))).toBe(0);
    const [gone, stays] = [await kept(named), await kept(other)];
    expect(gone).toMatchObject({ text: null, beside: null, opened: "content" });
    expect(JSON.stringify(gone)).not.toMatch(/ki[sş]io[gğ]lu/i);
    expect(stays).toMatchObject({ text: null, address: "https://ornek.example/hakkimizda" });
    expect(out.join("\n")).toMatch(/the words of 2 pages/);
    expect(out.join("\n")).toMatch(/1 other case of this customer holds the name: 2\b/);
    expect(await kept(far)).toMatchObject({ text });
    const lines = await owner(
      "select object_id::text as id from customer_log where case_id = $1 and act = 'erased' and object = 'page'",
      [caseId],
    );
    expect(lines.map((l) => l.id).toSorted()).toEqual([named, other].toSorted());
  });
});

it("lets the server keep no samples of a page's words, which would stay when the words go", async () => {
  // 0: ANALYZE looks at nothing of this column (PostgreSQL, "ALTER COLUMN SET STATISTICS").
  const kept = await owner(
    `select attname, attstattarget as samples from pg_attribute
      where attrelid = 'case_page'::regclass and attname in ('text', 'beside') order by attname`,
  );
  expect(kept).toEqual([
    { attname: "beside", samples: 0 },
    { attname: "text", samples: 0 },
  ]);
});

describe("a claim about what is not there", () => {
  it("needs pages that were seen whole", async () => {
    const { newCase } = await newCustomer();
    const caseId = await newCase("Örnek Ambalaj", "https://ornek-ambalaj.example");
    const file = json("claims.json") as ClaimsFile;
    const absent = file.claims.find((c) => c.absent);
    if (!absent?.looked_at?.[0]) throw new Error("the sample has no such claim");
    absent.looked_at[0].opened = "part";
    await expect(db.addClaims({ caseId, file, sha256: "a".repeat(64) })).rejects.toThrow(
      /unknown, not absent/,
    );
  });
});
