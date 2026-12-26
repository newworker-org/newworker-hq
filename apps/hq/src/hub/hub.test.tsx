// The hub as a person presses it, over the preview's played server (preview/played.ts): the frame, the one window and its
// address, and the three windows.

import { type AnyRouter, createMemoryHistory } from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { line, play, playedPut, type Who } from "../../preview/played.js";
import { setApiRoot } from "../api/client.js";
import { makeQueryClient } from "../api/queries.js";
import { windows } from "../ui/parts/Window.js";
import { HubApp, makeHubRouter } from "./HubApp.js";
import * as ics from "./ics.js";
import { forgetTyped, keep } from "./kept.js";
import { outside } from "./nav.js";
import { outbox } from "./sending.js";

const MEETINGS = "/c/is-birligi/gorusmeler";
type Sent = { path: string; body: unknown };

/** Opens the hub at an address. `sent`: what was written to the service. */
function open(at: string, who: Who = "agency", day = "2026-12-24") {
  setApiRoot("/api/c");
  const server = play(who, day, 0);
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
    const body = typeof init?.body === "string" ? init.body : undefined;
    if (body) sent.push({ path, body: JSON.parse(body) });
    return server(path.replace("/api/c/hub", ""), body);
  });
  vi.stubGlobal("XMLHttpRequest", playedPut(server, 0));
  const router = makeHubRouter(createMemoryHistory({ initialEntries: [at] }));
  render(<HubApp router={router} queries={makeQueryClient()} />);
  return { router: router as AnyRouter, sent, user: userEvent.setup() };
}
const address = (router: AnyRouter) =>
  `/c${router.state.location.pathname}${router.state.location.searchStr}`;
const window_ = () => screen.findByRole("dialog");
const row = (name: RegExp) => screen.findByRole("link", { name });
const gone = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

// A test presses as soon as it sees; the half second a window stands still has its own test below.
const STAND = windows.standMs;
beforeEach(() => {
  windows.standMs = 0;
});
afterEach(() => {
  act(() => windows.reset());
  forgetTyped();
  outbox.clear();
  line.down = false;
  setApiRoot("/api");
  document.documentElement.removeAttribute("data-look");
});

describe("the frame", () => {
  it("has the seven pages, the switch with what waits on the other side, and the look of the workspace", async () => {
    open("/c/is-birligi");
    const pages = await screen.findByRole("navigation", { name: "Sayfalar" });
    expect(
      within(pages)
        .getAllByRole("link")
        .map((page) => page.textContent?.replace(/\d+$/, "")),
    ).toEqual(["Ana sayfa", "Plan", "Görüşmeler", "Sonuçlar", "Talepler", "Belgeler", "Kişiler"]);
    const sides = screen.getByRole("navigation", { name: "Alan" });
    expect(within(sides).getByRole("link", { name: "İş birliğimiz" })).toBeTruthy();
    expect(
      within(sides).getByRole("link", { name: /^Beyin\s*2\s*konu sizi bekliyor$/ }),
    ).toBeTruthy();
    expect(document.documentElement.getAttribute("data-look")).toBe("dark");
  });

  it("has no switch for a person with one side only", async () => {
    open(MEETINGS, "maker");
    await row(/^Aralık28/);
    expect(screen.queryByRole("navigation", { name: "Alan" })).toBeNull();
  });
});

describe("the one window", () => {
  it("opens from a link, and is in the address", async () => {
    const { router, user } = open(MEETINGS);
    await user.click(await row(/^Aralık8/));
    expect(within(await window_()).getByRole("heading", { level: 2 }).textContent).toBe(
      "İki haftalık görüşme",
    );
    expect(address(router)).toBe(`${MEETINGS}?ac=gorusme-7`);
  });

  it("replaces its inside with the next step, goes one step back, and then closes", async () => {
    const { router, user } = open(MEETINGS);
    await user.click(await row(/^Aralık8/));
    await user.click(await screen.findByRole("button", { name: "5 Ocak gündemine ekle" }));
    await within(await window_()).findByRole("heading", { name: /^Gündem/ });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(address(router)).toBe(`${MEETINGS}?ac=gorusme-9`);
    await user.click(screen.getByRole("button", { name: "Geri" }));
    await screen.findByRole("heading", { name: /^Kararlar/ });
    expect(screen.queryByRole("button", { name: "Geri" })).toBeNull();
    act(() => router.history.back());
    await gone();
    expect(address(router)).toBe(MEETINGS);
  });

  it("closes with Esc from the second step at once, and gives the focus back", async () => {
    const { router, user } = open(MEETINGS);
    const opener = await row(/^Aralık8/);
    await user.click(opener);
    await user.click(await screen.findByRole("button", { name: "5 Ocak gündemine ekle" }));
    await within(await window_()).findByRole("heading", { name: /^Gündem/ });
    await user.keyboard("{Escape}");
    await gone();
    await waitFor(() => expect(address(router)).toBe(MEETINGS));
    expect(document.activeElement?.getAttribute("href")).toBe(opener.getAttribute("href"));
  });

  it("opened by an address: a step further and a press on the cross leave no window behind", async () => {
    const { router, user } = open(`${MEETINGS}?ac=gorusme-7`);
    await user.click(await screen.findByRole("button", { name: "5 Ocak gündemine ekle" }));
    await within(await window_()).findByRole("heading", { name: /^Gündem/ });
    await user.click(screen.getByRole("button", { name: "Kapat" }));
    await gone();
    await waitFor(() => expect(address(router)).toBe(MEETINGS));
  });

  it("stays when a press is made twice, and the second one answers nothing", async () => {
    windows.standMs = STAND;
    const clock = vi.spyOn(performance, "now").mockReturnValue(10_000);
    try {
      const { router, user, sent } = open("/c/is-birligi/plan?ac=asama-8");
      const answer = await screen.findByRole("button", { name: "Tarihi yanıtla" });
      clock.mockReturnValue(20_000);
      await user.click(answer);
      const accept = await screen.findByRole("button", { name: "Kabul et" });
      clock.mockReturnValue(20_200);
      await user.click(accept);
      await user.click(document.querySelector("[data-win-dim]") as Element);
      expect(sent).toEqual([]);
      expect(address(router)).toBe("/c/is-birligi/plan?ac=asama-8.tarih");
      clock.mockReturnValue(20_600);
      await user.click(accept);
      await screen.findByText("Yeni tarih kabul edildi");
      expect(sent).toHaveLength(1);
    } finally {
      clock.mockRestore();
    }
  });

  it("keeps Tab inside", async () => {
    const { user } = open(`${MEETINGS}?ac=gorusme-9`);
    const win = await window_();
    await within(await window_()).findByRole("heading", { name: /^Gündem/ });
    for (let i = 0; i < 20; i++) {
      await user.tab();
      expect(win.contains(document.activeElement)).toBe(true);
    }
  });

  it("says that a meeting is not there, without a button that cannot help", async () => {
    open(`${MEETINGS}?ac=gorusme-999`);
    expect(await within(await window_()).findByText("Bu kayıt bulunamadı.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tekrar dene" })).toBeNull();
  });
});

describe("a meeting that was held", () => {
  it("shows what was planned, talked about, decided and given to whom, and who joined, without minutes", async () => {
    open(`${MEETINGS}?ac=gorusme-7`);
    const win = await window_();
    await within(win).findByRole("heading", { name: /^Planlanan/ });
    for (const name of [/^Konuşulan/, /^Kararlar/, /^Görevler/])
      expect(within(win).getByRole("heading", { name })).toBeTruthy();
    expect(within(win).getByRole("link", { name: "5 Ocak görüşmesine taşındı" })).toBeTruthy();
    expect(within(win).getByText("28 Aralık")).toBeTruthy();
    const joined = within(win).getByRole("list", { name: "Katılanlar" });
    expect(within(joined).getAllByRole("listitem")).toHaveLength(4);
    expect(win.textContent).not.toMatch(/\d+ dk/);
  });

  it("leads from a decision to the date it touched", async () => {
    const { router, user } = open(`${MEETINGS}?ac=gorusme-5`);
    await user.click(await screen.findByRole("link", { name: /13 Kasım.*20 Kasım.*Kabul edildi/ }));
    expect(await screen.findByText("Yeni tarih kabul edildi")).toBeTruthy();
    expect(address(router)).toMatch(/\?ac=asama-\d+\.tarih$/);
  });

  it("says only that the note is being written before it is shared", async () => {
    open(`${MEETINGS}?ac=gorusme-8`);
    const win = await window_();
    expect(await within(win).findByText("Görüşme notu hazırlanıyor.")).toBeTruthy();
    expect(within(win).queryByRole("heading", { name: /^Kararlar/ })).toBeNull();
  });
});

describe("the page of the meetings", () => {
  it("has the month of the next one, the next one with its agenda and people, and the past by what each was about", async () => {
    open(MEETINGS);
    const month = await screen.findByRole("region", { name: "Takvim" });
    expect(within(month).getByRole("heading", { name: "Ocak 2027" })).toBeTruthy();
    expect(
      within(month)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual([expect.stringContaining("5 Ocak"), expect.stringContaining("19 Ocak")]);
    const next = screen.getByRole("region", { name: "Sonraki görüşme" });
    expect(await within(next).findByText("Kozmetik bölümünün taslağı")).toBeTruthy();
    expect(within(next).getByText("Örnek Mert")).toBeTruthy();
    const past = screen.getByRole("region", { name: "Geçmiş" });
    const line = within(past).getByRole("link", { name: /^Aralık8/ });
    expect(line.textContent).toContain("Telefon görünümü teslim edildi.");
    expect(line.textContent).not.toContain("İki haftalık görüşme");
  });

  it("goes a month back, to the meetings held then", async () => {
    const { user } = open(MEETINGS);
    const month = await screen.findByRole("region", { name: "Takvim" });
    await user.click(within(month).getByRole("button", { name: "Önceki ay" }));
    expect(within(month).getByRole("heading", { name: "Aralık 2026" })).toBeTruthy();
    expect(within(month).getByRole("link", { name: /^8 Aralık 10\.00/ })).toBeTruthy();
  });

  it("finds a word in the shared notes and leads to its meeting", async () => {
    const { router, user } = open(MEETINGS);
    const past = await screen.findByRole("region", { name: "Geçmiş" });
    await user.type(within(past).getByLabelText("Notlarda ve kararlarda ara"), "telefon");
    const found = await within(past).findAllByRole("link", { name: /Karar|Not|Özet/ });
    await user.click(found[0] as HTMLElement);
    expect(address(router)).toBe(`${MEETINGS}?ac=gorusme-7`);
  });

  it("makes the private calendar address in its window and shows it once", async () => {
    const { router, user } = open(MEETINGS);
    await user.click(await screen.findByRole("button", { name: "Takvim adresi" }));
    expect(address(router)).toBe(`${MEETINGS}?ac=takvim`);
    const win = await window_();
    await user.click(await within(win).findByRole("button", { name: "Adres oluştur" }));
    expect(await within(win).findByText(/\/api\/c\/calendar\/ornek1/)).toBeTruthy();
    const inCalendar = within(win).getByRole("link", { name: "Takvimde aç" });
    expect(inCalendar.getAttribute("href")).toMatch(/^webcal:/);
    expect(within(win).queryByRole("button", { name: "Adres oluştur" })).toBeNull();
  });

  it("says when a word is nowhere", async () => {
    const { user } = open(MEETINGS);
    await user.type(await screen.findByLabelText("Notlarda ve kararlarda ara"), "yokböyle");
    expect(await screen.findByText("Sonuç bulunamadı.")).toBeTruthy();
  });

  it("with sixty meetings shows the latest twelve, and the rest at a press", async () => {
    const { user } = open(MEETINGS, "sixty");
    const past = await screen.findByRole("region", { name: "Geçmiş" });
    expect(within(past).getAllByRole("listitem")).toHaveLength(12);
    await user.click(within(past).getByRole("button", { name: "46 görüşme daha" }));
    expect(within(past).getAllByRole("listitem")).toHaveLength(58);
  });

  it("without any meeting says so, and offers to ask for one", async () => {
    open(MEETINGS, "none");
    expect(await screen.findByText("Planlanmış görüşme yok.")).toBeTruthy();
    expect(screen.getByText("Henüz görüşme yapılmadı.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Görüşme iste" })).toBeTruthy();
    expect(screen.queryByLabelText("Notlarda ve kararlarda ara")).toBeNull();
  });

  it("on a phone gets the next one and the list before the calendar", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    open(MEETINGS);
    const month = await screen.findByRole("region", { name: "Takvim" });
    for (const name of ["Sonraki görüşme", "Geçmiş"]) {
      const before = screen.getByRole("region", { name });
      expect(before.compareDocumentPosition(month) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});

describe("a meeting to come", () => {
  it("takes a point for its agenda, and keeps a half written one when it is closed", async () => {
    const { user, sent } = open(MEETINGS);
    await user.click(await row(/^Ocak5/));
    await user.type(await screen.findByLabelText("Konu ekle"), "Yeni bütçe");
    await user.keyboard("{Escape}");
    await gone();
    await user.click(await row(/^Ocak5/));
    const field = (await screen.findByLabelText("Konu ekle")) as HTMLInputElement;
    expect(field.value).toBe("Yeni bütçe");
    await user.type(field, "{Enter}");
    expect(await within(await window_()).findByText("Yeni bütçe")).toBeTruthy();
    expect(field.value).toBe("");
    expect(sent).toEqual([
      {
        path: "/api/c/hub/acts/add_point",
        body: { meeting_id: expect.any(String), text: "Yeni bütçe" },
      },
    ]);
  });

  it("shows what is still open from before, and does not say a point twice", async () => {
    open(`${MEETINGS}?ac=gorusme-9`);
    const win = await window_();
    expect(await within(win).findByText("Kozmetik için sekiz kaynak")).toBeTruthy();
    expect(within(win).getAllByText("Rapor için sunum şablonu")).toHaveLength(1);
    expect(within(win).getByText("22 Aralık görüşmesinin notu hazırlanıyor")).toBeTruthy();
  });

  it("offers its room on the day itself", async () => {
    open(`${MEETINGS}?ac=gorusme-9`, "agency", "2027-01-05");
    const join = await screen.findByRole("link", { name: "Görüşmeye katıl" });
    expect(join.getAttribute("href")).toMatch(/^https:/);
  });

  it("goes into the calendar", async () => {
    const give = vi.spyOn(ics, "giveCalendarFile").mockImplementation(() => {});
    const { user } = open(`${MEETINGS}?ac=gorusme-9`);
    await user.click(await screen.findByRole("button", { name: "Takvime ekle" }));
    expect(give).toHaveBeenCalledWith(
      expect.objectContaining({ start: "2027-01-05T10:00:00+03:00", minutes: 45 }),
      "gorusme-9",
    );
  });
});

describe("the main page", () => {
  const HOME = "/c/is-birligi";
  it("stands without the agenda when the next meeting cannot be read, and asks for it once", async () => {
    setApiRoot("/api/c");
    const server = play("agency", "2026-12-24", 0);
    let asked = 0;
    vi.stubGlobal("fetch", async (path: string) => {
      if (!path.includes("/meetings/")) return server(path.replace("/api/c/hub", ""));
      asked += 1;
      return new Response("{}", { status: 500 });
    });
    const router = makeHubRouter(createMemoryHistory({ initialEntries: [HOME] }));
    render(<HubApp router={router} queries={makeQueryClient()} />);
    await screen.findByRole("region", { name: "Sonraki görüşme" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(asked).toBe(1);
  });
  it("says the state, and a waiting day is answered from its row", async () => {
    const { router, user } = open(HOME);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Üç konu sizi bekliyor" }),
    ).toBeTruthy();
    expect(screen.getByText("Birlikte 102. gün")).toBeTruthy();
    const waits = await screen.findByRole("region", { name: /^Sizi bekleyenler/ });
    expect(within(waits).getAllByRole("link")).toHaveLength(3);
    expect(within(waits).queryByRole("button")).toBeNull();
    await user.click(within(waits).getByRole("link", { name: /^Yeni sektörler.*8 Ocak.*14 Ocak/ }));
    expect(address(router)).toBe(`${HOME}?ac=asama-8.tarih`);
    await user.click(await screen.findByRole("button", { name: "Kabul et" }));
    await screen.findByRole("status");
    await user.keyboard("{Escape}");
    await gone();
    expect(
      await screen.findByRole("heading", { level: 1, name: "İki konu sizi bekliyor" }),
    ).toBeTruthy();
    expect(within(waits).getAllByRole("link")).toHaveLength(2);
  });

  it("opens the next meeting, a stage of the plan and a request that waits", async () => {
    const { router, user } = open(HOME);
    const meeting = await screen.findByRole("region", { name: "Sonraki görüşme" });
    expect(await within(meeting).findByText("Kozmetik bölümünün taslağı")).toBeTruthy();
    expect(within(meeting).getByText("Örnek Kerem")).toBeTruthy();
    await user.click(within(meeting).getByRole("link", { name: "İki haftalık görüşme" }));
    await window_();
    expect(address(router)).toBe(`${HOME}?ac=gorusme-9`);
    await user.keyboard("{Escape}");
    await gone();
    await user.click(screen.getByRole("link", { name: /^3\. Rakip fiyatları/ }));
    await window_();
    expect(address(router)).toBe(`${HOME}?ac=asama-7`);
    await user.keyboard("{Escape}");
    await gone();
    await user.click(screen.getByRole("link", { name: /^Yeni çalışanımız raporu/ }));
    expect(address(router)).toBe(`${HOME}?ac=talep-5`);
    const asked = within(await window_());
    expect(await asked.findByText("Hangi e-posta adresiyle girecek?")).toBeTruthy();
    expect(asked.getByText("Yanıtınız bekleniyor")).toBeTruthy();
    // It was answered once, so no hour is promised any more.
    expect(asked.queryByText("En geç yanıt")).toBeNull();
    act(() => router.history.back());
    await gone();
    expect(address(router)).toBe(HOME);
  });

  it("reads the hours of a week with the arrow keys, and has them all in a table", async () => {
    const { user } = open(HOME);
    const week = await screen.findByRole("slider", { name: "Hafta" });
    expect(week.getAttribute("aria-valuetext")).toBe(
      "21 Aralık haftası, 25 saat: newmill 16, newshift 9",
    );
    act(() => week.focus());
    await user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(week.getAttribute("aria-valuetext")).toBe(
      "7 Aralık haftası, 24 saat: newmill 16, newshift 8",
    );
    await user.keyboard("{Home}");
    expect(week.getAttribute("aria-valuetext")).toMatch(/^14 Eylül haftası, 0 saat/);
    const table = screen.getByRole("table", { name: "saat kazanıldı" });
    expect(within(table).getAllByRole("row")).toHaveLength(16);
  });

  it("keeps the week a finger tapped, and lets go of the one under a mouse", async () => {
    open(HOME);
    const week = await screen.findByRole("slider", { name: "Hafta" });
    const now = () => week.getAttribute("aria-valuenow");
    const last = now();
    for (const kind of ["touch", "mouse"]) {
      const at = { pointerType: kind, clientX: 1 };
      fireEvent.pointerDown(week, at);
      expect(now()).toBe("0");
      fireEvent.pointerLeave(week, at);
      expect(now()).toBe(kind === "touch" ? "0" : last);
    }
  });

  it("keeps the place of the agenda until its words are there", async () => {
    open(HOME);
    const meeting = await screen.findByRole("region", { name: "Sonraki görüşme" });
    const agenda = meeting.querySelector("ul") as HTMLElement;
    expect(agenda.getAttribute("aria-busy")).toBe("true");
    expect(agenda.children).toHaveLength(3);
    expect(await within(agenda).findByText("Kozmetik bölümünün taslağı")).toBeTruthy();
    expect(agenda.children).toHaveLength(3);
  });

  it("leads from the news to what can be opened, and gives no link where no page is yet", async () => {
    open(HOME);
    const news = await screen.findByRole("region", { name: "Son ziyaretinizden beri" });
    expect(within(news).getByText("Üç aylık sonuç sayfası")).toBeTruthy();
    const links = within(news).getAllByRole("link");
    expect(links.map((one) => one.getAttribute("href"))).toEqual([
      expect.stringMatching(/ac=talep-4$/),
    ]);
  });

  it("has the door of the meeting on its day only", async () => {
    open(HOME, "agency", "2027-01-05");
    const door = await screen.findByRole("link", { name: "Google Meet ile katıl" });
    expect(door.getAttribute("href")).toMatch(/^https:\/\/meet\.google\.com\//);
  });

  it("is whole on the first day: the note, the meeting, the plan, and the note can be put away", async () => {
    const { user, sent } = open(HOME, "maker");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Sizi bekleyen konu yok" }),
    ).toBeTruthy();
    expect(screen.getByText("Birlikte ilk gün")).toBeTruthy();
    expect(await screen.findByRole("region", { name: "Plan" })).toBeTruthy();
    expect(screen.getByText("Sizden beklediğimiz bir şey yok.")).toBeTruthy();
    for (const name of ["Son ziyaretinizden beri", "saat kazanıldı"])
      expect(screen.queryByRole("region", { name })).toBeNull();
    expect(screen.queryByRole("link", { name: "Google Meet ile katıl" })).toBeNull();
    await user.click(
      within(screen.getByRole("region", { name: "Size not" })).getByRole("button", {
        name: "Notu kaldır",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("region", { name: "Size not" })).toBeNull());
    expect(sent).toEqual([{ path: "/api/c/hub/acts/put_letter_away", body: {} }]);
  });

  it("has one quiet line before anything is planned", async () => {
    open(HOME, "none");
    expect(await screen.findByText("Plan hazırlanıyor.")).toBeTruthy();
  });
});

describe("a stage", () => {
  const PLAN = "/c/is-birligi/plan";
  it("opens from its mark and from its row, and a link and a reload hold it", async () => {
    const { router, user } = open(PLAN);
    const lane = await screen.findByRole("group", { name: "newshift" });
    await user.click(
      within(lane).getByRole("link", { name: "3. Rakip fiyatları, 20 Kasım, Tamamlandı" }),
    );
    expect(await within(await window_()).findByRole("heading", { name: "Testler" })).toBeTruthy();
    expect(address(router)).toBe(`${PLAN}?ac=asama-7`);
    act(() => router.history.back());
    await gone();
    await user.click(screen.getByRole("link", { name: /^Yeni sektörler/ }));
    await window_();
    expect(address(router)).toBe(`${PLAN}?ac=asama-8`);
    await user.keyboard("{Escape}");
    await gone();
    expect(address(router)).toBe(PLAN);
  });

  it("shows the day it had, what is handed over, and a test against its limit with the tries before", async () => {
    const { user } = open(`${PLAN}?ac=asama-7`);
    const win = await window_();
    expect(await within(win).findByText("13 Kasım")).toBeTruthy();
    expect(within(win).getByText("Bir kaynak kapandı, yenisi bulundu.")).toBeTruthy();
    const file = within(win).getByRole("link", { name: /^Fiyat bölümü(?! bir hafta)/ });
    expect(file.getAttribute("href")).toBe("/api/c/hub/files/12");
    expect(within(win).getByText("sınır 18")).toBeTruthy();
    expect(within(win).queryByText("Geçmedi")).toBeNull();
    await user.click(within(win).getByRole("button", { name: "Önceki 2 deneme" }));
    expect(within(win).getByText("Geçmedi")).toBeTruthy();
  });

  it("leads from a decision to its meeting, and back", async () => {
    const { router, user } = open(`${PLAN}?ac=asama-7`);
    await user.click(await screen.findByRole("link", { name: /^Rakip fiyatları rapora girecek/ }));
    await screen.findByRole("heading", { name: /^Konuşulan/ });
    expect(address(router)).toBe(`${PLAN}?ac=gorusme-4`);
    await user.click(screen.getByRole("button", { name: "Geri" }));
    await screen.findByRole("heading", { name: "Testler" });
  });

  it("is approved, says what comes next, and is done after a reload", async () => {
    const { user, sent } = open(`${PLAN}?ac=asama-11`);
    await user.click(await screen.findByRole("button", { name: "Onayla" }));
    expect((await screen.findByRole("status")).textContent).toBe("Onaylandı");
    expect(sent.map((one) => one.body)).toEqual([
      { approval_id: expect.any(String), answer: "approved" },
    ]);
    const next = await within(await window_()).findByRole("link", { name: /İlk bölüm/ });
    expect(next.textContent).toContain("22 Ocak 2027, Cuma");
    await user.click(next);
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 2, name: "İlk bölüm" })).toBeTruthy(),
    );
    await user.click(screen.getByRole("button", { name: "Geri" }));
    expect(await screen.findByRole("button", { name: "Sıradaki aşama: İlk bölüm" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Onayla" })).toBeNull();
  });

  it("goes back only with what to correct, and keeps the words when it is closed", async () => {
    const { user, sent } = open(`${PLAN}?ac=asama-11`);
    await user.click(await screen.findByRole("button", { name: "Düzeltme iste" }));
    const words = "Neyin düzeltilmesini istiyorsunuz?";
    const field = await screen.findByLabelText(words);
    expect(document.activeElement).toBe(field);
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect(sent).toEqual([]);
    await user.type(field, "Yetki tablosu eksik");
    await user.keyboard("{Escape}");
    await gone();
    await user.click(await screen.findByRole("link", { name: /^Kapsam ve kaynaklar.*bekliyor/ }));
    await user.click(await screen.findByRole("button", { name: "Düzeltme iste" }));
    expect(((await screen.findByLabelText(words)) as HTMLInputElement).value).toBe(
      "Yetki tablosu eksik",
    );
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect((await screen.findByRole("status")).textContent).toBe("Düzeltme isteğiniz iletildi");
    expect(sent.map((one) => one.body)).toEqual([
      { approval_id: expect.any(String), answer: "sent_back", note: "Yetki tablosu eksik" },
    ]);
  });

  it("leads to the window of the date while a new one waits", async () => {
    const { router, user } = open(`${PLAN}?ac=asama-8`);
    await user.click(await screen.findByRole("button", { name: "Tarihi yanıtla" }));
    await screen.findByRole("button", { name: "Kabul et" });
    expect(address(router)).toBe(`${PLAN}?ac=asama-8.tarih`);
  });

  it("names who approves and has no button where it is not mine", async () => {
    open(`${PLAN}?ac=asama-12`);
    const win = await window_();
    expect(await within(win).findByRole("heading", { name: "Onay yetkisi" })).toBeTruthy();
    expect(within(win).getByText("Örnek Kerem")).toBeTruthy();
    expect(within(win).queryByRole("button", { name: "Onayla" })).toBeNull();
  });
});

describe("the plan", () => {
  const PLAN = "/c/is-birligi/plan";
  it("shows one product alone, keeps it in the address and under a window", async () => {
    const { router, user } = open(PLAN);
    await user.click(await screen.findByRole("button", { name: "newengine" }));
    expect(address(router)).toBe(`${PLAN}?urun=newengine`);
    expect(screen.queryByRole("group", { name: "newshift" })).toBeNull();
    await user.click(screen.getByRole("link", { name: /^İlk bölüm/ }));
    await window_();
    expect(address(router)).toBe(`${PLAN}?urun=newengine&ac=asama-12`);
    await user.click(screen.getByRole("button", { name: "Kapat" }));
    await gone();
    await waitFor(() => expect(address(router)).toBe(`${PLAN}?urun=newengine`));
    await user.click(screen.getByRole("button", { name: "Tümü" }));
    expect(address(router)).toBe(PLAN);
  });

  it("opens with a window from a link, and closing it keeps the product", async () => {
    const { router, user } = open(`${PLAN}?urun=newshift&ac=asama-8`);
    await screen.findByRole("button", { name: "Tarihi yanıtla" });
    await user.keyboard("{Escape}");
    await gone();
    await waitFor(() => expect(address(router)).toBe(`${PLAN}?urun=newshift`));
  });

  it("folds the finished stages into one row, and says what is late and what comes in two weeks", async () => {
    const { user } = open(PLAN, "many");
    expect(await screen.findByText("1 aşama gecikti")).toBeTruthy();
    expect(screen.getByText("İki hafta içinde 4 aşama")).toBeTruthy();
    expect(screen.getByText("6 gün gecikti")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /^Tüm arşiv/ })).toBeNull();
    const mill = screen.getByRole("region", { name: "newmill" });
    const fold = within(mill).getByRole("button", { name: "4 aşama tamamlandı" });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    await user.click(fold);
    expect(within(mill).getByRole("link", { name: /^Tüm arşiv/ })).toBeTruthy();
  });

  it("lets me tick my own task only", async () => {
    const { user } = open(PLAN);
    expect(await screen.findByText("Yeni çalışanların listesi")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Tamamlandı olarak işaretle/ })).toBeNull();
    void user;
  });

  it("says one thing when nothing is planned yet", async () => {
    open(PLAN, "none");
    expect(await screen.findByText("Plan hazırlanıyor.")).toBeTruthy();
  });
});

describe("a new date", () => {
  const DATE = `${MEETINGS}?ac=asama-8.tarih`;
  it("is accepted, and then goes into the calendar with the new day", async () => {
    const give = vi.spyOn(ics, "giveCalendarFile").mockImplementation(() => {});
    const { user, sent } = open(DATE);
    await user.click(await screen.findByRole("button", { name: "Kabul et" }));
    expect(await screen.findByText("Yeni tarih kabul edildi")).toBeTruthy();
    expect(screen.queryByText("Önerilen")).toBeNull();
    expect(sent.map((one) => one.body)).toEqual([
      { date_id: expect.any(String), answer: "accepted" },
    ]);
    await user.click(screen.getByRole("button", { name: "Takvime ekle" }));
    expect(give).toHaveBeenCalledWith(expect.objectContaining({ day: "2027-01-14" }), "asama-8");
  });

  it("is refused with one line why, and not without it", async () => {
    const { user, sent } = open(DATE);
    await user.click(await screen.findByRole("button", { name: "Uygun değil" }));
    const field = await screen.findByLabelText("Neden uygun değil?");
    expect(document.activeElement).toBe(field);
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect(sent).toEqual([]);
    await user.type(field, "Tanıtım 10 Ocak’ta");
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect(await screen.findByText("Tarih 8 Ocak olarak kalıyor.")).toBeTruthy();
    expect(sent.map((one) => one.body)).toEqual([
      { date_id: expect.any(String), answer: "declined", note: "Tanıtım 10 Ocak’ta" },
    ]);
  });

  it("answered by somebody else meanwhile: says so and shows what holds now", async () => {
    const { user, sent } = open(DATE);
    await screen.findByRole("button", { name: "Kabul et" });
    const { date_id } = await fetch("/api/c/hub/stages/8")
      .then((reply) => reply.json())
      .then((stage) => ({ date_id: stage.dates.at(-1).id }));
    await fetch("/api/c/hub/acts/answer_date", {
      method: "POST",
      body: JSON.stringify({ date_id, answer: "accepted" }),
    });
    await user.click(screen.getByRole("button", { name: "Kabul et" }));
    expect(sent).toHaveLength(2);
    expect(await screen.findByText("Yeni tarih kabul edildi")).toBeTruthy();
  });
});

describe("asking for a meeting", () => {
  it("sends the topic, the hours and the people, and says so", async () => {
    const { user, sent } = open(MEETINGS);
    await user.click(await screen.findByRole("button", { name: "Görüşme iste" }));
    await user.type(await screen.findByLabelText("Konu"), "Yeni rapor");
    await user.click(await screen.findByRole("button", { name: "29 Aralık 2026, Salı, 10.00" }));
    await user.click(await screen.findByRole("button", { name: /^Örnek Mert/ }));
    // Two presses in one go: the second comes before the button can say that it works.
    const send = screen.getByRole("button", { name: "Gönder" });
    act(() => {
      send.click();
      send.click();
    });
    expect(await screen.findByText("Görüşme isteğiniz iletildi")).toBeTruthy();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      path: "/api/c/hub/acts/ask_meeting",
      body: { title: "Yeni rapor", times: ["2026-12-29T10:00:00+03:00"] },
    });
    expect((sent[0] as { body: { people: string[] } }).body.people).toHaveLength(2);
  });

  it("is not sent without an hour", async () => {
    const { user, sent } = open(`${MEETINGS}?ac=gorusme-yeni`);
    await user.type(await screen.findByLabelText("Konu"), "Yeni rapor");
    await user.click(await screen.findByRole("button", { name: "Gönder" }));
    expect(sent).toEqual([]);
  });

  it("as the next step starts from the meeting: its title, and who was there", async () => {
    open(`${MEETINGS}?ac=gorusme-7.sonraki`);
    const topic = (await screen.findByLabelText("Konu")) as HTMLInputElement;
    await waitFor(() => expect(topic.value).toBe("İki haftalık görüşme"));
    const kerem = await screen.findByRole("button", { name: /^Örnek Kerem/ });
    expect(kerem.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /^Örnek Selin/ }).getAttribute("aria-pressed")).toBe(
      "false",
    );
  });
});

describe("signing out", () => {
  const HOME = "/c/is-birligi";
  const go = vi.fn<(to: string) => void>();
  const real = outside.go;
  beforeEach(() => {
    go.mockClear();
    outside.go = go;
  });
  afterEach(() => {
    outside.go = real;
  });
  const mark = () => screen.findByRole("button", { name: "Örnek Derya" });

  it("forgets everything and goes to the door", async () => {
    const { user, sent } = open(HOME);
    const wrong = vi.spyOn(console, "error").mockImplementation(() => {});
    await user.click(await mark());
    expect(within(await screen.findByRole("menu")).getByText("Örnek Derya")).toBeTruthy();
    act(() => {
      keep("x.request.title", "Yarım kaldı");
      outbox.add([new File(["a"], "a.txt")]);
    });
    await user.click(screen.getByRole("menuitem", { name: "Çıkış" }));
    await waitFor(() => expect(go).toHaveBeenCalledWith("/c/giris"));
    expect(sent.map((one) => one.path)).toEqual(["/api/c/sign-out"]);
    // No page is drawn once more from what was forgotten.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(wrong.mock.calls.map(([first]) => String(first))).toEqual([]);
    wrong.mockRestore();
    expect(outbox.get()).toEqual([]);
    expect(Object.keys(sessionStorage).filter((key) => key.startsWith("hub.typed"))).toEqual([]);
  });

  it("says so where it did not work, and forgets nothing", async () => {
    const { user } = open(HOME);
    (await mark()).focus();
    await user.keyboard("{Enter}");
    act(() => keep("x.request.title", "Yarım kaldı"));
    const served = globalThis.fetch;
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("line down")));
    await user.click(await screen.findByRole("menuitem", { name: "Çıkış" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Çıkış yapılamadı/);
    expect(go).not.toHaveBeenCalled();
    expect(sessionStorage.getItem("hub.typed.x.request.title")).toBe("Yarım kaldı");
    vi.stubGlobal("fetch", served);
    await user.click(screen.getByRole("menuitem", { name: "Çıkış" }));
    await waitFor(() => expect(go).toHaveBeenCalledTimes(1));
  });
});

describe("a request", () => {
  const HOME = "/c/is-birligi";
  it("opens from a link to be read, and says plainly when there is none", async () => {
    const { user } = open(`${HOME}?ac=talep-4`);
    const shown = within(await window_());
    expect(await shown.findByText(/^Mümkün\. Bir sonraki görüşmenin/)).toBeTruthy();
    expect(shown.getByText("Üzerinde çalışılıyor")).toBeTruthy();
    expect(shown.getByText("Talep 4")).toBeTruthy();
    await user.keyboard("{Escape}");
    await gone();
  });

  it("has no request behind a number nobody gave", async () => {
    open(`${HOME}?ac=talep-99`);
    expect(await screen.findByText("Bu kayıt bulunamadı.")).toBeTruthy();
  });

  it("waits for the person: opens from the main page, takes one answer, and says who goes on", async () => {
    const { user, sent } = open(HOME);
    const waits = await screen.findByRole("region", { name: /^Sizi bekleyenler/ });
    await user.click(within(waits).getByRole("link", { name: /Yeni çalışanımız/ }));
    const shown = within(await window_());
    expect(await shown.findByText("Hangi e-posta adresiyle girecek?")).toBeTruthy();
    const field = shown.getByRole("textbox", { name: "Yanıtınız" });
    await waitFor(() => expect(document.activeElement).toBe(field));
    const send = shown.getByRole("button", { name: "Gönder" });
    await user.type(field, "   ");
    expect(send.getAttribute("aria-disabled")).toBe("true");
    await user.type(field, "deniz@ornek-ajans.example");
    await user.click(send);
    expect((await shown.findByRole("status")).textContent).toBe("Yanıtınız iletildi");
    expect(shown.getByText("Örnek Can")).toBeTruthy();
    expect(shown.queryByRole("textbox")).toBeNull();
    expect(shown.queryByRole("button", { name: "Gönder" })).toBeNull();
    expect(sent).toEqual([
      {
        path: "/api/c/hub/acts/write_line",
        body: { request_id: expect.any(String), text: "deniz@ornek-ajans.example" },
      },
    ]);
    // It no longer waits, and opened again it is there to read.
    await user.keyboard("{Escape}");
    await gone();
    await waitFor(() =>
      expect(within(waits).queryByRole("link", { name: /Yeni çalışanımız/ })).toBeNull(),
    );
  });

  it("says when it was too much in an hour, and keeps what was typed", async () => {
    const { user } = open(`${HOME}?ac=talep-5`);
    const field = await screen.findByRole("textbox", { name: "Yanıtınız" });
    await user.type(field, "Yarın yazarım");
    const served = globalThis.fetch;
    vi.stubGlobal("fetch", async (path: string, init?: RequestInit) =>
      init?.body
        ? new Response(JSON.stringify({ error: "too_many" }), { status: 429 })
        : served(path, init),
    );
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Bir saat içinde çok fazla/);
    expect((field as HTMLTextAreaElement).value).toBe("Yarın yazarım");
  });

  it("is sent with its kind, title, words and product, and says when we answer", async () => {
    const { router, user, sent } = open(HOME);
    await user.click(await screen.findByRole("button", { name: "Talep oluştur" }));
    expect(address(router)).toBe(`${HOME}?ac=talep-yeni`);
    await user.click(await screen.findByRole("button", { name: "Sorun" }));
    await user.type(screen.getByLabelText("Başlık"), "Rapor açılmıyor");
    await user.type(screen.getByLabelText("Açıklama"), "Sabahtan beri boş geliyor.");
    await user.click(within(await window_()).getByRole("button", { name: "newshift" }));
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect((await screen.findByRole("status")).textContent).toBe("Talebiniz iletildi");
    // A problem: within the hour. The played clock stands at noon.
    expect(await screen.findByText("Bugün, 13.00")).toBeTruthy();
    expect(sent.map((one) => one.body)).toEqual([
      {
        kind: "problem",
        title: "Rapor açılmıyor",
        text: "Sabahtan beri boş geliyor.",
        product_id: expect.any(String),
      },
    ]);
    act(() => router.history.back());
    await gone();
    await user.click(screen.getByRole("button", { name: "Talep oluştur" }));
    expect(((await screen.findByLabelText("Başlık")) as HTMLInputElement).value).toBe("");
  });

  it("opens from a link, is not sent without a title, and keeps its words when closed", async () => {
    const { router, user, sent } = open(`${HOME}?ac=talep-yeni`);
    await user.type(await screen.findByLabelText("Açıklama"), "Yarım kaldı");
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect(sent).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Şikâyet" }));
    await user.keyboard("{Escape}");
    await gone();
    await waitFor(() => expect(address(router)).toBe(HOME));
    await user.click(screen.getByRole("button", { name: "Talep oluştur" }));
    expect(((await screen.findByLabelText("Açıklama")) as HTMLTextAreaElement).value).toBe(
      "Yarım kaldı",
    );
    expect(screen.getByRole("button", { name: "Şikâyet" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });
});

describe("files", () => {
  const HOME = "/c/is-birligi";
  const paper = (name: string, words = "içerik") => new File([words], name, { type: "text/plain" });
  const choose = "Dosya seçin veya buraya bırakın";

  it("go one after another to the meeting they belong to, and say when we answer", async () => {
    const { router, user, sent } = open(HOME);
    await user.click(await screen.findByRole("button", { name: "Dosya gönder" }));
    expect(address(router)).toBe(`${HOME}?ac=dosya-yeni`);
    await user.upload(await screen.findByLabelText(choose), [paper("a.txt"), paper("b.txt")]);
    expect(await screen.findByText("2 dosya, 1 KB")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Görüşme, 5 Ocak" }));
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect((await screen.findByRole("status")).textContent).toBe("2 dosyanız iletildi");
    expect(await screen.findByText("En geç yanıt")).toBeTruthy();
    expect(sent.map((one) => one.body)).toEqual(
      ["a.txt", "b.txt"].map((name) => ({
        ...{ name, type: "text/plain", bytes: 7 },
        sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
        to: { kind: "meeting", id: expect.any(String) },
      })),
    );
    await user.keyboard("{Escape}");
    await gone();
    await user.click(screen.getByRole("link", { name: "İki haftalık görüşme" }));
    expect(await within(await window_()).findByText("a.txt")).toBeTruthy();
  });

  it("that broke off stay with a word on why, and go on the second try", async () => {
    line.down = true;
    const { user, sent } = open(`${HOME}?ac=dosya-yeni`);
    await user.upload(await screen.findByLabelText(choose), paper("a.txt"));
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Şu an olmadı/);
    await user.keyboard("{Escape}");
    await gone();
    // The page says it too, and the file is still there.
    await user.click(screen.getByRole("button", { name: "1 dosya gönderilemedi" }));
    line.down = false;
    await user.click(await screen.findByRole("button", { name: "Tekrar dene" }));
    expect((await screen.findByRole("status")).textContent).toBe("Dosyanız iletildi");
    expect(sent).toHaveLength(2);
  });

  it("that cannot go are told at once, and are taken out", async () => {
    const { user, sent } = open(`${HOME}?ac=dosya-yeni`);
    const large = paper("buyuk.zip");
    Object.defineProperty(large, "size", { value: 100_000_001 });
    await user.upload(await screen.findByLabelText(choose), [large, paper("bos.txt", "")]);
    expect(screen.getByText("Bu dosya 100 MB sınırını aşıyor.")).toBeTruthy();
    expect(screen.getByText("Bu dosya boş.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect(sent).toEqual([]);
    await user.click(screen.getByRole("button", { name: "bos.txt, çıkar" }));
    expect(screen.queryByText("bos.txt")).toBeNull();
  });

  it("that cannot go do not hold up the end of the others", async () => {
    const { user, sent } = open(`${HOME}?ac=dosya-yeni`);
    await user.upload(await screen.findByLabelText(choose), [
      paper("a.txt"),
      paper("b.txt"),
      paper("bos.txt", ""),
    ]);
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect((await screen.findByRole("status")).textContent).toBe("2 dosyanız iletildi");
    expect(await screen.findByText("En geç yanıt")).toBeTruthy();
    const refused = within(screen.getByRole("region", { name: "1 dosya gönderilemedi" }));
    expect(refused.getByText("bos.txt")).toBeTruthy();
    expect(refused.getByText("Bu dosya boş.")).toBeTruthy();
    expect(sent).toHaveLength(2);
    await user.keyboard("{Escape}");
    await gone();
    await user.click(screen.getByRole("button", { name: "Dosya gönder" }));
    expect(await screen.findByText("Dosya seçilmedi")).toBeTruthy();
  });

  it("that ended while the window was closed are told when it opens", async () => {
    const { user } = open(HOME);
    await screen.findByRole("button", { name: "Dosya gönder" });
    await act(async () => {
      outbox.add([paper("a.txt"), paper("bos.txt", "")]);
      await outbox.send(undefined, () => {});
    });
    await user.click(await screen.findByRole("button", { name: "1 dosya gönderilemedi" }));
    expect((await screen.findByRole("status")).textContent).toBe("Dosyanız iletildi");
    expect(screen.getByText("Bu dosya boş.")).toBeTruthy();
    await user.keyboard("{Escape}");
    await gone();
    expect(screen.getByRole("button", { name: "Dosya gönder" })).toBeTruthy();
  });

  it("are taken when they are dropped", async () => {
    open(`${HOME}?ac=dosya-yeni`);
    const zone = (await screen.findByLabelText(choose)).closest("label") as Element;
    fireEvent.drop(zone, { dataTransfer: { files: [paper("a.txt")] } });
    expect(await screen.findByText("a.txt")).toBeTruthy();
  });
});

describe("a question to the service that fails", () => {
  const HOME = "/c/is-birligi";
  const PLACES = [
    HOME,
    `${HOME}/plan`,
    `${HOME}/gorusmeler`,
    `${HOME}?ac=gorusme-9`,
    `${HOME}?ac=gorusme-6`,
    `${HOME}?ac=gorusme-6.sonraki`,
    `${HOME}?ac=gorusme-yeni`,
    `${HOME}?ac=asama-8`,
    `${HOME}?ac=asama-8.tarih`,
    `${HOME}?ac=talep-5`,
    `${HOME}?ac=talep-yeni`,
    `${HOME}?ac=dosya-yeni`,
  ];
  const refuse = (status: number, error: string) => () =>
    Promise.resolve(new Response(JSON.stringify({ error }), { status }));
  const FAILS = {
    "404": refuse(404, "not_found"),
    "500": refuse(500, "failed"),
    "no network": () => Promise.reject(new TypeError("line down")),
  };
  /** Opens the hub where every question whose path `broken` names fails, and counts the questions. */
  function openBroken(at: string, broken: RegExp, fail: () => Promise<Response>) {
    const opened = open(at);
    const served = globalThis.fetch;
    const asked: string[] = [];
    vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
      asked.push(path);
      return broken.test(path) ? fail() : served(path, init);
    });
    return { ...opened, asked };
  }
  const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 250)));

  describe.each(Object.entries(FAILS))("%s", (_, fail) => {
    it.each(PLACES)("is not asked again and again, at %s", async (at) => {
      // Everything but who the person is.
      const { asked } = openBroken(at, /\/hub\/(?!frame)/, fail);
      await settled();
      const often = asked.filter((path) => asked.filter((one) => one === path).length > 2);
      expect(often).toEqual([]);
    });

    it("leaves the main page standing without the agenda", async () => {
      const { asked } = openBroken(HOME, /\/hub\/meetings\//, fail);
      const meeting = await screen.findByRole("region", { name: "Sonraki görüşme" });
      expect(await within(meeting).findByText("3 konu")).toBeTruthy();
      for (const name of [/^Sizi bekleyenler/, "Plan", "saat kazanıldı"])
        expect(screen.getByRole("region", { name })).toBeTruthy();
      await settled();
      expect(asked.filter((path) => path.includes("/meetings/"))).toHaveLength(1);
    });
  });
});

describe("the word after an answer", () => {
  const PLAN = "/c/is-birligi/plan";
  /** The new state of the stage comes first and takes the buttons away, everything else comes later. */
  function openSlow(at: string, who?: Who) {
    const opened = open(at, who);
    const served = globalThis.fetch;
    vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
      const answer = await served(path, init);
      if (!init?.body && !path.includes("/stages/")) await new Promise((go) => setTimeout(go, 80));
      return answer;
    });
    return opened;
  }
  const read = () => act(() => new Promise((resolve) => setTimeout(resolve, 200)));
  const said = async () => (await screen.findByRole("status")).textContent;

  it("stays when a stage was sent back", async () => {
    const { user } = openSlow(`${PLAN}?ac=asama-11`);
    await user.click(await screen.findByRole("button", { name: "Düzeltme iste" }));
    await user.type(await screen.findByRole("textbox"), "Yetki tablosu eksik");
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    expect(await said()).toBe("Düzeltme isteğiniz iletildi");
    await read();
    expect(await said()).toBe("Düzeltme isteğiniz iletildi");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("stays when the last stage of a product was approved", async () => {
    const { user } = openSlow("/c/is-birligi", "many");
    const waits = await screen.findByRole("region", { name: /^Sizi bekleyenler/ });
    await user.click(within(waits).getByRole("link", { name: /^Kabul/ }));
    await user.click(await screen.findByRole("button", { name: "Onayla" }));
    expect(await said()).toBe("Onaylandı");
    await read();
    expect(await said()).toBe("Onaylandı");
    expect(screen.getByText("Bu ürünün bütün aşamaları tamamlandı.")).toBeTruthy();
  });

  it("stays when a new date was declined, and the reason is not kept", async () => {
    const { user } = openSlow(`${PLAN}?ac=asama-8.tarih`);
    await user.click(await screen.findByRole("button", { name: "Uygun değil" }));
    await user.type(await screen.findByRole("textbox"), "Sunumumuz 11 Ocak’ta");
    await user.click(screen.getByRole("button", { name: "Gönder" }));
    const word = await said();
    await read();
    expect(await said()).toBe(word);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(Object.keys(sessionStorage).filter((key) => key.includes(".why."))).toEqual([]);
  });
});
