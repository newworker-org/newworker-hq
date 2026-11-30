// A6 round 1: the live check refuses to run when search by meaning is off or its server does not answer.
import { describe, expect, it } from "vitest";
import { engineAnswerCheck, reasonOf } from "../src/cli/engine-answer-check.js";

const env = {
  ANTHROPIC_API_KEY: "ornek-anahtar",
  ACCESS_DATABASE_URL: "postgres://x:y@127.0.0.1:1/z",
};

describe("engine:answer-check", () => {
  it("refuses when HQ_MEANING_URL is not set, before any call", async () => {
    const said: string[] = [];
    const code = await engineAnswerCheck(env, ["--file", "yok.yaml"], (l) => said.push(l));
    expect(code).toBe(2);
    expect(said.join("\n")).toMatch(/Search by meaning is off.*No call was made/);
  });
  it("refuses when the meaning server does not answer", async () => {
    const said: string[] = [];
    const code = await engineAnswerCheck(
      { ...env, HQ_MEANING_URL: "http://127.0.0.1:1" },
      ["--file", "yok.yaml"],
      (l) => said.push(l),
    );
    expect(code).toBe(2);
    expect(said.join("\n")).toMatch(/does not answer.*No call was made/);
  });
  it("counts reasons by the rule's name only", () => {
    expect(reasonOf("skipped", 'refused: cited text not found: "Örnek metin" is not in it')).toBe(
      "cited text not found",
    );
    expect(
      reasonOf(
        "skipped",
        "moved to Thinking: code check (number): the number 5 is not in its fact",
      ),
    ).toBe("code check (number)");
    expect(reasonOf("sent", "x")).toBeNull();
  });
});
