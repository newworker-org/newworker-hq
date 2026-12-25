// What a checker hands in, piece by piece (src/case-run/checks.ts). Pure.

import { describe, expect, it } from "vitest";
import { checksWork } from "../../src/case-run/checks.js";
import type { PageSeen, Said } from "../../src/case-run/talk.js";
import { checksFile } from "../../src/customer/forms.js";
import { claim, guess, SITE } from "./sample-run.js";

const page = (n: number, address: string, more: Partial<PageSeen> = {}): PageSeen => ({
  ...{ n, id: `id-${n}`, address, opened: "content", title: `Sayfa ${n}`, day: null, own: 900 },
  ...{ at: `2026-12-25T11:0${n}:00Z`, ...more },
});
const nothingSeen = (no: number, addresses: string[]) =>
  claim(no, {
    ...{ absent: true, address: null, quote: null, title: null },
    lookedAt: addresses.map((address) => ({ address, opened: "content" })),
  });
const CLAIMS = [claim(1), nothingSeen(2, [`${SITE}/a`, `${SITE}/b`]), guess(3, [1])];

function talk(pages: PageSeen[], claims = CLAIMS) {
  const work = checksWork({
    ...{ case: SITE, by: { agent: "checker", model: "ornek-model" }, claims, absentNeeds: 600 },
    clock: { now: () => new Date("2026-12-25T11:30:00Z") },
  });
  const so = { took: [] as unknown[], refused: [] as string[] };
  const now = () => ({
    ...{ ...so, left: [], lookups: 3, orderedAt: "2026-12-25T11:00:00Z" },
    pages: new Map(pages.map((p) => [p.n, p])),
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
const says = (no: number, verdict: string) => ({ claim: no, verdict, saw: "Sayfada böyle." });
const ALL = [page(1, `${SITE}/1`), page(2, `${SITE}/a`), page(3, `${SITE}/b`)];

describe("a verdict", () => {
  it("counts once its page was opened in this talk, however the address is written", async () => {
    const shown = page(1, `${SITE.replace("//", "//www.")}/1/`);
    expect((await talk([shown]).hand({ checks: [says(1, "holds")] })).text).toBe("Taken: claim 1.");
    const { text } = await talk([]).hand({ checks: [says(1, "holds")] });
    expect(text).toMatch(/claim 1: you haven't opened its page yet: .*\/1$/);
  });
  it.each<[string, PageSeen[], object, RegExp]>([
    [
      "of a page that refused",
      [page(1, `${SITE}/1`, { opened: "refused" })],
      says(1, "holds"),
      /this is cannot_open/,
    ],
    [
      "that a claim fell on a page that refused",
      [page(1, `${SITE}/1`, { opened: "refused" })],
      says(1, "does_not_hold"),
      /this is cannot_open/,
    ],
    [
      "that nothing is there, with a page still closed",
      ALL.slice(0, 2),
      says(2, "holds"),
      /haven't opened all its pages yet: .*\/b$/,
    ],
    [
      "that nothing is there, on half a page",
      [ALL[1] as PageSeen, page(3, `${SITE}/b`, { opened: "part" })],
      says(2, "holds"),
      /page 3 did not open whole/,
    ],
    [
      "that nothing is there, on a page of a few words",
      [ALL[1] as PageSeen, page(3, `${SITE}/b`, { own: 20 })],
      says(2, "holds"),
      /page 3 has only 20 letters/,
    ],
    ["that a conclusion could not be opened", ALL, says(3, "cannot_open"), /has no page to open/],
    ["about a claim of somebody else's list", ALL, says(9, "holds"), /not in your list/],
    ["nobody knows", ALL, says(1, "maybe"), /verdict/],
  ])("is refused: one %s", async (_, pages, check, why) => {
    const { said, text } = await talk(pages).hand({ checks: [check] });
    expect(text).toMatch(why);
    expect(said.took).toBeUndefined();
  });
  it("that the missing thing stands there needs one page, not all", async () => {
    const { text } = await talk(ALL.slice(0, 2)).hand({ checks: [says(2, "does_not_hold")] });
    expect(text).toBe("Taken: claim 2.");
  });
});

describe("a page that gives orders", () => {
  it("is reported by its number, and kept by its address", async () => {
    const t = talk(ALL);
    const { said } = await t.hand({ checks: [says(1, "holds")], gave_orders: [2, 2] });
    expect(said.gaveOrders).toEqual([`${SITE}/a`]);
    // Also with a piece that holds nothing else.
    expect((await t.hand({ gave_orders: [1] })).said.gaveOrders).toEqual([`${SITE}/1`]);
    const { said: wrong, text } = await t.hand({ gave_orders: [9], checks: [says(1, "holds")] });
    expect(wrong.gaveOrders).toBeUndefined();
    expect(text).toBe(
      "Taken: claim 1.\nNot taken:\n- gave_orders: there is no page 9 in this talk",
    );
  });
});

describe("the whole of it", () => {
  it("becomes a checks/1 file, each claim once, as it was said last", async () => {
    const t = talk(ALL);
    await t.hand({ checks: [says(3, "holds"), says(1, "holds")] });
    expect(t.still()).toBe("Claims without a verdict: 2.");
    const { file } = await t.hand({
      checks: [says(1, "does_not_hold"), says(2, "holds")],
      done: true,
    });
    const read = checksFile.parse(file);
    expect(read.checks.map((c) => [c.claim, c.verdict])).toEqual([
      [1, "does_not_hold"],
      [2, "holds"],
      [3, "holds"],
    ]);
    expect(read).toMatchObject({ case: SITE, by: { agent: "checker" }, work: { lookups: 3 } });
  });
  it("asks once for what is left. Then a page nobody came to counts as not opened, and a conclusion stays unchecked", async () => {
    const t = talk(ALL.slice(0, 1));
    const first = await t.hand({ checks: [says(1, "holds")], done: true });
    expect(first.file).toBeUndefined();
    expect(first.text).toMatch(/no verdict for claim 2, 3/);
    const read = checksFile.parse((await t.hand({ done: true })).file);
    expect(read.checks).toMatchObject([
      { claim: 1, verdict: "holds" },
      { claim: 2, verdict: "cannot_open", saw: "Denetimde bu sayfaya sıra gelmedi." },
    ]);
  });
  it("is done with nothing to save when only conclusions were left and nobody judged one", async () => {
    const t = talk([], [guess(3, [1])]);
    await t.hand({ done: true });
    expect((await t.hand({ done: true })).file).toBeNull();
  });
});
