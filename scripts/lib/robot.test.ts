import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  barProblems,
  beatCheck,
  errorSigns,
  fillRoute,
  isPage,
  isWorkingTime,
  overlap,
  pictureName,
  report,
  routePatterns,
  underStrip,
} from "./robot.js";

const bar = { x: 0, y: 0, width: 2570, height: 44 };
const at = (x: number, width = 80) => ({ x, y: 10, width, height: 20 });

describe("the list of pages", () => {
  const source = readFileSync(new URL("../../apps/hq/src/router.tsx", import.meta.url), "utf8");
  const patterns = routePatterns(source);

  it("reads every address of the real router", () => {
    expect(patterns).toContain("/");
    expect(patterns).toContain("/today");
    expect(patterns).toContain("/brains/$slug");
    expect(patterns).toContain("/brains/$slug/reports/thing/$id");
    expect(patterns).toContain("/brains/$slug/uploads/$batch");
    expect(patterns).toContain("/live");
  });

  it("reads each form of the router's own helpers", () => {
    const text = `at("map", Home), reportAt("report", X), createRoute({ path: "brains", a: 1 })`;
    expect(routePatterns(text)).toEqual(["/map", "/report", "/brains"]);
  });

  it("leaves out a catch-all, whose parameter is no id", () => {
    expect(isPage("/brains/$slug/$tab")).toBe(false);
    expect(isPage("/brains/$slug/reports/group/$key")).toBe(true);
    expect(isPage("/today")).toBe(true);
  });

  it("fills a pattern, or says that an id is missing", () => {
    expect(fillRoute("/brains/$slug/reports", { slug: "ornek" })).toBe("/brains/ornek/reports");
    expect(fillRoute("/brains/$slug/uploads/$batch", { slug: "ornek" })).toBeNull();
    expect(fillRoute("/today", {})).toBe("/today");
  });
});

describe("picture names", () => {
  it("come from the pattern and the width, not from what is on screen", () => {
    expect(pictureName("/", 2570)).toBe("home-2570.png");
    expect(pictureName("/brains/$slug/reports/thing/$id", 1536)).toBe(
      "brains-slug-reports-thing-id-1536.png",
    );
  });
});

describe("working hours", () => {
  it("are Monday to Friday, 09:00 to 19:00 in Istanbul", () => {
    // 2026-12-09 is a Wednesday. Istanbul is UTC+3.
    expect(isWorkingTime(new Date("2026-12-09T06:00:00Z"))).toBe(true); // 09:00
    expect(isWorkingTime(new Date("2026-12-09T05:59:00Z"))).toBe(false); // 08:59
    expect(isWorkingTime(new Date("2026-12-09T15:59:00Z"))).toBe(true); // 18:59
    expect(isWorkingTime(new Date("2026-12-09T16:00:00Z"))).toBe(false); // 19:00
    expect(isWorkingTime(new Date("2026-12-12T09:00:00Z"))).toBe(false); // Saturday
  });
});

describe("the beat", () => {
  const noon = new Date("2026-12-09T09:00:00Z");
  it("is skipped outside working hours", () => {
    expect(beatCheck(new Date("2026-12-12T09:00:00Z"), null).status).toBe("skipped");
  });
  it("passes with a beat in the last ten minutes", () => {
    expect(beatCheck(noon, new Date(noon.getTime() - 9 * 60_000)).status).toBe("ok");
  });
  it("fails with an older beat, or none", () => {
    expect(beatCheck(noon, new Date(noon.getTime() - 11 * 60_000)).status).toBe("failed");
    expect(beatCheck(noon, null).status).toBe("failed");
  });
});

describe("the top bar", () => {
  it("passes when the three zones fill the bar", () => {
    const content = { left: [at(12), at(60)], middle: [at(1100, 300)], right: [at(2400, 150)] };
    expect(barProblems(bar, { ...content, right: [at(2400, 160)] })).toEqual([]);
  });
  it("fails when a zone is empty", () => {
    const problems = barProblems(bar, { left: [at(12)], middle: [], right: [at(2480)] });
    expect(problems.join("\n")).toContain("middle zone");
  });
  it("fails when the content is bunched to the left, with a wide hole", () => {
    const problems = barProblems(bar, {
      left: [at(12)],
      middle: [at(200, 300)],
      right: [at(2480, 80)],
    });
    expect(problems.some((p) => p.includes("empty stretch"))).toBe(true);
  });
  it("fails when nothing reaches the right edge", () => {
    const problems = barProblems(bar, { left: [at(12)], middle: [at(300)], right: [at(600)] });
    expect(problems.some((p) => p.includes("right edge"))).toBe(true);
  });
});

describe("under the strip", () => {
  const strip = { x: 0, y: 1250, width: 1536, height: 34 };
  it("finds a box that meets the strip, not one that only touches it", () => {
    const drawn = [
      { label: "div.a", box: { x: 10, y: 1240, width: 100, height: 20 } },
      { label: "div.b", box: { x: 10, y: 1200, width: 100, height: 50 } },
      { label: "div.c", box: { x: 10, y: 900, width: 100, height: 20 } },
    ];
    expect(underStrip(strip, drawn).map((d) => d.label)).toEqual(["div.a"]);
    expect(overlap(strip, drawn[1]?.box as never)).toBeNull();
  });
});

describe("an error state", () => {
  it("is found in the app's words and in an alert", () => {
    expect(errorSigns("HQ yanıt vermedi.\nYeniden dene", [])).toHaveLength(2);
    expect(errorSigns("fine", ["Çıkış yapılamadı."])).toHaveLength(1);
    expect(errorSigns("Bugün. Beklemede 3 satır.", [])).toEqual([]);
  });
});

describe("the report", () => {
  it("lists each failure under its page and fails", () => {
    const { text, failed } = report(
      [
        { name: "/today at 2570", failures: [] },
        { name: "/live at 2570", failures: ["a", "b"] },
      ],
      { status: "skipped", message: "x" },
    );
    expect(failed).toBe(true);
    expect(text).toContain("FAILED  /live at 2570\n          - a\n          - b");
    expect(text).toContain("ok      /today at 2570");
  });
  it("passes when every page and the beat are fine or skipped", () => {
    expect(report([{ name: "p", failures: [] }], { status: "skipped", message: "x" }).failed).toBe(
      false,
    );
  });
});
