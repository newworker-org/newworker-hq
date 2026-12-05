// The counts in the bar and where each one comes from (frame/Counts.tsx).

import type { BrainCard } from "@hq/contracts";
import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { forView } from "../map/place.js";
import { sampleMap } from "../map/sample.js";
import * as sample from "../test/fixtures.js";
import { headingIs, open, signedIn } from "../test/open.js";
import { countParts } from "./Counts.js";

const line = () => document.querySelector("[data-counts]")?.textContent;
const f = (n: number) => n.toLocaleString("tr-TR");
const total = sampleMap.total;
const teams = {
  teams: [
    { key: "a", mark: "AR", name: "Araştırma", working: 1, waiting_for_person: 2, stopped: 0 },
    { key: "b", mark: "SU", name: "Sunum", working: 0, waiting_for_person: 1, stopped: 0 },
  ],
};

describe("what the count readout is made of", () => {
  it("bilgi, bağ and boşluk come from the Map's totals, bekliyor from the teams, and nothing else is shown", () => {
    expect(countParts({ total: { claims: 3201, ties: 3663, holes: 261 } }, 3)).toEqual([
      { key: "bilgi", n: 3201, word: "bilgi" },
      { key: "bag", n: 3663, word: "bağ" },
      { key: "bosluk", n: 261, word: "boşluk" },
      { key: "bekliyor", n: 3, word: "bekliyor" },
    ]);
    // A number with no source is left out, never made up.
    expect(countParts(undefined, null)).toEqual([]);
    expect(countParts(undefined, 0).map((p) => p.word)).toEqual(["bekliyor"]);
    expect(
      countParts({ total: { claims: 1, ties: 2, holes: 3 } }, null).map((p) => p.word),
    ).toEqual(["bilgi", "bağ", "boşluk"]);
  });

  it("in newworker's scope: the three of our own Brain's Map and what teams hold for a person", async () => {
    open("/", { ...signedIn, "GET /api/teams": [200, teams] });
    await headingIs("Örnek Şirket");
    await waitFor(() =>
      expect(line()).toBe(
        `${f(total.claims)} bilgi · ${f(total.ties)} bağ · ${f(total.holes)} boşluk · 3 bekliyor`,
      ),
    );
  });

  it("until the teams route answers there is no bekliyor, and no money anywhere", async () => {
    open("/", signedIn);
    await headingIs("Örnek Şirket");
    await waitFor(() => expect(line()).toMatch(/boşluk$/));
    expect(line()).not.toMatch(/bekliyor|\$/);
  });

  it("inside a Brain: the Brain's own three, and no bekliyor (no count of waits for one Brain yet)", async () => {
    open("/brains/ornek-danismanlik", { ...signedIn, "GET /api/teams": [200, teams] });
    await headingIs(sample.brain.brain.name);
    await waitFor(() =>
      expect(line()).toBe(
        `${f(total.claims)} bilgi · ${f(total.ties)} bağ · ${f(total.holes)} boşluk`,
      ),
    );
  });

  it("in a customer's Brain Onlar counts without what is ours alone, and Biz counts all of it", async () => {
    const cust = {
      ...sample.brains[4],
      slug: "ornek-tekstil",
      name: "Örnek Tekstil",
      phase: "P3",
    } as BrainCard;
    const { user } = open("/brains/ornek-tekstil", {
      ...signedIn,
      "GET /api/brains/ornek-tekstil": [200, { ...sample.brain, brain: cust }],
    });
    await headingIs("Örnek Tekstil");
    const say = (t: { claims: number; ties: number; holes: number }) =>
      `${f(t.claims)} bilgi · ${f(t.ties)} bağ · ${f(t.holes)} boşluk`;
    // Make the first area of the sample one that only we see, for this test.
    const area = sampleMap.sections[0];
    if (!area) throw new Error("the sample has no area");
    area.us_only = true;
    try {
      const theirs = forView(sampleMap, "their").total;
      expect(theirs.claims).toBe(total.claims - area.claims);
      expect(theirs).not.toEqual(total);
      await waitFor(() => expect(line()).toBe(say(total)));
      await user.click(screen.getByRole("button", { name: "Onlar" }));
      await waitFor(() => expect(line()).toBe(say(theirs)));
      await user.click(screen.getByRole("button", { name: "Biz" }));
      await waitFor(() => expect(line()).toBe(say(total)));
    } finally {
      area.us_only = false;
    }
  });

  it("counts are the same text on every place of the scope", async () => {
    open("/teams", signedIn);
    await headingIs("Ekipler");
    await waitFor(() => expect(screen.getByText("bilgi", { exact: false })).toBeTruthy());
    expect(line()).toMatch(/^[\d.]+ bilgi/);
  });
});
