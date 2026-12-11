// The phases in the bar, for newworker only, and the small company card. The service has no call
// for ticks or a move yet (api.md, Phase 3), so these tests give the panel a source of their own.

import type { BrainCard, Phase } from "@hq/contracts";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, OWN, open, signedIn } from "../test/open.js";
import { type PhaseSource, PhaseTile } from "./PhasePanel.js";
import { GATES, missingFor, type Ticks } from "./phases.js";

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
  return <PhaseTile brain={{ ...brain(phase), phase }} source={source} tile="" />;
}

async function panel(ui: ReactNode) {
  const user = userEvent.setup();
  render(ui);
  // Yol, the band's tile: the squares and the phase's name, as one button.
  const name = document.querySelector("[data-phase]")?.textContent ?? "";
  const bit = screen.getByRole("button", { name: `Yol: ${name}` });
  expect(bit.getAttribute("aria-haspopup")).toBe("dialog");
  await user.click(bit);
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
  it("shows the squares and the name as one button, never a Sıradaki line; the panel lists the gate", async () => {
    const { win } = await panel(<Harness phase="P0" />);
    expect(within(win).getByRole("heading", { name: /Yol · aşamalar/ })).toBeTruthy();
    expect(within(win).getByRole("region", { name: "Şu an burada" }).textContent).toContain("Aday");
    expect(within(win).getByRole("region", { name: "Geçince ne olur" }).textContent).toContain(
      "Görüşüldü aşamasına geç",
    );
    const items = within(win).getByRole("list", { name: "Geçiş listesi" });
    expect(within(items).getAllByRole("listitem")).toHaveLength(3);
    expect(document.querySelector("[data-phase=P0]")?.textContent).toBe("Aday");
    expect(document.body.textContent).not.toMatch(/Sıradaki/);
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
    // The bar names the phase only: what is next is read in the panel.
    expect(screen.getByRole("button", { name: "Yol: Aday", hidden: true })).toBeTruthy();
  });

  it("a full list shows ready, and a person confirms the move", async () => {
    const move = vi.fn();
    const full: Ticks = Object.fromEntries(GATES.P1.map((i) => [i.id, system()]));
    const { user, win } = await panel(<Harness phase="P1" start={full} move={move} />);
    expect(screen.getByRole("button", { name: "Yol: Görüşüldü", hidden: true })).toBeTruthy();
    await user.click(within(win).getByRole("button", { name: "Açıldı aşamasına geç" }));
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
    await user.click(within(win).getByRole("button", { name: "Eksiklerle Açıldı aşamasına geç" }));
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

  it("the road lists all six; a move back says nothing is deleted and misses nothing", async () => {
    const move = vi.fn();
    const { user, win } = await panel(<Harness phase="P3" move={move} />);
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
    await user.click(
      within(win).getByRole("button", { name: "Eksiklerle Çalışıyor aşamasına geç" }),
    );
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
    expect(within(win).getAllByRole("button", { name: /^(Aday|Görüşüldü|Açıldı)$/ })).toHaveLength(
      3,
    );
  });

  it("with no call to read ticks and to move, only the squares and the name are drawn: no control that does nothing", () => {
    render(<Harness phase="P1" writable={false} />);
    expect(document.querySelector("[data-phase=P1]")?.textContent).toBe("Görüşüldü");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(document.body.textContent).not.toMatch(/Sıradaki|hazır|Eksikler|Aşama seç|henüz olmadı/);
  });

  it("a source that can tick but not move still draws only the squares", () => {
    render(
      <PhaseTile
        brain={{ ...brain("P2"), phase: "P2" }}
        source={{ ticks: {}, tick: vi.fn() }}
        tile=""
      />,
    );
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

  const band = () => document.querySelector("[data-band]") as HTMLElement | null;

  it("in Biz a customer's Brain has the band: the card tile with its counts and Yol with the phase", async () => {
    open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    const strip = band() as HTMLElement;
    expect(strip.className).toContain("h-14");
    expect(strip.className).toContain("border-dashed");
    // No label and no icon: the dashed edge says it is ours.
    expect(strip.textContent).not.toMatch(/Bizim için/);
    const card = await within(strip).findByRole("button", { name: "Şirket kartı" });
    await waitFor(() => expect(card.textContent).toMatch(/^Şirket kartı\d+ alan · \d+ onaylı$/));
    expect(strip.querySelector("[data-phase]")?.textContent).toBe("Veri yükleniyor");
    // The service has no call for ticks or a move: Yol is plain, no button opens the panel.
    expect(within(strip).queryByRole("button", { name: /Yol/ })).toBeNull();
    // The card drawing, the field counts and the phase have left the bar.
    expect(
      within(screen.getByRole("banner")).queryByRole("list", { name: "Kart alanları" }),
    ).toBeNull();
    expect(screen.getByRole("banner").querySelectorAll("[data-phase]")).toHaveLength(1);
    expect(screen.getByRole("banner").textContent).not.toMatch(/Sıradaki/);
  });

  it("the band stands at every width: nothing of it goes into the menu", async () => {
    open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    expect(band()?.closest(".max-bar\\:hidden")).toBeNull();
  });

  it("in Onlar there is no band: no phase, no counts; the name still opens their card", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    await user.click(bar().getByRole("button", { name: "Onlar" }));
    expect(band()).toBeNull();
    expect(document.querySelector("[data-phase]")).toBeNull();
    expect(bar().queryByRole("button", { name: "Şirket kartı" })).toBeNull();
    expect(bar().getByRole("button", { name: /Örnek Tekstil: şirket kartı/ })).toBeTruthy();
    expect(screen.getByRole("banner").textContent).not.toMatch(/P[0-5]|Sıradaki/);
  });

  it("at the HQ there is no band", async () => {
    open("/brains", replies);
    await headingIs("Beyinler");
    expect(band()).toBeNull();
  });

  it("a Brain at the start (P1) shows its phase to newworker too, as plain text", async () => {
    open("/brains/ornek-kimya", replies);
    await headingIs("Örnek Kimya");
    expect(document.querySelector("[data-phase]")?.textContent).toBe("Görüşüldü");
    expect(bar().queryByRole("button", { name: "Görüşüldü" })).toBeNull();
    expect(screen.getByRole("banner").textContent).not.toMatch(/Sıradaki/);
  });

  it("our own Brain has no phase and no card, so no band yet", async () => {
    open(OWN, replies);
    await headingIs("Örnek Şirket");
    expect(band()).toBeNull();
    expect(document.querySelector("[data-phase]")).toBeNull();
    expect(bar().queryByRole("button", { name: "Şirket kartı" })).toBeNull();
  });
});
