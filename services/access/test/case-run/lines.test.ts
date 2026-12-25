// What a writer hands in, line by line (src/case-run/lines.ts). Pure.

import { describe, expect, it } from "vitest";
import { linesWork } from "../../src/case-run/lines.js";
import type { Said } from "../../src/case-run/talk.js";
import { readingFile } from "../../src/customer/forms.js";
import { version } from "../customer/sample.js";
import { claim, SITE } from "./sample-run.js";

const CLAIMS = [
  claim(1, { verdict: "holds", words: "Örnek Ambalaj cam kavanoz üretiyor." }),
  claim(2, { verdict: "does_not_hold", words: "Fiyatlar yüzde 12 arttı." }),
  claim(3, {
    ...{ verdict: "holds", question: "buyer", aboutPerson: "p1", value: "Deniz Örnekoğlu" },
    words: "Satışı Deniz Örnekoğlu yürütüyor.",
  }),
];
const IDEA = {
  ...{ about: "idea", text: "Teslim süresini konuşun.", because: "Kavanoz alıyorsunuz." },
  ...{ claims: [1], profile: ["price-first"] },
};

function talk() {
  const work = linesWork({
    ...{ version: version(), claims: CLAIMS, case: SITE },
    ...{ by: { agent: "writer", model: "ornek-model" } },
    clock: { now: () => new Date("2026-12-25T11:30:00Z") },
  });
  const so = { took: [] as unknown[], refused: [] as string[] };
  const now = () => ({
    ...{ ...so, left: [], lookups: 0, orderedAt: "2026-12-25T11:00:00Z", pages: new Map() },
  });
  return {
    still: () => work.still(now()),
    async hand(input: unknown) {
      const answer = await work.take(input, now());
      const said: Said = answer.said;
      if (said.took !== undefined) so.took.push(said.took);
      so.refused.push(...(said.refused ?? []));
      return { ...answer, text: said.text ?? "" };
    },
  };
}

describe("a line", () => {
  it.each<[string, object, RegExp]>([
    ["on a claim that fell", { claims: [2] }, /claim 2 does not stand/],
    ["with a number nobody gave it", { text: "Yüzde 30 indirim isteyin." }, /30 stands in none/],
    [
      "with a person's name",
      { claims: [3], text: "Deniz Örnekoğlu ile konuşun." },
      /a person's name/,
    ],
    ["about nothing the team knows", { about: "x" }, /no opening line and no part/],
  ])("%s is refused alone, and the others are taken", async (_, change, why) => {
    const who = { ...IDEA, about: "who" };
    const { said, text } = await talk().hand({ lines: [{ ...IDEA, ...change }, who] });
    expect(text).toMatch(why);
    expect(text).toMatch(/^Taken: who\./);
    expect(said.took).toMatchObject({ lines: [{ about: "who" }] });
  });
  it("that was refused twice stays out", async () => {
    const t = talk();
    const bad = { lines: [{ ...IDEA, claims: [2] }] };
    await t.hand(bad);
    expect((await t.hand(bad)).text).toMatch(/Refused twice, so it is left out/);
    expect((await t.hand({ lines: [IDEA] })).text).toMatch(/idea: it was refused twice/);
  });
});

describe("the whole of it", () => {
  it("becomes a reading/1 file with each line once, as it was said last", async () => {
    const t = talk();
    await t.hand({ lines: [IDEA, { ...IDEA, about: "who" }] });
    expect(t.still()).toBe("Lines so far: idea, who.");
    const again = { ...IDEA, text: "Önce teslim süresini konuşun." };
    const read = readingFile.parse((await t.hand({ lines: [again], done: true })).file);
    expect(read.lines.map((l) => [l.about, l.text])).toEqual([
      ["idea", "Önce teslim süresini konuşun."],
      ["who", "Teslim süresini konuşun."],
    ]);
  });
  it("may be nothing at all, said twice", async () => {
    const t = talk();
    const first = await t.hand({ done: true });
    expect([first.file, first.text]).toEqual([
      undefined,
      expect.stringMatching(/no line is taken/),
    ]);
    expect((await t.hand({ done: true })).file).toBeNull();
  });
});
