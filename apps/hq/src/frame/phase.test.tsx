// The phases in the bar, for newworker only, and the small company card. The service has no call
// for ticks or a move yet (api.md, Phase 3), so these tests give the panel a source of their own.

import type { BrainCard, Phase } from "@hq/contracts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, signedIn } from "../test/open.js";
import { PhaseBits, type PhaseSource } from "./PhasePanel.js";
import { GATES, missingFor, nextLine, type Ticks } from "./phases.js";

const brain = (phase: Phase): BrainCard => ({
  ...(sample.brains[4] as BrainCard),
  slug: "ornek-tekstil",
  name: "Örnek Tekstil",
  phase,
});

const system = (note = "otomatik · 3 Ara · Toplantı özeti") => ({ by: "system" as const, note });

/** A source that keeps its ticks as the real one will: a hand tick writes "elle", then shows. */
function Harness({
  phase,
  start = {},
  move = vi.fn(),
  writable = true,
}: {
  phase: Phase;
  start?: Ticks;
  move?: PhaseSource["move"];
  writable?: boolean;
}): ReactNode {
  const [ticks, setTicks] = useState<Ticks>(start);
  const source: PhaseSource = writable
    ? {
        ticks,
        tick: (item, on) =>
          setTicks((now) => {
            const next = { ...now };
            if (on) next[item.id] = { by: "hand", note: "elle · ÖK · 5 Ara" };
            else delete next[item.id];
            return next;
          }),
        move,
      }
    : { ticks };
  return <PhaseBits brain={brain(phase)} source={source} />;
}

async function panel(ui: ReactNode) {
  const user = userEvent.setup();
  render(ui);
  await user.click(
    screen.getByRole("button", { name: /^(Sıradaki|Sonraki aşamaya hazır|Son aşama)/ }),
  );
  return { user, win: await screen.findByRole("dialog") };
}

describe("the rules of a phase (phases.ts)", () => {
  it("each gate is the preview's list, and the exam gate has its own mark", () => {
    expect(GATES.P0.map((i) => [i.text, i.auto])).toEqual([
      ["Dış Beyin onaylandı", true],
      ["Görüşme yapıldı", false],
      ["Görüşme notu eklendi", true],
    ]);
    expect(GATES.P4.find((i) => i.exam)?.auto).toBe(true);
  });

  it("the line says the first missing item, or that the next phase is ready", () => {
    expect(nextLine("P0", {})).toBe("Sıradaki: Dış Beyin onaylandı");
    const all: Ticks = Object.fromEntries(GATES.P1.map((i) => [i.id, system()]));
    expect(nextLine("P1", all)).toBe("Sonraki aşamaya hazır");
    expect(nextLine("P2", {})).toBe("Sıradaki: İlk paket geldi");
    expect(nextLine("P5", {})).toBe("Son aşama");
  });

  it("a move leaves open what every gate it crosses is missing; backwards leaves nothing", () => {
    expect(missingFor("P1", "P3", {}).map((i) => i.id)).toEqual([
      "p1-siparis",
      "p1-veri",
      "p1-hesap",
      "p2-paket",
    ]);
    expect(missingFor("P3", "P1", {})).toEqual([]);
  });
});

describe("the phase panel", () => {
  it("shows the squares, the name and the first missing item; the panel lists the gate", async () => {
    const { win } = await panel(<Harness phase="P0" />);
    expect(within(win).getByRole("heading", { name: "Aday → Görüşüldü" })).toBeTruthy();
    const items = within(win).getByRole("list", { name: "Geçiş listesi" });
    expect(within(items).getAllByRole("listitem")).toHaveLength(3);
    expect(document.querySelector("[data-phase=P0]")?.textContent).toBe("Aday");
  });

  it("a system tick says where it came from; a hand item is ticked with the mark elle", async () => {
    const start: Ticks = { "p0-dis-beyin": system() };
    const { user, win } = await panel(<Harness phase="P0" start={start} />);
    const item = (id: string) => win.querySelector(`[data-item="${id}"]`) as HTMLElement;
    expect(item("p0-dis-beyin").textContent).toContain("otomatik · 3 Ara · Toplantı özeti");
    expect(item("p0-dis-beyin").getAttribute("data-done")).toBe("true");
    // The system's item has no box: only a person ticks by hand.
    expect(within(item("p0-dis-beyin")).queryByRole("checkbox")).toBeNull();
    expect(item("p0-gorusme").textContent).toContain("Elle işaretlenir");
    await user.click(within(win).getByRole("checkbox", { name: "Görüşme yapıldı" }));
    expect(item("p0-gorusme").textContent).toContain("elle · ÖK · 5 Ara");
    expect(item("p0-gorusme").getAttribute("data-done")).toBe("true");
    // The bar's line follows: the next missing item is the one the system has not seen.
    expect(
      screen.getByRole("button", { name: /^Sıradaki: Görüşme notu eklendi/, hidden: true }),
    ).toBeTruthy();
  });

  it("a full list shows ready, and a person confirms the move", async () => {
    const move = vi.fn();
    const full: Ticks = Object.fromEntries(GATES.P1.map((i) => [i.id, system()]));
    const { user, win } = await panel(<Harness phase="P1" start={full} move={move} />);
    expect(
      screen.getByRole("button", { name: "Sonraki aşamaya hazır", hidden: true }),
    ).toBeTruthy();
    await user.click(within(win).getByRole("button", { name: "Sonraki aşamaya geç" }));
    const sure = await screen.findByRole("dialog", { name: /Görüşüldü → Açıldı/ });
    // Leaving P1 ends the share link: the confirm says it.
    expect(within(sure).getByText("Paylaşım bağlantısı kapanır, hesaplar açılır.")).toBeTruthy();
    expect(within(sure).queryByRole("region", { name: "Eksik olanlar" })).toBeNull();
    await user.click(within(sure).getByRole("button", { name: "Geç" }));
    expect(move).toHaveBeenCalledWith("P2", []);
  });

  it("a move with items missing lists them, says where the skip goes, and passes them on", async () => {
    const move = vi.fn();
    const start: Ticks = { "p1-hesap": system() };
    const { user, win } = await panel(<Harness phase="P1" start={start} move={move} />);
    await user.click(within(win).getByRole("button", { name: "Eksiklerle geç" }));
    const sure = await screen.findByRole("dialog", { name: /Görüşüldü → Açıldı/ });
    const missing = within(sure).getByRole("region", { name: "Eksik olanlar" });
    expect(
      within(missing)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Sipariş formu imzalandı", "Veri belgesi imzalandı"]);
    expect(within(sure).getByText(/Geçmiş’e yazılır/)).toBeTruthy();
    expect(within(sure).getByText(/açık işleri olarak kalır/)).toBeTruthy();
    await user.click(within(sure).getByRole("button", { name: "Yine de geç" }));
    expect(move).toHaveBeenCalledTimes(1);
    expect(move.mock.calls[0]?.[0]).toBe("P2");
    const skipped = (move.mock.calls[0]?.[1] ?? []) as { id: string }[];
    expect(skipped.map((i) => i.id)).toEqual(["p1-siparis", "p1-veri"]);
  });

  it("Aşama seç lists all six; a move back says nothing is deleted and misses nothing", async () => {
    const move = vi.fn();
    const { user, win } = await panel(<Harness phase="P3" move={move} />);
    await user.click(within(win).getByRole("button", { name: "Aşama seç" }));
    const phases = within(win).getByRole("list", { name: "Aşamalar" });
    expect(within(phases).getAllByRole("button")).toHaveLength(6);
    expect(
      within(phases).getByRole("button", { name: "Veri yükleniyor" }).hasAttribute("disabled"),
    ).toBe(true);
    await user.click(within(phases).getByRole("button", { name: "Görüşüldü" }));
    const sure = await screen.findByRole("dialog", { name: /Veri yükleniyor → Görüşüldü/ });
    expect(within(sure).getByText("Hiçbir şey silinmez.")).toBeTruthy();
    expect(within(sure).queryByRole("region", { name: "Eksik olanlar" })).toBeNull();
    await user.click(within(sure).getByRole("button", { name: "Geç" }));
    expect(move).toHaveBeenCalledWith("P1", []);
  });

  it("the exam gate needs no second founder: its skip is the same confirm as any other", async () => {
    const move = vi.fn();
    const start: Ticks = { "p4-kabul": { by: "hand", note: "elle · ÖK · 5 Ara" } };
    const { user, win } = await panel(<Harness phase="P4" start={start} move={move} />);
    await user.click(within(win).getByRole("button", { name: "Eksiklerle geç" }));
    const sure = await screen.findByRole("dialog", { name: /Sınanıyor → Çalışıyor/ });
    expect(within(sure).getByText(/Sınav geçti/)).toBeTruthy();
    expect(sure.textContent).not.toMatch(/ikinci|onay/i);
    expect(within(sure).getByRole("button", { name: "Yine de geç" })).toBeTruthy();
    expect(within(sure).queryByRole("button", { name: "Onaya gönder" })).toBeNull();
  });

  it("the last phase has no list to leave, and no way forward", async () => {
    const { win } = await panel(<Harness phase="P5" />);
    expect(within(win).getByText("Son aşama. Geçilecek bir şey kalmadı.")).toBeTruthy();
    expect(within(win).queryByRole("button", { name: /geç/ })).toBeNull();
    expect(within(win).getByRole("button", { name: "Aşama seç" })).toBeTruthy();
  });

  it("with no call to read ticks and to move, only the squares and the name are drawn: no control that does nothing", () => {
    render(<Harness phase="P1" writable={false} />);
    expect(document.querySelector("[data-phase=P1]")?.textContent).toBe("Görüşüldü");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(document.body.textContent).not.toMatch(/Sıradaki|hazır|Eksikler|Aşama seç|henüz olmadı/);
  });

  it("a source that can tick but not move still draws only the squares", () => {
    render(<PhaseBits brain={brain("P2")} source={{ ticks: {}, tick: vi.fn() }} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.querySelector("[data-phase=P2]")).toBeTruthy();
  });
});

describe("in the app: phases and the card by scope", () => {
  const cust = brain("P3");
  const pub = { ...brain("P1"), slug: "ornek-kimya", name: "Örnek Kimya" };
  const replies = {
    ...signedIn,
    "GET /api/brains": [200, { brains: [...sample.brains.slice(0, 4), cust, pub] }],
    "GET /api/brains/ornek-tekstil": [200, { ...sample.brain, brain: cust }],
    "GET /api/brains/ornek-kimya": [200, { ...sample.brain, brain: pub }],
  } as const;
  const bar = () => within(screen.getByRole("banner"));

  it("in Biz a customer's Brain has the card with its field counts and the phase with its line", async () => {
    open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    expect(await bar().findByRole("button", { name: "Şirket kartı" })).toBeTruthy();
    const counts = await bar().findByRole("list", { name: "Kart alanları" });
    expect(counts.textContent).toMatch(/Bulundu \d+Bizden \d+Onaylı \d+/);
    expect(document.querySelector("[data-phase]")?.textContent).toBe("Veri yükleniyor");
    // The service has no call for ticks or a move, so no line and no button: only the squares.
    expect(bar().queryByRole("button", { name: /^Sıradaki:/ })).toBeNull();
  });

  it("the card is on screen at every width: it is not in the part that goes into the menu", async () => {
    open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    const card = await bar().findByRole("button", { name: "Şirket kartı" });
    expect(card.closest("[data-card-chip]")?.closest(".max-bar\\:hidden")).toBeNull();
    // The phase and its line go to the menu under 1100 px.
    expect(document.querySelector("[data-phase]")?.closest(".max-bar\\:hidden")).toBeTruthy();
  });

  it("in Onlar there is no phase, no line, no panel and no field state counts; the card stays", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    await user.click(bar().getByRole("button", { name: "Onlar" }));
    expect(document.querySelector("[data-phase]")).toBeNull();
    expect(bar().queryByRole("button", { name: /^Sıradaki:|hazır/ })).toBeNull();
    expect(bar().queryByRole("list", { name: "Kart alanları" })).toBeNull();
    expect(bar().getByRole("button", { name: "Şirket kartı" })).toBeTruthy();
    expect(screen.getByRole("banner").textContent).not.toMatch(/P[0-5]|Sıradaki/);
  });

  it("a Brain at the start (P1) shows its phase to newworker too, with its own line", async () => {
    open("/brains/ornek-kimya", replies);
    await headingIs("Örnek Kimya");
    expect(document.querySelector("[data-phase]")?.textContent).toBe("Görüşüldü");
    expect(bar().queryByRole("button", { name: /^Sıradaki/ })).toBeNull();
  });

  it("our own Brain has no phase and no card", async () => {
    open("/", replies);
    await headingIs("Örnek Şirket");
    expect(document.querySelector("[data-phase]")).toBeNull();
    expect(bar().queryByRole("button", { name: "Şirket kartı" })).toBeNull();
  });
});
