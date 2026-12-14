// Görünüm and Katmanlar (F2): two word buttons that open panels which stay open while the reader
// chooses. jsdom has no WebGL, so the drawing part is a stand-in that records what is asked of it.

import { cleanup, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { open } from "../test/open.js";
import type { MapEvents } from "./BrainMap.js";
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
      setLook: (layers: unknown, paint: { view: string } | null) =>
        drawn.calls.push(`look ${JSON.stringify(layers)} ${paint ? paint.view : "alan"}`),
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

async function openMap() {
  const page = open("/brains/ornek-danismanlik");
  await page.user.click(await screen.findByRole("button", { name: "Alanlar" }));
  await waitFor(() => expect(drawn.calls).toContain("load"));
  return page;
}
const lastLook = () => [...drawn.calls].reverse().find((c) => c.startsWith("look ")) ?? "";
const look = () => screen.getByRole("button", { name: /^Görünüm/ });
const layers = () => screen.getByRole("button", { name: /^Katmanlar/ });

beforeEach(() => {
  localStorage.clear();
  drawn.events = null;
  drawn.calls = [];
  drawn.fail = false;
});

describe("Görünüm", () => {
  it("shows the current view's word on its button", async () => {
    const { user } = await openMap();
    expect(look().textContent).toBe("Görünüm: Alan");
    await user.click(look());
    await user.click(await screen.findByRole("radio", { name: /^Tazelik/ }));
    expect(look().textContent).toBe("Görünüm: Tazelik");
  });

  it("repaints on a pick and stays open; Esc shuts it and the focus goes back", async () => {
    const { user } = await openMap();
    await user.click(look());
    await user.click(await screen.findByRole("radio", { name: /^Tazelik/ }));
    await waitFor(() => expect(lastLook()).toMatch(/tazelik$/));
    expect(screen.getByRole("radiogroup", { name: "Görünüm" })).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("radiogroup", { name: "Görünüm" })).toBeNull());
    expect(document.activeElement).toBe(look());
  });

  it("moves and chooses with the arrow keys", async () => {
    const { user } = await openMap();
    await user.click(look());
    const alan = await screen.findByRole("radio", { name: /^Alan/ });
    alan.focus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("radio", { name: /^Güven/ }).getAttribute("aria-checked")).toBe("true");
    await waitFor(() => expect(lastLook()).toMatch(/güven$/));
  });

  it("opens one panel at a time", async () => {
    const { user } = await openMap();
    await user.click(look());
    await screen.findByRole("radiogroup", { name: "Görünüm" });
    await user.click(layers());
    await screen.findByRole("radiogroup", { name: "Adlar" });
    await waitFor(() => expect(screen.queryByRole("radiogroup", { name: "Görünüm" })).toBeNull());
  });

  it("says why Kaynak waits when no topic is chosen", async () => {
    const { user } = await openMap();
    await user.click(look());
    const kaynak = await screen.findByRole("radio", { name: /^Kaynak/ });
    expect(kaynak.textContent).toContain("Önce haritada bir konu seçin");
    expect(kaynak.getAttribute("aria-disabled")).toBeNull();
  });

  it("keeps Güven and Kaynak as rows that cannot be picked when the read has no C2", async () => {
    const was = sampleMap.things;
    sampleMap.things = was.map(({ checked: _, ...t }) => t);
    try {
      const { user } = await openMap();
      await user.click(look());
      for (const name of [/^Güven/, /^Kaynak/]) {
        const row = await screen.findByRole("radio", { name });
        expect(row.getAttribute("aria-disabled")).toBe("true");
        expect(row.textContent).toContain("Bu Beyin için henüz okunmadı.");
        await user.click(row);
      }
      expect(look().textContent).toBe("Görünüm: Alan");
    } finally {
      sampleMap.things = was;
    }
  });
});

describe("Katmanlar", () => {
  it("repaints on a switch, stays open, and counts what changed", async () => {
    const { user } = await openMap();
    expect(layers().textContent).toBe("Katmanlar");
    await user.click(layers());
    await user.click(await screen.findByRole("switch", { name: "Bilinmeyenler" }));
    await waitFor(() => expect(lastLook()).toContain('"holes":false'));
    expect(screen.getByRole("switch", { name: "Bilinmeyenler" })).toBeTruthy();
    expect(layers().textContent).toBe("Katmanlar · 1");
    await user.click(screen.getByRole("radio", { name: "Hepsi" }));
    await waitFor(() => expect(lastLook()).toContain('"names":"hepsi"'));
    expect(layers().textContent).toBe("Katmanlar · 2");
  });

  it("moves and chooses Adlar with the arrow keys", async () => {
    const { user } = await openMap();
    await user.click(layers());
    (await screen.findByRole("radio", { name: "Büyükler" })).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Hepsi" }).getAttribute("aria-checked")).toBe("true");
    await waitFor(() => expect(lastLook()).toContain('"names":"hepsi"'));
  });

  it("offers Varsayılana dön only when a layer differs, and it resets", async () => {
    const { user } = await openMap();
    await user.click(layers());
    await screen.findByRole("radiogroup", { name: "Adlar" });
    expect(screen.queryByRole("button", { name: "Varsayılana dön" })).toBeNull();
    await user.click(screen.getByRole("switch", { name: "Yalnız konular" }));
    await user.click(await screen.findByRole("button", { name: "Varsayılana dön" }));
    await waitFor(() => expect(lastLook()).toContain('"topicsOnly":false'));
    expect(screen.queryByRole("button", { name: "Varsayılana dön" })).toBeNull();
    expect(layers().textContent).toBe("Katmanlar");
  });

  it("shows the ties switch shut with its sentence when the Brain has no link", async () => {
    const was = sampleMap.ties;
    sampleMap.ties = [];
    try {
      const { user } = await openMap();
      await user.click(layers());
      const sw = await screen.findByRole("switch", { name: "Bağ çizgileri" });
      expect(sw.getAttribute("aria-checked")).toBe("false");
      expect(sw.hasAttribute("disabled") || sw.getAttribute("aria-disabled") === "true").toBe(true);
      expect(screen.getByText("Bu Beyinde henüz bağ yok.")).toBeTruthy();
    } finally {
      sampleMap.ties = was;
    }
  });
});
