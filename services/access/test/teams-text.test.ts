import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { teamsFromText } from "../src/teams.js";

// The Worker has no workers/ folder: it parses the bundled text without the cards check.
describe("config/teams.yaml as text, as the Worker reads it", () => {
  const text = readFileSync(
    join(import.meta.dirname, "..", "..", "..", "config", "teams.yaml"),
    "utf8",
  );

  it("parses to the four teams without a list of cards", () => {
    expect(teamsFromText(text).map((t) => t.mark)).toEqual(["AR", "TO", "SU", "BE"]);
  });

  it("still refuses a wrong edge", () => {
    expect(() => teamsFromText(text.replace("next: {to: report,", "next: {to: plan,"))).toThrow(
      /itself or an earlier step/,
    );
  });
});
