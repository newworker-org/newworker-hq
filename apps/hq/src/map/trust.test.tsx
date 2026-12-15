// Durum, Yaş and Kaynak in the Map's Görünüm (W4.4, B2). jsdom has no WebGL, so the drawing part is a
// stand-in that keeps the last paint it was given; a colour is read as the token the paint names.

import { type MapFact, thingSheet } from "@hq/contracts";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { brain } from "../test/fixtures.js";
import { later, open, type Replies, signedIn } from "../test/open.js";
import type { MapEvents } from "./BrainMap.js";
import { factDots } from "./bind.js";
import type { Paint } from "./look.js";
import { place } from "./place.js";
import { heatMap, sampleMap } from "./sample.js";

const drawn = vi.hoisted(() => ({
  events: null as MapEvents | null,
  paint: undefined as Paint | null | undefined,
  show: undefined as { group: number | null } | undefined,
  // The page has handed the drawing its dots (load), which also clears any selection.
  ready: false,
}));
vi.mock("./BrainMap.js", () => ({
  createBrainMap: (_c: unknown, _w: unknown, _o: unknown, on: MapEvents) => {
    drawn.events = on;
    return {
      load: () => {
        drawn.ready = true;
      },
      select: (dot: number) => on.select(dot),
      hover: () => {},
      setFilter: () => {},
      fit: () => {},
      focus: () => {},
      zoom: () => {},
      setTurn: () => {},
      setLook: (_l: unknown, paint: Paint | null, show?: { group: number | null }) => {
        drawn.paint = paint;
        drawn.show = show;
      },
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
const placed = place(sampleMap);
const ki = placed.things.findIndex((t) => t.name === "Örnek Kimya");
const kimya = placed.things[ki] as (typeof placed.things)[number];
const dots = factDots(placed, ki);
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const N = Math.min(dots.length, 200);
const sheet = thingSheet.parse({
  thing: {
    id: kimya.id,
    name: "Örnek Kimya",
    type_key: "company",
    type_label: "Şirket",
    section_code: "M",
    kind: "company",
  },
  claims: Array.from({ length: N }, (_, n) => ({
    id: uuid(5000 + n),
    kind: "fact",
    short: `Örnek bilgi ${n}`,
    trust: "draft",
  })),
  ties: [],
  open_questions: [],
  report: null,
  claims_next: null,
});
const TRUSTS = ["confirmed", "checked", "draft"] as const;
const SOURCES = [null, { kind: "file", origin: "upload" }, { kind: "notice", origin: "lookup" }];
// The facts read is newest first, not the sheet's order: a dot finds its fact by id.
const facts: MapFact[] = Array.from({ length: N }, (_, n) => ({
  id: uuid(5000 + n),
  kind: "fact" as const,
  trust: TRUSTS[n % 3] as MapFact["trust"],
  source: SOURCES[n % 3] ?? null,
  // Dot 0 is new, 1 half a year old, 2 older; the second of each three waits for an answer.
  learned_at: [
    "2026-12-09T10:00:00+03:00",
    "2026-07-01T10:00:00+03:00",
    "2025-01-01T10:00:00+03:00",
  ][n % 3] as string,
  flags: n % 3 === 1 ? ["waiting" as const] : [],
})).reverse();

function openMap(more: Replies = {}) {
  return open(`/brains/${SLUG}`, {
    ...signedIn,
    [base]: [200, brain],
    [`${base}/things/${kimya.id}`]: [200, sheet],
    [`${base}/map/things/${kimya.id}/facts`]: [200, { facts, next: null }],
    [`GET /api/queue?state=open&brain=${SLUG}&kind=clash&limit=50`]: [
      200,
      { items: [], next: null },
    ],
    ...more,
  });
}
async function pickView(user: ReturnType<typeof open>["user"], name: string) {
  await user.click(screen.getByRole("button", { name: /^Görünüm/ }));
  await user.click(await screen.findByRole("radio", { name: new RegExp(`^${name}`) }));
  await user.keyboard("{Escape}");
}
const legend = () => screen.getByRole("list", { name: "Renk" });
const entries = () =>
  within(legend())
    .getAllByRole("listitem")
    .map((l) => l.textContent);
const tokenOfThing = (p: Paint, i: number) => p.tokens[p.thing[i] as number];
const tokenOfDot = (p: Paint, d: number) => p.tokens[p.dot.get(d) as number];

beforeEach(() => {
  localStorage.clear();
  drawn.events = null;
  drawn.paint = undefined;
  drawn.show = undefined;
  drawn.ready = false;
});

describe("Durum, Yaş and Kaynak", () => {
  it("are all in the menu, in the order of part 12", async () => {
    const { user } = openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    await user.click(screen.getByRole("button", { name: /^Görünüm/ }));
    const rows = within(await screen.findByRole("radiogroup", { name: "Renk" })).getAllByRole(
      "radio",
    );
    expect(rows.map((m) => m.textContent?.match(/^(Dikkat|Alan|Durum|Yaş|Kaynak)/)?.[0])).toEqual([
      "Dikkat",
      "Alan",
      "Durum",
      "Yaş",
      "Kaynak",
    ]);
    // The sample Map sends no `attention`: Dikkat shows but is not offered, and the Map opens on Alan.
    expect(rows.map((m) => m.getAttribute("aria-disabled") ?? "ok")).toEqual([
      "true",
      "ok",
      "ok",
      "ok",
      "ok",
    ]);
  });

  it("are not drawn when the Map read has no checked counts (a control that does nothing)", async () => {
    const was = sampleMap.things;
    sampleMap.things = was.map(({ checked: _, ...t }) => t);
    try {
      const { user } = openMap();
      await waitFor(() => expect(drawn.ready).toBe(true));
      await user.click(screen.getByRole("button", { name: /^Görünüm/ }));
      expect(
        within(await screen.findByRole("radiogroup", { name: "Renk" }))
          .getAllByRole("radio")
          .map((m) => m.getAttribute("aria-disabled") ?? "ok"),
      ).toEqual(["true", "ok", "true", "ok", "true"]);
    } finally {
      sampleMap.things = was;
    }
  });

  it("the foot is the legend: Alan keeps the areas, the others the colours with a count each", async () => {
    const { user } = openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    expect(screen.queryByRole("list", { name: "Renk" })).toBeNull();
    expect(screen.getByRole("list", { name: "Büyüklük" })).toBeTruthy();
    await pickView(user, "Durum");
    expect(screen.queryByRole("list", { name: "Büyüklük" })).toBeNull();
    const text = entries();
    expect(text.length).toBeGreaterThanOrEqual(2);
    // Topics at rest: Denetlendi and AI yazdı, each with its number; they add up to every topic.
    expect(text.every((t) => /^(Denetlendi|AI yazdı|Sayı yok) \d/.test(t ?? ""))).toBe(true);
    const sum = text.reduce((n, t) => n + Number(t?.match(/(\d+)$/)?.[1]), 0);
    expect(sum).toBe(placed.things.reduce((n, t) => n + (t.rest > 0 ? t.rest : 1), 0));
    await pickView(user, "Kaynak");
    expect(entries()).toEqual(["Bir konu seçin"]);
    await pickView(user, "Yaş");
    // Yaş is one bar from "bugün" to the oldest, with the topics that have no date beside it.
    expect(entries()[0]).toMatch(/^bugün.*(gün|ay|yıl)$/);
    expect(
      entries()
        .slice(1)
        .every((t) => /^Tarihsiz \d/.test(t ?? "")),
    ).toBe(true);
    await pickView(user, "Alan");
    expect(screen.queryByRole("list", { name: "Renk" })).toBeNull();
  });

  it("opens on Dikkat when the Map read carries `attention`: a bar from 0 to the most, the glow on, and chips on a chosen topic", async () => {
    const was = sampleMap.things;
    sampleMap.things = heatMap.things;
    try {
      const { user } = openMap();
      await waitFor(() => expect(drawn.ready).toBe(true));
      await waitFor(() => expect(drawn.paint?.view).toBe("dikkat"));
      expect(drawn.paint?.ramp?.glow).toBe(true);
      const most = String(drawn.paint?.ramp?.max);
      expect(entries()).toEqual([`0${most}`]);
      // A choice kept in this browser still wins over the default.
      drawn.events?.select(kimya.dot);
      expect(await screen.findByText(/^Dikkat: \d+ bekliyor/)).toBeTruthy();
      await waitFor(() => expect(screen.getByText(/Kaynak: /)).toBeTruthy());
      await user.keyboard("{Escape}");
    } finally {
      sampleMap.things = was;
    }
  });

  it("a press on a legend entry shows only that group; a second press shows all", async () => {
    const { user } = openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    await pickView(user, "Durum");
    const first = within(legend()).getAllByRole("button")[0] as HTMLElement;
    expect(first.getAttribute("aria-pressed")).toBe("false");
    await user.click(first);
    expect(first.getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(drawn.show?.group).not.toBeNull());
    await user.click(first);
    expect(first.getAttribute("aria-pressed")).toBe("false");
    await waitFor(() => expect(drawn.show?.group).toBeNull());
  });

  it("Durum at rest: a topic with none checked and one with all checked are clearly apart", async () => {
    const { user } = openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    await pickView(user, "Durum");
    await waitFor(() => expect(drawn.paint?.view).toBe("durum"));
    const p = drawn.paint as Paint;
    const at = (pred: (t: (typeof sampleMap.things)[number]) => boolean) => {
      const t = sampleMap.things.find((x) => x.claims > 0 && pred(x));
      return placed.things.findIndex((x) => x.id === t?.id);
    };
    const none = at((t) => t.checked === 0);
    const all = at((t) => t.checked === t.claims);
    expect(none).toBeGreaterThanOrEqual(0);
    expect(all).toBeGreaterThanOrEqual(0);
    expect(tokenOfThing(p, all)).toBe("--nw-data-1");
    expect(tokenOfThing(p, none)).toBe("--nw-data-3");
  });

  it("Durum with a topic selected: each dot takes its own fact's state; a waiting fact is yellow", async () => {
    const { user } = openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    await pickView(user, "Durum");
    drawn.events?.select(kimya.dot);
    await waitFor(() => expect(drawn.paint?.dot.size).toBe(dots.length));
    const p = drawn.paint as Paint;
    expect([0, 1, 2].map((n) => tokenOfDot(p, dots[n] as number))).toEqual([
      "--nw-data-5",
      "--nw-yellow",
      "--nw-data-3",
    ]);
    // Counts are the dots', and the dots the sheet did not give a fact are named, never a step.
    expect(entries().join("|")).toContain("Yüklenmedi");
    expect(entries().join("|")).toContain("Onaylı");
    expect(tokenOfDot(p, dots[N] as number)).toBe("--nw-grey-4");
  });

  it("Yaş with a topic selected: each dot by its own date", async () => {
    const { user } = openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    await pickView(user, "Yaş");
    drawn.events?.select(kimya.dot);
    await waitFor(() => expect(drawn.paint?.ramp?.dot.size).toBe(dots.length));
    const p = drawn.paint as Paint;
    const t = (n: number) => p.ramp?.dot.get(dots[n] as number) as number;
    // Each dot by its own date on the ramp: a newer fact is never hotter than an older one.
    expect(t(0)).toBeLessThanOrEqual(t(1));
    expect(t(1)).toBeLessThanOrEqual(t(2));
    expect(t(0)).toBeLessThan(t(2));
  });

  it("reads the facts page by page until every bound fact is found", async () => {
    const CUT = "BBBB1";
    const half = Math.floor(facts.length / 2);
    const { user, count } = openMap({
      [`${base}/map/things/${kimya.id}/facts`]: [200, { facts: facts.slice(0, half), next: CUT }],
      [`${base}/map/things/${kimya.id}/facts?after=${CUT}`]: [
        200,
        { facts: facts.slice(half), next: "BBBB2" },
      ],
    });
    await waitFor(() => expect(drawn.ready).toBe(true));
    await pickView(user, "Durum");
    drawn.events?.select(kimya.dot);
    // The oldest facts (the sheet's first dots) are on the second page; once all are found it stops.
    await waitFor(() => expect(drawn.paint?.dot.size).toBe(dots.length));
    expect(count(`${base}/map/things/${kimya.id}/facts?after=${CUT}`)).toBe(1);
    expect(count(`${base}/map/things/${kimya.id}/facts?after=BBBB2`)).toBe(0);
  });

  it("stops on an empty page even if it names a next one", async () => {
    const { user, count } = openMap({
      [`${base}/map/things/${kimya.id}/facts`]: [200, { facts: [], next: "BBBB3" }],
    });
    await waitFor(() => expect(drawn.ready).toBe(true));
    await pickView(user, "Durum");
    drawn.events?.select(kimya.dot);
    await waitFor(() => expect(count(`${base}/map/things/${kimya.id}/facts`)).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(count(`${base}/map/things/${kimya.id}/facts?after=BBBB3`)).toBe(0);
  });

  it("says Okunuyor while a selected topic's facts are read, and Okunamadı when the read fails", async () => {
    const slow = later();
    const { user } = openMap({ [`${base}/map/things/${kimya.id}/facts`]: slow.reply });
    await waitFor(() => expect(drawn.ready).toBe(true));
    await pickView(user, "Kaynak");
    drawn.events?.select(kimya.dot);
    await waitFor(() => expect(legend().textContent).toBe("Okunuyor"));
    slow.answer(500, { error: "internal" });
    await waitFor(() => expect(legend().textContent).toBe("Okunamadı"));
    await pickView(user, "Durum");
    expect(legend().textContent).toBe("Okunamadı");
    expect(drawn.paint?.dot.size).toBe(0);
  });

  it("Kaynak: grey at rest; a selected topic's dots by source, a fact with no source hollow", async () => {
    const { user } = openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    await pickView(user, "Kaynak");
    await waitFor(() => expect(drawn.paint?.view).toBe("kaynak"));
    const rest = drawn.paint as Paint;
    expect(new Set(placed.things.map((_, i) => tokenOfThing(rest, i)))).toEqual(
      new Set(["--nw-grey-4"]),
    );
    drawn.events?.select(kimya.dot);
    await waitFor(() => expect(drawn.paint?.dot.size).toBe(dots.length));
    const p = drawn.paint as Paint;
    const [d0, d1, d2] = dots as [number, number, number];
    expect(tokenOfDot(p, d1)).toBe("--nw-data-1");
    expect(tokenOfDot(p, d2)).toBe("--nw-grey-6");
    expect(p.hollow.has(d0)).toBe(true);
    expect(p.hollow.has(d1) || p.hollow.has(d2)).toBe(false);
    const key = legend().textContent ?? "";
    expect(key).toContain("Şirket belgesi");
    expect(key).toContain("Diğer");
    expect(key).toContain("Kaynak yok");
  });

  it("the choice survives a reload, and an old saved Güven reads as Durum", async () => {
    const { user } = openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    await pickView(user, "Kaynak");
    await waitFor(() => expect(drawn.paint?.view).toBe("kaynak"));
    cleanup();
    drawn.paint = undefined;
    openMap();
    await waitFor(() => expect(drawn.paint?.view).toBe("kaynak"));
    expect(legend()).toBeTruthy();
    cleanup();
    drawn.paint = undefined;
    localStorage.setItem("hq.map.colouring", JSON.stringify("güven"));
    openMap();
    await waitFor(() => expect(drawn.paint?.view).toBe("durum"));
  });
});
