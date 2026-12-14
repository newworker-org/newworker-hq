// Güven and Kaynak in the Map's Görünüm (W4.4). jsdom has no WebGL, so the drawing part is a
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
import { sampleMap } from "./sample.js";

const drawn = vi.hoisted(() => ({
  events: null as MapEvents | null,
  paint: undefined as Paint | null | undefined,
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
      setLook: (_l: unknown, paint: Paint | null) => {
        drawn.paint = paint;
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
const SOURCES = [null, { kind: "web", origin: "crawl" }, { kind: "notice", origin: "lookup" }];
// The facts read is newest first, not the sheet's order: a dot finds its fact by id.
const facts: MapFact[] = Array.from({ length: N }, (_, n) => ({
  id: uuid(5000 + n),
  kind: "fact" as const,
  trust: TRUSTS[n % 3] as MapFact["trust"],
  source: SOURCES[n % 3] ?? null,
  learned_at: "2026-12-09T10:00:00+03:00",
  flags: [],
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
const tokenOfThing = (p: Paint, i: number) => p.tokens[p.thing[i] as number];
const tokenOfDot = (p: Paint, d: number) => p.tokens[p.dot.get(d) as number];

beforeEach(() => {
  localStorage.clear();
  drawn.events = null;
  drawn.paint = undefined;
  drawn.ready = false;
});

describe("Güven and Kaynak", () => {
  it("are both in the menu, in the order of part 12", async () => {
    const { user } = openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    await user.click(screen.getByRole("button", { name: /^Görünüm/ }));
    expect(
      (await screen.findAllByRole("radio")).map((m) => m.getAttribute("aria-disabled") ?? "ok"),
    ).toEqual(["ok", "ok", "ok", "ok"]);
  });

  it("are not drawn when the Map read has no checked counts (a control that does nothing)", async () => {
    const was = sampleMap.things;
    sampleMap.things = was.map(({ checked: _, ...t }) => t);
    try {
      const { user } = openMap();
      await waitFor(() => expect(drawn.ready).toBe(true));
      await user.click(screen.getByRole("button", { name: /^Görünüm/ }));
      expect(
        (await screen.findAllByRole("radio")).map((m) => m.getAttribute("aria-disabled") ?? "ok"),
      ).toEqual(["ok", "true", "ok", "true"]);
    } finally {
      sampleMap.things = was;
    }
  });

  it("change the key at the foot with the view", async () => {
    const { user } = openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    expect(screen.queryByRole("list", { name: "Güven" })).toBeNull();
    await pickView(user, "Güven");
    const trust = await screen.findByRole("list", { name: "Güven" });
    expect(
      within(trust)
        .getAllByRole("listitem")
        .map((l) => l.textContent),
    ).toEqual(["Çoğu denetlendi", "Bir kısmı denetlendi", "Azı denetlendi"]);
    await pickView(user, "Kaynak");
    expect(screen.queryByRole("list", { name: "Güven" })).toBeNull();
    expect((await screen.findByRole("list", { name: "Kaynak" })).textContent).toBe(
      "Bir konu seçin",
    );
    await pickView(user, "Tazelik");
    expect(screen.queryByRole("list", { name: "Kaynak" })).toBeNull();
    expect(screen.getByRole("list", { name: "Tazelik" })).toBeTruthy();
  });

  it("Güven at rest: a topic with none checked and one with all checked are clearly apart", async () => {
    const { user } = openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    await pickView(user, "Güven");
    await waitFor(() => expect(drawn.paint?.view).toBe("güven"));
    const p = drawn.paint as Paint;
    const at = (pred: (t: (typeof sampleMap.things)[number]) => boolean) => {
      const t = sampleMap.things.find((x) => x.claims > 0 && pred(x));
      return placed.things.findIndex((x) => x.id === t?.id);
    };
    const none = at((t) => t.checked === 0);
    const all = at((t) => t.checked === t.claims);
    expect(none).toBeGreaterThanOrEqual(0);
    expect(all).toBeGreaterThanOrEqual(0);
    expect(tokenOfThing(p, all)).toBe("--nw-paper");
    expect(tokenOfThing(p, none)).toBe("--nw-grey-3");
    // Never the signal colours.
    expect(p.tokens).not.toContain("--nw-yellow");
    expect(p.tokens).not.toContain("--nw-risk");
  });

  it("Güven with a topic selected: each dot takes its own fact's trust; checked and confirmed share the top", async () => {
    const { user } = openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    await pickView(user, "Güven");
    drawn.events?.select(kimya.dot);
    await waitFor(() => expect(drawn.paint?.dot.size).toBe(dots.length));
    const p = drawn.paint as Paint;
    expect([0, 1, 2].map((n) => tokenOfDot(p, dots[n] as number))).toEqual([
      "--nw-paper",
      "--nw-paper",
      "--nw-grey-3",
    ]);
    const key = screen.getByRole("list", { name: "Güven" });
    expect(
      within(key)
        .getAllByRole("listitem")
        .map((l) => l.textContent),
    ).toEqual(["Denetlendi", "Onaysız", "Yüklenmedi"]);
    // The sheet gave 200 of the topic's dots their facts: the rest are grey-4 and named, never a trust step.
    expect(tokenOfDot(p, dots[N] as number)).toBe("--nw-grey-4");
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
    await pickView(user, "Güven");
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
    await pickView(user, "Güven");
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
    await waitFor(() =>
      expect(screen.getByRole("list", { name: "Kaynak" }).textContent).toBe("Okunuyor"),
    );
    slow.answer(500, { error: "internal" });
    await waitFor(() =>
      expect(screen.getByRole("list", { name: "Kaynak" }).textContent).toBe("Okunamadı"),
    );
    await pickView(user, "Güven");
    expect(screen.getByRole("list", { name: "Güven" }).textContent).toBe("Okunamadı");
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
    const key = screen.getByRole("list", { name: "Kaynak" });
    expect(key.textContent).toContain("Web sayfası");
    expect(key.textContent).toContain("Diğer");
    expect(key.textContent).toContain("Kaynak yok");
  });

  it("the choice survives a reload", async () => {
    const { user } = openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    await pickView(user, "Kaynak");
    await waitFor(() => expect(drawn.paint?.view).toBe("kaynak"));
    cleanup();
    drawn.paint = undefined;
    openMap();
    await waitFor(() => expect(drawn.paint?.view).toBe("kaynak"));
    expect(screen.getByRole("list", { name: "Kaynak" })).toBeTruthy();
  });
});
