// The commands for a customer and its cases, as a person or an agent types them (src/cli/customer.ts, scripts/case-read.ts).

import { randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { customerCommand } from "../../src/cli/customer.js";
import { FIXTURES } from "../customer/sample.js";
import { ACCESS_URL, inHq, unique } from "./support.js";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");
const NOW = new Date("2026-12-25T12:00:00Z");
const dir = mkdtempSync(join(tmpdir(), "ornek-customer-"));
afterAll(() => rmSync(dir, { recursive: true }));

async function run(...args: string[]) {
  const lines: string[] = [];
  const env = { ACCESS_DATABASE_URL: ACCESS_URL };
  const status = await customerCommand(args, env, (l) => lines.push(l), { now: () => NOW });
  return { status, out: lines.join("\n") };
}
const good = async (...args: string[]) => {
  const { status, out } = await run(...args);
  expect(status, out).toBe(0);
  said.push(out);
  return out;
};
/** Everything the good commands printed. */
const said: string[] = [];

const ids = { customer: "", ours: "", theirs: "", product: "" };
const team = join(dir, "team", "2026-12-25-1");
let by = "";
beforeAll(() => {
  let text = readFileSync(join(FIXTURES, "customer.yaml"), "utf8");
  const found = [...new Set(text.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g))];
  const fresh = found.map(() => randomUUID());
  found.forEach((id, i) => {
    text = text.replaceAll(id, fresh[i] ?? "");
  });
  [ids.customer = "", ids.ours = "", ids.theirs = "", ids.product = ""] = fresh;
  by = `ours:${ids.ours}`;
  const short = unique();
  text = text
    .replace("ornek-mutfak", short)
    .replace("kurucu@ornek.example", `${short}@example.com`);
  writeFileSync(join(dir, "customer.yaml"), text);
  cpSync(join(FIXTURES, "ornek-tedarik", "2026-12-25-1"), team, { recursive: true });
  const profile = join(team, "profile.yaml");
  writeFileSync(
    profile,
    readFileSync(profile, "utf8").replace("customer: ornek-mutfak", `customer: ${short}`),
  );
});

describe("a team's folder", () => {
  it("is checked without a database, and every time says what no erase can reach", async () => {
    const lines: string[] = [];
    expect(await customerCommand(["team:check", team], {}, (l) => lines.push(l))).toBe(0);
    expect(lines.join("\n")).toMatch(/100 points/);
    expect(lines.join("\n")).toMatch(/no erase reaches it.*person's name/);
  });

  it.each<[string, (folder: string) => void, RegExp]>([
    [
      "a file nobody asked for",
      (f) => writeFileSync(join(f, "notes.md"), "x"),
      /notes.md: no agent/,
    ],
    ["a missing file", (f) => rmSync(join(f, "checker.md")), /checker.md is missing/],
    [
      "a file that is no YAML",
      (f) => writeFileSync(join(f, "team.yaml"), "a: [1"),
      /team.yaml, line \d/,
    ],
  ])("%s is a fault", async (_, change, fault) => {
    const folder = join(dir, randomUUID(), "2026-12-25-1");
    cpSync(team, folder, { recursive: true });
    change(folder);
    const { status, out } = await run("team:check", folder);
    expect(status).toBe(1);
    expect(out).toMatch(fault);
  });

  it("carries its day and a number as its name", async () => {
    const folder = join(dir, "son-hali");
    cpSync(team, folder, { recursive: true });
    expect((await run("team:check", folder)).out).toMatch(/2026-12-25-1/);
  });
});

describe("the whole way of one case", () => {
  let id = "";
  const file = join(dir, "case.json");

  it("from the customer to the decision", async () => {
    // The file names one of ours. HQ has to know them first: a file lets nobody in.
    const refused = await run("customer:load", dir, "--by", by);
    expect(refused).toMatchObject({ status: 1 });
    expect(refused.out).toMatch(/HQ does not know this person.*pnpm people:add/);
    await inHq([{ id: ids.ours, name: "Örnek Kurucu", email: `${unique()}@example.com` }]);
    expect(await good("customer:load", dir, "--by", by)).toContain(ids.customer);
    expect(await good("team:load", team, "--product", ids.product, "--by", by)).toMatch(
      /version 1/,
    );
    const opened = await good(
      ...["case:open", "--product", ids.product, "--mode", "list", "--by", by],
      ...["--name", "Örnek Ambalaj", "--address", "https://ornek-ambalaj.example"],
      ...["--field", "country=Türkiye"],
    );
    id = /[0-9a-f-]{36}/.exec(opened)?.[0] ?? "";
    expect(opened).toMatch(/^case 1/);

    const card = await good("case:add", id, join(FIXTURES, "claims.json"));
    expect(card).toMatch(/65 proven, 100 possible, the line is 60/);
    expect(card).not.toMatch(/stop rule/);
    expect(card).toMatch(/state: reading/);
    expect(card).toMatch(/a = 1, b = 2, c = 3, d = 4, e = 5/);

    const finished = join(dir, "file.json");
    writeFileSync(
      finished,
      readFileSync(join(FIXTURES, "claims.json"), "utf8").replace('"card"', '"file"'),
    );
    expect(await good("case:add", id, finished)).toMatch(
      /0 of 2 .*checked.*\n.*waits for the checker/,
    );
    const checked = join(dir, "checks.json");
    const checks = JSON.parse(readFileSync(join(FIXTURES, "checks.json"), "utf8"));
    for (const c of checks.checks) Object.assign(c, { claim: c.claim + 5, verdict: "holds" });
    writeFileSync(checked, JSON.stringify(checks));
    expect(await good("case:check", id, checked)).toMatch(/state: to_decide/);
    const shown = await good("case:show", id);
    expect(shown).toMatch(/state: to_decide/);
    expect(shown).toMatch(
      /Unknown: backup_plant \(20 points open\), our_share \(15 points open\)$/m,
    );
    await good(
      "case:move",
      id,
      "--to",
      "with_supplier",
      "--on",
      "2027-01-10",
      "--by",
      `theirs:${ids.theirs}`,
    );
  });

  it("takes the writer's file with the same command, and says which parts have no line", async () => {
    const lines = readFileSync(join(FIXTURES, "reading.json"), "utf8").replace(
      /"claims": \[([\d, ]+)\]/g,
      (_, on: string) => `"claims": [${on.split(",").map((no) => Number(no) + 5)}]`,
    );
    const reading = join(dir, "reading.json");
    writeFileSync(reading, lines);
    const said = await good("case:add", id, reading);
    expect(said).toMatch(/state: with_supplier/);
    expect(said).toMatch(/lines: idea = 11, first_words = 12, who = 13/);
    expect(said).toMatch(/No line for: now, money/);
  });

  it("takes the checker's file on the writer's lines with the command of every other check", async () => {
    const looked = JSON.parse(readFileSync(join(FIXTURES, "checks.json"), "utf8"));
    const saw = "Dayandığı cümlelerden çıkıyor.";
    looked.checks = [11, 12, 13].map((claim) => ({ claim, verdict: "holds", saw }));
    const checks = join(dir, "checks-on-lines.json");
    writeFileSync(checks, JSON.stringify(looked));
    expect(await good("case:check", id, checks)).toMatch(/state: with_supplier/);
  });

  it("is written to a file, and again over its own older file, but never over another case's", async () => {
    expect(await good("case:write", id, file)).toMatch(/13 claims/);
    await good("case:write", id, file);
    expect(JSON.parse(readFileSync(file, "utf8")).case.id).toBe(id);
    writeFileSync(file, readFileSync(file, "utf8").replaceAll(id, randomUUID()));
    expect(await run("case:write", id, file)).toMatchObject({ status: 1 });
  });

  it("has a page, made from the written file and the customer's folder without a database", async () => {
    await good("case:write", id, join(dir, "for-page.json"));
    const lines: string[] = [];
    const page = join(dir, "page.html");
    const args = ["case:page", join(dir, "for-page.json"), page, "--customer", dir];
    expect(await customerCommand(args, {}, (l) => lines.push(l))).toBe(0);
    said.push(...lines);
    const html = readFileSync(page, "utf8");
    expect(html).toContain("<h1>Örnek Ambalaj</h1>");
    expect(html).toContain("100 üzerinden 65 puan aldı.");
    // The file says when the work was done, and the page shows that hour.
    expect(html).toMatch(/<time>25\.12\.2026 10:12<\/time>/);
    expect(html).toMatch(/Neden şimdi<.*Önerimiz<.*Yıllık fiyatı şimdi bağlayalım/s);
    // HQ's own colours and fonts stand in it, and nothing is fetched.
    expect(html).toMatch(/--nw-paper: #/);
    expect(html).toContain("@font-face");
    expect(html).not.toMatch(/<script|<link|@import|url\((?!data:)/);
    // Its own older page is written over, any other file is not.
    expect((await run(...args)).status).toBe(0);
    writeFileSync(page, html.replaceAll(id, randomUUID()));
    expect((await run(...args)).out).toMatch(/another file with this name/);
  });

  it("no page is made from a file that is no case, or with another customer's folder", async () => {
    const page = join(dir, "none.html");
    const from = (file: string, folder: string) =>
      run("case:page", file, page, "--customer", folder);
    expect((await from(join(FIXTURES, "claims.json"), dir)).out).toMatch(/format/);
    expect((await from(join(dir, "for-page.json"), FIXTURES)).out).toMatch(/another customer/);
    expect(existsSync(page)).toBe(false);
  });

  it("is never written into the repository, and neither is its page", async () => {
    const inside = join(REPO, "services", "ornek-case");
    for (const args of [
      ["case:write", id, `${inside}.json`],
      ["case:page", join(dir, "for-page.json"), `${inside}.html`, "--customer", dir],
    ]) {
      const { status, out } = await run(...args);
      expect(status).toBe(1);
      expect(out).toMatch(/repository is public/);
    }
    expect(existsSync(`${inside}.json`) || existsSync(`${inside}.html`)).toBe(false);
  });

  it("is not written there by another way either: a link to it, or dots behind a link", async () => {
    const inside = join(REPO, "services", "ornek-case.html");
    symlinkSync(join(REPO, "services"), join(dir, "a-folder"));
    symlinkSync(inside, join(dir, "a-file.html"));
    symlinkSync("a-file.html", join(dir, "a-link-to-it.html"));
    const page = (to: string) =>
      run("case:page", join(dir, "for-page.json"), to, "--customer", dir);
    for (const to of [
      `${dir}/a-folder/ornek-case.html`,
      `${dir}/a-folder/access/../ornek-case.html`,
      `${dir}/a-folder/../services/ornek-case.html`,
      `${dir}/a-file.html`,
      `${dir}/a-link-to-it.html`,
    ]) {
      const { status, out } = await page(to);
      const written = existsSync(inside);
      rmSync(inside, { force: true });
      expect(written, to).toBe(false);
      expect(status, to).toBe(1);
      expect(out, to).toMatch(/repository is public/);
    }
    // A link to a place outside is a place outside.
    mkdirSync(join(dir, "outside"));
    symlinkSync(join(dir, "outside"), join(dir, "b-folder"));
    expect(await page(`${dir}/b-folder/ornek.html`)).toMatchObject({ status: 0 });
    expect((await page(`${dir}/not-there/ornek.html`)).out).toMatch(/no such folder/i);
  });

  it("says which stop rule nobody could answer, for the one who decides", async () => {
    const opened = await good(
      ...["case:open", "--product", ids.product, "--mode", "list", "--by", by],
      ...["--name", "Örnek Cam", "--address", "https://ornek-cam.example"],
    );
    const other = /[0-9a-f-]{36}/.exec(opened)?.[0] ?? "";
    const handed = JSON.parse(readFileSync(join(FIXTURES, "claims.json"), "utf8"));
    handed.case = "https://ornek-cam.example";
    handed.stops = [];
    const open = join(dir, "open.json");
    writeFileSync(open, JSON.stringify(handed));
    await good("case:add", other, open);
    const checks = JSON.parse(readFileSync(join(FIXTURES, "checks.json"), "utf8"));
    checks.case = handed.case;
    for (const c of checks.checks) c.verdict = c.claim === 3 ? "cannot_open" : "holds";
    writeFileSync(open, JSON.stringify(checks));
    expect(await good("case:check", other, open)).toMatch(
      /Unknown: steady \(40 points open, the answer was full, held back: cannot_open\)/,
    );
    expect(await good("case:show", other)).toMatch(
      /Nobody could answer the stop rule "bankrupt": whoever decides must know/,
    );
  });

  it("says what only a person knows: the rest of a half, and the rule to look up", async () => {
    const folder = join(dir, "team", "2026-12-25-2");
    cpSync(team, folder, { recursive: true });
    const file = join(folder, "team.yaml");
    const changed = readFileSync(file, "utf8")
      .replace(
        "        half: {points: 20, when: Tek",
        "        customer_question: Ödemelerinde gecikme gördünüz mü?\n        half: {points: 20, when: Tek",
      )
      .replace(
        "    stops_when: Kesinleşmiş",
        "    look_up: https://ornek-ilan.example/ara\n    stops_when: Kesinleşmiş",
      );
    writeFileSync(file, changed);
    await good("team:load", folder, "--product", ids.product, "--by", by);
    const opened = await good(
      ...["case:open", "--product", ids.product, "--mode", "list", "--by", by],
      ...["--name", "Örnek Seramik", "--address", "https://ornek-seramik.example"],
    );
    const other = /[0-9a-f-]{36}/.exec(opened)?.[0] ?? "";
    const handed = JSON.parse(readFileSync(join(FIXTURES, "claims.json"), "utf8"));
    handed.case = "https://ornek-seramik.example";
    for (const s of handed.signals) if (s.signal === "steady") s.answer = "half";
    handed.stops = [];
    const half = join(dir, "half.json");
    writeFileSync(half, JSON.stringify(handed));
    const said = await good("case:add", other, half);
    expect(said).toMatch(/45 proven, 100 possible, the line is 60: one_answer, asks about steady/);
    expect(said).toMatch(/Only the customer knows the rest: steady \(20 points open\)$/m);
    expect(said).toMatch(
      /A person looks up the stop rule "bankrupt" before the first message: the page of the case says where/,
    );
    expect(said).not.toMatch(/Nobody could answer|ornek-ilan/);

    // The person didn't know either. Nobody is sent to them a second time.
    const about = ["--about", "steady", "--by", by];
    await good("case:answer", other, "--answer", "unknown", "--text", "Bilmiyorum.", ...about);
    const after = await good("case:show", other);
    expect(after).toMatch(/nobody who was asked knew the rest: steady \(20 points open\)$/m);
    expect(after).not.toMatch(/Only the customer knows/);

    // A no of an agent, on claims the case has already: "we saw nothing" proves none, a page that rules it out does.
    const [first, , trouble] = handed.claims;
    const add = (work: object) => {
      handed.work.ended_at = new Date(Date.parse(handed.work.ended_at) + 1000).toISOString();
      writeFileSync(half, JSON.stringify({ ...handed, ties: [], signals: [], ...work }));
      return run("case:add", other, half);
    };
    const no = (claim: number) => ({
      claims: [{ ...first, value: null, text: "Örnek Seramik kavanoz da üretiyor." }],
      stops: [{ rule: "bankrupt", answer: "no", claims: [claim], why: "Kamu kuruluşu." }],
    });
    const { looked_at: _, value: __, absent: ___, ...rest } = trouble;
    const text = "Örnek Seramik bir kamu kuruluşu.";
    const state = { ...rest, text, source: first.source, quote: first.quote };
    expect((await add({ claims: [state], stops: [] })).status).toBe(0);
    const nothing = await add(no(3));
    expect(nothing).toMatchObject({ status: 1 });
    expect(nothing.out).toMatch(/stop bankrupt: only a person may say no to it/);
    const proven = await add(no(6));
    expect(proven.status, proven.out).toBe(0);
    expect(proven.out).not.toMatch(/A person looks up the stop rule/);
  });

  it("a proven stop rule stays after somebody didn't know, and says who else can answer", async () => {
    const opened = await good(
      ...["case:open", "--product", ids.product, "--mode", "one", "--by", by],
      ...["--name", "Örnek Mermer", "--address", "https://ornek-mermer.example"],
    );
    const other = /[0-9a-f-]{36}/.exec(opened)?.[0] ?? "";
    const handed = JSON.parse(readFileSync(join(FIXTURES, "claims.json"), "utf8"));
    handed.case = "https://ornek-mermer.example";
    for (const s of handed.stops) s.answer = "yes";
    const broke = join(dir, "broke.json");
    writeFileSync(broke, JSON.stringify(handed));
    const asked = await good("case:add", other, broke);
    expect(asked).toMatch(/asks about bankrupt/);
    expect(asked).not.toMatch(/didn't know/);
    const about = ["--about", "bankrupt", "--by", by];
    const unsure = await good(
      ...["case:answer", other, "--answer", "unknown", "--text", "Bilmiyorum.", ...about],
    );
    expect(unsure).toMatch(
      new RegExp(
        `${by} didn't know about the stop rule "bankrupt", so the case stays here. Somebody else says yes or no: pnpm case:answer`,
      ),
    );
    const no = ["--answer", "no", "--text", "Karar bozuldu.", ...about];
    expect(await good("case:answer", other, ...no)).not.toMatch(/didn't know/);
  });

  it("nothing a command printed names the case, the customer, a person or an address", () => {
    expect(said.length).toBeGreaterThan(8);
    expect(said.join("\n")).not.toMatch(/Örnek|ornek-ambalaj|https?:|Türkiye|@/);
  });

  it("a rule that only warns lets the case go on, and says so to whoever decides", async () => {
    const folder = join(dir, "team", "2026-12-25-3");
    cpSync(team, folder, { recursive: true });
    const file = join(folder, "team.yaml");
    const warns = (text: string) =>
      text
        .replace(
          "modes: {one: ask, list: stop",
          "events: [new_owner]\n    modes: {one: warn, list: warn",
        )
        .replace("under_line: ", "too_little_known: Az biliyoruz\n    under_line: ");
    writeFileSync(file, warns(readFileSync(file, "utf8")));
    await good("team:load", folder, "--product", ids.product, "--by", by);
    const opened = await good(
      ...["case:open", "--product", ids.product, "--mode", "list", "--by", by],
      ...["--name", "Örnek Porselen", "--address", "https://ornek-porselen.example"],
    );
    const other = /[0-9a-f-]{36}/.exec(opened)?.[0] ?? "";
    const handed = JSON.parse(readFileSync(join(FIXTURES, "claims.json"), "utf8"));
    handed.case = "https://ornek-porselen.example";
    const work = join(dir, "warns.json");
    const add = (stops: unknown[]) => {
      handed.stops = stops;
      handed.work.ended_at = new Date(Date.parse(handed.work.ended_at) + 1000).toISOString();
      writeFileSync(work, JSON.stringify(handed));
      return good("case:add", other, work);
    };
    // Nobody could answer it: that holds nothing up, so nobody is told.
    expect(await add([])).not.toMatch(/bankrupt/);
    const claim = handed.claims.find((c: { question: string }) => c.question === "trouble");
    Object.assign(claim, { event: "new_owner", happened_on: claim.read_at.slice(0, 10) });
    const said = await add([
      { rule: "bankrupt", answer: "yes", claims: [claim.key], why: "El değiştirdi" },
    ]);
    expect(said).toMatch(/65 proven, 100 possible, the line is 60: passed/);
    expect(said).toMatch(/^A warning stands \(bankrupt\): read it on the page/m);
    expect(said).not.toMatch(/state: closed/);
  });
});

describe("what is typed wrong", () => {
  it.each<[string, string[], RegExp]>([
    ["no command", [], /usage/],
    ["a command that is none", ["case:close"], /usage/],
    ["nobody named", ["customer:load", dir], /--by/],
    ["somebody without an id", ["customer:load", dir, "--by", "ornek"], /ours:<id>/],
    ["an option that is none", ["case:show", randomUUID(), "--all"], /usage|--all/],
    ["an id that is none", ["case:show", "1"], /not an id/],
    [
      "a day that is none",
      ["case:move", randomUUID(), "--to", "later", "--on", "soon", "--by", "ours:x"],
      /ours:<id>/,
    ],
    ["a file of another form", ["case:add", randomUUID(), join(FIXTURES, "checks.json")], /format/],
    ["a file that is not there", ["case:add", randomUUID(), join(dir, "none.json")], /none.json/],
  ])("%s", async (_, args, words) => {
    const { status, out } = await run(...args);
    expect(status).toBeGreaterThan(0);
    expect(out).toMatch(words);
  });
});
