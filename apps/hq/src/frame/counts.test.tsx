// The counts in the bar and where each one comes from (frame/Counts.tsx).

import type { BrainCard } from "@hq/contracts";
import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { forView } from "../map/place.js";
import { sampleMap } from "../map/sample.js";
import * as sample from "../test/fixtures.js";
import { headingIs, OWN, open, signedIn } from "../test/open.js";
import { countParts } from "./Counts.js";

const line = () => document.querySelector("[data-counts]")?.textContent;
const f = (n: number) => n.toLocaleString("tr-TR");
const total = sampleMap.total;
/** A queue reply of n items, from the invented ones. `next` set means more wait. */
const queue = (n: number, next: string | null = null) => ({
  items: Array.from({ length: n }, (_, i) => ({
    id: `00000000-0000-4000-8000-0000000${String(i).padStart(5, "0")}`,
    kind: "approve",
    title: "Örnek madde",
    state: "open",
    created_at: "2026-11-27T10:00:00Z",
    brain: null,
    points_at: null,
  })),
  next,
});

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

  it("our own Brain is a Brain like any other: its Map's three and its own open items", async () => {
    const { calls } = open(OWN, {
      ...signedIn,
      "GET /api/queue?state=open": [200, queue(13)],
      "GET /api/queue?state=open&brain=ornek-sirket": [200, queue(2)],
    });
    await headingIs("Örnek Şirket");
    await waitFor(() =>
      expect(line()).toBe(
        `${f(total.claims)} bilgi · ${f(total.ties)} bağ · ${f(total.holes)} boşluk · 2 bekliyor`,
      ),
    );
    expect(calls.some((c) => c.call === "GET /api/queue?state=open")).toBe(false);
  });

  it("more than a page of open items says 50+", async () => {
    open("/brains", {
      ...signedIn,
      "GET /api/queue?state=open": [200, queue(50, "2026-11-27T10:00:00Z")],
    });
    await headingIs("Beyinler");
    await waitFor(() => expect(line()).toMatch(/50\+ bekliyor tüm Beyinlerde$/));
  });

  it("at the HQ: no bilgi, bağ or boşluk (the HQ has no Map), only bekliyor of every Brain", async () => {
    open("/brains", { ...signedIn, "GET /api/queue?state=open": [200, queue(13)] });
    await headingIs("Beyinler");
    await waitFor(() => expect(line()).toBe("13 bekliyor tüm Beyinlerde"));
  });

  it("on Bugün the heading says what waits, so the bar does not", async () => {
    open("/today", { ...signedIn, "GET /api/queue?state=open": [200, queue(13)] });
    await headingIs("Bugün");
    await new Promise((done) => setTimeout(done, 200));
    expect(line()).toBeUndefined();
  });

  it("a failed queue read leaves the bar whole: no bekliyor, no error text", async () => {
    open(OWN, { ...signedIn, "GET /api/queue?state=open": [500, { error: "x" }] });
    await headingIs("Örnek Şirket");
    await waitFor(() =>
      expect(line()).toBe(
        `${f(total.claims)} bilgi · ${f(total.ties)} bağ · ${f(total.holes)} boşluk`,
      ),
    );
    expect(line()).not.toMatch(/bekliyor/);
    expect(document.body.textContent).not.toMatch(/hata|alınamadı|error/i);
  });

  it("until the queue answers there is no bekliyor, and no money anywhere", async () => {
    open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    await waitFor(() => expect(line()).toMatch(/boşluk$/));
    expect(line()).not.toMatch(/bekliyor|\$/);
  });

  it("inside a Brain: the Brain's own three, and the open items of that Brain asked with brain=<slug>", async () => {
    const { calls } = open("/brains/ornek-danismanlik", {
      ...signedIn,
      "GET /api/queue?state=open&brain=ornek-danismanlik": [200, queue(4)],
    });
    await headingIs(sample.brain.brain.name);
    await waitFor(() =>
      expect(line()).toBe(
        `${f(total.claims)} bilgi · ${f(total.ties)} bağ · ${f(total.holes)} boşluk · 4 bekliyor`,
      ),
    );
    expect(calls.some((c) => c.call === "GET /api/queue?state=open")).toBe(false);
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

  it("a page that is not the Map shows no Map numbers", async () => {
    open("/live", signedIn);
    await headingIs("Geçmiş");
    expect(line()).toBeUndefined();
  });
});
