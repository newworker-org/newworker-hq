// The Map's search and content area (F1.m): the keys, the groups, nothing found to Sor.

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type AreaRow, type Light, MapSearch, type ThingRow, TOP } from "./MapSearch.js";
import { place } from "./place.js";
import { sampleMap } from "./sample.js";

afterEach(cleanup);

const placed = place(sampleMap);
const indexed: ThingRow[] = placed.things.map((t, at) => ({ t, at }));
const order: AreaRow[] = placed.areas.map((a, i) => ({
  a,
  i,
  n: sampleMap.sections.find((s) => s.code === a.code)?.claims ?? 0,
}));

function Host(extra: { lights?: Light[]; asks?: string[]; topics?: number[] }) {
  const [shut, setShut] = useState(true);
  const [openArea, setOpen] = useState(-1);
  return (
    <MapSearch
      placed={placed}
      order={order}
      indexed={indexed}
      total={sampleMap.total.claims || 1}
      counts={{ claims: sampleMap.total.claims, topics: 40, candidates: 0, holes: 0 }}
      openArea={openArea}
      selThing={-1}
      alone={-1}
      shut={shut}
      setShut={setShut}
      onArea={(i) => setOpen((now) => (now === i ? -1 : i))}
      onTopic={(dot) => extra.topics?.push(dot)}
      onLight={(l) => extra.lights?.push(l)}
      onAsk={(text) => extra.asks?.push(text)}
    />
  );
}
const field = () => screen.getByRole("searchbox", { name: "Haritada ara" });

describe("the Map's search", () => {
  it("rests as a field, a list button and the counts the data gives; a count of none is left out", () => {
    render(<Host />);
    expect(screen.queryByRole("list", { name: "Gruplar" })).toBeNull();
    const line = document.querySelector("[data-map-count]")?.textContent ?? "";
    expect(line).toMatch(/bilgi · 40 konu$/);
    expect(line).not.toMatch(/aday|bilinmeyen/);
  });

  it("opens on focus in an empty field and on the list button; areas are rows, a press opens its konular, pointing lights", async () => {
    const lights: Light[] = [];
    const topics: number[] = [];
    const user = userEvent.setup();
    render(<Host lights={lights} topics={topics} />);
    await user.click(field());
    const list = screen.getByRole("list", { name: "Gruplar" });
    const areas = within(list).getAllByRole("button", { expanded: false });
    expect(areas).toHaveLength(placed.areas.length);
    await user.hover(areas[0] as HTMLElement);
    expect(lights.at(-1)).toEqual({ area: 0 });
    await user.unhover(areas[0] as HTMLElement);
    expect(lights.at(-1)).toBeNull();
    await user.click(areas[0] as HTMLElement);
    const sub = within(list).getAllByRole("list")[0] as HTMLElement;
    const konu = within(sub).getAllByRole("button")[0] as HTMLElement;
    await user.click(konu);
    expect(topics).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Alanlar" }));
    expect(screen.queryByRole("list", { name: "Gruplar" })).toBeNull();
  });

  it("types into Konular: the top five, and Hepsi N for the rest, Geri comes back", async () => {
    const user = userEvent.setup();
    render(<Host />);
    await user.type(field(), "Örnek");
    const group = screen.getByRole("region", { name: "Konular" });
    const rows = within(group)
      .getAllByRole("button")
      .filter((b) => b.hasAttribute("data-konu"));
    expect(rows).toHaveLength(TOP);
    const hepsi = within(group).getByRole("button", { name: /^Hepsi \d+/ });
    await user.click(hepsi);
    expect(
      within(screen.getByRole("region", { name: "Konular" }))
        .getAllByRole("button")
        .filter((b) => b.hasAttribute("data-konu")).length,
    ).toBeGreaterThan(TOP);
    await user.click(screen.getByRole("button", { name: "Geri" }));
    expect(screen.queryByRole("button", { name: "Geri" })).toBeNull();
    // Bilgiler and Dosyalar are not in the Map's data, so no empty heading stands for them.
    expect(screen.queryByText("Bilgiler")).toBeNull();
    expect(screen.queryByText("Dosyalar")).toBeNull();
  });

  it("keys: arrows move a mark, Enter opens it, Esc empties then closes", async () => {
    const topics: number[] = [];
    const user = userEvent.setup();
    render(<Host topics={topics} />);
    await user.type(field(), "Örnek");
    await user.keyboard("{ArrowDown}{ArrowDown}");
    const marked = document.querySelectorAll("[data-mark]");
    expect(marked).toHaveLength(1);
    expect((marked[0] as HTMLElement).hasAttribute("data-konu")).toBe(true);
    await user.keyboard("{ArrowUp}{Enter}");
    expect(topics).toHaveLength(1);
    await user.keyboard("{Escape}");
    expect(field()).toHaveProperty("value", "");
    expect(screen.getByRole("list", { name: "Gruplar" })).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("list", { name: "Gruplar" })).toBeNull();
  });

  it("says Bulunamadı. and offers Beyne sor with the words, by press and by Enter", async () => {
    const asks: string[] = [];
    const user = userEvent.setup();
    render(<Host asks={asks} />);
    await user.type(field(), "zzqq");
    expect(screen.getByText("Bulunamadı.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Beyne sor: “zzqq”" }));
    await user.keyboard("{Enter}");
    expect(asks).toEqual(["zzqq", "zzqq"]);
  });

  it("never calls the network", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch");
    const user = userEvent.setup();
    render(<Host />);
    await user.type(field(), "Ör");
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockRestore();
  });
});
