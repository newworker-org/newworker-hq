// The Brain window's two tabs: Şirket kartı read only (and its one seam), and Yol's history.

import type { PhaseItem, PhaseMove } from "@hq/contracts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { englishIn } from "../test/english.js";
import { KartBody } from "./KartTab.js";
import { sampleCard } from "./sampleCard.js";
import { daysSince, passedDays, roadHistory, sinceWords } from "./yol.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const me = { id: id(1), name: "Örnek Kişi" };
const move = (
  n: number,
  from: PhaseMove["from"],
  to: PhaseMove["to"],
  at: string,
  rest = {},
): PhaseMove => ({
  id: id(100 + n),
  at,
  from,
  to,
  missing: [],
  by: me,
  note: null,
  ...rest,
});
const NOW = new Date(2026, 11, 13, 12).getTime();

describe("Yol's history, built from the moves and the ticks", () => {
  const moves = [
    move(3, "P2", "P3", "2026-12-07T09:00:00"),
    move(2, "P1", "P2", "2026-11-18T09:00:00", { missing: ["p1-veri"] }),
    move(1, "P0", "P1", "2026-11-03T09:00:00", { by: null }),
  ];
  it("gives the day under each passed phase and the days of the current one", () => {
    expect(passedDays(moves, "P3")).toEqual(["3 Kas", "18 Kas", "7 Ara"]);
    expect(sinceWords(moves, "P3", NOW)).toBe("6 gündür");
    expect(daysSince("2026-12-13T01:00:00", NOW)).toBe(0);
    // No move says it: nothing is invented.
    expect(passedDays([], "P2")).toEqual([null, null]);
    expect(sinceWords([], "P2", NOW)).toBeNull();
  });
  it("lists moves and the current gate's ticks, newest first, with who", () => {
    const items: PhaseItem[] = [
      {
        id: "p3-yukleme",
        auto: true,
        exam: false,
        tick: { by: null, at: "2026-12-09T09:00:00", source: null },
      },
      {
        id: "p3-anladik",
        auto: false,
        exam: false,
        tick: { by: me, at: "2026-12-10T09:00:00", source: null },
      },
      { id: "p3-sorular", auto: true, exam: false, tick: null },
    ];
    const rows = roadHistory(moves, items, "P3", me.id);
    expect(rows.map((r) => [r.day, r.what, r.who])).toEqual([
      ["10 Ara", "“Anladığımız şu” sayfası onaylandı · işaretlendi", "siz"],
      ["9 Ara", "Yükleme bitti · işaretlendi", "sistem"],
      ["7 Ara", "Yükleniyor aşamasına geçti", "siz"],
      ["18 Kas", "Açıldı aşamasına geçti · eksiklerle", "siz"],
      ["3 Kas", "Görüşüldü aşamasına geçti", "sistem"],
    ]);
  });
});

describe("Şirket kartı", () => {
  const card = sampleCard("Örnek Tekstil");
  it("is read only: no pencil, no field, no add, no remove", () => {
    render(<KartBody card={card} view="their" slug="ornek-tekstil" />);
    expect(document.querySelector("svg.lucide-pencil, input, textarea")).toBeNull();
    expect(screen.queryByText(/Alan ekle|Etiket$/)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("has no Bizim için in the Onlar view", () => {
    render(
      <KartBody
        card={{ ...card, for_us: [{ label: "Not", value: "Örnek not" }] }}
        view="their"
        slug="x"
      />,
    );
    expect(screen.queryByRole("region", { name: "Bizim için" })).toBeNull();
  });
  it("the seam: given onEdit, a row is a button and the press hands the field over", async () => {
    const onEdit = vi.fn();
    render(<KartBody card={card} view="their" slug="x" onEdit={onEdit} />);
    const kim = screen.getByRole("region", { name: "Kim" });
    await userEvent.setup().click(within(kim).getAllByRole("button")[0] as HTMLElement);
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ group: "who" }));
  });
  it("speaks Turkish", () => {
    render(<KartBody card={card} view="their" slug="x" />);
    expect(englishIn(document.body.textContent ?? "")).toEqual([]);
  });
});
