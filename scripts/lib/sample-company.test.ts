import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  loadSampleCompany,
  parseSampleCompany,
  SAMPLE_COMPANY,
  SAMPLE_COMPANY_FILE,
} from "./sample-company.js";

const text = readFileSync(SAMPLE_COMPANY_FILE, "utf8");

function changed(edit: (o: Record<string, unknown>) => void): string {
  const o = JSON.parse(text) as Record<string, unknown>;
  edit(o);
  return JSON.stringify(o);
}

describe("the sample company", () => {
  it("parses", () => {
    expect(loadSampleCompany().short).toBe("Örnek Lojistik");
    expect(SAMPLE_COMPANY.brain).toBe("Örnek Lojistik Beyni");
  });

  it("refuses a company name without Örnek", () => {
    expect(() => parseSampleCompany(changed((o) => (o.company = "Acme A.Ş.")))).toThrow(/company/);
  });

  it("refuses a person, a file or a thing without Örnek", () => {
    expect(() =>
      parseSampleCompany(
        changed((o) => (o.people = [{ name: "Ayşe Kaya", role: "x" }, ...SAMPLE_COMPANY.people])),
      ),
    ).toThrow(/people/);
    expect(() =>
      parseSampleCompany(
        changed((o) => (o.files = ["Sözleşme.pdf", ...SAMPLE_COMPANY.files.slice(1)])),
      ),
    ).toThrow(/files/);
    expect(() =>
      parseSampleCompany(changed((o) => (o.things = ["Depo", ...SAMPLE_COMPANY.things.slice(1)]))),
    ).toThrow(/things/);
  });

  it("refuses text that is not JSON", () => {
    expect(() => parseSampleCompany("{")).toThrow(/not valid JSON/);
  });

  it("matches the screen book: Örnek Lojistik in Sınanıyor, beside newworker and Örnek Market", () => {
    expect(SAMPLE_COMPANY.short).toBe("Örnek Lojistik");
    expect(SAMPLE_COMPANY.phase).toBe("Sınanıyor");
    expect(SAMPLE_COMPANY.others.map((b) => b.name)).toEqual(["newworker", "Örnek Market"]);
    expect(SAMPLE_COMPANY.teams.map((t) => t.name)).toEqual(["Teklif ekibi", "Sevkiyat ekibi"]);
  });

  it("refuses another Brain without Örnek, unless it is our own", () => {
    expect(() =>
      parseSampleCompany(
        changed(
          (o) =>
            (o.others = [
              { name: "Market", phase: "Görüşüldü", kind: "Dış Beyin", sector: "perakende" },
            ]),
        ),
      ),
    ).toThrow(/others/);
  });
});
