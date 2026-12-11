// The rail (B1a): slim, resting opens it over the page, Sabit keeps it, focus and touch reach it.

import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUILT } from "../frame/built.js";
import { headingIs, OWN, open, signedIn } from "../test/open.js";
import { LEAVE_MS, REST_MS } from "./FrameRail.js";

const rail = () => document.querySelector("[data-rail]") as HTMLElement;
const list = () => within(screen.getByRole("navigation", { name: "Ekipler ve sabitler" }));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("the rail", () => {
  // The rail's team squares have their own switch, BUILT.railTeams (frame/built.ts), off in the app; on here.
  beforeEach(() => {
    localStorage.clear();
    BUILT.railTeams = true;
  });
  afterEach(() => {
    vi.useRealTimers();
    BUILT.railTeams = false;
  });

  it("is slim at rest and lists the four teams by their two-letter mark, as config/teams.yaml has them", async () => {
    open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    expect(rail().dataset.rail).toBe("slim");
    expect(rail().className).toContain("w-12");
    const marks = Array.from(rail().querySelectorAll("[data-team]")).map((m) => m.textContent);
    expect(marks).toEqual(["AR", "TO", "SU", "BE"]);
    // Every mark is a link with its team's name, even while the names are not drawn.
    expect(list().getByRole("link", { name: "Toplantı" }).getAttribute("href")).toBe("/teams");
    expect(list().getByRole("link", { name: "Beyin ekibi" })).toBeTruthy();
  });

  it("opens when the pointer has rested on it, pushes the page, and leaves 300 ms after the pointer does", async () => {
    open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    vi.useFakeTimers({ shouldAdvanceTime: false });
    fireEvent.pointerEnter(rail());
    await wait(REST_MS - 20);
    expect(rail().dataset.rail).toBe("slim");
    await wait(40);
    expect(rail().dataset.rail).toBe("wide");
    // Open, it takes its room in the row: nothing on the page sits half hidden under it.
    expect(rail().className).toContain("w-[220px]");
    fireEvent.pointerLeave(rail());
    await wait(LEAVE_MS - 20);
    expect(rail().dataset.rail).toBe("wide");
    await wait(40);
    expect(rail().dataset.rail).toBe("slim");
  });

  it("a pointer that only passes over does not open it", async () => {
    open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    vi.useFakeTimers({ shouldAdvanceTime: false });
    fireEvent.pointerEnter(rail());
    await wait(100);
    fireEvent.pointerLeave(rail());
    await wait(1000);
    expect(rail().dataset.rail).toBe("slim");
  });

  it("shows each team's name and what it holds now once the teams answer", async () => {
    const { user } = open(OWN, {
      ...signedIn,
      "GET /api/teams": [
        200,
        {
          teams: [
            {
              key: "arastirma",
              mark: "AR",
              name: "Araştırma",
              working: 2,
              waiting_for_person: 1,
              stopped: 0,
            },
            {
              key: "sunum",
              mark: "SU",
              name: "Sunum",
              working: 0,
              waiting_for_person: 0,
              stopped: 0,
            },
          ],
        },
      ],
    });
    await headingIs("Örnek Şirket");
    await user.click(screen.getByRole("button", { name: "Genişlet" }));
    expect(rail().dataset.rail).toBe("wide");
    expect(await screen.findByText("1 bekliyor · 2 açık iş")).toBeTruthy();
    expect(screen.getByText("Boşta")).toBeTruthy();
    // Open tasks are not a worker at work: with nothing running the corner stays dark.
    expect(rail().querySelector("[data-working]")).toBeNull();
  });

  it("says what runs and what waits when the counts are given, and falls back to open tasks without them", async () => {
    const line = (key: string, mark: string, name: string, extra: object) => ({
      key,
      mark,
      name,
      working: 36,
      waiting_for_person: 0,
      stopped: 0,
      ...extra,
    });
    const { user } = open(OWN, {
      ...signedIn,
      "GET /api/teams": [
        200,
        {
          teams: [
            line("arastirma", "AR", "Araştırma", { running: 2, queued: 34 }),
            line("toplanti", "TO", "Toplantı", { running: 0, queued: 34 }),
            line("sunum", "SU", "Sunum", {}),
          ],
        },
      ],
    });
    await headingIs("Örnek Şirket");
    await user.click(screen.getByRole("button", { name: "Genişlet" }));
    expect(await screen.findByText("2 çalışıyor · 34 sırada")).toBeTruthy();
    expect(screen.getByText("34 sırada")).toBeTruthy();
    expect(screen.getByText("36 açık iş")).toBeTruthy();
    expect(list().getByRole("link", { name: "Araştırma, 2 çalışıyor, 34 sırada" })).toBeTruthy();
  });

  it("puts bekliyor first so a cut line never loses it, writes numbers the Turkish way, and lights the corner only for a person's need or a live run", async () => {
    const line = (key: string, mark: string, name: string, extra: object) => ({
      key,
      mark,
      name,
      working: 0,
      waiting_for_person: 0,
      stopped: 0,
      ...extra,
    });
    const { user } = open(OWN, {
      ...signedIn,
      "GET /api/teams": [
        200,
        {
          teams: [
            line("arastirma", "AR", "Araştırma", {
              working: 123,
              running: 120,
              queued: 3,
              waiting_for_person: 1,
            }),
            line("toplanti", "TO", "Toplantı", { working: 1234, running: 0, queued: 1234 }),
            line("sunum", "SU", "Sunum", { working: 3, running: 0, queued: 0 }),
            line("beyin", "BE", "Beyin ekibi", { working: 2, running: 0, queued: 0 }),
          ],
        },
      ],
    });
    await headingIs("Örnek Şirket");
    await user.click(screen.getByRole("button", { name: "Genişlet" }));
    expect(await screen.findByText("1 bekliyor · 120 çalışıyor · 3 sırada")).toBeTruthy();
    expect(screen.getByText("1.234 sırada")).toBeTruthy();
    // Fields given, nothing running or queued (lapsed tasks): never the old words beside the new ones.
    expect(screen.getAllByText("Boşta")).toHaveLength(2);
    expect(screen.queryByText("3 açık iş")).toBeNull();
    // A team of "sırada" alone has no yellow corner; the team that runs and needs a person has one.
    const corner = (mark: string) =>
      rail().querySelector(`[data-team="${mark}"] [data-working]`) !== null;
    expect(corner("AR")).toBe(true);
    expect(corner("TO")).toBe(false);
    expect(corner("SU")).toBe(false);
  });

  it("a team's link says what the team holds, and no link of a team is the current place", async () => {
    const { user } = open("/teams", {
      ...signedIn,
      "GET /api/teams": [
        200,
        {
          teams: [
            {
              key: "arastirma",
              mark: "AR",
              name: "Araştırma",
              working: 2,
              waiting_for_person: 1,
              stopped: 0,
            },
            {
              key: "toplanti",
              mark: "TO",
              name: "Toplantı",
              working: 0,
              waiting_for_person: 0,
              stopped: 0,
            },
          ],
        },
      ],
    });
    await headingIs("Ekipler");
    expect(
      await screen.findByRole("link", { name: "Araştırma, 1 bekliyor, 2 açık iş" }),
    ).toBeTruthy();
    expect(list().getByRole("link", { name: "Toplantı, boşta" })).toBeTruthy();
    // Before the numbers are known, or for a team the answer leaves out, only the name.
    expect(list().getByRole("link", { name: "Sunum" })).toBeTruthy();
    // Ekipler shows no one team: none of the four is marked as the one being shown.
    for (const a of list().getAllByRole("link")) expect(a.hasAttribute("aria-current")).toBe(false);
    await user.click(list().getByRole("link", { name: "Sunum" }));
    await headingIs("Ekipler");
  });

  it("the rail is a labelled region, and its moves stand still for a person who asked for less motion", async () => {
    open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    expect(screen.getByRole("region", { name: "Hızlı erişim" })).toBe(rail());
    expect(rail().className).toContain("motion-reduce:transition-none");
    expect(rail().firstElementChild?.className).toContain("motion-reduce:transition-none");
  });

  it("a press inside it does not keep it open: press, leave, and it closes after 300 ms", async () => {
    const { user } = open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    await user.hover(rail());
    // Real timers are fine for the press; the rest and the leave are driven by fake ones below.
    vi.useFakeTimers({ shouldAdvanceTime: false });
    fireEvent.pointerEnter(rail());
    await wait(REST_MS + 20);
    expect(rail().dataset.rail).toBe("wide");
    // A press on a link gives it focus, but not from the keyboard.
    const link = list().getAllByRole("link")[0] as HTMLElement;
    fireEvent.pointerDown(link);
    act(() => link.focus());
    fireEvent.pointerLeave(rail());
    await wait(LEAVE_MS - 20);
    expect(rail().dataset.rail).toBe("wide");
    await wait(40);
    expect(rail().dataset.rail).toBe("slim");
  });

  it("keyboard focus keeps it open when the pointer leaves", async () => {
    open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    fireEvent.keyDown(document.body, { key: "Tab" });
    act(() => list().getAllByRole("link")[0]?.focus());
    expect(rail().dataset.rail).toBe("wide");
    vi.useFakeTimers({ shouldAdvanceTime: false });
    fireEvent.pointerLeave(rail());
    await wait(LEAVE_MS * 3);
    expect(rail().dataset.rail).toBe("wide");
  });

  it("touch: the chevron opens it, a press outside lets it go, and a touch over it opens nothing by itself", async () => {
    const { user } = open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.pointerEnter(rail(), { pointerType: "touch" });
    await wait(1000);
    expect(rail().dataset.rail).toBe("slim");
    await user.click(screen.getByRole("button", { name: "Genişlet" }));
    expect(rail().dataset.rail).toBe("wide");
    // Open, it takes its room: the page moves over.
    expect(rail().className).toContain("w-[220px]");
    fireEvent.pointerDown(document.body);
    expect(rail().dataset.rail).toBe("slim");
  });

  it("keyboard focus inside opens it, and leaving lets it go", async () => {
    const { user } = open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    act(() => list().getAllByRole("link")[0]?.focus());
    expect(rail().dataset.rail).toBe("wide");
    await user.keyboard("{Escape}");
    expect(rail().dataset.rail).toBe("slim");
  });

  it("Sabit takes its room (220 px), is kept in this browser, and the chevron lets it go", async () => {
    const { user } = open("/live", signedIn);
    // At the HQ: no Brain, so the bar has no Sabitle of its own.
    await headingIs("Geçmiş");
    await user.click(screen.getByRole("button", { name: "Genişlet" }));
    expect(screen.getByRole("button", { name: "Sabitle" }).className).not.toMatch(/\b(num|lbl)\b/);
    await user.click(screen.getByRole("button", { name: "Sabitle" }));
    expect(rail().className).toContain("w-[220px]");
    expect(rail().dataset.rail).toBe("wide");
    expect(localStorage.getItem("hq.rail")).toBe("pin");
    await user.click(screen.getByRole("button", { name: "Daralt" }));
    expect(localStorage.getItem("hq.rail")).toBe("slim");
    expect(rail().dataset.rail).toBe("slim");
  });

  it("a pinned rail is pinned again on the next visit", async () => {
    localStorage.setItem("hq.rail", "pin");
    open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    expect(rail().dataset.rail).toBe("wide");
    expect(rail().hasAttribute("data-pinned")).toBe(true);
  });

  it("pinned, it gives the page its room: the frame says so (and index.css makes it 220 px); slim, it says nothing", async () => {
    const { user } = open("/live", signedIn);
    // At the HQ: no Brain, so the bar has no Sabitle of its own.
    await headingIs("Geçmiş");
    const frame = () => document.querySelector("[data-panel]") as HTMLElement;
    expect(frame().hasAttribute("data-rail-pinned")).toBe(false);
    await user.click(screen.getByRole("button", { name: "Genişlet" }));
    await user.click(screen.getByRole("button", { name: "Sabitle" }));
    expect(frame().hasAttribute("data-rail-pinned")).toBe(true);
    await user.click(screen.getByRole("button", { name: "Daralt" }));
    expect(frame().hasAttribute("data-rail-pinned")).toBe(false);
  });

  it("is the same inside a customer's Brain, and the pins of the person stand under the teams with a shape for each kind", async () => {
    localStorage.setItem(
      "hq.pins",
      JSON.stringify([
        { kind: "brain", id: "a", name: "Örnek A", to: "/brains/ornek-a" },
        { kind: "task", id: "b", name: "Örnek iş", to: "/live" },
        { kind: "question", id: "c", name: "Örnek soru", to: "/ask" },
        { kind: "task", id: "x", name: "Bozuk", to: "https://elsewhere.example" },
      ]),
    );
    open("/brains/ornek-danismanlik", signedIn);
    await headingIs("Örnek Danışmanlık");
    expect(Array.from(rail().querySelectorAll("[data-team]")).map((m) => m.textContent)).toEqual([
      "AR",
      "TO",
      "SU",
      "BE",
    ]);
    expect(
      Array.from(rail().querySelectorAll("[data-kind]")).map((m) => m.getAttribute("data-kind")),
    ).toEqual(["brain", "task", "question"]);
    expect(list().getByRole("link", { name: "Örnek soru" }).getAttribute("href")).toBe("/ask");
  });

  it("with the rail's team squares off, no team square is drawn and the pins are still listed", async () => {
    BUILT.railTeams = false;
    localStorage.setItem(
      "hq.pins",
      JSON.stringify([
        { kind: "brain", id: "ornek-tekstil", name: "Örnek Tekstil", to: "/brains/ornek-tekstil" },
      ]),
    );
    open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    expect(rail().querySelectorAll("[data-team]")).toHaveLength(0);
    expect(
      within(screen.getByRole("navigation", { name: "Sabitler" })).getByRole("link", {
        name: "Örnek Tekstil",
      }),
    ).toBeTruthy();
    // No divider before the pins when there is nothing above them.
    expect(rail().querySelector("li[role=presentation]")).toBeNull();
  });

  it("with nothing to list, the slim rail is only Sor and the chevron, and the open one says so in one line", async () => {
    BUILT.railTeams = false;
    const { user } = open(OWN, signedIn);
    await headingIs("Örnek Şirket");
    expect(rail().querySelectorAll("nav li")).toHaveLength(0);
    expect(within(rail()).getByRole("navigation", { name: "Sabitler" })).toBeTruthy();
    await user.click(within(rail()).getByRole("button", { name: "Genişlet" }));
    expect(await within(rail()).findByText("Sabitlenmiş bir şey yok.")).toBeTruthy();
  });
});
