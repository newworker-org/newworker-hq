// The Map of a large Brain: 3,000 things, each area drawing its top 50 and one rest ball.
// jsdom has no WebGL, so the drawing part is a stand-in, as in view.test.tsx.

import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { open } from "../test/open.js";
import type { MapEvents } from "./BrainMap.js";
import { bigBrain } from "./bigbrain.js";
import { place } from "./place.js";
import { HUBS_PER_AREA, summarise } from "./summarise.js";

const drawn = vi.hoisted(() => ({ events: null as MapEvents | null, calls: [] as string[] }));

vi.mock("./sample.js", async () => {
  const { bigBrain } = await import("./bigbrain.js");
  const map = bigBrain(10, 300);
  const sections = map.sections.map((s) => ({
    ...s,
    claims: map.things.filter((t) => t.section_code === s.code).reduce((n, t) => n + t.claims, 0),
  }));
  return {
    sampleMap: {
      ...map,
      sections,
      total: {
        claims: sections.reduce((n, s) => n + s.claims, 0),
        ties: map.ties.length,
        holes: 0,
      },
    },
  };
});

vi.mock("./BrainMap.js", () => ({
  createBrainMap: (_c: unknown, _w: unknown, _o: unknown, on: MapEvents) => {
    drawn.events = on;
    return {
      load: () => drawn.calls.push("load"),
      select: (dot: number) => {
        drawn.calls.push(`select ${dot}`);
        on.select(dot);
      },
      hover: (at: unknown) => drawn.calls.push(`hover ${JSON.stringify(at)}`),
      setFilter: (area: number) => drawn.calls.push(`filter ${area}`),
      setLit: (things: number[] | null) => drawn.calls.push(`lit ${things?.join(",") ?? "-"}`),
      fit: () => drawn.calls.push("fit"),
      setTurn: () => {},
      setLook: () => {},
      focus: () => {},
      zoom: () => {},
      turning: true,
      setPadLeft: () => {},
      destroy: () => {},
    };
  },
}));

const placed = place(summarise(bigBrain(10, 300)));

beforeEach(() => {
  drawn.events = null;
  drawn.calls = [];
});

async function openMap() {
  const page = open("/brains/ornek-danismanlik");
  await page.user.click(await screen.findByRole("button", { name: "Alanlar" }));
  const groups = await screen.findByRole("list", { name: "Gruplar" });
  await waitFor(() => expect(drawn.calls).toContain("load"));
  return { ...page, groups };
}

describe("a Brain of 3,000 things", { timeout: 30_000 }, () => {
  it("says the true count on the root card", async () => {
    await openMap();
    drawn.events?.select(0);
    const card = await screen.findByRole("region", { name: "Örnek" });
    expect(card.textContent).toContain("3.000 konu");
  });

  it("opens the company card from the mark in the middle", async () => {
    const { user } = await openMap();
    drawn.events?.select(0);
    const card = await screen.findByRole("region", { name: "Örnek" });
    await user.click(within(card).getByRole("button", { name: "Şirket kartı" }));
    expect(await screen.findByRole("dialog", { name: "Örnek" })).toBeTruthy();
  });

  it("lists at most 50 buttons in an open area, then one plain line for the rest", async () => {
    const { groups, user } = await openMap();
    await user.click(
      within(groups).getAllByRole("button", { name: /Örnek alan/ })[0] as HTMLElement,
    );
    const lists = within(groups).getAllByRole("list");
    const subs = lists[0] as HTMLElement;
    expect(within(subs).getAllByRole("button").length).toBeLessThanOrEqual(HUBS_PER_AREA);
    expect(within(subs).getAllByRole("button").length).toBe(HUBS_PER_AREA);
    expect(within(subs).getByText(`ve ${300 - HUBS_PER_AREA} konu daha`)).toBeTruthy();
    expect(within(subs).queryByRole("button", { name: /konu daha/ })).toBeNull();
  });

  it("gives a rest ball a card with Alanı göster, and no Aç", async () => {
    const { user } = await openMap();
    const rest = placed.things.find((t) => t.rest > 0) as (typeof placed.things)[number];
    drawn.events?.select(rest.dot);
    const card = await screen.findByRole("region", {
      name: `+${300 - HUBS_PER_AREA} konu`,
    });
    expect(card.textContent).toContain(`Bu alanda ${300 - HUBS_PER_AREA} konu daha var, toplam`);
    expect(within(card).queryByRole("button", { name: "Aç" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Sor" })).toBeNull();
    await user.click(within(card).getByRole("button", { name: "Alanı göster" }));
    expect(drawn.calls.some((c) => c.startsWith("filter "))).toBe(true);
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: `+${300 - HUBS_PER_AREA} konu` })).toBeNull(),
    );
  });

  it("opens the groups panel when Alanı göster is pressed and the panel was shut", async () => {
    const wide = window.innerWidth;
    window.innerWidth = 600;
    try {
      const page = open("/brains/ornek-danismanlik");
      await waitFor(() => expect(drawn.calls).toContain("load"), { timeout: 15_000 });
      const toggle = await screen.findByRole("button", { name: "Alanlar" });
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByRole("list", { name: "Gruplar" })).toBeNull();
      const rest = placed.things.find((t) => t.rest > 0) as (typeof placed.things)[number];
      drawn.events?.select(rest.dot);
      const card = await screen.findByRole("region", {
        name: `+${300 - HUBS_PER_AREA} konu`,
      });
      await page.user.click(within(card).getByRole("button", { name: "Alanı göster" }));
      expect(await screen.findByRole("list", { name: "Gruplar" })).toBeTruthy();
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
    } finally {
      window.innerWidth = wide;
    }
  });
});
