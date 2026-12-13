// Sor as a serbest window (sitting 1, B4): empty, typed, working, answered, a source, does not know,
// the HQ's picker, one window a Brain, and the openers. The Ask store is the app's own, loaded with a
// recording by the address (?ask=name), so there is one store and no second chat.

import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, OWN, open, signedIn } from "../test/open.js";
import { windows } from "../ui/parts/Window.js";
import { recentQuestions } from "./Sor.js";
import type { Ask } from "./store.js";

afterEach(() => windows.reset());

const replies = {
  ...signedIn,
  "GET /api/me": [200, { ...sample.me, own_brain: { slug: "ornek-sirket", name: "Örnek Şirket" } }],
} as typeof signedIn;

const win = (slug: string) =>
  document.querySelector(`[data-win-id="sor-${slug}"]`) as HTMLElement | null;
const here = () => within(win("ornek-sirket") as HTMLElement);
const placeholder = "Örnek Şirket Beynine sor";

/** Opens a Brain with a recording loaded, and Sor on it with the "," key. */
async function sorOn(recording: string, path = OWN) {
  const app = open(`${path}?ask=${recording}`, replies);
  await headingIs("Örnek Şirket");
  await app.user.keyboard(",");
  await waitFor(() => expect(win("ornek-sirket")).not.toBeNull());
  return app;
}

describe("Sor, empty and typed", () => {
  it("is a serbest window with the Brain chip and Sor: the field in the middle, Normal as a plain word, no history heading when there is none", async () => {
    await sorOn("empty");
    const box = win("ornek-sirket") as HTMLElement;
    expect(box.textContent).toContain("Sor");
    expect(box.querySelector("[data-win-chip]")?.textContent).toContain("Örnek Şirket");
    expect(box.getAttribute("data-win-mode") ?? "serbest").toBe("serbest");
    expect(here().getByRole("textbox", { name: placeholder })).toBeTruthy();
    // Normal stands as a word: the app has no depth to send, so it is not a menu.
    expect(here().getByText("Normal").closest("button")).toBeNull();
    expect(here().queryByText("Son sorular")).toBeNull();
    // Controls of the window part: Küçült, Sabitle, Büyüt, Kapat.
    for (const name of ["Küçült", "Sabitle", "Büyüt", "Kapat"])
      expect(within(box).getAllByRole("button", { name: new RegExp(name) }).length).toBeGreaterThan(
        0,
      );
  });

  it("the send button is yellow only when there is text; Esc empties the field, and the window stays", async () => {
    const { user } = await sorOn("empty");
    const send = () => here().getByRole("button", { name: "Gönder" });
    expect(send().className).not.toContain("bg-yellow");
    await user.type(here().getByRole("textbox", { name: placeholder }), "Teslim süresi ne?");
    expect(send().className).toContain("bg-yellow");
    await user.keyboard("{Escape}");
    expect((here().getByRole("textbox", { name: placeholder }) as HTMLInputElement).value).toBe("");
    expect(send().className).not.toContain("bg-yellow");
    expect(win("ornek-sirket")).not.toBeNull();
  });

  it("Enter sends: the question stands as a block at the right with the working sign under it", async () => {
    const { user } = await sorOn("empty");
    await user.type(here().getByRole("textbox", { name: placeholder }), "Teslim süresi ne?{Enter}");
    expect(await here().findByText("Teslim süresi ne?")).toBeTruthy();
    expect(here().getByRole("status").textContent).toMatch(/^Ara/);
    for (const name of ["Ara", "Oku", "Yaz", "Denetle"])
      expect(here().getByRole("status").textContent).toContain(name);
  });

  it("lists the last three questions asked, newest first, and a press asks it again", () => {
    const line = (n: number, title: string | null) => ({
      id: String(n),
      day: "2026-12-12",
      started_at: `2026-12-12T0${n}:00:00+03:00`,
      last_at: `2026-12-12T0${n}:30:00+03:00`,
      turns: 1,
      title,
      mine: true,
    });
    const ask = {
      conversations: [line(1, "A?"), line(5, "E?"), line(3, null), line(4, "D?"), line(2, "B?")],
    } as unknown as Ask;
    expect(recentQuestions(ask)).toEqual(["E?", "D?", "B?"]);
    expect(recentQuestions({ conversations: [] } as unknown as Ask)).toEqual([]);
  });
});

describe("Sor, asked", () => {
  it("answers with a dot a claim, one chip a file cited, Kopyala, and no action the app cannot do", async () => {
    await sorOn("turns-3");
    await waitFor(() =>
      expect(here().getAllByRole("button", { name: /^Kaynak \d/ }).length).toBeGreaterThan(0),
    );
    const chips = document.querySelectorAll("[data-chips]");
    expect(chips.length).toBeGreaterThan(0);
    // One chip a file: a file cited twice has one chip.
    const first = chips[0] as HTMLElement;
    const names = [...first.querySelectorAll("[data-chip]")].map((c) => c.textContent);
    expect(new Set(names).size).toBe(names.length);
    expect(here().getAllByRole("button", { name: "Kopyala" }).length).toBeGreaterThan(0);
    expect(here().queryByText("Düzelt")).toBeNull();
    expect(here().queryByText("Daha derin")).toBeNull();
  });

  it("a press on a dot opens the paper over the answer's right half; a second press closes it; a chip opens it too", async () => {
    const { user } = await sorOn("turns-3");
    const dots = await waitFor(() => {
      const found = here().getAllByRole("button", { name: "Kaynak 1" });
      expect(found.length).toBeGreaterThan(0);
      return found;
    });
    expect(document.querySelector("[data-sor-paper]")).toBeNull();
    await user.click(dots[0] as HTMLElement);
    const paper = () => document.querySelector("[data-sor-paper]") as HTMLElement | null;
    expect(paper()).not.toBeNull();
    expect(paper()?.className).toContain("w-1/2");
    // The window is asked to grow 400 to the left (the room decides: jsdom has none, so it stays).
    const grow = () => windows.get().find((w) => w.id === "sor-ornek-sirket")?.grow;
    expect(grow()).toEqual({ by: 400, side: "start" });
    expect(
      within(paper() as HTMLElement).getByRole("button", { name: "Haritada gör" }),
    ).toBeTruthy();
    expect(paper()?.querySelector("[data-cited]")).not.toBeNull();
    await user.click(dots[0] as HTMLElement);
    expect(paper()).toBeNull();
    expect(grow()).toBeUndefined();
    await user.click(document.querySelector("[data-chip]") as HTMLElement);
    expect(paper()).not.toBeNull();
    await user.click(within(paper() as HTMLElement).getByRole("button", { name: "Kapat" }));
    expect(paper()).toBeNull();
  });

  it("does not know: the sentence and one action, which opens İş ver", async () => {
    // A company Brain, where İş ver is handled (as research/start.test.tsx opens it).
    const company = {
      ...replies,
      "GET /api/me": [
        200,
        { ...sample.me, own_brain: { slug: "ornek-danismanlik", name: "Örnek Danışmanlık" } },
      ],
    } as typeof signedIn;
    const { user } = open("/brains/ornek-danismanlik?ask=unknown", company);
    await headingIs("Örnek Danışmanlık");
    await waitFor(() => expect(document.querySelector("[data-starter=send-agent]")).not.toBeNull());
    await user.keyboard(",");
    await waitFor(() => expect(win("ornek-danismanlik")).not.toBeNull());
    const there = within(win("ornek-danismanlik") as HTMLElement);
    expect(await there.findByText("Bunu bilmiyorum. Beyinde bu konuda bilgi yok.")).toBeTruthy();
    expect(there.queryByRole("button", { name: /^Kaynak/ })).toBeNull();
    await user.click(there.getByRole("button", { name: "Araştırma ekibine sor" }));
    expect(await screen.findByText("Hangi iş başlasın?")).toBeTruthy();
  });

  it("a working answer shows the steps from the task, the running one in paper", async () => {
    await sorOn("working");
    const sign = await waitFor(() => {
      const el = document.querySelector("[data-working]") as HTMLElement;
      expect(el).not.toBeNull();
      return el;
    });
    expect(sign.querySelectorAll("[data-on]").length).toBeGreaterThan(0);
  });
});

describe("Sor at the HQ and one window a Brain", () => {
  it("at the HQ the chip is the picker, open at once, and the field waits; picking turns the window into that Brain's Sor", async () => {
    const { user } = open("/live", replies);
    await headingIs("Geçmiş");
    await user.keyboard(",");
    await waitFor(() => expect(win("hq")).not.toBeNull());
    expect(within(win("hq") as HTMLElement).getByText("Hangi Beyne?")).toBeTruthy();
    // The picker was asked open by a field of the window (read once), not by a press on the chip.
    expect(windows.get().find((w) => w.id === "sor-hq")?.pickOpen).toBe(false);
    expect(document.querySelector("[data-win-pick]")).not.toBeNull();
    expect(
      (
        within(win("hq") as HTMLElement).getByRole("textbox", {
          name: "Hangi Beyne?",
        }) as HTMLInputElement
      ).disabled,
    ).toBe(true);
    const item = await screen.findByRole("menuitem", { name: /Örnek Şirket/ });
    await user.click(item);
    await waitFor(() => expect(win("ornek-sirket")).not.toBeNull());
    expect(win("hq")).toBeNull();
    expect(here().getByRole("textbox", { name: placeholder })).toBeTruthy();
  });

  it("the strip's Sor and the key open the same window and bring it forward: one Sor a Brain, two Brains two windows", async () => {
    const { user, router } = await sorOn("empty");
    await user.keyboard("{Escape}");
    await user.click(
      within(document.querySelector("[data-starters]") as HTMLElement).getByRole("button", {
        name: /^Sor/,
      }),
    );
    await user.click(
      within(document.querySelector("[data-starters]") as HTMLElement).getByRole("button", {
        name: /^Sor/,
      }),
    );
    expect(document.querySelectorAll('[data-win-id^="sor-"]')).toHaveLength(1);
    // Pinned, it is carried to another Brain; there Sor opens a second window naming that Brain.
    await user.click(
      within(win("ornek-sirket") as HTMLElement).getByRole("button", { name: /Sabitle/ }),
    );
    await router.navigate({ to: "/brains/$slug", params: { slug: "ornek-danismanlik" } });
    await headingIs("Örnek Danışmanlık");
    await user.keyboard(",");
    await waitFor(() => expect(win("ornek-danismanlik")).not.toBeNull());
    expect(document.querySelectorAll('[data-win-id^="sor-"]')).toHaveLength(2);
    expect(win("ornek-danismanlik")?.querySelector("[data-win-chip]")?.textContent).toContain(
      "Örnek Danışmanlık",
    );
    expect(win("ornek-sirket")?.querySelector("[data-win-chip]")?.textContent).toContain(
      "Örnek Şirket",
    );
  });

  it("the bar at the bottom right of the Map is gone, and the side column stays shut", async () => {
    const { user } = await sorOn("empty");
    expect(document.querySelector("[data-ask-bar]")).toBeNull();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("complementary", { hidden: true }).getAttribute("aria-hidden")).toBe(
      "true",
    );
  });
});
