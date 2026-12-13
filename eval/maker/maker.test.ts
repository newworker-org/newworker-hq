import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SAMPLE_COMPANY } from "../../scripts/lib/sample-company.js";
import { makeCompany } from "./maker.js";
import { assertOutsideRepo, countKey, readKey, writeMade } from "./out.js";
import { CASE_KINDS, loadShape, MIN_PER_KIND, parseShape, REPO_ROOT } from "./shape.js";
import { num } from "./text.js";

const SHAPES = ["uretici", "hizmet", "holding"] as const;

function digest(name: string, seed: number): string {
  const made = makeCompany(loadShape(name), name, seed);
  const h = createHash("sha256");
  for (const f of made.files) h.update(f.path).update(f.content);
  h.update(JSON.stringify(made.key));
  return h.digest("hex");
}

describe("the maker", () => {
  it("gives the same bytes for the same seed", () => {
    expect(digest("uretici", 7)).toBe(digest("uretici", 7));
  });

  it("gives another company for another seed", () => {
    const a = makeCompany(loadShape("uretici"), "uretici", 1);
    const b = makeCompany(loadShape("uretici"), "uretici", 2);
    expect(a.key.company.name).not.toBe(b.key.company.name);
    expect(digest("uretici", 1)).not.toBe(digest("uretici", 2));
  });

  for (const name of SHAPES) {
    describe(`shape ${name}`, () => {
      const shape = loadShape(name);
      const made = makeCompany(shape, name, 3);

      it("writes the file count of the shape", () => {
        expect(made.files).toHaveLength(shape.files);
      });

      it("plants every case kind as often as the shape says, at least five", () => {
        for (const kind of CASE_KINDS) {
          const n = made.key.cases.filter((c) => c.kind === kind).length;
          expect(n).toBe(shape.cases[kind]);
          expect(n).toBeGreaterThanOrEqual(MIN_PER_KIND);
        }
      });

      it("starts every firm, product and person name with Örnek", () => {
        const t = made.key.truth;
        const names = [
          made.key.company.name,
          ...t.people.map((p) => p.name),
          ...t.products,
          ...t.sites,
          ...t.plants,
          ...t.departments,
          ...t.customers,
          ...t.rows.map((r) => r.thing),
        ];
        for (const n of names) expect(n.startsWith("Örnek"), n).toBe(true);
      });

      it("asks the mix of 8, 4, 4, 2, 2 in every 20 questions, at least 60", () => {
        const qs = made.key.questions;
        expect(qs.length).toBeGreaterThanOrEqual(60);
        const per = (k: string) => qs.filter((q) => q.kind === k).length;
        const sets = qs.length / 20;
        expect(per("lookup")).toBe(8 * sets);
        expect(per("count")).toBe(4 * sets);
        expect(per("across")).toBe(4 * sets);
        expect(per("over_time")).toBe(2 * sets);
        expect(per("refusal")).toBe(2 * sets);
      });

      it("holds each true value in the files it names", () => {
        const byPath = new Map(made.files.map((f) => [f.path, f.content]));
        for (const c of made.key.cases) {
          for (const p of c.files) expect(byPath.has(p)).toBe(true);
        }
        // Every row with a value: the thing and the written value are in its files, unless a scan.
        const forms = (n: number): string[] => [
          String(n),
          ...(["tr", "en"] as const).flatMap((l) => [
            num(n, l, 0),
            num(n, l, 2),
            num(n / 1_000_000, l, 1),
            num(n / 1000, l, 0),
          ]),
        ];
        let checked = 0;
        for (const r of made.key.truth.rows) {
          const info = r.files.map((p) => made.key.files.find((f) => f.path === p));
          if (info.some((f) => f?.scan)) continue;
          const text = r.files.map((p) => byPath.get(p) ?? "").join("\n");
          expect(text, `${r.id} thing`).toContain(r.thing);
          const v = r.value;
          if (r.status === "retired") {
            expect(text, r.id).toContain(r.retired_item as string);
          } else if (v.kind === "text") {
            expect(text, r.id).toContain(v.s);
          } else if (v.kind === "list") {
            for (const item of v.items) expect(text, r.id).toContain(item);
          } else if (v.kind === "range") {
            expect(text, r.id).toContain(String(v.lo));
            expect(text, r.id).toContain(String(v.hi));
          } else {
            const n = v.n;
            expect(
              forms(n).some((f) => text.includes(f)),
              `${r.id} value ${n}`,
            ).toBe(true);
          }
          checked++;
        }
        expect(checked).toBeGreaterThan(100);
      });
    });
  }

  it("plants the scan cases only in rough scans, kept as .txt", () => {
    const made = makeCompany(loadShape("uretici"), "uretici", 3);
    for (const c of made.key.cases.filter((x) => x.kind === "scan")) {
      const info = made.key.files.find((f) => f.path === c.files[0]);
      expect(info?.scan).toBe(true);
      expect(info?.kind).toBe("txt");
      expect(made.files.find((f) => f.path === c.files[0])?.content).toContain("[ROUGH SCAN]");
    }
  });

  it("counts the planted cases", () => {
    const made = makeCompany(loadShape("hizmet"), "hizmet", 4);
    const text = countKey(made.key);
    expect(text).toContain("questions: 60");
    expect(text).toContain("merge_undo");
  });
});

describe("where the key goes", () => {
  it("refuses an out folder inside the repository", () => {
    expect(() => assertOutsideRepo(join(REPO_ROOT, "eval", "x"))).toThrow(/inside the repository/);
    expect(() => assertOutsideRepo(REPO_ROOT)).toThrow(/inside the repository/);
    expect(() => assertOutsideRepo(join(REPO_ROOT, "..evil"))).toThrow(/inside the repository/);
    expect(() => assertOutsideRepo(join(REPO_ROOT, "..", "..evil-sibling"))).not.toThrow();
    const made = makeCompany(loadShape("uretici"), "uretici", 1);
    expect(() => writeMade(made, join(REPO_ROOT, "tmp-maker-out"))).toThrow(/inside/);
    expect(existsSync(join(REPO_ROOT, "tmp-maker-out"))).toBe(false);
  });

  it("writes files and key outside the repository", () => {
    const out = mkdtempSync(join(tmpdir(), "maker-test-"));
    const made = makeCompany(loadShape("uretici"), "uretici", 1);
    writeMade(made, out);
    expect(readdirSync(join(out, "files"))).toHaveLength(300);
    expect(readKey(join(out, "key.json")).seed).toBe(1);
    expect(readFileSync(join(out, "key.json"), "utf8")).toContain("Örnek");
    expect(() => writeMade(made, out)).toThrow(/already has files/);
    rmSync(join(out, "files"), { recursive: true });
    expect(() => writeMade(made, out)).toThrow(/key\.json already exists/);
    rmSync(out, { recursive: true });
  });
});

describe("the shape check", () => {
  const good = readFileSync(join(REPO_ROOT, "config", "shapes", "uretici.yaml"), "utf8");

  it("takes the three shape files", () => {
    for (const name of SHAPES) expect(() => loadShape(name)).not.toThrow();
  });

  it("refuses an unknown key", () => {
    expect(() => parseShape(`${good}\nsurprise: 1\n`, "x.yaml")).toThrow(/x\.yaml/);
  });

  it("refuses a missing field", () => {
    expect(() => parseShape(good.replace(/^sector:.*\n/m, ""), "x.yaml")).toThrow(/sector/);
  });

  it("refuses a file count outside 50 to 2000", () => {
    expect(() => parseShape(good.replace("files: 300", "files: 10"), "x.yaml")).toThrow(/files/);
    expect(() => parseShape(good.replace("files: 300", "files: 5000"), "x.yaml")).toThrow(/files/);
  });

  it("refuses a company name that does not start with Örnek", () => {
    expect(() => parseShape(good.replace("Örnek Tekstil", "Acme"), "x.yaml")).toThrow(/Örnek/);
  });

  it("refuses fewer than five cases of a kind", () => {
    expect(() => parseShape(good.replace("clash: 7", "clash: 2"), "x.yaml")).toThrow(/clash/);
  });

  it("refuses a shape that does not exist", () => {
    expect(() => loadShape("yok")).toThrow(/no shape file/);
  });
});

describe("shape lojistik", () => {
  const shape = loadShape("lojistik");

  it("is the sample company of config/sample-company.json", () => {
    expect(shape.company).toBe(SAMPLE_COMPANY.company);
    expect(shape.sector).toBe(SAMPLE_COMPANY.sector);
    expect(shape.sections).toEqual(SAMPLE_COMPANY.sections);
    expect(shape.product_words).toEqual(SAMPLE_COMPANY.product_words);
  });

  it("makes a company with a fixed seed, every name starting with Örnek", () => {
    const made = makeCompany(shape, "lojistik", 5);
    const t = made.key.truth;
    const names = [
      made.key.company.name,
      ...t.people.map((p) => p.name),
      ...t.products,
      ...t.sites,
      ...t.customers,
    ];
    expect(names.length).toBeGreaterThan(3);
    for (const n of names) expect(n.startsWith("Örnek")).toBe(true);
  });
});
