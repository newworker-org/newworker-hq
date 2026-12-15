// The report sheet: each sample body draws, a missing value is a dash, a guest edition has no "Bizim görüşümüz"
// and names no person, a block under its minimum is left out, and a press on a chip names its facts.

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { blockFits } from "./blocks/index.js";
import {
  GIDA,
  GIDA_META,
  GUEST_META,
  LOJISTIK,
  LOJISTIK_GUEST,
  LOJISTIK_META,
  MARKET_META,
  MARKET_ROUND,
  PEOPLE,
} from "./fixtures.js";
import { claimOrder, Sheet } from "./Sheet.js";
import type { ReportSheet } from "./types.js";

afterEach(cleanup);
const none = () => {};

describe("the report sheet", () => {
  it("draws the whole-Brain report: head, headline, five tiles, readings, six blocks, sources", () => {
    render(<Sheet body={LOJISTIK} meta={LOJISTIK_META} onClaims={none} />);
    expect(screen.getByRole("article", { name: "Rapor R-0001" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2 }).textContent).toContain("4 depoyla");
    expect(
      within(screen.getByRole("list", { name: "Sayılar" })).getAllByRole("listitem"),
    ).toHaveLength(5);
    expect(screen.getByText("Bağlantılar")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(
      expect.arrayContaining(["Bilginin çoğu Operasyon'da"]),
    );
    expect(screen.getByRole("img", { name: /Örnek Lojistik ve bağlı 7 şey/ })).toBeTruthy();
    expect(screen.getByText("Ne değişti")).toBeTruthy();
    expect(screen.getByText("Bizim görüşümüz")).toBeTruthy();
    expect(screen.getByText("Kaynaklar")).toBeTruthy();
  });

  it("draws the guest edition, the thin Brain and the İş report", () => {
    const guest = render(<Sheet body={LOJISTIK_GUEST} meta={GUEST_META} onClaims={none} />);
    expect(guest.container.textContent).toContain("Misafir sürümü");
    cleanup();
    const thin = render(<Sheet body={GIDA} meta={GIDA_META} onClaims={none} />);
    expect(thin.container.querySelectorAll("section h3")).toHaveLength(2);
    cleanup();
    render(<Sheet body={MARKET_ROUND} meta={MARKET_META} onClaims={none} />);
    const steps = screen.getByRole("list", { name: "Adımlar" });
    expect(
      within(steps)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["bulundu312", "okundu286", "tutuldu201", "kontrol edildi201", "eklendi188"]);
    expect(screen.getByRole("table")).toBeTruthy();
  });

  it("shows a figure with no value as a dash, with its label", () => {
    render(<Sheet body={LOJISTIK} meta={LOJISTIK_META} onClaims={none} />);
    const tile = screen.getByText("çalışan").closest("li") as HTMLElement;
    expect(within(tile).getByText("–")).toBeTruthy();
    cleanup();
    render(<Sheet body={GIDA} meta={GIDA_META} onClaims={none} />);
    expect(screen.getAllByText("–")).toHaveLength(4);
  });

  it("shows no Bizim görüşümüz in the guest edition, and no person's name", () => {
    render(<Sheet body={LOJISTIK_GUEST} meta={GUEST_META} onClaims={none} />);
    expect(screen.queryByText("Bizim görüşümüz")).toBeNull();
    for (const name of PEOPLE) expect(JSON.stringify(LOJISTIK_GUEST)).not.toContain(name);
    for (const name of PEOPLE) expect(document.body.textContent).not.toContain(name);
    cleanup();
    // Even a body that holds a view shows none to a guest.
    render(<Sheet body={LOJISTIK} meta={LOJISTIK_META} guest onClaims={none} />);
    expect(screen.queryByText("Bizim görüşümüz")).toBeNull();
    expect(document.body.textContent).not.toContain(PEOPLE[0]);
  });

  it("leaves out a block under its minimum", () => {
    const short: ReportSheet = {
      ...GIDA,
      blocks: [
        ...GIDA.blocks,
        {
          kind: "timeline",
          title: { text: "İki olay", claims: [] },
          data: {
            events: GIDA.figures
              .slice(0, 2)
              .map((f) => ({ date: "2016", label: f.label, claims: [] })),
          },
        },
      ],
    };
    expect(short.blocks.filter(blockFits)).toHaveLength(2);
    render(<Sheet body={short} meta={GIDA_META} onClaims={none} />);
    expect(screen.queryByText("İki olay")).toBeNull();
  });

  it("numbers each fact once, in reading order, and a press on a chip calls onClaims with its ids", () => {
    const onClaims = vi.fn();
    render(<Sheet body={LOJISTIK} meta={LOJISTIK_META} onClaims={onClaims} />);
    const order = claimOrder(LOJISTIK);
    expect(new Set(order).size).toBe(order.length);
    const first = screen.getAllByRole("button", { name: "Kaynak 1" });
    expect(first.length).toBeGreaterThan(0);
    fireEvent.click(first[0] as HTMLElement);
    expect(onClaims).toHaveBeenLastCalledWith([order[0]]);
    // The same fact has the same number wherever it stands.
    const id3 = LOJISTIK.under[0]?.claims[0] as string;
    const n = order.indexOf(id3) + 1;
    expect(screen.getAllByRole("button", { name: `Kaynak ${n}` }).length).toBeGreaterThan(1);
  });

  it("gives a long list of sources a +N chip that opens the rest", () => {
    const ids = Array.from(
      { length: 7 },
      (_, i) => `00000000-0000-4000-8000-${String(900 + i).padStart(12, "0")}`,
    );
    const onClaims = vi.fn();
    render(
      <Sheet
        body={{ ...GIDA, headline: { text: "Örnek Gıda", claims: ids } }}
        meta={GIDA_META}
        onClaims={onClaims}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "3 kaynak daha" }));
    expect(onClaims).toHaveBeenCalledWith(ids.slice(4));
  });
});
