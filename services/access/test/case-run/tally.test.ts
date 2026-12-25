// What a run leaves when its words are gone (src/case-run/tally.ts). Pure.

import { expect, it } from "vitest";
import type { Said } from "../../src/case-run/talk.js";
import { tallyOf } from "../../src/case-run/tally.js";
import { steps } from "./sample-run.js";

const search = (where: "our_sites" | "web", ...addresses: string[]) => ({
  ...({ part: "quick", talk: 1, kind: "search" } as const),
  message: {
    where,
    found: addresses.length + 1,
    knows: Object.fromEntries(addresses.map((a) => [a, a])),
  } satisfies Said,
});
const page = (address: string, opened = "content", talk = 1) => ({
  ...({ part: "quick", talk, kind: "page" } as const),
  message: { page: { n: 1, id: "1", address, opened, title: null, day: null, own: 9, at: "" } },
});

it("counts for each way of searching what it found, what opened of it and what held in the end", () => {
  const list = steps(
    ...[
      search("our_sites", "https://a.example/1"),
      search("web", "https://a.example/1", "https://b.example/2"),
    ],
    ...[
      page("https://www.a.example/1"),
      page("https://a.example/1"),
      page("https://b.example/2", "refused"),
    ],
    // What the checker opens is no search of the researcher.
    page("https://b.example/2", "content", 2),
  );
  const claims = [
    { address: "https://a.example/1", holds: true },
    { address: "https://a.example/1", holds: false },
    { address: "https://nobody.example/", holds: true },
    { address: null, holds: true },
  ];
  expect(tallyOf(list, claims).searches).toEqual({
    our_sites: { made: 1, found: 2, opened: 1, held: 1 },
    web: { made: 1, found: 3, opened: 0, held: 0 },
  });
});
it("keeps which questions lost an answer that could not be shown, and no word of it", () => {
  const left = (key: string, question: string) => ({
    ...({ part: "gather", talk: 1, kind: "hand_in" } as const),
    message: { left: [{ key, question, page: 3 }] },
  });
  expect(
    tallyOf(steps(left("a", "owner"), left("b", "owner"), left("c", "changed")), []).left,
  ).toEqual({
    owner: 2,
    changed: 1,
  });
  expect(tallyOf(steps({ part: "gather", kind: "note" }), [])).toMatchObject({ left: {} });
});
