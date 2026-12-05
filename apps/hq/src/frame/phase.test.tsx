// The phases in the bar, for newworker only, and the small company card. The service has no call
// for ticks or a move yet (api.md, Phase 3), so these tests give the panel a source of their own.

import type { BrainCard, Phase } from "@hq/contracts";
import { render, screen, waitFor, within } from "@testing-library/react";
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
  await user.click(screen.getByRole("button", { name: /^(Sıradaki|P\d'\w+ hazır|Son faz)/ }));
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
    expect(nextLine("P1", all)).toBe("P2'ye hazır");
    expect(nextLine("P2", {})).toBe("Sıradaki: İlk paket geldi");
    expect(nextLine("P5", {})).toBe("Son faz");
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
    expect(within(win).getByRole("heading", { name: "P0 Bulundu → P1 Görüşüldü" })).toBeTruthy();
    const items = within(win).getByRole("list", { name: "Geçiş listesi" });
    expect(within(items).getAllByRole("listitem")).toHaveLength(3);
    expect(document.querySelector("[data-phase=P0]")?.textContent).toBe("P0 Bulundu");
  });

  it("a system tick says where it came from; a hand item is ticked with the mark elle", async () => {
    const start: Ticks = { "p0-dis-beyin": system() };
    const { user, win } = await panel(<Harness phase="P0" start={start} />);
    const item = (id: string) => win.querySelector(`[data-item="${id}"]`) as HTMLElement;
    expect(item("p0-dis-beyin").textContent).toContain("otomatik · 3 Ara · Toplantı özeti");
    expect(item("p0-dis-beyin").getAttribute("data-done")).toBe("true");
    // The system's item has no box: only a person ticks by hand.
    expect(within(item("p0-dis-beyin")).queryByRole("checkbox")).toBeNull();
    expect(item("p0-gorusme").textContent).toContain("elle işaretlenir");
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
    expect(screen.getByRole("button", { name: "P2'ye hazır", hidden: true })).toBeTruthy();
    await user.click(within(win).getByRole("button", { name: "P2'ye geç" }));
    const sure = await screen.findByRole("dialog", { name: /P1 Görüşüldü → P2 Açıldı/ });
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
    await user.click(within(win).getByRole("button", { name: "Eksikle geç…" }));
    const sure = await screen.findByRole("dialog", { name: /P1 Görüşüldü → P2 Açıldı/ });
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

  it("Faz seç lists all six; a move back says nothing is deleted and misses nothing", async () => {
    const move = vi.fn();
    const { user, win } = await panel(<Harness phase="P3" move={move} />);
    await user.click(within(win).getByRole("button", { name: "Faz seç" }));
    const phases = within(win).getByRole("list", { name: "Fazlar" });
    expect(within(phases).getAllByRole("button")).toHaveLength(6);
    expect(
      within(phases).getByRole("button", { name: "P3 Yükleniyor" }).hasAttribute("disabled"),
    ).toBe(true);
    await user.click(within(phases).getByRole("button", { name: "P1 Görüşüldü" }));
    const sure = await screen.findByRole("dialog", { name: /P3 Yükleniyor → P1 Görüşüldü/ });
    expect(within(sure).getByText("Hiçbir şey silinmez.")).toBeTruthy();
    expect(within(sure).queryByRole("region", { name: "Eksik olanlar" })).toBeNull();
    await user.click(within(sure).getByRole("button", { name: "Geç" }));
    expect(move).toHaveBeenCalledWith("P1", []);
  });

  it("the exam gate needs no second founder: its skip is the same confirm as any other", async () => {
    const move = vi.fn();
    const start: Ticks = { "p4-kabul": { by: "hand", note: "elle · ÖK · 5 Ara" } };
    const { user, win } = await panel(<Harness phase="P4" start={start} move={move} />);
    await user.click(within(win).getByRole("button", { name: "Eksikle geç…" }));
    const sure = await screen.findByRole("dialog", { name: /P4 Sınanıyor → P5 Çalışıyor/ });
    expect(within(sure).getByText(/Sınav geçti/)).toBeTruthy();
    expect(sure.textContent).not.toMatch(/ikinci|onay/i);
    expect(within(sure).getByRole("button", { name: "Yine de geç" })).toBeTruthy();
    expect(within(sure).queryByRole("button", { name: "Onaya gönder" })).toBeNull();
  });

  it("the last phase has no list to leave, and no way forward", async () => {
    const { win } = await panel(<Harness phase="P5" />);
    expect(within(win).getByText("Son faz. Geçilecek bir şey kalmadı.")).toBeTruthy();
    expect(within(win).queryByRole("button", { name: /geç/ })).toBeNull();
    expect(within(win).getByRole("button", { name: "Faz seç" })).toBeTruthy();
  });

  it("with no call to write, the list is read only and says why: no box, no move", async () => {
    const { user, win } = await panel(<Harness phase="P1" writable={false} />);
    expect(within(win).getByText(/servis çağrısı daha yok/)).toBeTruthy();
    expect(
      within(win)
        .getByRole("checkbox", { name: "Sipariş formu imzalandı" })
        .hasAttribute("disabled"),
    ).toBe(true);
    await user.click(within(win).getByRole("button", { name: "Eksikle geç…" }));
    const sure = await screen.findByRole("dialog", { name: /P1 Görüşüldü → P2 Açıldı/ });
    expect(within(sure).getByRole("button", { name: "Yine de geç" }).hasAttribute("disabled")).toBe(
      true,
    );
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
    expect(document.querySelector("[data-phase]")?.textContent).toBe("P3 Yükleniyor");
    expect(bar().getByRole("button", { name: /^Sıradaki:/ })).toBeTruthy();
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
    expect(document.querySelector("[data-phase]")?.textContent).toBe("P1 Görüşüldü");
    expect(await bar().findByRole("button", { name: /^Sıradaki: Sipariş formu/ })).toBeTruthy();
  });

  it("our own Brain has no phase and no card", async () => {
    open("/", replies);
    await headingIs("Örnek Şirket");
    expect(document.querySelector("[data-phase]")).toBeNull();
    expect(bar().queryByRole("button", { name: "Şirket kartı" })).toBeNull();
  });

  it("the panel opens from the bar on a press, and a Brain whose service has no write says so", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    await user.click(await bar().findByRole("button", { name: /^Sıradaki:/ }));
    const win = await screen.findByRole("dialog", { name: /P3 Yükleniyor → P4 Sınanıyor/ });
    expect(within(win).getByText(/servis çağrısı daha yok/)).toBeTruthy();
    await waitFor(() => expect(within(win).getAllByRole("checkbox")).toHaveLength(1));
  });
});
