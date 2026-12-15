// The Map's page: the groups panel, the size chart and the dot card. jsdom has no WebGL, so the
// drawing part (BrainMap.ts) is replaced by a stand-in that records what the page asks of it.

import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sorRequest } from "../ask/sorWindow.js";
import { open, signedIn } from "../test/open.js";
import type { MapEvents } from "./BrainMap.js";
import { lightDrop } from "./dropLight.js";
import { place } from "./place.js";
import { sampleMap } from "./sample.js";

const drawn = vi.hoisted(() => ({
  events: null as MapEvents | null,
  calls: [] as string[],
  fail: false,
}));

vi.mock("./BrainMap.js", () => ({
  createBrainMap: (_c: unknown, _w: unknown, _o: unknown, on: MapEvents) => {
    if (drawn.fail) throw new Error("no WebGL");
    drawn.events = on;
    let turning = true;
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
      focus: () => drawn.calls.push("focus"),
      zoom: (by: number) => drawn.calls.push(`zoom ${by}`),
      setLook: (
        layers: unknown,
        paint: { view: string } | null,
        show?: { hide: Set<number>; group: number | null },
      ) => {
        drawn.calls.push(`look ${JSON.stringify(layers)} ${paint ? paint.view : "alan"}`);
        drawn.calls.push(
          `show ${JSON.stringify({ hide: [...(show?.hide ?? [])], group: show?.group ?? null })}`,
        );
      },
      setTurn: (now: boolean) => {
        turning = now;
        on.turn(now);
      },
      get turning() {
        return turning;
      },
      setPadLeft: (px: number) => drawn.calls.push(`pad ${px}`),
      destroy: () => drawn.calls.push("destroy"),
    };
  },
}));

const placed = place(sampleMap);
const thing = (name: string) =>
  placed.things.find((t) => t.name === name) as (typeof placed.things)[number];
const areaName = (code: string) => sampleMap.sections.find((s) => s.code === code)?.name as string;

async function openMap() {
  const page = open("/brains/ornek-danismanlik");
  await page.user.click(await screen.findByRole("button", { name: "Alanlar" }));
  const groups = await screen.findByRole("list", { name: "Gruplar" });
  await waitFor(() => expect(drawn.calls).toContain("load"));
  return { ...page, groups };
}

beforeEach(() => {
  drawn.events = null;
  drawn.calls = [];
  drawn.fail = false;
});

describe("the groups panel", () => {
  it("lists the six areas, biggest first, each with its count", async () => {
    const { groups } = await openMap();
    const rows = within(groups).getAllByRole("button");
    expect(rows).toHaveLength(6);
    const counts = [...sampleMap.sections].sort((a, b) => b.claims - a.claims);
    expect(rows.map((r) => r.textContent)).toEqual(
      counts.map((s) => `${s.name}${s.claims.toLocaleString("tr-TR")}`),
    );
  });

  it("opens an area into its things (the subgroups) and shows that area alone", async () => {
    const { groups, user } = await openMap();
    await user.click(within(groups).getByRole("button", { name: new RegExp(areaName("M")) }));
    expect(drawn.calls).toContain(`filter ${placed.areas.findIndex((a) => a.code === "M")}`);
    const subs = within(groups).getByRole("list", { name: areaName("M") });
    expect(within(subs).getAllByRole("button")).toHaveLength(10);
    expect(within(subs).getAllByRole("button")[0]?.textContent).toMatch(/^Örnek Kimya/);
  });

  it("pointing at an area only lights it: no filter, no move; a press opens it, a second press closes it (14 Dec)", async () => {
    const { groups, user } = await openMap();
    const m = placed.areas.findIndex((a) => a.code === "M");
    const row = within(groups).getByRole("button", { name: new RegExp(areaName("M")) });
    drawn.calls.length = 0;
    await user.hover(row);
    expect(drawn.calls).toContain(`hover {"area":${m}}`);
    expect(drawn.calls.some((c) => c.startsWith("filter "))).toBe(false);
    await user.unhover(row);
    expect(drawn.calls).toContain("hover null");
    await user.click(row);
    expect(drawn.calls).toContain(`filter ${m}`);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    await user.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(drawn.calls).toContain("filter -1");
  });

  it("Esc on the Map puts everything back: card, area, list, view", async () => {
    const { groups, user } = await openMap();
    await user.click(within(groups).getByRole("button", { name: new RegExp(areaName("M")) }));
    drawn.calls.length = 0;
    await user.keyboard("{Escape}");
    expect(drawn.calls).toEqual(expect.arrayContaining(["select -1", "filter -1", "fit"]));
    expect(screen.queryByRole("list", { name: "Gruplar" })).toBeNull();
  });

  it("the list button opens the content area and shuts it again", async () => {
    const { user } = await openMap();
    const toggle = screen.getByRole("button", { name: "Alanlar" });
    await user.click(toggle);
    expect(screen.queryByRole("list", { name: "Gruplar" })).toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await user.click(toggle);
    expect(screen.getByRole("list", { name: "Gruplar" })).toBeTruthy();
  });
});

describe("the head: search and count (part 12.5)", () => {
  it("shows the count under the search, and a search lists the topics whose name holds the words", async () => {
    const { user } = await openMap();
    await user.click(screen.getByRole("button", { name: "Alanlar" }));
    const count = document.querySelector("[data-map-count]")?.textContent ?? "";
    expect(count).toMatch(/bilgi · .* konu · .* bilinmeyen/);
    const name = placed.things.find((t) => t.rest === 0)?.name as string;
    await user.type(screen.getByRole("searchbox", { name: "Haritada ara" }), name);
    const found = screen.getByRole("list", { name: "Arama sonuçları" });
    expect(screen.queryByRole("list", { name: "Gruplar" })).toBeNull();
    await user.click(within(found).getAllByRole("button")[0] as HTMLElement);
    expect(drawn.calls.some((c) => c.startsWith("select "))).toBe(true);
    // Esc in the search puts the whole Map back: the field empties, the list closes, the count comes back.
    await user.click(screen.getByRole("searchbox", { name: "Haritada ara" }));
    drawn.calls.length = 0;
    await user.keyboard("{Escape}");
    expect(
      (screen.getByRole("searchbox", { name: "Haritada ara" }) as HTMLInputElement).value,
    ).toBe("");
    expect(screen.queryByRole("list", { name: "Arama sonuçları" })).toBeNull();
    expect(document.querySelector("[data-map-count]")).toBeTruthy();
    expect(drawn.calls).toContain("select -1");
    expect(drawn.calls).toContain("filter -1");
  });
  it("opens Sor on this Brain with the words when nothing is found (Beyne sor)", async () => {
    const { user } = await openMap();
    const before = sorRequest.get().n;
    await user.type(screen.getByRole("searchbox", { name: "Haritada ara" }), "zzqq");
    await user.click(screen.getByRole("button", { name: "Beyne sor: “zzqq”" }));
    const asked = sorRequest.get();
    expect(asked.n).toBe(before + 1);
    expect(asked.text).toBe("zzqq");
    expect(asked.slug).toBeTruthy();
  });
});

describe("the size chart", () => {
  it("shows each area's count and Bilinmeyen", async () => {
    await openMap();
    const chart = screen.getByRole("list", { name: "Büyüklük" });
    const items = within(chart).getAllByRole("listitem");
    expect(items).toHaveLength(7);
    expect(items.at(-1)?.textContent).toContain(`${sampleMap.holes.length}`);
    expect(items.at(-1)?.textContent).toContain("Bilinmeyen");
  });

  it("counts Bilinmeyen from the kept sum, not from the listed holes (4b)", async () => {
    const was = { holes: sampleMap.holes, total: sampleMap.total };
    sampleMap.holes = was.holes.slice(0, 3);
    sampleMap.total = { ...was.total, holes: 9 };
    try {
      await openMap();
      const chart = screen.getByRole("list", { name: "Büyüklük" });
      const last = within(chart).getAllByRole("listitem").at(-1);
      expect(last?.textContent).toContain("Bilinmeyen");
      expect(last?.textContent).toMatch(/^9%\d+Bilinmeyen$/);
    } finally {
      sampleMap.holes = was.holes;
      sampleMap.total = was.total;
    }
  });

  it("keeps every area's name, a zero share shows 0 (MAP1)", async () => {
    const was = sampleMap.sections;
    sampleMap.sections = was.map((s, i) => (i === 0 ? { ...s, claims: 0 } : s));
    try {
      await openMap();
      const chart = screen.getByRole("list", { name: "Büyüklük" });
      const items = within(chart).getAllByRole("listitem");
      for (const item of items.slice(0, -1)) {
        const name = item.querySelector("button")?.getAttribute("title") ?? "";
        expect(name).not.toBe("");
        expect(item.textContent).toContain(name);
        expect(item.className).toContain("min-[1100px]:min-w-max");
      }
      expect(items.some((i) => /^0.+/.test(i.textContent ?? ""))).toBe(true);
    } finally {
      sampleMap.sections = was;
    }
  });

  it("puts an empty first item before each figure, so a figure with no room wraps away whole (M7)", async () => {
    await openMap();
    const chart = screen.getByRole("list", { name: "Büyüklük" });
    for (const item of within(chart).getAllByRole("listitem")) {
      const row = item.querySelector("button") ?? item;
      const [room, figure] = Array.from(row.children);
      expect(room?.hasAttribute("data-room")).toBe(true);
      expect(room?.textContent).toBe("");
      expect(figure?.tagName).toBe("B");
      expect(figure?.className).toContain("whitespace-nowrap");
    }
  });
});

describe("the dot card", () => {
  it("shows a thing's name, area, bilgi count and ties, with Aç and Sor", async () => {
    const { groups, user } = await openMap();
    await user.click(within(groups).getByRole("button", { name: new RegExp(areaName("R")) }));
    await user.click(within(groups).getByRole("button", { name: /^Örnek Kurucu/ }));
    const founder = thing("Örnek Kurucu");
    const card = await screen.findByRole("region", { name: "Örnek Kurucu" });
    expect(card.textContent).toContain(areaName("R"));
    expect(card.textContent).toContain(`${founder.claims} bilgi`);
    // The card's holes were dealt out for the drawing, not counted: it names no boşluk (4b).
    expect(card.textContent).not.toMatch(/boşluk/i);
    expect(card.textContent).toContain("Bağlı olduğu");
    expect(
      within(card)
        .getAllByRole("button")
        .some((b) => b.textContent?.includes("Örnek Kimya")),
    ).toBe(true);
    expect(within(card).getByRole("button", { name: "Ayrıntı" })).toBeTruthy();
    // The quick card holds one way on (part 12): no Sor here.
    expect(within(card).queryByRole("button", { name: "Sor" })).toBeNull();
  });

  it("shows the topic's card for a small dot while its facts are not read, and Esc lets go", async () => {
    const { user } = await openMap();
    const kimya = thing("Örnek Kimya");
    const bilgi = Array.from(placed.dots.thing).findIndex(
      (t, i) => t === placed.things.indexOf(kimya) && placed.dots.level[i] === 2,
    );
    drawn.events?.select(bilgi);
    expect(await screen.findByRole("region", { name: "Örnek Kimya" })).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("region", { name: "Örnek Kimya" })).toBeNull());
  });

  it("shows a hole as an open question, with no button that leads nowhere new", async () => {
    await openMap();
    const hole = placed.holes[0] as (typeof placed.holes)[number];
    drawn.events?.select(hole.dot);
    const card = await screen.findByRole("region", { name: hole.label });
    expect(card.textContent).toContain("Bu soru henüz cevapsız.");
    expect(card.textContent).toContain("Bilinmiyor");
    expect(within(card).queryByRole("button", { name: "Ayrıntı" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Sor" })).toBeNull();
  });
});

describe("the Map's tools, top right", () => {
  const names = (row: HTMLElement) =>
    within(row)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim());

  beforeEach(() => localStorage.clear());

  it("are one group of icons: Durdur, Sığdır, Yakınlaş, Uzaklaş; the page's actions stand after it", async () => {
    await openMap();
    const row = await screen.findByRole("group", { name: "Harita araçları" });
    await waitFor(() =>
      expect(names(row)).toEqual(["Durdur", "Sığdır", "Yakınlaş", "Uzaklaş", "Görünüm: Alan"]),
    );
    expect(screen.getByRole("button", { name: "Ekle" })).toBeTruthy();
  });

  it("remember Durdur in this browser", async () => {
    const { user } = await openMap();
    const row = await screen.findByRole("group", { name: "Harita araçları" });
    await user.click(await within(row).findByRole("button", { name: "Durdur" }));
    expect(within(row).getByRole("button", { name: "Döndür" })).toBeTruthy();
    expect(localStorage.getItem("hq.map.turn")).toBe("off");
    cleanup();
    drawn.calls = [];
    await openMap();
    const again = await screen.findByRole("group", { name: "Harita araçları" });
    expect(await within(again).findByRole("button", { name: "Döndür" })).toBeTruthy();
  });

  it("say Odakla while a dot is selected, and come closer or step back", async () => {
    const { user } = await openMap();
    const row = await screen.findByRole("group", { name: "Harita araçları" });
    await user.click(within(row).getByRole("button", { name: "Sığdır" }));
    expect(drawn.calls).toContain("fit");
    drawn.events?.select(thing("Örnek Kimya").dot);
    await user.click(await within(row).findByRole("button", { name: "Odakla" }));
    expect(drawn.calls).toContain("focus");
    await user.click(within(row).getByRole("button", { name: "Yakınlaş" }));
    await user.click(within(row).getByRole("button", { name: "Uzaklaş" }));
    expect(drawn.calls).toEqual(expect.arrayContaining(["zoom 0.8", "zoom 1.25"]));
  });
});

describe("Ayrıntı and the card", () => {
  it("shuts the card, keeps the dot selected and sends no select -1", async () => {
    const { user } = await openMap();
    drawn.events?.select(thing("Örnek Kimya").dot);
    const card = await screen.findByRole("region", { name: "Örnek Kimya" });
    drawn.calls.length = 0;
    await user.click(within(card).getByRole("button", { name: "Ayrıntı" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Örnek Kimya" })).toBeNull());
    const side = screen.getByRole("complementary", { name: "Yan panel" });
    expect(within(side).getByRole("heading", { level: 2 }).textContent).toBe("Örnek Kimya");
    expect(drawn.calls).not.toContain("select -1");
    drawn.events?.select(thing("Örnek Gıda").dot);
    expect(await screen.findByRole("region", { name: "Örnek Gıda" })).toBeTruthy();
  });
});

describe("without WebGL", () => {
  it("says the Map cannot be drawn, and keeps the panel and the chart", async () => {
    drawn.fail = true;
    open("/brains/ornek-danismanlik");
    expect(await screen.findByText("Harita bu tarayıcıda çizilemiyor.")).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "Haritada ara" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Büyüklük" })).toBeTruthy();
  });
});

describe("Görünüm and Katmanlar", () => {
  beforeEach(() => localStorage.clear());
  const lastLook = () => [...drawn.calls].reverse().find((c) => c.startsWith("look ")) ?? "";
  const lastShow = () =>
    [...drawn.calls]
      .reverse()
      .find((c) => c.startsWith("show "))
      ?.slice(5) ?? "";
  const look = () => screen.getByRole("button", { name: /^Görünüm/ });

  it("is one panel with four blocks: Renk, Yalnız göster, Katmanlar, Sıfırla", async () => {
    const { user } = await openMap();
    expect(screen.queryByRole("button", { name: /^Katmanlar/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Görünüm/ }));
    const colours = await screen.findByRole("radiogroup", { name: "Renk" });
    expect(
      within(colours)
        .getAllByRole("radio")
        .map((m) => m.textContent?.match(/^(Dikkat|Alan|Durum|Yaş|Kaynak)/)?.[0]),
    ).toEqual(["Dikkat", "Alan", "Durum", "Yaş", "Kaynak"]);
    expect(
      (await screen.findAllByRole("radio", { name: /^(Yok|Büyükler|Hepsi)$/ })).map(
        (m) => m.textContent,
      ),
    ).toEqual(["Yok", "Büyükler", "Hepsi"]);
    expect(
      screen
        .getAllByRole("switch")
        .map((m) => [m.getAttribute("aria-label"), m.getAttribute("aria-checked")]),
    ).toEqual([
      ["6 aydan eski", "false"],
      ["Bağlar", "true"],
      ["Bilinmeyenler", "true"],
      ["Yalnız konular", "false"],
    ]);
    expect(screen.getByRole("button", { name: "Sıfırla" })).toBeTruthy();
    // The four that need a server read that does not exist yet are not drawn, not even shut.
    for (const word of ["Size sorulan", "Çelişkide", "Tek kaynaklı"])
      expect(screen.queryByText(word)).toBeNull();
  });

  it("change the drawing at once and survive a reload", async () => {
    const { user } = await openMap();
    await waitFor(() => expect(lastLook()).toContain("alan"));
    await user.click(screen.getByRole("button", { name: /^Görünüm/ }));
    await user.click(await screen.findByRole("switch", { name: "Yalnız konular" }));
    await waitFor(() => expect(lastLook()).toContain('"topicsOnly":true'));
    expect(
      screen.getByRole("switch", { name: "Yalnız konular" }).getAttribute("aria-checked"),
    ).toBe("true");
    await user.click(await screen.findByRole("radio", { name: /^Yaş/ }));
    await waitFor(() => expect(lastLook()).toMatch(/"topicsOnly":true.*yas$/));
    await user.keyboard("{Escape}");
    expect(screen.getByRole("list", { name: "Renk" })).toBeTruthy();

    cleanup();
    drawn.calls = [];
    await openMap();
    await waitFor(() => expect(lastLook()).toMatch(/"topicsOnly":true.*yas$/));
  });

  it("6 aydan eski takes things away, and Sıfırla puts everything back", async () => {
    const { user } = await openMap();
    await user.click(screen.getByRole("button", { name: /^Görünüm/ }));
    await user.click(await screen.findByRole("switch", { name: "6 aydan eski" }));
    await waitFor(() => expect(lastShow()).toMatch(/"hide":\[\d/));
    expect(look().textContent).toBe("Görünüm: Alan · 1");
    await user.click(await screen.findByRole("radio", { name: /^Durum/ }));
    await user.click(screen.getByRole("button", { name: "Sıfırla" }));
    await waitFor(() => expect(lastShow()).toBe('{"hide":[],"group":null}'));
    expect(look().textContent).toBe("Görünüm: Alan");
    expect(lastLook()).toContain('"topicsOnly":false');
  });
});

describe("Esc, in order (B2)", () => {
  beforeEach(() => localStorage.clear());
  const look = () => screen.getByRole("button", { name: /^Görünüm/ });
  const lastLook = () => [...drawn.calls].reverse().find((c) => c.startsWith("look ")) ?? "";

  it("closes the panel first, then lets go of a chosen thing, then puts the whole look back", async () => {
    const { user } = await openMap();
    const hub = placed.things.find((t) => t.rest === 0) as (typeof placed.things)[number];
    drawn.events?.select(hub.dot);
    await screen.findByRole("region", { name: hub.name });
    await user.click(screen.getByRole("button", { name: /^Görünüm/ }));
    await user.click(await screen.findByRole("radio", { name: /^Yaş/ }));
    await user.click(await screen.findByRole("switch", { name: "Bilinmeyenler" }));
    await waitFor(() => expect(lastLook()).toMatch(/"holes":false.*yas$/));
    drawn.calls.length = 0;
    // 1: the panel shuts; the card and the look stay.
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("radiogroup", { name: "Renk" })).toBeNull());
    expect(screen.getByRole("region", { name: hub.name })).toBeTruthy();
    expect(drawn.calls).not.toContain("fit");
    // 2: the chosen thing lets go; the look stays.
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("region", { name: hub.name })).toBeNull());
    expect(drawn.calls).toContain("select -1");
    expect(drawn.calls).not.toContain("fit");
    expect(look().textContent).toBe("Görünüm: Yaş · 1");
    // 3: nothing open: Renk back to Alan, no filter, the default layers, the camera home.
    await user.keyboard("{Escape}");
    await waitFor(() => expect(look().textContent).toBe("Görünüm: Alan"));
    expect(drawn.calls).toContain("fit");
    await waitFor(() => expect(lastLook()).toMatch(/"holes":true.*alan$/));
  });
});

describe("Haritada gör from Ekle's Sonuç (F5.4)", () => {
  it("lights the things the drop wrote, once, and asks nothing when no drop is asked for", async () => {
    const drop = "00000000-0000-4000-8000-0000000009d1";
    const a = placed.things[0] as (typeof placed.things)[number];
    const b = placed.things[2] as (typeof placed.things)[number];
    lightDrop("ornek-danismanlik", drop);
    const page = open("/brains/ornek-danismanlik", {
      ...signedIn,
      [`GET /api/brains/ornek-danismanlik/batches/${drop}/things`]: [
        200,
        {
          things: [
            { id: b.id, section_code: "x", facts: [] },
            { id: a.id, section_code: "x", facts: [] },
            { id: "00000000-0000-4000-8000-00000000ffff", section_code: "x", facts: [] },
          ],
          more: false,
        },
      ],
    });
    await waitFor(() => expect(drawn.calls).toContain("lit 0,2"));
    // Taken once: the Map does not light it again on its next draw.
    expect(drawn.calls.filter((c) => c.startsWith("lit"))).toEqual(["lit 0,2"]);
    expect(page.count(`GET /api/brains/ornek-danismanlik/batches/${drop}/things`)).toBe(1);
  });
});
