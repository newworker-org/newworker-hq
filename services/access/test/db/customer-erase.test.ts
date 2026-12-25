// The two erases (scripts/lib/customer-erase.ts): a person out of one case, and a customer with all it has. The names in
// here are invented, and every test looks for them in everything the database still holds.

import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readBack } from "../../../../scripts/lib/case-read.js";
import { eraseCommand } from "../../../../scripts/lib/customer-erase.js";
import { createScratchDatabase } from "../../../../scripts/lib/db.js";
import { ensureLogins, loginUrls } from "../../../../scripts/lib/logins.js";
import { migrate } from "../../../../scripts/lib/migrate.js";
import {
  type ClaimsFile,
  type CustomerFile,
  checksFile,
  claimsFile,
  customerFile,
} from "../../src/customer/forms.js";
import { casePage, writtenCase } from "../../src/customer/page.js";
import { customers } from "../../src/data/customer/index.js";
import { nodePool } from "../../src/platform/node.js";
import { FIXTURES, json, version, yaml } from "../customer/sample.js";
import { ACCESS_URL, asOwner, inHq, OWNER_URL, unique } from "./support.js";

const db = customers(
  nodePool(ACCESS_URL, () => {}),
  { now: () => new Date("2026-12-25T12:00:00Z") },
);
const owner = (sql: string, values: unknown[] = []) => asOwner(sql, values, true);
const sha = () => randomUUID().replaceAll("-", "").repeat(2);
const NAME = "Örnek Kişioğlu";
const ANY_NAME = /ki[sş]io[gğ]lu/i;

async function run(...args: string[]) {
  const lines: string[] = [];
  const status = await eraseCommand(args, OWNER_URL, (l) => lines.push(l));
  const out = lines.join("\n");
  expect(out).not.toMatch(ANY_NAME);
  return { status, out };
}

async function newCustomer(change: (c: CustomerFile) => void = () => {}) {
  let text = JSON.stringify(customerFile.parse(yaml(join(FIXTURES, "customer.yaml"))));
  for (const id of new Set(text.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g)))
    text = text.replaceAll(id, randomUUID());
  const c = JSON.parse(text) as CustomerFile;
  c.short = unique();
  for (const p of c.ours) p.email = `${unique()}@example.com`;
  change(c);
  const by = `ours:${c.ours[0]?.id}`;
  await inHq(c.ours);
  await db.load(c, by);
  const productId = c.products[0]?.id ?? "";
  const file = version();
  file.profile.customer = c.short;
  // Here a new head of buying is a recent change too, so a claim that names a person may stand behind points.
  for (const q of file.team.questions) if (q.key === "buyer") q.feeds.push("recent_change");
  await db.loadTeam({ productId, folder: "2026-12-25-1", version: file, who: by });
  return { customer: c, by, productId };
}

type Made = Awaited<ReturnType<typeof newCustomer>>;
/** A case in which a page names somebody (5, label p1), and the name also stands where no label is. */
async function newCase(more: (file: ClaimsFile) => void = () => {}, of?: Made) {
  const made = of ?? (await newCustomer());
  const { id } = await db.openCase({
    ...{ productId: made.productId, mode: "list", name: "Örnek Ambalaj" },
    ...{ address: of ? null : "https://ornek-ambalaj.example", sameName: of !== undefined },
    who: made.by,
  });
  const file: ClaimsFile = claimsFile.parse(json("claims.json"));
  if (of) file.case = "Örnek Ambalaj";
  const [a, , c, , e] = file.claims;
  const source = { address: "https://ornek-dergi.example/ornek-kisioglu", title: NAME, date: null };
  const quote = `Satış müdürümüz ${NAME}`;
  Object.assign(e ?? {}, {
    ...{ mark: "sourced", text: `Satışı ${NAME} yürütüyor.`, basis: null },
    // In small letters code takes it for no name, so the same name without its label is not refused elsewhere.
    value: NAME.toLocaleLowerCase("tr"),
    ...{ source, quote, searched: ["Örnek Ambalaj satış müdürü", NAME] },
  });
  Object.assign(a ?? {}, {
    quote: `${NAME.toLocaleUpperCase("tr")}: Örnek Holding çatısı altındayız.`,
    source: { ...source, title: "Söyleşi" },
  });
  Object.assign(c ?? {}, {
    text: "Sayın Kişioğlu ile ilgili kayıt da yok.",
    looked_at: [{ address: "https://ornek-kayit.example/ara?q=ornek+kisioglu", opened: "content" }],
    searched: [`${NAME} konkordato`, "Örnek Ambalaj konkordato"],
  });
  for (const s of file.signals) if (s.signal === "steady") s.why = `${NAME} de doğruluyor.`;
  for (const s of file.signals) if (s.signal === "recent_change") s.claims = ["b", "e"];
  more(file);
  await db.addClaims({ caseId: id, file, sha256: sha() });
  const checks = checksFile.parse(json("checks.json"));
  checks.case = file.case;
  const [first] = checks.checks;
  for (const k of checks.checks) k.verdict = "holds";
  if (first) checks.checks.push({ ...first, claim: 5, saw: `Sayfada ${NAME} yazıyor.` });
  await db.addChecks({ caseId: id, file: checks, sha256: sha() });
  await db.move({
    ...{ caseId: id, to: "later", next: `${NAME} aranır`, on: "2027-01-10" },
    ...{ reason: `${NAME} tatilde`, who: made.by },
  });
  return { ...made, caseId: id };
}
const clean = (text: string) =>
  expect(text.match(/.{0,60}ki[sş]io[gğ]lu.{0,20}/gi) ?? []).toEqual([]);

describe("a person erased from a case", () => {
  it("is gone from the claims with the label, and by name from every other text", async () => {
    const { caseId, by } = await newCase();
    const before = JSON.parse(await db.writeOut(caseId));
    const { status, out } = await run("person", caseId, "p1", "--by", by);
    expect(status, out).toBe(0);
    expect(out).toMatch(/claims emptied: 5\b/);
    expect(out).toMatch(/taken out of claims 1, 3 and of 4 other texts/);

    const text = await db.writeOut(caseId);
    const after = JSON.parse(text);
    const [one, , three, , five] = after.claims;
    // The claim's row stays, with its question and its place in the score. Its words are gone.
    expect(five).toMatchObject({ no: 5, question: "buyer", text: null, value: null, quote: null });
    expect(five).toMatchObject({ source_address: null, source_title: null, about_person: "p1" });
    expect(five.searched).toBeNull();
    expect(three.searched).toEqual(["[…] konkordato", "Örnek Ambalaj konkordato"]);
    expect(one.quote).toBe("[…]: Örnek Holding çatısı altındayız.");
    expect(one.source_address).toBe("https://ornek-dergi.example/");
    expect(three.looked_at).toEqual([
      { address: "https://ornek-kayit.example/", opened: "content" },
    ]);
    expect(after.states.at(-1)).toMatchObject({ next_step: "[…] aranır", reason: "[…] tatilde" });
    expect(after.checks.find((k: { claim_id: string }) => k.claim_id === five.id).saw).toBeNull();
    // What the points rested on it said about it goes too, in every score.
    const why = after.answers.filter((x: { key: string }) => x.key === "recent_change");
    expect(why.map((x: { why: string | null }) => x.why)).toEqual([null, null]);
    // The same words as they were handed in.
    const said = (key: string) => after.said.find((x: { key: string }) => x.key === key).why;
    expect([said("recent_change"), said("steady")]).toEqual([null, "[…] de doğruluyor."]);
    expect(after.scores).toEqual(before.scores);
    clean(text.replace(three.text, ""));
  });

  it("says where a part of the name still stands, and takes that out when it is told to", async () => {
    const { caseId, by } = await newCase();
    expect((await run("person", caseId, "p1", "--by", by)).out).toMatch(
      /a part of the name stands in claim 3\. Read it/,
    );
    const again = await run("person", caseId, "p1", "--name", "Kişioğlu", "--by", by);
    expect(again.out).toMatch(/taken out of claim 3\b/);
    clean(await db.writeOut(caseId));
    const third = await run("person", caseId, "p1", "--by", by);
    expect(third).toMatchObject({ status: 1 });
    expect(third.out).toMatch(/nobody .*p1.*--name/i);
  });

  /** One more claim of a page, without the label. */
  const also = (file: ClaimsFile, text: string, label?: string) => {
    const [one] = file.claims;
    if (!one) throw new Error("the sample has a claim");
    const key = `more${file.claims.length}`;
    const words = { text, quote: text, value: "Bir holding" };
    file.claims.push({ ...one, ...words, key, about_person: label ?? null });
  };

  it("is gone from an e-mail and an account too, also from one that does not carry the name", async () => {
    const { caseId, by } = await newCase((file) => {
      also(file, "Satış için satis@ornek.example ya da 0532 000 11 22.", "p1");
      also(file, "Sayfada ornekkisioglu@ornek.example ve @ornekkisioglu yazıyor.");
      also(file, "Bayiler satis@ornek.example adresine, +90 532 000 11 22 numarasına yönleniyor.");
    });
    const { out } = await run("person", caseId, "p1", "--by", by);
    expect(out).toMatch(/taken out of claims 1, 3, 7, 8 and of/);
    const after = JSON.parse(await db.writeOut(caseId));
    const text = (no: number) => after.claims.find((c: { no: number }) => c.no === no).text;
    expect(text(7)).toBe("Sayfada […] ve […] yazıyor.");
    expect(text(8)).toBe("Bayiler […] adresine, […] numarasına yönleniyor.");
  });

  it("names every claim in which something close still stands, and says nowhere else only when that is so", async () => {
    const { caseId, by } = await newCase((file) => {
      also(file, "Kararı Kişioğlunun verdiği yazıyor.");
      also(file, "Kişioğlular tesis sayısını söylemedi.");
      also(file, "Genel adres o.kisioglu@ornek.example.");
      also(file, "Bir kişioğlu sözü.");
    });
    const { out } = await run("person", caseId, "p1", "--by", by);
    expect(out).toMatch(/a part of the name stands in claims 3, 6, 7, 8\. Read them/);
    expect(out).toMatch(/with a small letter.* in claim 9\b/);
    expect(out).not.toMatch(/nowhere else/);
    const again = await run("person", caseId, "p1", "--name", "Kişioğlu", "--by", by);
    expect(again.out).not.toMatch(/a part of the name/);
    clean(await db.writeOut(caseId));
    expect((await run("person", caseId, "p1", "--name", "Kişioğlu", "--by", by)).out).toMatch(
      /stand nowhere else in this case/,
    );
  });

  it("names the claims with a word it left out, one the brand's own name has or one of two letters", async () => {
    const { caseId, by } = await newCase((file) => {
      also(file, "Kararı Örnek Hanım'ın verdiği yazıyor.");
      also(file, "Genel adres o.ornek@baska.example.");
      also(file, "Ün Bey de toplantıdaydı.");
      also(file, "Örnek Ambalaj yeni bir tesis açtı.");
    });
    // The name in the sample shares its first word with the brand.
    const own = (await run("person", caseId, "p1", "--by", by)).out;
    expect(own).toMatch(/word of the name that the brand's own name has too.* in claims 1, 6, 7\./);
    expect(own).not.toMatch(/nowhere else/);
    const short = (await run("person", caseId, "p1", "--name", "Kişioğlu Ün", "--by", by)).out;
    expect(short).toMatch(/word of the name with one or two letters.* in claim 8\b/);
    expect(short).not.toMatch(/nowhere else/);
    const none = (await run("person", caseId, "p1", "--name", "Kişioğlu Ay", "--by", by)).out;
    expect(none).toMatch(/one or two letters.* it stands nowhere/);
    expect(none).not.toMatch(/nowhere else/);
  });

  it("finds the name also when the question asked for something else", async () => {
    const { caseId, by } = await newCase((file) => {
      const e = file.claims.find((c) => c.about_person === "p1");
      Object.assign(e ?? {}, { question: "owner", value: `${NAME}, Satış Müdürü` });
      // Two names under one label: code can't tell whose it is, so claims 1 and 3 may lack it.
      if (e) file.claims.push({ ...e, key: "g", value: "Örnek Ajans" });
      for (const s of file.signals) if (s.signal === "recent_change") s.claims = ["b"];
      const [, , , d] = file.claims;
      if (d) file.claims.push({ ...d, key: "f", question: "buyer" });
    });
    const { out } = await run("person", caseId, "p1", "--by", by);
    expect(out).toMatch(/taken out of claims 1, 3 and of/);
  });

  it("says in which other cases of this customer the person stands", async () => {
    const mine = await newCase();
    const second = await newCase(undefined, mine);
    const before = await db.writeOut(second.caseId);
    const { out } = await run("person", mine.caseId, "p1", "--by", mine.by);
    expect(out).toMatch(/STILL THERE: 1 other case of this customer holds the name: 2\b/);
    expect(await db.writeOut(second.caseId)).toBe(before);
    const last = await run("person", second.caseId, "p1", "--by", mine.by);
    expect(last.out).not.toMatch(/other case/);
  });

  it("leaves nothing in what the server remembers of a column's values", async () => {
    const { caseId, by } = await newCase();
    const looked = () =>
      owner(
        `select relname, last_analyze as at from pg_stat_user_tables
          where relname in ('case_answer', 'case_claim', 'case_claim_check', 'case_score_answer', 'case_state') order by relname`,
      );
    const from = new Date();
    await run("person", caseId, "p1", "--by", by);
    const all = await looked();
    expect(all).toHaveLength(5);
    for (const t of all) expect(Number(t.at), String(t.relname)).toBeGreaterThan(Number(from));
  });

  it("leaves a line in the log for the erase and for every row it changed, by the person who did it", async () => {
    const { caseId, by } = await newCase();
    await run("person", caseId, "p1", "--by", by);
    const rows = await owner(
      `select object, count(*)::int as n, bool_and(who = $2) as by from customer_log
        where case_id = $1 and act = 'erased' group by object order by object`,
      [caseId, by],
    );
    expect(rows).toEqual([
      { object: "answer", n: 2, by: true },
      { object: "case", n: 1, by: true },
      { object: "check", n: 1, by: true },
      { object: "claim", n: 3, by: true },
      { object: "score", n: 2, by: true },
      { object: "state", n: 1, by: true },
    ]);
  });

  it("takes the points that rested on them at the next score, and the case goes on", async () => {
    const { caseId, by } = await newCase();
    await run("person", caseId, "p1", "--by", by);
    const s = await db.answer({ caseId, key: "our_share", answer: "full", who: by });
    expect(s.score).toMatchObject({ proven: 80 });
  });

  it("the case can still be written, shown and read back into another database, without the person", async () => {
    const { customer, caseId, by } = await newCase();
    await run("person", caseId, "p1", "--name", "Kişioğlu", "--by", by);
    const written = await db.writeOut(caseId);
    clean(written);
    clean(casePage(writtenCase.parse(JSON.parse(written)), customer, { tokens: "", fonts: "" }));
    const other = await createScratchDatabase(OWNER_URL);
    try {
      await migrate(other.url);
      await ensureLogins(other.url);
      const there = nodePool(loginUrls(other.url).ACCESS_DATABASE_URL, () => {});
      try {
        const far = customers(there, { now: () => new Date("2026-12-25T12:00:00Z") });
        await inHq(customer.ours, other.url);
        await far.load(customer, by);
        await readBack(other.url, written, by);
        expect(await far.writeOut(caseId)).toBe(written);
      } finally {
        await there.end();
      }
    } finally {
      await other.drop();
    }
  }, 60_000);

  it("another case of the same person is not touched, and a stranger can erase nobody", async () => {
    const mine = await newCase();
    const other = await newCase();
    const before = await db.writeOut(other.caseId);
    expect(await run("person", mine.caseId, "p1", "--by", `ours:${randomUUID()}`)).toMatchObject({
      status: 1,
    });
    expect(await db.writeOut(mine.caseId)).toMatch(ANY_NAME);
    await run("person", mine.caseId, "p1", "--by", mine.by);
    expect(await db.writeOut(other.caseId)).toBe(before);
  });

  it("says when the case's own fields hold the name: it does not change those", async () => {
    const { by, productId } = await newCustomer();
    const { id } = await db.openCase({
      ...{ productId, mode: "list", name: "Örnek Kişioğlu Ltd.", who: by },
      address: "https://ornek-baska.example",
    });
    const file = claimsFile.parse(json("claims.json"));
    file.case = "https://ornek-baska.example";
    await db.addClaims({ caseId: id, file, sha256: sha() });
    const { out } = await run("person", id, "p1", "--name", NAME, "--by", by);
    expect(out).toMatch(/the case's own name, address or fields hold the name/);
  });
});

describe("a customer erased", () => {
  /** Every table of the database that names a customer, with how many rows of this one it holds. */
  async function rowsOf(id: string): Promise<Record<string, number>> {
    const tables = await owner(
      `select c.relname as t from pg_attribute a join pg_class c on c.oid = a.attrelid
        where a.attname = 'customer_id' and c.relkind = 'r' and c.relnamespace = 'public'::regnamespace`,
    );
    const found: Record<string, number> = {};
    for (const { t } of [...tables, { t: "customer" }]) {
      const col = t === "customer" ? "id" : "customer_id";
      const rows = await owner(`select count(*)::int as n from "${t}" where ${col} = $1`, [id]);
      found[String(t)] = Number(rows[0]?.n);
    }
    return found;
  }
  const end = async (made: Awaited<ReturnType<typeof newCase>>) =>
    db.load({ ...made.customer, state: "ended" }, made.by);

  it("only counts until its short name is typed", async () => {
    const made = await newCase();
    await end(made);
    const before = await rowsOf(made.customer.id);
    const { status, out } = await run("customer", made.customer.id, "--by", made.by);
    expect(status).toBe(0);
    expect(out).toMatch(/Nothing was erased/);
    expect(out).toMatch(/case_claim: 5\b/);
    expect(out).not.toContain(made.customer.short);
    expect(await rowsOf(made.customer.id)).toEqual(before);
  });

  it("goes with every row in every table that names it, and nobody else's row goes", async () => {
    const made = await newCase();
    const other = await newCase();
    await end(made);
    const theirs = await rowsOf(other.customer.id);
    const args = ["customer", made.customer.id, "--short", made.customer.short, "--by", made.by];
    const { status, out } = await run(...args);
    expect(status, out).toBe(0);
    expect(new Set(Object.values(await rowsOf(made.customer.id)))).toEqual(new Set([0]));
    expect(await rowsOf(other.customer.id)).toEqual(theirs);
    expect(out).toMatch(/case_claim: 5\b/);
    // Our own person is ours, not the customer's.
    const person = await owner("select 1 from person where id = $1", [made.customer.ours[0]?.id]);
    expect(person).toHaveLength(1);
    expect((await run(...args)).out).toMatch(/There is no such customer/);
  });

  it("is refused while the customer is not ended, or with another short name", async () => {
    const made = await newCase();
    const erase = (short: string) =>
      run("customer", made.customer.id, "--short", short, "--by", made.by);
    expect(await erase(made.customer.short)).toMatchObject({ status: 1 });
    expect((await erase(made.customer.short)).out).toMatch(/is active.*state: ended/s);
    await end(made);
    expect((await erase("ornek-baska")).out).toMatch(/not its short name/);
    expect((await rowsOf(made.customer.id)).customer).toBe(1);
  });
});

describe("what is typed wrong", () => {
  it.each<[string, string[]]>([
    ["nothing", []],
    ["nobody named", ["person", randomUUID(), "p1"]],
    ["a label that is none", ["person", randomUUID(), "Örnek", "--by", `ours:${randomUUID()}`]],
    ["somebody of the customer", ["customer", randomUUID(), "--by", `theirs:${randomUUID()}`]],
    [
      "a name of two letters",
      ["person", randomUUID(), "p1", "--name", "Ay", "--by", `ours:${randomUUID()}`],
    ],
  ])("%s", async (_, args) => {
    const { status, out } = await run(...args);
    expect(status).toBe(2);
    expect(out).toMatch(/usage/);
  });
});
