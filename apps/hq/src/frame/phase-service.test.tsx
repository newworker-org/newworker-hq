// The phase calls of the service and the bar that uses them (B1c). fetch is answered from a table.

import type { BrainCard, Phase } from "@hq/contracts";
import { phaseReply } from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { api } from "../api/client.js";
import * as sample from "../test/fixtures.js";
import { answerWith, headingIs, open, signedIn } from "../test/open.js";

const brain = (phase: Phase): BrainCard => ({
  ...(sample.brains[4] as BrainCard),
  slug: "ornek-tekstil",
  name: "Örnek Tekstil",
  phase,
  share: { state: "draft", link_id: null, expires_at: null, opens: 0, last_opened_at: null },
});
const person = { id: "00000000-0000-4000-8000-000000000001", name: "Örnek Kişi" };
const phaseRead = {
  phase: "P0",
  items: [
    { id: "p0-dis-beyin", auto: true, exam: false, tick: null },
    {
      id: "p0-gorusme",
      auto: false,
      exam: false,
      tick: { by: person, at: "2026-12-05T10:00:00.000Z", source: null },
    },
    {
      id: "p0-not",
      auto: true,
      exam: false,
      tick: { by: null, at: "2026-12-04T10:00:00.000Z", source: { code: "record", id: "r1" } },
    },
  ],
  moves: [],
};
const cust = brain("P0");
const replies = {
  ...signedIn,
  "GET /api/brains": [200, { brains: [...sample.brains.slice(0, 4), cust] }],
  "GET /api/brains/ornek-tekstil": [200, { ...sample.brain, brain: cust }],
  "GET /api/brains/ornek-tekstil/phase": [200, phaseRead],
  "POST /api/brains/ornek-tekstil/phase/ticks": [200, { item: phaseRead.items[1] }],
  "POST /api/brains/ornek-tekstil/phase/move": [200, { phase: "P1", missing: ["p0-dis-beyin"] }],
} as const;
const bar = () => within(screen.getByRole("banner"));
/** Yol: the second tab of the Brain window, opened from the Brain button. */
async function openYol(user: ReturnType<typeof open>["user"]) {
  await user.click(await bar().findByRole("button", { name: /Örnek Tekstil: şirket kartı/ }));
  const win = await screen.findByRole("dialog", { name: /Örnek Tekstil/ });
  await user.click(await within(win).findByRole("tab", { name: "Yol" }));
  await within(win).findByRole("list", { name: "Geçiş listesi" });
  return win;
}

describe("the client", () => {
  it("builds the three paths, parses the answers and refuses a bad slug", async () => {
    expect(phaseReply.safeParse(phaseRead).success).toBe(true);
    const { calls } = answerWith(replies);
    expect((await api.phase("ornek-tekstil")).phase).toBe("P0");
    await api.tick("ornek-tekstil", { item: "p0-gorusme", on: true });
    expect(await api.move("ornek-tekstil", { to: "P1" })).toEqual({
      phase: "P1",
      missing: ["p0-dis-beyin"],
    });
    expect(calls.map((c) => c.call)).toEqual([
      "GET /api/brains/ornek-tekstil/phase",
      "POST /api/brains/ornek-tekstil/phase/ticks",
      "POST /api/brains/ornek-tekstil/phase/move",
    ]);
    expect(calls[1]?.body).toEqual({ item: "p0-gorusme", on: true });
    for (const call of [
      () => api.phase("../x"),
      () => api.tick("../x", { item: "p0-gorusme", on: true }),
      () => api.move("../x", { to: "P1" }),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(Error);
    }
    expect(calls).toHaveLength(3);
    answerWith({ "GET /api/brains/ornek-tekstil/phase": [409, { error: "brain_archived" }] });
    await expect(api.phase("ornek-tekstil")).rejects.toMatchObject({ code: "brain_archived" });
  });
});

describe("the bar with the service behind it", () => {
  it("with the phase read answering, the Yol tab shows the asks and the history from the ticks", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    const win = await openYol(user);
    const item = (id: string) => win.querySelector(`[data-item="${id}"]`) as HTMLElement;
    expect(item("p0-gorusme").getAttribute("data-done")).toBe("true");
    expect(item("p0-not").getAttribute("data-done")).toBe("true");
    expect(item("p0-dis-beyin").getAttribute("data-done")).toBe("false");
    // The history: the ticks' day and who (siz for the signed-in person, sistem for the system).
    const history = within(win).getByRole("list", { name: "Yol geçmişi" });
    expect(
      within(history).getByText("Görüşme yapıldı · işaretlendi").parentElement?.textContent,
    ).toContain("siz");
    expect(
      within(history).getByText("Görüşme notu eklendi · işaretlendi").parentElement?.textContent,
    ).toContain("sistem");
    // Esc closes the window.
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("a hand ask's İşaretle button posts { item, on } and the phase is read again", async () => {
    const { user, calls, count } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    const win = await openYol(user);
    const reads = count("GET /api/brains/ornek-tekstil/phase");
    await user.click(within(win).getByRole("button", { name: "Geri al" }));
    await waitFor(() =>
      expect(calls.find((c) => c.call.startsWith("POST"))?.body).toEqual({
        item: "p0-gorusme",
        on: false,
      }),
    );
    await waitFor(() =>
      expect(count("GET /api/brains/ornek-tekstil/phase")).toBeGreaterThan(reads),
    );
  });

  it("Eksiklerle geç lists what is missing and posts { to }; the Brain list is read again", async () => {
    const { user, calls, count } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    const win = await openYol(user);
    const lists = count("GET /api/brains");
    const brainReads = count("GET /api/brains/ornek-tekstil");
    // The move is closed while an ask is open.
    expect(
      within(win)
        .getByRole("button", { name: "Görüşüldü aşamasına geç" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    await user.click(within(win).getByRole("button", { name: "Eksiklerle geç" }));
    expect(within(win).getByText("Eksik · 1")).toBeTruthy();
    await user.click(within(win).getByRole("button", { name: "Eksiklerle geç" }));
    await waitFor(() =>
      expect(calls.find((c) => c.call.endsWith("phase/move"))?.body).toEqual({ to: "P1" }),
    );
    await waitFor(() =>
      expect(count("GET /api/brains") + count("GET /api/brains/ornek-tekstil")).toBeGreaterThan(
        lists + brainReads,
      ),
    );
  });

  it("another phase on the road shows its asks and no move", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    const win = await openYol(user);
    await user.click(
      within(win)
        .getByRole("list", { name: "Aşamalar" })
        .querySelector("[data-road=P1]") as HTMLElement,
    );
    expect(within(win).getByText("Sipariş formu imzalandı")).toBeTruthy();
    expect(within(win).getByText("Önce Bulundu aşaması bitmeli.")).toBeTruthy();
    expect(within(win).queryByRole("button", { name: /aşamasına geç/ })).toBeNull();
  });

  it("with the phase read failing, the window has the card and no Yol tab", async () => {
    const { user } = open("/brains/ornek-tekstil", {
      ...replies,
      "GET /api/brains/ornek-tekstil/phase": [500, { error: "unavailable" }],
    });
    await headingIs("Örnek Tekstil");
    await waitFor(() => expect(document.querySelector("[data-phase]")?.textContent).toBe("Aday"));
    await user.click(bar().getByRole("button", { name: /Örnek Tekstil: şirket kartı/ }));
    const card = await screen.findByRole("dialog");
    await waitFor(() => expect(card.textContent).toMatch(/Şirket kartı henüz yok|Kim/));
    expect(within(card).queryByRole("tab", { name: "Yol" })).toBeNull();
  });

  it("with every ask met, the current square is yellow and the word reads geçebilir", async () => {
    const all = {
      ...phaseRead,
      items: phaseRead.items.map((i) => ({
        ...i,
        tick: i.tick ?? { by: null, at: "2026-12-06T10:00:00.000Z", source: null },
      })),
    };
    open("/brains/ornek-tekstil", {
      ...replies,
      "GET /api/brains/ornek-tekstil/phase": [200, all],
    });
    await headingIs("Örnek Tekstil");
    await waitFor(() =>
      expect(document.querySelector("[data-phase]")?.textContent).toBe("Aday · geçebilir"),
    );
    const now = document.querySelector("[data-step=ready]") as HTMLElement;
    expect(now.className).toContain("bg-yellow");
  });
});

describe("the public Brain's bar: one button for the card and the road, the chip for Paylaş", () => {
  it("the Brain button and the Dış Beyin chip open dialogs, no Sıradaki line; the chip opens Paylaş", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    const button = bar().getByRole("button", { name: /Örnek Tekstil: şirket kartı/ });
    const chip = await bar().findByRole("button", { name: /Dış Beyin/ });
    const openers = Array.from(
      screen.getByRole("banner").querySelectorAll('[aria-haspopup="dialog"]'),
    );
    expect(openers).toEqual([button, chip]);
    expect(screen.getByRole("banner").textContent).not.toMatch(/Sıradaki/);
    // The chip: 24 high, a 1 px grey-3 edge.
    expect(chip.className).toContain("h-6");
    expect(chip.className).toContain("border-grey-3");
    await user.click(chip);
    const win = await screen.findByRole("dialog", { name: "Örnek Tekstil" });
    expect(within(win).getByRole("tab", { name: "Paylaşım" }).getAttribute("aria-selected")).toBe(
      "true",
    );
  });
});
