// The chat page, Sohbeti aç and the Map's Beynine sor button (sheet 02, B4): the addresses, the list of chats by
// time, the empty page, and the two doors to Sor from the Map and from the window. One store, no second chat.

import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, OWN, open, signedIn } from "../test/open.js";
import { windows } from "../ui/parts/Window.js";
import { groupChats } from "./format.js";
import { NO_ANSWER } from "./Turn.js";

afterEach(() => {
  windows.reset();
  vi.unstubAllEnvs();
});

const replies = {
  ...signedIn,
  "GET /api/me": [200, { ...sample.me, own_brain: { slug: "ornek-sirket", name: "Örnek Şirket" } }],
} as typeof signedIn;

const chat = (day: string, time = "10:00:00") => ({ last_at: `${day}T${time}+03:00` });

describe("the list of chats by time", () => {
  const today = "2026-12-03";
  it("groups Bugün, Dün, Son 7 gün, then a month by name, newest first", () => {
    const groups = groupChats(
      [
        chat("2026-11-04"),
        chat("2026-12-03", "09:00:00"),
        chat("2026-12-02"),
        chat("2026-11-26"),
        chat("2026-12-03", "11:00:00"),
        chat("2026-11-28"),
        chat("2026-10-15"),
      ],
      today,
    );
    expect(groups.map((g) => [g.label, g.items.length])).toEqual([
      ["Bugün", 2],
      ["Dün", 1],
      ["Son 7 gün", 2],
      ["Kasım", 1],
      ["Ekim", 1],
    ]);
    // Newest first inside a group.
    expect(groups[0]?.items.map((c) => c.last_at.slice(11, 19))).toEqual(["11:00:00", "09:00:00"]);
  });

  it("puts seven days back in Son 7 gün and eight days back in its month; a month of another year names its year", () => {
    const g = groupChats([chat("2026-11-26"), chat("2026-11-25"), chat("2025-12-30")], today);
    expect(g.map((x) => x.label)).toEqual(["Son 7 gün", "Kasım", "Aralık 2025"]);
  });

  it("gives no group for no chats", () => {
    expect(groupChats([], today)).toEqual([]);
  });
});

describe("the addresses", () => {
  it("/sor is the chat page at the HQ, with the list of chats by time", async () => {
    open("/sor?ask=chats-5", replies);
    const list = await screen.findByRole("complementary", { name: "Sorular" });
    expect(list.className).toContain("w-[264px]");
    expect(within(list).getByRole("button", { name: "Yeni sohbet" })).toBeTruthy();
    await waitFor(() => {
      const heads = Array.from(list.querySelectorAll("h2")).map((h) => h.textContent);
      expect(heads.slice(0, 2)).toEqual(["Bugün", "Dün"]);
    });
    expect(screen.getByText("Yanıtlar bu Beynin kayıtlarından gelir.")).toBeTruthy();
  });

  it("/brains/<slug>/sor is the chat page of that Brain: its name in the field, no Brain picker, the tab Sohbetler marked", async () => {
    open("/brains/ornek-sirket/sor?ask=empty", replies);
    const field = await screen.findByRole("textbox", { name: "Örnek Şirket Beynine sorun" });
    expect(field.getAttribute("placeholder")).toBe("Örnek Şirket Beynine sorun");
    expect(document.querySelector("[data-brain]")).toBeNull();
    const places = within(await screen.findByRole("navigation", { name: "Yerler" }));
    expect(places.queryByRole("link", { name: "Sor" })).toBeNull();
    const marked = (await places.findAllByRole("link")).filter((l) =>
      l.getAttribute("aria-current"),
    );
    expect(marked.map((l) => l.textContent)).toEqual(["Sohbetler"]);
  });

  it("/ask forwards to /sor and keeps the search", async () => {
    const { router } = open("/ask?ask=turns-3", replies);
    await waitFor(() => expect(router.state.location.pathname).toBe("/sor"));
    expect(router.state.location.search).toMatchObject({ ask: "turns-3" });
    expect(await screen.findByRole("region", { name: "Konuşma" })).toBeTruthy();
  });

  it("the chat the address names (?c=) is open", async () => {
    const { router } = open("/brains/ornek-sirket/sor?ask=turns-3", replies);
    // The recording of a development build arrives after the page; the address then names one of its chats.
    await screen.findByRole("button", { name: "Hangi ürünlerde iade var?" });
    await router.navigate({
      to: "/brains/$slug/sor",
      params: { slug: "ornek-sirket" },
      search: { c: "00000000-0000-4000-8000-000000001001", ask: "turns-3" },
    });
    await waitFor(() => {
      const row = screen.getByRole("button", { name: "Hangi ürünlerde iade var?" });
      expect(row.getAttribute("aria-current")).toBe("true");
    });
  });
});

describe("the empty chat", () => {
  it("shows the Brain's name and three questions as rows, and one press asks", async () => {
    const { user } = open("/brains/ornek-sirket/sor?ask=empty", replies);
    const page = await screen.findByRole("region", { name: "Konuşma" });
    await waitFor(() => expect(page.querySelector("[data-empty]")?.textContent).toContain("Örnek"));
    const empty = page.querySelector("[data-empty]") as HTMLElement;
    expect(empty.querySelector("p")?.textContent).toBe("Örnek Şirket");
    const rows = within(empty).getAllByRole("button");
    expect(rows).toHaveLength(3);
    await user.click(rows[0] as HTMLElement);
    await waitFor(() =>
      expect(page.querySelector("[data-question]")?.textContent).toBe(rows[0]?.textContent),
    );
  });

  it("with no chat in the list says so in one grey line", async () => {
    open("/sor?ask=chats-0", replies);
    expect(await screen.findByText("Henüz konuşma yok")).toBeTruthy();
  });
});

describe("a Brain that knows nothing", () => {
  it("says Bilmiyorum. Bu Beynin kayıtlarında yok. on the chat page", async () => {
    open("/brains/ornek-sirket/sor?ask=unknown", replies);
    expect(await screen.findByText(NO_ANSWER)).toBeTruthy();
    expect(NO_ANSWER).toBe("Bilmiyorum. Bu Beynin kayıtlarında yok.");
  });
});

describe("Sohbeti aç", () => {
  it("is a head button of the Sor window: it opens this chat on the Brain's chat page and closes the window", async () => {
    const win = (slug: string) =>
      document.querySelector(`[data-win-id="sor-${slug}"]`) as HTMLElement | null;
    const { user, router } = open(`${OWN}?ask=turns-3`, replies);
    await headingIs("Örnek Şirket");
    await user.keyboard(",");
    await waitFor(() => expect(win("ornek-sirket")).not.toBeNull());
    await user.click(
      within(win("ornek-sirket") as HTMLElement).getByRole("button", { name: "Sohbeti aç" }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe("/brains/ornek-sirket/sor"));
    expect(router.state.location.search).toMatchObject({
      c: "00000000-0000-4000-8000-000000001000",
    });
    await waitFor(() => expect(win("ornek-sirket")).toBeNull());
  });
});

describe("the Beynine sor button of the Map", () => {
  it("is on the Map of a Brain, 48 high with the Brain's name, and opens Sor for that Brain", async () => {
    const { user } = open(OWN, replies);
    const button = await screen.findByRole("button", { name: /Beynine sor$/ });
    expect(button.className).toContain("h-12");
    await user.click(button);
    await waitFor(() =>
      expect(document.querySelector('[data-win-id="sor-ornek-sirket"]')).not.toBeNull(),
    );
  });

  it("is on no other page", async () => {
    open("/today", replies);
    await headingIs("Bugün");
    expect(screen.queryByRole("button", { name: /Beynine sor$/ })).toBeNull();
  });
});

describe("only one's own chats", () => {
  const BRAIN = "/api/brains/ornek-sirket";
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const line = (n: number, title: string | null, mine: boolean) => ({
    id: id(n),
    day: "2026-12-03",
    started_at: "2026-12-03T09:00:00.000Z",
    last_at: "2026-12-03T09:30:00.000Z",
    turns: 7,
    title,
    mine,
  });
  const live = {
    ...replies,
    [`GET ${BRAIN}/starters`]: [200, { starters: [], empty: false }],
  } as typeof signedIn;

  it("lists the two of mine and nothing of the one that is not, not even a count line", async () => {
    vi.stubEnv("DEV", false);
    open("/sor", {
      ...live,
      [`GET ${BRAIN}/conversations`]: [
        200,
        {
          conversations: [
            line(1, "Örnek sözleşme sorusu", true),
            line(2, "Örnek başka kişinin sohbeti", false),
            line(3, null, true),
          ],
          next: null,
          total: 3,
        },
      ],
    } as typeof signedIn);
    const list = await screen.findByRole("complementary", { name: "Sorular" });
    await within(list).findByText("Örnek sözleşme sorusu");
    expect(within(list).getByText("7 soru soruldu")).toBeTruthy();
    expect(within(list).queryByText("Örnek başka kişinin sohbeti")).toBeNull();
    expect(within(list).getAllByText(/soru soruldu/)).toHaveLength(1);
  });

  it("an address naming a chat of someone else shows the empty chat", async () => {
    vi.stubEnv("DEV", false);
    open(`/sor?c=${id(2)}`, {
      ...live,
      [`GET ${BRAIN}/conversations`]: [
        200,
        { conversations: [line(1, "Örnek sözleşme sorusu", true)], next: null, total: 1 },
      ],
      [`GET ${BRAIN}/conversations/${id(2)}/turns`]: [403, { error: "not_allowed" }],
    } as typeof signedIn);
    const page = await screen.findByRole("region", { name: "Konuşma" });
    await waitFor(() => expect(page.querySelector("[data-empty]")).not.toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
    const list = await screen.findByRole("complementary", { name: "Sorular" });
    expect(within(list).getByRole("button", { name: "Yeni sohbet" })).toBeTruthy();
  });
});
