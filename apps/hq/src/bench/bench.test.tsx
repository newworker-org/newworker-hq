import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, signedIn } from "../test/open.js";
import { PARTS } from "./parts.js";

describe("/bench", () => {
  it("shows the parts to a founder, titled Parçalar", async () => {
    open("/bench");
    await headingIs("Parçalar");
    expect(document.title).toBe("Parçalar · HQ");
    expect(document.querySelector('[data-bench="button.main.M.pressed"]')).not.toBeNull();
  });

  it("is not found for anyone but our seats", async () => {
    open("/bench", {
      ...signedIn,
      "GET /api/me": [200, { ...sample.me, person: { ...sample.me.person, role: "guest" } }],
    });
    await headingIs("Sayfa bulunamadı");
    expect(screen.queryByText("Parçalar")).toBeNull();
  });

  it("lists every part of 11.4 and every frame row of 11.1", () => {
    expect(PARTS.map((p) => p.id)).toEqual(
      expect.arrayContaining([
        "button",
        "field",
        "menu",
        "picker",
        "command",
        "tabs",
        "card.brain",
        "card.report",
        "card.waiting",
        "row",
        "sheet",
        "panel",
        "window",
        "dialog",
        "stepflow",
        "chip",
        "process",
        "toast",
        "page",
        "switch",
        "frame.bar",
        "frame.line",
        "frame.strip",
        "frame.drop",
        "frame.ekle",
      ]),
    );
  });

  it("uses only Örnek names in its samples", async () => {
    const { readFileSync } = await import("node:fs");
    const text = ["samples.ts", "parts.tsx", "frame.tsx"]
      .map((f) => readFileSync(new URL(f, import.meta.url), "utf8"))
      .join("\n");
    // Every quoted name of a company or a Brain starts with Örnek.
    const names = text.match(/"[A-ZÇĞİÖŞÜ][a-zçğıöşü]+ (Lojistik|Sigorta|Yapı|HQ|A\.Ş\.)"/g) ?? [];
    expect(names.filter((n) => !n.startsWith('"Örnek'))).toEqual([]);
  });
});
