// A customer, its team and its cases in the database (src/data/customer/), signed in as hq_access. The team is the
// invented supplier team of test/fixtures/customer. Every test makes its own customer, so files may run side by side.

import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { readBack } from "../../../../scripts/lib/case-read.js";
import { createScratchDatabase } from "../../../../scripts/lib/db.js";
import { ensureLogins, loginUrls } from "../../../../scripts/lib/logins.js";
import { migrate } from "../../../../scripts/lib/migrate.js";
import type {
  ChecksFile,
  ClaimsFile,
  CustomerFile,
  ReadingFile,
  VersionFile,
} from "../../src/customer/forms.js";
import { checksFile, claimsFile, customerFile, readingFile } from "../../src/customer/forms.js";
import { customers, Refused } from "../../src/data/customer/index.js";
import { nodePool } from "../../src/platform/node.js";
import { FIXTURES, json, version as sampleVersion, yaml } from "../customer/sample.js";
import { ACCESS_URL, asOwner, inHq, OWNER_URL, unique } from "./support.js";

const pool = nodePool(ACCESS_URL, () => {});
/** The fixture's claims were read on this day. */
const NOW = new Date("2026-12-25T12:00:00Z");
const db = customers(pool, { now: () => NOW });

const owner = (sql: string, values: unknown[]) => asOwner(sql, values, true);
const count = async (sql: string, id: string) =>
  Number((await owner(`select count(*) as n from ${sql}`, [id]))[0]?.n);

/** The fixture's customer with ids, a short name and an e-mail of its own. */
function customerOf(): CustomerFile {
  const file = customerFile.parse(yaml(join(FIXTURES, "customer.yaml")));
  let text = JSON.stringify(file);
  for (const id of new Set(text.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g)))
    text = text.replaceAll(id, randomUUID());
  const mine = JSON.parse(text) as CustomerFile;
  mine.short = unique();
  for (const p of mine.ours) p.email = `${unique()}@example.com`;
  return mine;
}
const ours = (c: CustomerFile) => `ours:${c.ours[0]?.id}`;
const theirs = (c: CustomerFile) => `theirs:${c.people[0]?.id}`;
const productOf = (c: CustomerFile) => c.products[0]?.id ?? "";
const versionOf = (c: CustomerFile, change: (v: VersionFile) => void = () => {}) => {
  const v = sampleVersion();
  v.profile.customer = c.short;
  change(v);
  return v;
};
const claims = (change: (f: ClaimsFile) => void = () => {}): ClaimsFile => {
  const f = claimsFile.parse(json("claims.json"));
  change(f);
  return f;
};
const checks = (change: (f: ChecksFile) => void = () => {}): ChecksFile => {
  const f = checksFile.parse(json("checks.json"));
  change(f);
  return f;
};
const sha = () => randomUUID().replaceAll("-", "").repeat(2);
type Verdict = ChecksFile["checks"][0]["verdict"];
/** The checker's one verdict on these claims of a case, by their numbers. */
const verdict = (caseId: string, v: Verdict, ...numbers: number[]) =>
  db.addChecks({
    caseId,
    file: checks((f) => {
      f.checks = f.checks
        .slice(0, 1)
        .flatMap((c) => numbers.map((claim) => ({ ...c, claim, verdict: v })));
    }),
    sha256: sha(),
  });
const refusal = async (run: Promise<unknown>): Promise<string> => {
  const e = await run.then(
    () => null,
    (cause: unknown) => cause,
  );
  if (!(e instanceof Refused)) throw e ?? new Error("nothing was refused");
  return e.message;
};

async function withTeam(change?: (v: VersionFile) => void) {
  const customer = customerOf();
  await inHq(customer.ours);
  await db.load(customer, ours(customer));
  const team = await db.loadTeam({
    productId: productOf(customer),
    folder: "2026-12-25-1",
    version: versionOf(customer, change),
    who: ours(customer),
  });
  return { customer, team };
}
async function withCase(mode = "list", change?: (v: VersionFile) => void, name = "Örnek Ambalaj") {
  const { customer, team } = await withTeam(change);
  const opened = await db.openCase({
    productId: productOf(customer),
    mode,
    name,
    address: "https://ornek-ambalaj.example",
    who: ours(customer),
  });
  return { customer, team, caseId: opened.id };
}

describe("loading a customer", () => {
  it("puts in its row, short name, people, duties and products, and loads twice without a new line", async () => {
    const c = customerOf();
    await inHq(c.ours);
    const first = await db.load(c, ours(c));
    expect(first).toMatchObject({ id: c.id, changed: 6 });
    const lines = () => count("customer_log where customer_id = $1", c.id);
    const before = await lines();
    expect(before).toBe(6); // the customer, its short name, a person, two duties, a product
    expect(await db.load(c, ours(c))).toMatchObject({ changed: 0 });
    expect(await lines()).toBe(before);
  });

  it("the short name and the product's word change without a new id, and the old short name stays taken", async () => {
    const { customer, team } = await withTeam();
    const old = customer.short;
    const now = {
      ...customer,
      short: unique(),
      products: [{ ...customer.products[0], product: "ornek" }],
    };
    await db.load(now as CustomerFile, ours(customer));
    expect(await db.idOfShort(now.short)).toBe(customer.id);
    expect(await db.idOfShort(old)).toBe(customer.id);
    // A profile written before the change still belongs to this customer.
    const again = await db.loadTeam({
      productId: productOf(customer),
      folder: "2026-12-25-1",
      version: versionOf(customer),
      who: ours(customer),
    });
    expect(again).toEqual({ ...team, added: false });
    const other = { ...customerOf(), short: old };
    await inHq(other.ours);
    expect(await refusal(db.load(other, ours(other)))).toMatch(/short name.*taken/);
  });

  it("who answers for a topic changes: the old row ends, a new one starts", async () => {
    const c = customerOf();
    await inHq(c.ours);
    await db.load(c, ours(c));
    const person = {
      ...c.people[0],
      id: randomUUID(),
      name: "Örnek Yeni",
    } as CustomerFile["people"][0];
    const now: CustomerFile = {
      ...c,
      people: [...c.people, person],
      duties: c.duties.map((d) => (d.side === "theirs" ? { ...d, person: person.id } : d)),
    };
    await db.load(now, ours(c));
    const rows = await owner(
      "select their_person::text as id, until is null as open from customer_duty where customer_id = $1 and side = 'theirs' order by open",
      [c.id],
    );
    expect(rows).toEqual([
      { id: c.people[0]?.id, open: false },
      { id: person.id, open: true },
    ]);
  });

  it("our person's e-mail that HQ knows under another id is refused, with that id", async () => {
    const c = customerOf();
    await inHq(c.ours);
    await db.load(c, ours(c));
    const other = customerOf();
    if (other.ours[0] && c.ours[0]) other.ours[0].email = c.ours[0].email;
    expect(await refusal(db.load(other, ours(other)))).toContain(c.ours[0]?.id);
  });

  it("one of ours whom HQ does not know is refused, and nothing of the file is saved", async () => {
    const c = customerOf();
    const [known] = c.ours;
    if (!known) throw new Error("the sample has one of ours");
    await inHq([known]);
    const stranger = { id: randomUUID(), name: "Örnek Yabancı", email: `${unique()}@example.com` };
    const said = await refusal(db.load({ ...c, ours: [known, stranger] }, ours(c)));
    expect(said).toMatch(new RegExp(`ours ${stranger.id}: HQ does not know this person`));
    expect(said).not.toContain(stranger.email);
    expect(await count("person where id = $1", stranger.id)).toBe(0);
    expect(await count("customer where id = $1", c.id)).toBe(0);
  });

  it("takes the name of one of ours from the file, never their role or e-mail", async () => {
    const c = customerOf();
    const [one] = c.ours;
    if (!one) throw new Error("the sample has one of ours");
    await inHq([{ ...one, name: "kurucu" }]);
    const file = {
      ...c,
      ours: [{ ...one, name: "Örnek Kurucu", email: `${unique()}@example.com` }],
    };
    expect(await db.load(file, ours(c))).toMatchObject({ changed: 7 });
    const who = "select name, email, role from person where id = $1";
    const now = { name: "Örnek Kurucu", email: one.email, role: "engineer" };
    expect(await owner(who, [one.id])).toEqual([now]);
    // A file that is refused for anything else changes no name either.
    const wrong = {
      ...file,
      ours: [{ ...one, name: "Örnek Başka" }],
      short: (await withTeam()).customer.short,
    };
    expect(await refusal(db.load(wrong, ours(c)))).toMatch(/short name.*taken/);
    expect(await owner(who, [one.id])).toEqual([now]);
  });

  it("nobody named, or a person of another customer: refused, and nothing is written", async () => {
    const a = customerOf();
    const b = customerOf();
    await inHq([...a.ours, ...b.ours]);
    await db.load(b, ours(b));
    await expect(db.load(a, "")).rejects.toThrow();
    await expect(db.load(a, theirs(b))).rejects.toThrow();
    expect(await count("customer where id = $1", a.id)).toBe(0);
  });
});

describe("loading a team", () => {
  it("the same content twice is one version, a changed one is the next", async () => {
    const { customer, team } = await withTeam();
    expect(team).toMatchObject({ n: 1, added: true });
    const load = (change?: (v: VersionFile) => void) =>
      db.loadTeam({
        productId: productOf(customer),
        folder: "2026-12-26-1",
        version: versionOf(customer, change),
        who: ours(customer),
      });
    expect(await load()).toEqual({ ...team, added: false });
    expect(await load((v) => (v.team.limits.line = 65))).toMatchObject({ n: 2, added: true });
  });

  it("a profile of another customer, and another team on the same product, are refused", async () => {
    const { customer } = await withTeam();
    const load = (change: (v: VersionFile) => void) =>
      refusal(
        db.loadTeam({
          productId: productOf(customer),
          folder: "2026-12-26-1",
          version: versionOf(customer, change),
          who: ours(customer),
        }),
      );
    expect(await load((v) => (v.profile.customer = "ornek-baska"))).toMatch(/profile/);
    expect(
      await load((v) => {
        v.team.team = "ornek-baska";
        v.profile.team = "ornek-baska";
      }),
    ).toMatch(/another team/);
  });

  it("a version without a state or a mode that a case of this product has is refused", async () => {
    const { customer } = await withCase("watch");
    const load = (change: (v: VersionFile) => void) =>
      refusal(
        db.loadTeam({
          productId: productOf(customer),
          folder: "2026-12-26-1",
          version: versionOf(customer, change),
          who: ours(customer),
        }),
      );
    expect(
      await load((v) => {
        v.team.states = v.team.states.filter((s) => s.key !== "new");
      }),
    ).toMatch(/state "new"/);
    expect(
      await load((v) => {
        v.team.modes = v.team.modes.filter((m) => m.key !== "watch");
      }),
    ).toMatch(/mode "watch"/);
  });

  it("a product nobody has is refused", async () => {
    const c = customerOf();
    const v = versionOf(c);
    const load = db.loadTeam({
      productId: randomUUID(),
      folder: "2026-12-25-1",
      version: v,
      who: ours(c),
    });
    expect(await refusal(load)).toMatch(/no such product/);
  });
});

describe("opening a case", () => {
  it("stands in the file's first state, with its next step, its day and its owner", async () => {
    const { customer, caseId } = await withCase();
    expect(await db.stands(caseId)).toMatchObject({
      no: 1,
      state: "new",
      kind: "new",
      nextStep: "Kısa bakış yapılır",
      nextOn: "2026-12-28",
      owner: "agent:researcher",
      score: null,
    });
    expect(customer.id).toMatch(/-/);
  });

  it("a second case for the same site is refused, whatever page of it; one like it is asked about", async () => {
    const { customer } = await withCase();
    const open = (name: string, address: string | null, sameName = false) =>
      db.openCase({
        productId: productOf(customer),
        mode: "list",
        name,
        address,
        sameName,
        who: ours(customer),
      });
    for (const page of ["", "tr", "index.html", "?utm_source=x"])
      expect(await refusal(open("Başka", `http://www.Ornek-Ambalaj.example/${page}`))).toMatch(
        /site.*case 1/,
      );
    expect(await refusal(open("ÖRNEK AMBALAJ", null))).toMatch(/name.*case 1/);
    for (const [name, address] of [
      ["Örnek Ambalajcılık Sanayi", null],
      ["Başka", "https://shop.ornek-ambalaj.example"],
    ] as const)
      expect(await refusal(open(name, address))).toMatch(/like.*case 1[\s\S]*--same-name/);
    expect(await open("ÖRNEK AMBALAJ", null, true)).toMatchObject({ no: 2 });
    expect(await open("Başka", "https://shop.ornek-ambalaj.example", true)).toMatchObject({
      no: 3,
    });
    expect(await open("Örnek Cam", null)).toMatchObject({ no: 4 });
  });

  it("a mode, a field or a host the team does not know is refused", async () => {
    const { customer } = await withTeam();
    const open = (more: object) =>
      refusal(
        db.openCase({
          productId: productOf(customer),
          mode: "list",
          name: "Örnek Cam",
          address: null,
          who: ours(customer),
          ...more,
        }),
      );
    expect(await open({ mode: "x" })).toMatch(/no mode "x"/);
    expect(await open({ fields: { colour: "x" } })).toMatch(/no field "colour"/);
    expect(await open({ address: "https://instagram.com/ornek" })).toMatch(/closed to us/);
    expect(await open({ address: "ornek" })).toMatch(/not a web address/);
  });
});

describe("a researcher's hand-in", () => {
  it("saves the claims, gives the points and moves the case on", async () => {
    const { caseId } = await withCase();
    const s = await db.addClaims({ caseId, file: claims(), sha256: sha() });
    // steady 40 and recent_change 25 are proven; backup_plant 20 and our_share 15 are unknown.
    expect(s.score).toMatchObject({ n: 1, proven: 65, possible: 100, line: 60, outcome: "passed" });
    // Behind the points stand claims 2 and 3. Claim 1 only fills the file.
    expect(s.score).toMatchObject({ claims: 2, checked: 0 });
    expect(s).toMatchObject({ state: "reading", because: "passed", nextOn: "2026-12-28" });
    expect(s.numbers).toEqual({ a: 1, b: 2, c: 3, d: 4, e: 5 });
  });

  it("every row wrote its own line, and the work its time and cost", async () => {
    const { customer, caseId } = await withCase();
    await db.addClaims({ caseId, file: claims(), sha256: sha() });
    const lines = await owner(
      "select who, act, object, count(*)::int as n from customer_log where case_id = $1 group by 1, 2, 3 order by object, who",
      [caseId],
    );
    expect(lines).toEqual([
      { who: ours(customer), act: "added", object: "case", n: 1 },
      { who: "agent:researcher", act: "added", object: "claim", n: 5 },
      { who: "rule:score", act: "added", object: "score", n: 1 },
      { who: ours(customer), act: "added", object: "state", n: 1 },
      { who: "rule:flow", act: "added", object: "state", n: 1 },
      { who: "agent:researcher", act: "added", object: "tie", n: 1 },
      { who: "agent:researcher", act: "handed_in", object: "work", n: 1 },
    ]);
    const work = await owner(
      "select ms::int, cost_usd::float, ended_at from customer_log where case_id = $1 and object = 'work'",
      [caseId],
    );
    const ended_at = new Date("2026-12-25T10:12:00+03:00");
    expect(work).toEqual([{ ms: 720_000, cost_usd: 0, ended_at }]);
  });

  it("a second look with the same result gives a resting case a new day, a check does not", async () => {
    const { caseId } = await withCase();
    const under = claims((f) => {
      for (const x of f.signals) if (x.signal === "steady") x.answer = "none";
    });
    expect(await db.addClaims({ caseId, file: under, sha256: sha() })).toMatchObject({
      state: "later",
      nextOn: "2027-02-23",
    });
    const later = customers(pool, { now: () => new Date("2027-01-10T12:00:00Z") });
    expect(await later.addChecks({ caseId, file: checks(), sha256: sha() })).toMatchObject({
      state: "later",
      nextOn: "2027-02-23",
      stays: "same",
    });
    const again = await later.addClaims({ caseId, file: under, sha256: sha() });
    expect(again).toMatchObject({ state: "later", nextOn: "2027-03-12" });
    expect(again.stays).toBeUndefined();
  });

  it("the same file twice is refused, and nothing of it is saved", async () => {
    const { caseId } = await withCase();
    const once = { caseId, file: claims(), sha256: sha() };
    await db.addClaims(once);
    expect(await refusal(db.addClaims(once))).toMatch(/handed in already/);
    expect(await count("case_claim where case_id = $1", caseId)).toBe(5);
  });

  it("work that ended tomorrow is refused, on the customer's calendar, whoever hands it in", async () => {
    const { caseId } = await withCase();
    const work = { started_at: "2026-12-25T10:00:00+03:00", ended_at: "2026-12-25T21:00:00Z" };
    const later = <F extends { work: ClaimsFile["work"] }>(file: F) => ({
      ...{ caseId, sha256: sha() },
      file: { ...file, work: { ...file.work, ...work } },
    });
    const tomorrow = /ended on 2026-12-26, and today is 2026-12-25/;
    expect(await refusal(db.addClaims(later(claims())))).toMatch(tomorrow);
    await db.addClaims({ caseId, file: claims(), sha256: sha() });
    expect(await refusal(db.addChecks(later(checks())))).toMatch(tomorrow);
    const held = checks((f) => {
      for (const c of f.checks) c.verdict = "holds";
    });
    await db.addChecks({ caseId, file: held, sha256: sha() });
    const reading = readingFile.parse(json("reading.json"));
    expect(await refusal(db.addReading(later(reading)))).toMatch(tomorrow);
  });

  it("a checker's work that ended before it began is refused in words, in any time zone", async () => {
    const { caseId } = await withCase();
    await db.addClaims({ caseId, file: claims(), sha256: sha() });
    const file = checks((f) => {
      f.work.ended_at = "2026-12-25T11:00:00+04:00";
    });
    expect(await refusal(db.addChecks({ caseId, file, sha256: sha() }))).toMatch(/ended before/);
  });

  it("a file with a fault saves nothing", async () => {
    const { caseId } = await withCase();
    const bad = claims((f) => {
      const c = f.claims[0];
      if (c) c.question = "x";
    });
    expect(await refusal(db.addClaims({ caseId, file: bad, sha256: sha() }))).toMatch(
      /no question "x"/,
    );
    expect(await count("customer_log where case_id = $1 and object = 'work'", caseId)).toBe(0);
  });

  it("a name the case knows needs its label in the next file too, and the brand's own name doesn't", async () => {
    const { caseId } = await withCase();
    const quoted = claims().claims[0];
    const say = (text: string) => (f: ClaimsFile) =>
      Object.assign(f.claims[0] ?? {}, { ...quoted, text });
    const named = claims((f) =>
      Object.assign(f.claims[4] ?? {}, {
        ...quoted,
        key: "e",
        question: "buyer",
        value: "Örnek Kişioğlu",
      }),
    );
    await db.addClaims({ caseId, file: named, sha256: sha() });
    const again = (text: string) =>
      db.addClaims({ caseId, file: claims(say(text)), sha256: sha() });
    expect(await refusal(again("Örnek Kişioğlu tesisi büyüttü."))).toBe(
      'claim a: a person\'s name stands in it, so it needs their label: about_person "p1"',
    );
    await again("Örnek Ambalaj tesisi büyüttü.");
  });

  it("a finished file is taken only while the case is worked on", async () => {
    const { caseId } = await withCase();
    const file = claims((f) => (f.stage = "file"));
    expect(await refusal(db.addClaims({ caseId, file, sha256: sha() }))).toMatch(
      /not being worked on/,
    );
  });
});

/** A case whose quick look passed and whose finished file was handed in. */
async function withFile(mode = "list", change?: (f: ClaimsFile) => void) {
  const made = await withCase(mode);
  await db.addClaims({ caseId: made.caseId, file: claims(), sha256: sha() });
  const file = claims((f) => {
    f.stage = "file";
    change?.(f);
  });
  const s = await db.addClaims({ caseId: made.caseId, file, sha256: sha() });
  return { ...made, stands: s };
}
/** The checker's file for the three sourced claims of the second hand-in: numbers 6, 7 and 8. */
const second = (verdicts: Verdict[] = ["holds", "holds", "holds"]) =>
  checks((f) => {
    f.checks.forEach((c, i) => {
      c.claim = 6 + i;
      c.verdict = verdicts[i] ?? "holds";
    });
  });

describe("the checker", () => {
  it("a finished file waits for the last check, then asks for the decision", async () => {
    const { customer, caseId, stands } = await withFile();
    expect(stands).toMatchObject({
      state: "reading",
      stays: "unchecked",
      score: { claims: 2, checked: 0 },
    });
    const two = second();
    two.checks.pop();
    expect(await db.addChecks({ caseId, file: two, sha256: sha() })).toMatchObject({
      state: "reading",
      score: { checked: 1 },
    });
    const last = checks((f) => {
      f.checks = f.checks.slice(2).map((c) => ({ ...c, claim: 8, verdict: "holds" }));
    });
    expect(await db.addChecks({ caseId, file: last, sha256: sha() })).toMatchObject({
      state: "to_decide",
      asksFor: "decision",
      owner: theirs(customer),
      score: { claims: 2, checked: 2, proven: 65 },
    });
  });

  it("a claim that does not hold gives its place back to the one before it, and that one is checked too", async () => {
    const { caseId } = await withFile();
    const s = await db.addChecks({
      caseId,
      file: second(["holds", "holds", "does_not_hold"]),
      sha256: sha(),
    });
    // steady rests on claim 3 of the quick look again, which nobody has checked.
    expect(s).toMatchObject({
      ...{ state: "reading", stays: "unchecked" },
      score: { proven: 65, claims: 2, checked: 1 },
    });
    expect(await verdict(caseId, "holds", 3)).toMatchObject({ state: "to_decide" });
  });

  it("a claim that does not hold takes its points away, and the case goes where the new score leads", async () => {
    const { caseId } = await withFile();
    await db.addChecks({
      caseId,
      file: second(["holds", "holds", "does_not_hold"]),
      sha256: sha(),
    });
    // steady rested on claim 8, and on claim 3 before it.
    expect(await verdict(caseId, "does_not_hold", 3)).toMatchObject({
      state: "later",
      score: { proven: 25, possible: 100, outcome: "under_line" },
    });
    const held = await owner(
      `select a.said, a.answer, a.held_back from case_score_answer a join case_score z on z.id = a.score_id
        where z.case_id = $1 and a.key = 'steady' order by z.n desc limit 1`,
      [caseId],
    );
    expect(held).toEqual([{ said: "full", answer: "unknown", held_back: "failed_check" }]);
  });

  it("the model that wrote a claim cannot check it, and what nobody found has nothing to check", async () => {
    const { caseId } = await withFile();
    const same = second();
    same.by.model = claims().by.model;
    expect(await refusal(db.addChecks({ caseId, file: same, sha256: sha() }))).toMatch(
      /same model/,
    );
    const unknown = checks((f) => {
      f.checks = f.checks.slice(0, 1).map((c) => ({ ...c, claim: 4 }));
    });
    expect(await refusal(db.addChecks({ caseId, file: unknown, sha256: sha() }))).toMatch(
      /claim 4.*unknown/,
    );
    const none = checks((f) => {
      f.checks = f.checks.slice(0, 1).map((c) => ({ ...c, claim: 99 }));
    });
    expect(await refusal(db.addChecks({ caseId, file: none, sha256: sha() }))).toMatch(
      /no claim 99/,
    );
  });

  it("a guess is checked against what it rests on: it holds or it does not, and no page is missing", async () => {
    const { caseId } = await withFile();
    const guess = (verdict: "holds" | "does_not_hold" | "cannot_open", claim = 5) =>
      checks((f) => {
        f.checks = [{ claim, verdict, saw: "Dayandığı cümlede satın alma geçmiyor." }];
      });
    const add = (verdict: Parameters<typeof guess>[0]) =>
      db.addChecks({ caseId, file: guess(verdict), sha256: sha() });
    expect(await refusal(add("cannot_open"))).toMatch(
      /claim 5: it is a guess and has no page to open: it holds or it does not/,
    );
    const alone = await withFile("list", (f) => (f.ties = []));
    expect(
      await refusal(
        db.addChecks({ caseId: alone.caseId, file: guess("holds", 10), sha256: sha() }),
      ),
    ).toMatch(/claim 10: it is a guess that names no claim it rests on, so nothing can check it/);
    const before = await db.stands(caseId);
    const after = await add("does_not_hold");
    expect(after.score).toMatchObject({
      proven: before.score?.proven,
      possible: before.score?.possible,
    });
    expect(after.state).toBe(before.state);
  });
});

describe("the customer's one answer", () => {
  const short = (f: ClaimsFile) => {
    for (const s of f.signals) if (s.signal === "steady") s.answer = "half";
  };
  /** 20 proven for steady, 25 for the change: 45, and the customer's 15 bring it to 60. */
  async function waiting() {
    const made = await withCase();
    const s = await db.addClaims({ caseId: made.caseId, file: claims(short), sha256: sha() });
    expect(s).toMatchObject({ state: "need_answer", score: { proven: 45, asks: "our_share" } });
    return made;
  }

  it("is a claim of the person who gave it, and the case goes on", async () => {
    const { customer, caseId } = await waiting();
    const s = await db.answer({ caseId, key: "our_share", answer: "full", who: theirs(customer) });
    expect(s).toMatchObject({
      state: "reading",
      score: { proven: 60, outcome: "passed", test: false },
    });
    const row = await owner(
      "select who, text, value, test, model from case_claim where case_id = $1 and no = 6",
      [caseId],
    );
    expect(row).toEqual([
      {
        who: theirs(customer),
        text: "Dörtte birden fazla",
        value: "full",
        test: false,
        model: null,
      },
    ]);
  });

  it("a test answer marks the claim and the score", async () => {
    const { customer, caseId } = await waiting();
    const s = await db.answer({
      caseId,
      key: "our_share",
      answer: "full",
      test: true,
      who: ours(customer),
    });
    expect(s.score).toMatchObject({ proven: 60, test: true });
  });

  it("stays when the researcher later hands in unknown for it", async () => {
    const { customer, caseId } = await waiting();
    await db.answer({ caseId, key: "our_share", answer: "full", who: theirs(customer) });
    const file = claims((f) => {
      short(f);
      f.stage = "file";
    });
    const s = await db.addClaims({ caseId, file, sha256: sha() });
    expect(s.score).toMatchObject({ proven: 60, outcome: "passed" });
  });

  it("what nobody asks the customer, and an answer the signal has not, are refused", async () => {
    const { customer, caseId } = await waiting();
    const answer = (key: string, said: "half" | "full") =>
      refusal(db.answer({ caseId, key, answer: said, who: theirs(customer) }));
    expect(await answer("steady", "full")).toMatch(/no question to the customer/);
    expect(await answer("our_share", "half")).toMatch(/no half/);
    expect(await answer("x", "full")).toMatch(/no signal or active stop rule "x"/);
  });

  it("a half that only an agent can say is refused, and full or none is taken", async () => {
    const { customer, caseId } = await withCase("list", (v) => {
      for (const s of v.team.score.flatMap((p) => p.signals))
        if (s.key === "steady" && s.half) {
          s.customer_question = "Ödemelerinde gecikme gördünüz mü?";
          s.half.agent_only = true;
        }
    });
    await db.addClaims({ caseId, file: claims(), sha256: sha() });
    const answer = (said: "half" | "none") =>
      db.answer({ caseId, key: "steady", answer: said, who: theirs(customer) });
    expect(await refusal(answer("half"))).toMatch(/what an agent says that couldn't look/);
    expect((await answer("none")).score).toMatchObject({ proven: 25 });
  });

  it("a no takes the points along that hang on it, also after the day of the event was put right", async () => {
    const { customer, caseId } = await withCase("list", (v) => {
      for (const s of v.team.score.flatMap((p) => p.signals))
        if (s.key === "recent_change") s.falls_with = "our_share";
      for (const q of v.team.questions) if (q.key === "changed") q.feeds.push("our_share");
    });
    const rise = claims((f) => {
      for (const s of f.signals) if (s.signal === "our_share") s.claims = ["b"];
    });
    const before = await db.addClaims({ caseId, file: rise, sha256: sha() });
    const none = { caseId, key: "our_share", answer: "none", who: theirs(customer) } as const;
    const after = await db.answer(none);
    expect([before.score?.proven, after.score?.proven]).toEqual([65, 40]);
    const lineNow = () =>
      owner(
        `select a.said, a.answer, a.held_back, a.proven, a.possible from case_score_answer a join case_score s on s.id = a.score_id
          where a.case_id = $1 and a.key = 'recent_change' order by s.n desc limit 1`,
        [caseId],
      );
    const fell = { said: "full", answer: "unknown", held_back: "fell_with" };
    expect(await lineNow()).toEqual([{ ...fell, proven: 0, possible: 25 }]);
    // The researcher finds the right day and answers again with it. It is still the event they spoke of.
    const again = claims((f) => {
      f.claims = f.claims
        .filter((c) => c.key === "b")
        .map((c) => ({ ...c, happened_on: "2026-11-28" }));
      f.ties = [{ from: "b", to: 2, kind: "corrects" }];
      f.signals = f.signals.filter((s) => s.signal === "recent_change");
      f.stops = [];
    });
    await db.addClaims({ caseId, file: again, sha256: sha() });
    expect(await lineNow()).toEqual([{ ...fell, proven: 0, possible: 25 }]);
  });
});

describe("a stop rule", () => {
  const broke = (f: ClaimsFile) => {
    for (const s of f.stops) s.answer = "yes";
  };

  it("closes the case with the rule and the claim behind it", async () => {
    const { caseId } = await withCase("list");
    const s = await db.addClaims({ caseId, file: claims(broke), sha256: sha() });
    expect(s).toMatchObject({
      state: "closed",
      because: "stopped",
      result: "stopped",
      resultKind: "stopped",
      stopRule: "bankrupt",
      stopClaim: 3,
      nextStep: null,
    });
  });

  it("opens the case again when the checker turns that claim down", async () => {
    const { caseId } = await withCase("list");
    await db.addClaims({ caseId, file: claims(broke), sha256: sha() });
    const file = checks((f) => {
      f.checks = f.checks.slice(0, 1).map((c) => ({ ...c, claim: 3, verdict: "does_not_hold" }));
    });
    expect(await db.addChecks({ caseId, file, sha256: sha() })).toMatchObject({
      state: "later",
      because: "under_line",
      score: { proven: 25 },
    });
  });

  it("stays closed when one of two claims falls, and then names the one that still stands", async () => {
    const { caseId } = await withCase("list");
    const file = claims((f) => {
      broke(f);
      for (const c of f.claims.filter((x) => x.key === "c")) f.claims.push({ ...c, key: "f" });
      for (const s of f.stops) s.claims = ["c", "f"];
    });
    expect(await db.addClaims({ caseId, file, sha256: sha() })).toMatchObject({ stopClaim: 3 });
    const fell = checks((f) => {
      f.checks = f.checks.slice(0, 1).map((c) => ({ ...c, claim: 3, verdict: "does_not_hold" }));
    });
    expect(await db.addChecks({ caseId, file: fell, sha256: sha() })).toMatchObject({
      state: "closed",
      because: "stopped",
      stopRule: "bankrupt",
      stopClaim: 6,
    });
  });

  it("an unknown one does not hold the case up, and is told with the score", async () => {
    const { caseId } = await withCase("list");
    const unknown = claims((f) => {
      f.stops = [];
    });
    expect(await db.addClaims({ caseId, file: unknown, sha256: sha() })).toMatchObject({
      state: "reading",
      score: { unknownRules: [{ rule: "bankrupt", said: "unknown", heldBack: null }] },
    });
    // The rule was answered with "no", and the claim behind it falls.
    const second = await withCase("list");
    await db.addClaims({ caseId: second.caseId, file: claims(), sha256: sha() });
    expect((await db.stands(second.caseId)).score?.unknownRules).toEqual([]);
    const fell = checks((f) => {
      f.checks = f.checks.slice(0, 1).map((c) => ({ ...c, claim: 3, verdict: "does_not_hold" }));
    });
    expect(
      (await db.addChecks({ caseId: second.caseId, file: fell, sha256: sha() })).score,
    ).toMatchObject({
      unknownRules: [{ rule: "bankrupt", said: "no", heldBack: "failed_check" }],
    });
  });

  it("only asks where the mode says so, and the person decides", async () => {
    const { customer, caseId } = await withCase("one");
    const s = await db.addClaims({ caseId, file: claims(broke), sha256: sha() });
    expect(s).toMatchObject({ state: "need_answer", score: { asks: "bankrupt" } });
    const no = await db.answer({
      caseId,
      key: "bankrupt",
      answer: "no",
      text: "Karar bozuldu, devam.",
      who: theirs(customer),
    });
    expect(no).toMatchObject({ state: "reading" });
  });
});

describe("a person who doesn't know", () => {
  const broke = (f: ClaimsFile) => {
    for (const s of f.stops) s.answer = "yes";
  };
  const unsure = (caseId: string, key: string, who: string) =>
    db.answer({ caseId, key, answer: "unknown", text: "Bilmiyorum.", who });

  it("leaves a proven stop rule where it is: it doesn't pass, and it can't be moved to a decision", async () => {
    const { customer, caseId } = await withCase("one");
    await db.addClaims({ caseId, file: claims(broke), sha256: sha() });
    await verdict(caseId, "holds", 1, 2, 3);
    const s = await unsure(caseId, "bankrupt", theirs(customer));
    expect(s).toMatchObject({
      state: "need_answer",
      score: { outcome: "one_answer", asks: "bankrupt", unknownRules: [] },
    });
    const to = (state: string) => refusal(db.move({ caseId, who: ours(customer), to: state }));
    expect(await to("to_decide")).toMatch(
      /stop rule "bankrupt" holds.*somebody who knows.*pnpm case:answer.*close it/s,
    );
    // More work may still show that it is wrong, and somebody else may know.
    const no = { caseId, key: "bankrupt", answer: "no", text: "Karar bozuldu." } as const;
    expect(await db.answer({ ...no, who: ours(customer) })).toMatchObject({ state: "reading" });
    expect(
      await db.move({ caseId, who: ours(customer), to: "to_decide" }).then((x) => x.state),
    ).toBe("to_decide");
  });

  it("closes nobody's fact: a proof that comes later still stops the case and still brings its points", async () => {
    const { customer, caseId } = await withCase("list");
    await unsure(caseId, "bankrupt", theirs(customer));
    await unsure(caseId, "our_share", theirs(customer));
    const file = claims(broke);
    expect(await db.addClaims({ caseId, file, sha256: sha() })).toMatchObject({
      ...{ state: "closed", stopRule: "bankrupt", because: "stopped" },
      // Two answers came before it.
      stopClaim: 5,
    });
    // A signal: nobody knew, then a page proves it.
    const plant = await withCase("list", (v) => {
      for (const s of v.team.score.flatMap((p) => p.signals))
        if (s.key === "backup_plant") s.customer_question = "Yedek tesisi var mı?";
    });
    await unsure(plant.caseId, "backup_plant", theirs(plant.customer));
    const found = claims((f) => {
      const [a, , , d] = f.claims;
      Object.assign(d ?? {}, { ...a, key: "d", question: "second_plant", text: "İki tesisi var." });
      for (const s of f.signals) if (s.signal === "backup_plant") s.answer = "full";
    });
    const s = await db.addClaims({ caseId: plant.caseId, file: found, sha256: sha() });
    expect(s.score).toMatchObject({ proven: 85 });
  });

  it("does not let a name close to one on the list go on", async () => {
    const { customer, caseId } = await withCase("list", undefined, "Örnek Teneke Sanayi");
    await db.addClaims({ caseId, file: claims(), sha256: sha() });
    expect(await unsure(caseId, "never_contact", theirs(customer))).toMatchObject({
      ...{ state: "need_answer", score: { asks: "never_contact" } },
    });
    await verdict(caseId, "holds", 1, 2, 3);
    for (const to of ["reading", "to_decide"])
      expect(await refusal(db.move({ caseId, who: ours(customer), to }))).toMatch(/close to it/);
  });
});

describe("a stop rule answered from the customer's list", () => {
  it("closes a case whose name is on it, without a claim, and opens it when the name is off the list", async () => {
    const { customer, caseId } = await withCase("list", undefined, "ÖRNEK TENEKE");
    expect(await db.addClaims({ caseId, file: claims(), sha256: sha() })).toMatchObject({
      ...{ state: "closed", because: "stopped", result: "stopped" },
      ...{ stopRule: "never_contact", stopClaim: null },
    });
    await db.loadTeam({
      productId: productOf(customer),
      folder: "2026-12-26-1",
      version: versionOf(customer, (v) => {
        v.profile.never_contact = [];
      }),
      who: ours(customer),
    });
    const check = checks((f) => {
      f.checks = f.checks.slice(0, 1).map((c) => ({ ...c, claim: 1, verdict: "holds" }));
    });
    expect(await db.addChecks({ caseId, file: check, sha256: sha() })).toMatchObject({
      ...{ state: "reading", stopRule: null },
    });
    const why = await owner(
      `select a.why from case_score_answer a join case_score z on z.id = a.score_id
        where z.case_id = $1 and a.key = 'never_contact' order by z.n`,
      [caseId],
    );
    expect(why).toEqual([
      { why: "Aranmayacaklar listenize bakıldı (25.12.2026): “Örnek Teneke” orada." },
      { why: "Aranmayacaklar listenize bakıldı (26.12.2026): liste boş." },
    ]);
  });

  it("asks the customer about a similar name, and their answer decides", async () => {
    const { customer, caseId } = await withCase("list", undefined, "Örnek Teneke Sanayi");
    expect(await db.addClaims({ caseId, file: claims(), sha256: sha() })).toMatchObject({
      state: "need_answer",
      // It is the question itself, so it is not told a second time.
      score: { asks: "never_contact", unknownRules: [] },
    });
    const no = { caseId, key: "never_contact", answer: "no", text: "O başka bir şirket." } as const;
    expect(await db.answer({ ...no, who: theirs(customer) })).toMatchObject({ state: "reading" });
  });

  it("finds the owner that research named", async () => {
    const { caseId } = await withCase("list");
    const file = claims((f) => Object.assign(f.claims[0] ?? {}, { value: "Örnek Teneke" }));
    expect(await db.addClaims({ caseId, file, sha256: sha() })).toMatchObject({
      stopRule: "never_contact",
    });
  });

  it("holds a person's move too: the list of today counts, not the one of the last score", async () => {
    const { customer, caseId } = await withCase("list");
    await db.addClaims({ caseId, file: claims(), sha256: sha() });
    const by = { caseId, who: ours(customer) };
    await db.move({ ...by, to: "later" });
    // This morning somebody puts names on the list. No score is made for it.
    const listed = (day: string, ...names: string[]) =>
      db.loadTeam({
        productId: productOf(customer),
        folder: `2026-12-${day}-1`,
        version: versionOf(customer, (v) => {
          v.profile.never_contact = names.map((name) => ({ name }));
        }),
        who: ours(customer),
      });
    await listed("26", "Örnek Ambalaj");
    const refused = await refusal(db.move({ ...by, to: "reading" }));
    expect(refused).toMatch(/never_contact.*26\.12\.2026|never_contact.*2026-12-26/);
    expect(refused).not.toMatch(/Örnek/);
    // Aside and closed are always open.
    expect(await db.move({ ...by, to: "later" })).toMatchObject({ state: "later" });

    await listed("27", "Örnek Ambalaj Sanayi");
    expect(await refusal(db.move({ ...by, to: "reading" }))).toMatch(
      /close to it.*pnpm case:answer/s,
    );
    // Asking is the way out, so it stays open.
    expect(await db.move({ ...by, to: "need_answer" })).toMatchObject({ state: "need_answer" });
    const no = { caseId, key: "never_contact", answer: "no", text: "Başka bir şirket." } as const;
    await db.answer({ ...no, who: theirs(customer) });
    await db.move({ ...by, to: "later" });
    expect(await db.move({ ...by, to: "reading" })).toMatchObject({ state: "reading" });
  });

  it("an agent's own answer to it is refused", async () => {
    const { caseId } = await withCase("list");
    const file = claims((f) => {
      f.stops.push({ rule: "never_contact", answer: "no", claims: [], why: "Liste boş." });
    });
    expect(await refusal(db.addClaims({ caseId, file, sha256: sha() }))).toMatch(
      /never_contact.*customer's list/,
    );
  });
});

describe("a later hand-in", () => {
  it("ties its claim to one that is in the case already, by its number", async () => {
    const { caseId } = await withCase();
    await db.addClaims({ caseId, file: claims(), sha256: sha() });
    const again = claims((f) => {
      f.ties = [{ from: "a", to: 1, kind: "corrects" }];
    });
    await db.addClaims({ caseId, file: again, sha256: sha() });
    const ties = await owner(
      `select f.no as "from", t.no as "to", x.kind from case_claim_tie x join case_claim f on f.id = x.from_claim
         join case_claim t on t.id = x.to_claim where x.case_id = $1 and x.kind = 'corrects'`,
      [caseId],
    );
    expect(ties).toEqual([{ from: 6, to: 1, kind: "corrects" }]);
    const none = claims((f) => {
      f.ties = [{ from: "a", to: 99, kind: "corrects" }];
    });
    expect(await refusal(db.addClaims({ caseId, file: none, sha256: sha() }))).toMatch(
      /no claim 99 in this case/,
    );
  });
});

describe("a corrected fact", () => {
  /** A file that says one thing: the claim with this key, changed, in the place of the case's claim "of". */
  const correction = (key: string, of: number, change: (c: ClaimsFile["claims"][number]) => void) =>
    claims((f) => {
      f.claims = f.claims.filter((c) => c.key === key);
      for (const c of f.claims) change(c);
      f.ties = [{ from: key, to: of, kind: "corrects" }];
      f.signals = [];
      f.stops = [];
    });
  const answersOf = (caseId: string) =>
    owner(
      `select a.key, a.said, a.answer, a.held_back, a.proven from case_score_answer a join case_score s on s.id = a.score_id
        where a.case_id = $1 and a.key = 'recent_change' order by s.n`,
      [caseId],
    );

  it("takes its points along until the signal is answered again, or until the correction falls", async () => {
    const { caseId } = await withCase();
    const first = await db.addClaims({ caseId, file: claims(), sha256: sha() });
    expect(first.score).toMatchObject({ proven: 65, outcome: "passed" });
    const file = correction("b", 2, (c) => {
      Object.assign(c, { text: "Zam başka bir üründeydi.", event: null, happened_on: null });
    });
    const after = await db.addClaims({ caseId, file, sha256: sha() });
    expect(after.score).toMatchObject({ proven: 40, possible: 100 });
    const said = { key: "recent_change", said: "full" };
    expect(await answersOf(caseId)).toEqual([
      { ...said, answer: "full", held_back: null, proven: 25 },
      { ...said, answer: "unknown", held_back: "replaced", proven: 0 },
    ]);
    // The page of the correction says something else: the old fact stands again, with its points.
    expect((await verdict(caseId, "does_not_hold", 6)).score).toMatchObject({ proven: 65 });
    expect((await answersOf(caseId)).at(-1)).toEqual({
      ...{ ...said, answer: "full" },
      ...{ held_back: null, proven: 25 },
    });
    // Another one, and it holds: gone, until somebody answers again.
    await db.addClaims({ caseId, file, sha256: sha() });
    expect((await verdict(caseId, "holds", 7)).score).toMatchObject({ proven: 40 });
    const again = await db.addClaims({ caseId, file: claims(), sha256: sha() });
    expect(again.score).toMatchObject({ proven: 65, outcome: "passed" });
  });

  it("counts for a stop rule beside its correction, until the correction holds", async () => {
    const { customer, caseId } = await withCase("one");
    const broke = claims((f) => {
      for (const s of f.stops) s.answer = "yes";
    });
    await db.addClaims({ caseId, file: broke, sha256: sha() });
    await verdict(caseId, "holds", 1, 2, 3);
    const file = correction("c", 3, (c) => {
      c.text = "Karar başka bir şirket hakkında.";
    });
    const still = { state: "need_answer", score: { asks: "bankrupt" } };
    expect(await db.addClaims({ caseId, file, sha256: sha() })).toMatchObject(still);
    const decide = () =>
      refusal(db.move({ caseId, who: ours(customer), to: "to_decide" }).then(() => {}));
    expect(await decide()).toMatch(/6 not checked|not checked|stop rule "bankrupt" holds/);
    expect(await verdict(caseId, "cannot_open", 6)).toMatchObject(still);
    expect(await verdict(caseId, "does_not_hold", 6)).toMatchObject(still);
    expect(await decide()).toMatch(/stop rule "bankrupt" holds/);
    const held = await verdict(caseId, "holds", 6);
    expect(held.score?.asks).not.toBe("bankrupt");
    expect(held.score?.unknownRules).toMatchObject([{ rule: "bankrupt", heldBack: "replaced" }]);
  });

  it("gives way to no second look that found nothing", async () => {
    const { caseId } = await withCase("one");
    const named = claims((f) => {
      for (const c of f.claims) if (c.key === "a") c.value = "Örnek Teneke";
      for (const s of f.stops) s.answer = "yes";
    });
    await db.addClaims({ caseId, file: named, sha256: sha() });
    await verdict(caseId, "holds", 1, 2, 3);
    const nothing = claims((f) => {
      const none = f.claims.filter((c) => c.mark === "unknown");
      f.claims = ["owner", "trouble"].flatMap((question) =>
        none.map((c) => ({ ...c, key: question, question, text: "Sayfa açılmadı." })),
      );
      const said = { answer: "unknown" as const, claims: ["trouble"], why: "Sayfa açılmadı." };
      Object.assign(f, { ties: [], signals: [], stops: [{ rule: "bankrupt", ...said }] });
    });
    const s = await db.addClaims({ caseId, file: nothing, sha256: sha() });
    expect(s).toMatchObject({ state: "need_answer", score: { asks: "bankrupt", proven: 65 } });
    const line = await owner(
      `select a.why from case_score_answer a join case_score z on z.id = a.score_id
        where z.case_id = $1 and a.key = 'never_contact' order by z.n desc limit 1`,
      [caseId],
    );
    expect(line[0]?.why).toMatch(/“Örnek Teneke” orada/);
  });

  it("takes the name along that stood on the customer's list, once it holds", async () => {
    const { caseId } = await withCase("one");
    const named = claims((f) => {
      for (const c of f.claims) if (c.key === "a") c.value = "Örnek Teneke";
    });
    expect((await db.addClaims({ caseId, file: named, sha256: sha() })).score?.asks).toBe(
      "never_contact",
    );
    const file = correction("a", 1, (c) => {
      c.value = "Örnek Holding";
    });
    // Nobody has checked it yet, so both names are looked for.
    expect((await db.addClaims({ caseId, file, sha256: sha() })).score?.asks).toBe("never_contact");
    expect((await verdict(caseId, "does_not_hold", 6)).score?.asks).toBe("never_contact");
    await db.addClaims({ caseId, file, sha256: sha() });
    expect((await verdict(caseId, "holds", 7)).score?.asks).not.toBe("never_contact");
  });

  it("is never what a person said, when an agent wants to correct it", async () => {
    const { customer, caseId } = await withCase();
    await db.addClaims({ caseId, file: claims(), sha256: sha() });
    const who = theirs(customer);
    await db.answer({ caseId, key: "our_share", answer: "full", text: "Yarısı bizim.", who });
    const file = correction("a", 6, () => {});
    expect(await refusal(db.addClaims({ caseId, file, sha256: sha() }))).toMatch(
      /ties: a person said claim 6, so no agent corrects it/,
    );
  });
});

describe("the writer's file", () => {
  /** The fixture's lines rest on 1, 2 and 3: here on the same claims of the finished file, 6, 7 and 8. */
  const reading = (change: (f: ReadingFile) => void = () => {}): ReadingFile => {
    const f = readingFile.parse(json("reading.json"));
    for (const l of f.lines) l.claims = l.claims.map((no) => no + 5);
    change(f);
    return f;
  };
  const checkedCase = async (verdicts?: Parameters<typeof second>[0]) => {
    const made = await withFile();
    await db.addChecks({ caseId: made.caseId, file: second(verdicts), sha256: sha() });
    return made;
  };

  it("is saved as guesses that rest on their claims. No point and no state changes", async () => {
    const { caseId } = await checkedCase();
    const before = await db.stands(caseId);
    const { numbers, without, ...stands } = await db.addReading({
      ...{ caseId, sha256: sha() },
      file: reading((f) => Object.assign(f.lines[2] ?? {}, { profile: ["main-goods"] })),
    });
    expect(stands).toEqual(before);
    const from = await owner(
      "select no, profile_lines from case_claim where case_id = $1 and profile_lines is not null",
      [caseId],
    );
    expect(from).toEqual([{ no: 13, profile_lines: ["main-goods"] }]);
    expect(numbers).toEqual({ idea: 11, first_words: 12, who: 13 });
    expect(without).toEqual(["now", "money"]);
    const rows = await owner(
      `select c.question, c.mark, c.who, c.model, array_agg(b.no order by b.no) as on
         from case_claim c join case_claim_tie t on t.from_claim = c.id and t.kind = 'rests_on'
         join case_claim b on b.id = t.to_claim
        where c.case_id = $1 and c.no > 10 group by c.id order by c.no`,
      [caseId],
    );
    const by = { mark: "guess", who: "agent:writer", model: "ornek-model-a" };
    expect(rows).toEqual([
      { question: "reading_idea", ...by, on: [7, 8] },
      { question: "reading_first_words", ...by, on: [7] },
      { question: "reading_who", ...by, on: [6] },
    ]);
  });

  it("its lines are checked like any guess, and that moves no point and no state", async () => {
    const { caseId } = await checkedCase();
    await db.addReading({ caseId, file: reading(), sha256: sha() });
    const before = await db.stands(caseId);
    const looked = checks((f) => {
      f.checks = [
        { claim: 11, verdict: "does_not_hold", saw: "Dayandığı cümlelerin hiçbirinde ay yok." },
        { claim: 12, verdict: "holds", saw: "Fiyat artışı dayandığı cümlede var." },
      ];
    });
    const after = await db.addChecks({ caseId, file: looked, sha256: sha() });
    expect(after.state).toBe(before.state);
    expect(after.score).toMatchObject({
      proven: before.score?.proven,
      possible: before.score?.possible,
      outcome: before.score?.outcome,
    });
    expect(await count("case_claim_check where case_id = $1", caseId)).toBeGreaterThan(2);
  });

  it("waits for the check, and a line on a claim that fell or was replaced is refused", async () => {
    const { caseId } = await withFile();
    const add = (change?: (f: ReadingFile) => void) =>
      db.addReading({ caseId, file: reading(change), sha256: sha() });
    expect(await refusal(add())).toMatch(/idea: claim 7 does not stand: nobody has checked it/);
    await db.addChecks({
      ...{ caseId, file: second(["holds", "holds", "does_not_hold"]), sha256: sha() },
    });
    const old = (f: ReadingFile) => (f.lines = f.lines.map((l) => ({ ...l, claims: [2] })));
    expect(await refusal(add())).toMatch(/idea: claim 8 does not stand: it fell in its check/);
    expect(await refusal(add(old))).toMatch(/claim 2 does not stand: a later claim took its place/);
    expect(await count("case_claim where case_id = $1", caseId)).toBe(10);
  });

  it.each(["does_not_hold", "cannot_open"] as const)(
    "a new line on a guess is refused when the checker says %s to the guess's own ground",
    async (now) => {
      const { caseId } = await withCase();
      await db.addClaims({ caseId, file: claims(), sha256: sha() });
      const onGuess = reading(
        (f) => (f.lines = f.lines.slice(0, 1).map((l) => ({ ...l, claims: [2, 5] }))),
      );
      const add = () => db.addReading({ caseId, file: onGuess, sha256: sha() });
      await verdict(caseId, "holds", 2, 3, 5);
      const gone = /idea: claim 5 does not stand: something it rests on doesn't stand/;
      // The ground of the guess is claim 1, and nobody has checked that one yet.
      expect(await refusal(add())).toMatch(gone);
      await verdict(caseId, "holds", 1);
      await add();
      await verdict(caseId, now, 1);
      expect(await refusal(add())).toMatch(gone);
    },
  );

  it("the same file twice, and a closed case, are refused", async () => {
    const { customer, caseId } = await checkedCase();
    const same = { caseId, file: reading(), sha256: sha() };
    await db.addReading(same);
    expect(await refusal(db.addReading(same))).toMatch(/handed in already/);
    await db.move({ caseId, to: "closed", result: "kept", who: ours(customer) });
    expect(await refusal(db.addReading({ ...same, sha256: sha() }))).toMatch(/closed/);
  });
});

describe("whose file it is", () => {
  const site = "https://ornek-cam.example/hakkimizda";
  const other = (file: { case: string }) => (file.case = "https://ornek-cam.example");
  const reading = () => readingFile.parse(json("reading.json"));

  it("a file that names another case is refused, whoever wrote it, and nothing of it is saved", async () => {
    const { caseId } = await withFile();
    const lines = () => count("customer_log where case_id = $1", caseId);
    const before = await lines();
    const sent = { caseId, sha256: sha() };
    const ofAnother = /another case/;
    expect(await refusal(db.addClaims({ ...sent, file: claims(other) }))).toMatch(ofAnother);
    expect(await refusal(db.addChecks({ ...sent, file: checks(other) }))).toMatch(ofAnother);
    const theirs = reading();
    other(theirs);
    expect(await refusal(db.addReading({ ...sent, file: theirs }))).toMatch(ofAnother);
    expect(await lines()).toBe(before);
  });

  it("any page of the case's site will do, and its name where it has no site", async () => {
    const { customer } = await withTeam();
    const opened = { productId: productOf(customer), mode: "list", who: ours(customer) };
    const cam = await db.openCase({ ...opened, name: "Örnek Cam", address: site });
    const page = claims((f) => (f.case = "http://www.ornek-cam.example/"));
    await db.addClaims({ caseId: cam.id, file: page, sha256: sha() });

    const boya = await db.openCase({ ...opened, name: "Örnek Boya", address: null });
    const named = (name: string) => claims((f) => (f.case = name));
    const add = (name: string) =>
      db.addClaims({ caseId: boya.id, file: named(name), sha256: sha() });
    expect(await refusal(add("Örnek Cam"))).toMatch(/another case/);
    expect(await refusal(add("https://ornek-boya.example"))).toMatch(/another case/);
    await add("örnek boya");
  });

  it("one checker's file says one thing about a claim", async () => {
    const { caseId } = await withFile();
    const twice = checks((f) => {
      const [first] = f.checks;
      if (first) f.checks.push({ ...first, verdict: "does_not_hold" });
    });
    expect(await refusal(db.addChecks({ caseId, file: twice, sha256: sha() }))).toMatch(
      /claim 1 is checked twice/,
    );
  });
});

describe("moving a case by hand", () => {
  it("goes where the file allows, with the state's own next step unless one is given", async () => {
    const { customer, caseId } = await withCase();
    const s = await db.move({ caseId, to: "reading", who: ours(customer) });
    expect(s).toMatchObject({
      state: "reading",
      because: "person",
      nextStep: "Dosya yazılır ve denetlenir",
    });
    const l = await db.move({
      caseId,
      to: "later",
      next: "Örnek adım",
      on: "2027-03-01",
      owner: ours(customer),
      reason: "Örnek sebep",
      who: ours(customer),
    });
    expect(l).toMatchObject({
      nextStep: "Örnek adım",
      nextOn: "2027-03-01",
      owner: ours(customer),
    });
  });

  it("a way the file does not have is refused, and a decision with an unchecked claim too", async () => {
    const { customer, caseId } = await withFile();
    const move = (to: string) => refusal(db.move({ caseId, to, who: ours(customer) }));
    expect(await move("with_supplier")).toMatch(/no way from "reading" to "with_supplier"/);
    expect(await move("to_decide")).toMatch(/2 claims.*not checked/);
    expect(await move("x")).toMatch(/no state "x"/);
  });

  it("closing needs a result, and a closed case opens again", async () => {
    const { customer, caseId } = await withCase();
    const who = ours(customer);
    expect(await refusal(db.move({ caseId, to: "closed", who }))).toMatch(/needs a result/);
    expect(await refusal(db.move({ caseId, to: "closed", result: "x", who }))).toMatch(
      /no result "x"/,
    );
    expect(await refusal(db.move({ caseId, to: "later", result: "kept", who }))).toMatch(
      /Only a closed/,
    );
    const closed = await db.move({ caseId, to: "closed", result: "dropped", who });
    expect(closed).toMatchObject({ resultKind: "bad", nextStep: null, nextOn: null, owner: null });
    expect(await refusal(db.addClaims({ caseId, file: claims(), sha256: sha() }))).toMatch(
      /closed/,
    );
    expect(await db.move({ caseId, to: "reading", who })).toMatchObject({ state: "reading" });
  });
});

describe("another customer", () => {
  let a: Awaited<ReturnType<typeof withCase>>;
  let b: Awaited<ReturnType<typeof withCase>>;
  beforeAll(async () => {
    a = await withCase();
    b = await withCase();
  });

  it("may have a case with the same address", () => expect(a.caseId).not.toBe(b.caseId));

  it("its people cannot answer or move here", async () => {
    await expect(
      db.answer({ caseId: a.caseId, key: "our_share", answer: "full", who: theirs(b.customer) }),
    ).rejects.toThrow();
    await expect(
      db.move({ caseId: a.caseId, to: "reading", who: theirs(b.customer) }),
    ).rejects.toThrow();
    expect(await db.stands(a.caseId)).toMatchObject({ state: "new" });
  });
});

describe("a case written out and read back", () => {
  /** A case with everything in it: two hand-ins, checks, a person's answer, a move by hand, two versions. */
  async function full() {
    const made = await withFile();
    const { customer, caseId } = made;
    await db.addChecks({ caseId, file: second(), sha256: sha() });
    await db.loadTeam({
      productId: productOf(customer),
      folder: "2026-12-26-1",
      version: versionOf(customer, (v) => (v.team.limits.line = 65)),
      who: ours(customer),
    });
    await db.move({ caseId, to: "with_supplier", reason: "Örnek sebep", who: theirs(customer) });
    await db.answer({ caseId, key: "our_share", answer: "full", test: true, who: ours(customer) });
    return made;
  }

  it("comes back in an empty database byte for byte, with its times, its writers and its log", async () => {
    const { customer, caseId } = await full();
    const written = await db.writeOut(caseId);
    const other = await createScratchDatabase(OWNER_URL);
    try {
      await migrate(other.url);
      await ensureLogins(other.url);
      const there = nodePool(loginUrls(other.url).ACCESS_DATABASE_URL, () => {});
      try {
        const far = customers(there, { now: () => NOW });
        await inHq(customer.ours, other.url);
        await far.load(customer, ours(customer));
        expect(await readBack(other.url, written, ours(customer))).toMatchObject({
          id: caseId,
          no: 1,
        });
        expect(await far.writeOut(caseId)).toBe(written);
        expect(await far.stands(caseId)).toEqual(await db.stands(caseId));
        // The seal and the "written once" hold there as here, and the case goes on.
        const s = await far.move({ caseId, to: "reading", who: ours(customer) });
        expect(s).toMatchObject({ state: "reading" });
        await expect(readBack(other.url, written, ours(customer))).rejects.toThrow(
          /is here already/,
        );
      } finally {
        await there.end();
      }
    } finally {
      await other.drop();
    }
  }, 60_000);

  it("takes the next free numbers where a case and a version have its own, and says so", async () => {
    const { customer, caseId } = await full();
    const written = await db.writeOut(caseId);
    const other = await createScratchDatabase(OWNER_URL);
    try {
      await migrate(other.url);
      await ensureLogins(other.url);
      const there = nodePool(loginUrls(other.url).ACCESS_DATABASE_URL, () => {});
      try {
        const far = customers(there, { now: () => NOW });
        const who = ours(customer);
        const opened = { productId: productOf(customer), mode: "list", address: null, who };
        await inHq(customer.ours, other.url);
        await far.load(customer, who);
        // Loaded after the versions the case has used, so it stays the newest here.
        const version = versionOf(customer, (v) => (v.team.limits.line = 70));
        await far.loadTeam({ productId: opened.productId, folder: "2026-12-27-1", version, who });
        expect(await far.openCase({ ...opened, name: "Örnek Cam" })).toMatchObject({ no: 1 });

        expect(await readBack(other.url, written, who)).toMatchObject({ no: 2, was: 1 });
        const [then, now] = [written, await far.writeOut(caseId)].map((t) => JSON.parse(t));
        expect(now.case).toEqual({ ...then.case, no: 2 });
        const numbers = [2, 3];
        expect(now.versions).toEqual(
          then.versions.map((v: object, i: number) => ({ ...v, n: numbers[i] })),
        );
        expect({ ...now, case: 0, versions: 0 }).toEqual({ ...then, case: 0, versions: 0 });

        const next = await far.openCase({ ...opened, name: "Örnek Boya" });
        expect(next.no).toBe(3);
        const { versions } = JSON.parse(await far.writeOut(next.id));
        expect(versions).toMatchObject([{ n: 1, folder: "2026-12-27-1" }]);
        // The page of all customers shows that team too, not the one with the highest number.
        const [shelf] = await far.shelves();
        expect(shelf?.products[0]?.team).toMatchObject({ n: 1, folder: "2026-12-27-1" });
      } finally {
        await there.end();
      }
    } finally {
      await other.drop();
    }
  }, 60_000);

  it("a file from before the answers were kept one by one gets those of its last score", async () => {
    const { customer, caseId } = await full();
    const before = JSON.parse(await db.writeOut(caseId));
    delete before.said;
    const other = await createScratchDatabase(OWNER_URL);
    try {
      await migrate(other.url);
      await ensureLogins(other.url);
      const there = nodePool(loginUrls(other.url).ACCESS_DATABASE_URL, () => {});
      try {
        const far = customers(there, { now: () => NOW });
        await inHq(customer.ours, other.url);
        await far.load(customer, ours(customer));
        await readBack(other.url, JSON.stringify(before), ours(customer));
        const { said } = JSON.parse(await far.writeOut(caseId));
        type Row = { no: number; key: string; said: string; who: string; claims: string[] };
        expect(said.map((x: Row) => [x.no, x.key, x.said, x.who, x.claims.length])).toEqual([
          [1, "backup_plant", "unknown", "agent:researcher", 1],
          [2, "our_share", "full", ours(customer), 1],
          [3, "recent_change", "full", "agent:researcher", 1],
          [4, "steady", "full", "agent:researcher", 1],
          [5, "bankrupt", "no", "agent:researcher", 1],
        ]);
        // The next score is the same as the last one was.
        const next = await far.addChecks({
          caseId,
          file: checks((f) => {
            f.checks = f.checks
              .slice(0, 1)
              .map((c) => ({ ...c, claim: 6, verdict: "holds" as const }));
          }),
          sha256: sha(),
        });
        const { proven, possible } = (await db.stands(caseId)).score ?? {};
        expect(next.score).toMatchObject({ proven, possible });
      } finally {
        await there.end();
      }
    } finally {
      await other.drop();
    }
  }, 60_000);

  it("a second case of the same address is refused in words", async () => {
    const { customer, caseId } = await full();
    const written = (await db.writeOut(caseId)).replaceAll(caseId, randomUUID());
    await expect(readBack(OWNER_URL, written, ours(customer))).rejects.toThrow(
      /This address has a case already: case 1/,
    );
  });

  it("a case the newest team here doesn't fit is refused in words, and nothing is saved", async () => {
    const { customer, caseId } = await full();
    const written = await db.writeOut(caseId);
    // The same case once more, as another one: its own rows get new ids, all it points to stays.
    const from = JSON.parse(written);
    const stays = [
      customer.id,
      productOf(customer),
      ...from.versions.map((v: { id: string }) => v.id),
    ];
    for (const p of [...customer.ours, ...customer.people]) stays.push(p.id);
    const twin = (change: (w: typeof from) => void) => {
      const fresh = new Map<string, string>(stays.map((id) => [id, id]));
      const text = written.replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, (id) => {
        if (!fresh.has(id)) fresh.set(id, randomUUID());
        return fresh.get(id) ?? "";
      });
      const w = JSON.parse(text);
      Object.assign(w.case, { address: null, address_key: null });
      change(w);
      return { id: w.case.id as string, text: JSON.stringify(w) };
    };
    const back = (w: { text: string }) => readBack(OWNER_URL, w.text, ours(customer));

    const state = twin((w) => {
      w.states.at(-1).state = "with_lawyer";
    });
    await expect(back(state)).rejects.toThrow(
      /case would stand in the state "with_lawyer", which the newest team here, version 2, does not know/,
    );
    await expect(back(twin((w) => (w.case.mode = "fair")))).rejects.toThrow(/the mode "fair"/);

    // The other way round: the file brings a newer team, and a case that is here doesn't fit it.
    const newer = twin((w) => {
      w.states.at(-1).state = "reading";
      const v = structuredClone(w.versions.at(-1));
      const { team } = v.file;
      team.states = team.states.filter((x: { key: string }) => x.key !== "with_supplier");
      w.versions.push({
        ...v,
        id: randomUUID(),
        n: 9,
        sha256: sha(),
        at: "2026-12-30T12:00:00+00:00",
      });
    });
    await expect(back(newer)).rejects.toThrow(/case 1 .*the state "with_supplier".*version 9/i);

    for (const { id } of [state, newer]) await expect(db.stands(id)).rejects.toThrow();
    // Without the fault it comes in.
    expect(await back(twin(() => {}))).toMatchObject({ no: 2, was: 1 });
  });

  it("a second look at the same case writes the same text, and nothing of another customer is in it", async () => {
    const a = await full();
    const b = await full();
    const text = await db.writeOut(a.caseId);
    expect(await db.writeOut(a.caseId)).toBe(text);
    for (const id of [b.caseId, b.customer.id, productOf(b.customer)])
      expect(text).not.toContain(id);
  });

  it("a customer that is not here is asked for first, and nothing is saved", async () => {
    const { customer, caseId } = await full();
    const written = (await db.writeOut(caseId))
      .replaceAll(customer.id, randomUUID())
      .replaceAll(caseId, randomUUID());
    await expect(readBack(OWNER_URL, written, ours(customer))).rejects.toThrow(/customer:load/);
  });
});
