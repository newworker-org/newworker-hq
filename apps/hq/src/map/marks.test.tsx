// R4.3: on a replayed round, a question's hollow mark turns solid without a reload (yellow for 4 s), and a tap opens
// the fact that answered it, with its quote and page. jsdom has no WebGL: the drawing is a stand-in that records.

import { claimSheet } from "@hq/contracts";
import { act, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { brain } from "../test/fixtures.js";
import { open, signedIn } from "../test/open.js";
import type { MapEvents } from "./BrainMap.js";
import { place } from "./place.js";
import { sampleMap } from "./sample.js";

const drawn = vi.hoisted(() => ({
  events: null as MapEvents | null,
  loads: [] as boolean[],
  flashed: [] as number[][],
}));
vi.mock("./BrainMap.js", () => ({
  createBrainMap: (_c: unknown, _w: unknown, _o: unknown, on: MapEvents) => {
    drawn.events = on;
    return {
      load: (_p: unknown, _n: unknown, keep?: boolean) => drawn.loads.push(keep === true),
      flash: (dots: number[]) => drawn.flashed.push([...dots]),
      select: (dot: number) => on.select(dot),
      setFilter: () => {},
      fit: () => {},
      focus: () => {},
      zoom: () => {},
      setTurn: () => {},
      setLook: () => {},
      get turning() {
        return true;
      },
      setPadLeft: () => {},
      destroy: () => {},
    };
  },
}));

const SLUG = "ornek-danismanlik";
const base = `GET /api/brains/${SLUG}`;
const CLAIM = "00000000-0000-4000-8000-000000007301";
const asked = sampleMap.holes[0] as (typeof sampleMap.holes)[number];
const found = {
  ...sampleMap,
  brain: { ...sampleMap.brain, slug: SLUG },
  holes: sampleMap.holes.slice(1),
  total: { ...sampleMap.total, holes: sampleMap.total.holes - 1 },
  answered: [
    {
      section_code: asked.section_code,
      question_code: asked.question_code,
      label: asked.label,
      claim_id: CLAIM,
      kind: "fact" as const,
      trust: "checked" as const,
    },
  ],
};
const claim = claimSheet.parse({
  claim: {
    id: CLAIM,
    kind: "fact",
    short: "Örnek bulunan bilgi",
    body: "Örnek Danışmanlık 50 kişi çalıştırıyor.",
    state: "live",
    trust: "checked",
    section_code: asked.section_code,
    true_from: "2025-05-10",
    true_to: null,
    quote: "Örnek Danışmanlık bugün 50 kişi çalıştırıyor.",
    passage: {
      id: "00000000-0000-4000-8000-000000007302",
      body: "Örnek sayfa.",
      page: 3,
      context: null,
    },
    source: { id: "00000000-0000-4000-8000-000000007303", title: "Örnek haber", kind: "web" },
    check_verdict: "holds",
    marks: 0,
  },
});

beforeEach(() => {
  drawn.events = null;
  drawn.loads = [];
  drawn.flashed = [];
});

describe("a question found during a round (R4.3)", () => {
  it("a listed thing's rows are satır and stay out of the bilgi count; people are çalışan", async () => {
    const [first, second] = sampleMap.things as [
      (typeof sampleMap.things)[number],
      (typeof sampleMap.things)[number],
    ];
    const map = {
      ...sampleMap,
      brain: { ...sampleMap.brain, slug: SLUG },
      things: [{ ...first, listed: true }, { ...second, people: 50 }, ...sampleMap.things.slice(2)],
    };
    const page = open(`/brains/${SLUG}`, { ...signedIn, [base]: [200, brain] });
    await waitFor(() => expect(drawn.loads).toEqual([false]));
    act(() => page.queries.setQueryData(["brains", SLUG, "map"], map));
    await waitFor(() => expect(drawn.loads.length).toBe(2));
    const facts = (sampleMap.total.claims - first.claims).toLocaleString("tr-TR");
    expect(await screen.findByText(new RegExp(`^${facts} bilgi`))).toBeTruthy();
    const placed = place(map);
    const listed = placed.things.find((t) => t.id === first.id);
    act(() => drawn.events?.select(listed?.dot ?? -1));
    expect(await screen.findByText("satır")).toBeTruthy();
    const counted = placed.things.find((t) => t.id === second.id);
    act(() => drawn.events?.select(counted?.dot ?? -1));
    expect(await screen.findByText("çalışan")).toBeTruthy();
  });

  it("fills its mark in place, yellow, without a reload, and a tap opens the fact's quote and page", async () => {
    const page = open(`/brains/${SLUG}`, {
      ...signedIn,
      [base]: [200, brain],
      [`${base}/claims/${CLAIM}`]: [200, claim],
      [`GET /api/queue?state=open&brain=${SLUG}&kind=clash&limit=50`]: [
        200,
        { items: [], next: null },
      ],
    });
    await waitFor(() => expect(drawn.loads).toEqual([false]));
    expect(drawn.flashed).toEqual([]);

    // The next read of the same Map, as the 8 s read during a round brings it.
    act(() => page.queries.setQueryData(["brains", SLUG, "map"], found));
    await waitFor(() => expect(drawn.loads).toEqual([false, true]));
    const after = place(found);
    const mark = after.holes.find((h) => h.question_code === asked.question_code);
    expect(mark?.answer?.claim_id).toBe(CLAIM);
    expect(drawn.flashed).toEqual([[mark?.dot]]);

    act(() => drawn.events?.select(mark?.dot ?? -1));
    expect(await screen.findByText("“Örnek Danışmanlık bugün 50 kişi çalıştırıyor.”")).toBeTruthy();
    expect(screen.getByText(/Kaynak: Örnek haber · 3\. sayfa/)).toBeTruthy();
  });
});
