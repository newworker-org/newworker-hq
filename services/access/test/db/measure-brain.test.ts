// S2.2: pnpm measure brain on a database that holds a fake read Brain. A key made in the test, outside the repository.
// Made-up "Örnek" names. The output is checked for numbers only: no name of the fixture may appear in it.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { measure } from "../../src/cli/measure.js";
import { createData } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, addPerson, asOwner, unique } from "./support.js";

const env = { ACCESS_DATABASE_URL: ACCESS_URL };
const COMPANY = "Örnek Tekstil Ateş";
const SENTENCE = "Örnek Ayşe Kaya, Örnek Satış birimini yönetir.";

describe("pnpm measure brain (S2.2)", () => {
  const pool = nodePool(ACCESS_URL, () => {});
  const data = createData(pool);
  const email = `${unique("kurucu")}@example.com`;
  let dir = "";
  let slug = "";
  let brain = "";
  let keyPath = "";
  let files = "";
  let handKey = "";
  let handText = "";

  const run = async (args: string[]) => {
    const lines: string[] = [];
    const status = await measure(env, ["brain", "--brain", slug, "--by", email, ...args], (l) =>
      lines.push(l),
    );
    return { status, text: lines.join("\n") };
  };
  const rows = () =>
    asOwner<{
      kind: string;
      set_name: string;
      cost_usd: string;
      counts: Record<string, unknown>;
      verdict: string | null;
      compared_to: string | null;
    }>(
      "select kind, set_name, cost_usd::text, counts, verdict, compared_to::text from measure_result where brain_id = $1 order by ended_at",
      [brain],
      true,
    );
  const thing = async (name: string, claims = 1) => {
    const id =
      (
        await asOwner<{ id: string }>(
          "insert into thing (brain_id, name, kind, section_code) values ($1, $2, 'org', 'B') returning id::text",
          [brain, name],
          true,
        )
      )[0]?.id ?? "";
    for (let i = 0; i < claims; i++)
      await asOwner(
        `insert into claim (brain_id, kind, about_id, section_code, short, body, origin, state)
         values ($1, 'fact', $2, 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'live')`,
        [brain, id],
        true,
      );
    return id;
  };
  const record = async (body: string) => {
    const rec =
      (
        await asOwner<{ id: string }>(
          `insert into record (brain_id, kind, origin, title, state, sensitivity)
           values ($1, 'note', 'typed', 'Örnek belge', 'parsed', 1) returning id::text`,
          [brain],
          true,
        )
      )[0]?.id ?? "";
    await asOwner(
      `insert into passage (record_id, brain_id, page, start_char, end_char, body, sensitivity)
       values ($1, $2, 1, 0, $3, $4, 1)`,
      [rec, brain, body.length, body],
      true,
    );
    return rec;
  };
  const link = async (rec: string, a: string, b: string, rel: string) =>
    asOwner(
      `insert into claim (brain_id, kind, about_id, to_id, relation, quote, section_code, short, body, origin, state, record_id, worker)
       values ($1, 'relation', $2, $3, $4, 'Örnek alıntı', 'B', 'Örnek kısa', 'Örnek cümle.', 'hand', 'live', $5, 'linker')`,
      [brain, a, b, rel, rec],
      true,
    );

  beforeAll(async () => {
    await addPerson(data, { email, name: "Örnek Kurucu", role: "founder" });
    slug = unique("ornek-brain");
    brain =
      (
        await asOwner<{ id: string }>(
          "insert into brain (kind, slug, name) values ('company', $1, $2) returning id::text",
          [slug, COMPANY],
        )
      )[0]?.id ?? "";
    // The read Brain: the company, a manager, a unit, a document kind, a cut name, and one link of the key.
    await thing(COMPANY);
    const ayse = await thing("Örnek Ayşe Kaya");
    const unit = await thing("Örnek Satış");
    await thing("Teklif Mektubu");
    await thing("Örnek Ayşe");
    const rec = await record(SENTENCE);
    await link(rec, ayse, unit, "manages");

    dir = mkdtempSync(join(tmpdir(), "measure-brain-"));
    keyPath = join(dir, "key.json");
    writeFileSync(
      keyPath,
      JSON.stringify({
        company: { name: COMPANY },
        truth: {
          people: [{ name: "Örnek Ayşe Kaya" }],
          products: [],
          sites: [],
          plants: [],
          departments: ["Örnek Satış"],
          customers: [],
          rows: [
            {
              thing: "Örnek Satış",
              facet: "yonetici",
              value: { kind: "text", s: "Örnek Ayşe Kaya" },
              files: ["0002-personel.md"],
            },
          ],
        },
        cases: [{ kind: "merge_undo", thing: "Örnek Boya A.Ş." }],
      }),
    );
    files = join(dir, "files");
    mkdirSync(files);
    writeFileSync(join(files, "0002-personel.md"), `# Personel\n${SENTENCE}\n`);
    handKey = join(dir, "hand");
    handText = join(dir, "hand-text");
    mkdirSync(handKey);
    mkdirSync(handText);
    writeFileSync(join(handText, "belge.txt"), `${SENTENCE}\n`);
    const one = { a: "Örnek Ayşe Kaya", rel: "manages", b: "Örnek Satış", quote: SENTENCE };
    const list = JSON.stringify({ files: [{ file: "belge", links: [one] }] });
    writeFileSync(join(handKey, "readerA.json"), list);
    writeFileSync(join(handKey, "readerB.json"), list);
  });
  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    await pool.end();
  });

  it("counts a maker set, prints numbers beside their marks, and writes one row of kind maker, cost 0", async () => {
    const r = await run(["--set", "M2", "--key", keyPath, "--text", files]);
    expect(r.status).toBe(0);
    expect(r.text).toContain("Line 1 bad subgroups: 1 (mark 0): FAIL");
    expect(r.text).toContain("Line 2 cut names: 1 (mark 0): FAIL");
    expect(r.text).toContain("Line 3 links of the key found: 1 of 1 (mark 90% of the key): PASS");
    expect(r.text).toContain(
      "Line 5 two-firm pairs merged without a person: 0 of 1 (mark 0): PASS",
    );
    expect(r.text).toContain("Line 7 real things found: 2 of 2 (mark no mark): no mark");
    expect(r.text).toContain("Line 6 exam answers right: no exam row of 60 questions");
    // Numbers only: nothing of the key or the Brain.
    expect(r.text).not.toMatch(/Örnek|Teklif|Ayşe|Satış|Tekstil/);
    const [row] = await rows();
    expect(row).toMatchObject({ kind: "maker", set_name: "M2", cost_usd: "0", verdict: null });
    expect(row?.counts).toMatchObject({
      set: "M2",
      maker: { balls: 5, kinds: 1, cut_names: 1, own_balls: 1, truth_found: 2 },
      links: { found: 1, key_links: 1 },
      lines: { "1": "FAIL", "3": "PASS" },
    });
    expect(JSON.stringify(row?.counts)).not.toMatch(/Örnek|Ayşe/);
  });

  it("counts the hand set as kind reading, and the keep rule says it needs answers", async () => {
    const before = await rows();
    const first = before[0] as unknown as { id?: string };
    expect(first).toBeDefined();
    const olderId = (
      await asOwner<{ id: string }>(
        "select id::text from measure_result where brain_id = $1 order by ended_at limit 1",
        [brain],
        true,
      )
    )[0]?.id as string;
    const r = await run(["--set", "H", "--key", handKey, "--text", handText, "--compare", olderId]);
    // The older row ran on another set: refused before anything is written.
    expect(r.status).toBe(1);
    expect(r.text).toContain("not H");
    expect(await rows()).toHaveLength(1);

    const h = await run(["--set", "H", "--key", handKey, "--text", handText]);
    expect(h.status).toBe(0);
    expect(h.text).toContain("Line 4 links of the key found: 1 of 1 (mark 50% of the key): PASS");
    expect(h.text).not.toMatch(/Örnek|Ayşe|Satış/);
    const h2 = (await rows()).find((x) => x.set_name === "H");
    expect(h2).toMatchObject({ kind: "reading", cost_usd: "0" });

    // A second H row with --compare: no marks per question, so no verdict, and the row names the older one.
    const olderH = (
      await asOwner<{ id: string }>(
        "select id::text from measure_result where brain_id = $1 and set_name = 'H' limit 1",
        [brain],
        true,
      )
    )[0]?.id as string;
    const c = await run(["--set", "H", "--key", handKey, "--text", handText, "--compare", olderH]);
    expect(c.status).toBe(0);
    expect(c.text).toContain("Keep rule: needs answers");
    const last = (await rows()).filter((x) => x.set_name === "H").at(-1);
    expect(last).toMatchObject({ verdict: null, compared_to: olderH });
  });

  it("refuses a key inside the repository and writes nothing", async () => {
    const before = (await rows()).length;
    const r = await run(["--set", "M1", "--key", join(import.meta.dirname, "support.ts")]);
    expect(r.status).toBe(2);
    expect(r.text).toContain("inside the repository");
    expect((await rows()).length).toBe(before);
  });

  it("waits for a person's marks when the unknown links could be too many, and uses the marks when given", async () => {
    // A second link no key holds: 1 of 2 written links is unknown (50%), more than the 5% allowed.
    const ayse = (
      await asOwner<{ id: string }>(
        "select id::text from thing where brain_id = $1 and name = 'Örnek Ayşe Kaya'",
        [brain],
        true,
      )
    )[0]?.id as string;
    const cut = (
      await asOwner<{ id: string }>(
        "select id::text from thing where brain_id = $1 and name = 'Örnek Ayşe'",
        [brain],
        true,
      )
    )[0]?.id as string;
    const rec = (
      await asOwner<{ id: string }>(
        "select record_id::text as id from claim where brain_id = $1 and relation = 'manages'",
        [brain],
        true,
      )
    )[0]?.id as string;
    await link(rec, ayse, cut, "manages");
    const sheet = join(dir, "unknown.json");
    const r = await run(["--set", "M2", "--key", keyPath, "--text", files, "--unknown-out", sheet]);
    expect(r.status).toBe(0);
    expect(r.text).toContain(
      "Line 3 links of the key found: 1 of 1 (mark 90% of the key): waits for a person's marks",
    );
    const { readFileSync } = await import("node:fs");
    const unknown = JSON.parse(readFileSync(sheet, "utf8")) as { id: string }[];
    expect(unknown).toHaveLength(1);
    const marks = join(dir, "marks.json");
    writeFileSync(marks, JSON.stringify([]));
    const none = await run(["--set", "M2", "--key", keyPath, "--text", files, "--marks", marks]);
    expect(none.text).toContain(
      "Line 3 links of the key found: 1 of 1 (mark 90% of the key): PASS",
    );
    writeFileSync(marks, JSON.stringify([unknown[0]?.id]));
    const one = await run(["--set", "M2", "--key", keyPath, "--text", files, "--marks", marks]);
    expect(one.text).toContain("Line 3 links of the key found: 1 of 1 (mark 90% of the key): FAIL");
  });
});
