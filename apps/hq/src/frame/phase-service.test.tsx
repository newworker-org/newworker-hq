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
  it("with the phase read answering, the phase's name opens the panel, which shows the ticks", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    await user.click(await bar().findByRole("button", { name: "Yol: Aday" }));
    const win = await screen.findByRole("dialog");
    const item = (id: string) => win.querySelector(`[data-item="${id}"]`) as HTMLElement;
    expect(item("p0-gorusme").textContent).toContain("elle · Örnek Kişi · 5 Ara");
    expect(item("p0-not").textContent).toContain("sistem · 4 Ara");
    expect(item("p0-dis-beyin").getAttribute("data-done")).toBe("false");
    // Esc closes the panel.
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("an elle box posts { item, on } and the phase is read again", async () => {
    const { user, calls, count } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    await user.click(await bar().findByRole("button", { name: "Yol: Aday" }));
    const win = await screen.findByRole("dialog");
    const reads = count("GET /api/brains/ornek-tekstil/phase");
    await user.click(within(win).getByRole("checkbox", { name: "Görüşme yapıldı" }));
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

  it("Yine de geç posts { to } and the Brain list is read again", async () => {
    const { user, calls, count } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    await user.click(await bar().findByRole("button", { name: "Yol: Aday" }));
    const win = await screen.findByRole("dialog");
    const lists = count("GET /api/brains");
    const brainReads = count("GET /api/brains/ornek-tekstil");
    await user.click(
      within(win).getByRole("button", { name: "Eksiklerle Görüşüldü aşamasına geç" }),
    );
    await user.click(await screen.findByRole("button", { name: "Yine de geç" }));
    await waitFor(() =>
      expect(calls.find((c) => c.call.endsWith("phase/move"))?.body).toEqual({ to: "P1" }),
    );
    // The bar's phase is the Brain's own: its read and the list (when one is on screen) are asked again.
    await waitFor(() =>
      expect(count("GET /api/brains") + count("GET /api/brains/ornek-tekstil")).toBeGreaterThan(
        lists + brainReads,
      ),
    );
  });

  it("with the phase read failing, only the squares and the name", async () => {
    open("/brains/ornek-tekstil", {
      ...replies,
      "GET /api/brains/ornek-tekstil/phase": [500, { error: "unavailable" }],
    });
    await headingIs("Örnek Tekstil");
    await waitFor(() => expect(document.querySelector("[data-phase]")?.textContent).toBe("Aday"));
    expect(bar().queryByRole("button", { name: /Aday/ })).toBeNull();
    // The phase opens no dialog: the openers left are the Dış Beyin chip (Paylaş, S4D) and the card tile.
    expect(
      Array.from(document.querySelectorAll('[aria-haspopup="dialog"]')).map(
        (b) => b.getAttribute("aria-label") ?? b.textContent,
      ),
    ).toEqual(["Dış Beyin", "Şirket kartı"]);
  });
});

describe("the public Brain has one control for the phase dialog (M17), in the band", () => {
  it("Dış Beyin in the bar, the card and Yol in the band open dialogs, no Sıradaki line; Dış Beyin opens Paylaş", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    const phase = await screen.findByRole("button", { name: "Yol: Aday" });
    const chip = screen.getByRole("button", { name: "Dış Beyin" });
    const card = screen.getByRole("button", { name: "Şirket kartı" });
    const openers = Array.from(document.querySelectorAll('[aria-haspopup="dialog"]'));
    expect(openers).toEqual([chip, card, phase]);
    expect(screen.getByRole("banner").textContent).not.toMatch(/Sıradaki/);
    // A label, not a framed control: only the phase name beside it reads as a button.
    expect(chip.className).not.toMatch(/border|px-/);
    await user.click(chip);
    expect((await screen.findByRole("dialog")).textContent).toMatch(/^Paylaş · Örnek Tekstil/);
  });
});
