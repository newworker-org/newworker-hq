// The rail (B1a): slim, resting opens it over the page, Sabit keeps it, focus and touch reach it.

import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { headingIs, open, signedIn } from "../test/open.js";
import { LEAVE_MS, REST_MS } from "./FrameRail.js";

const rail = () => document.querySelector("[data-rail]") as HTMLElement;
const list = () => within(screen.getByRole("navigation", { name: "Ekipler ve sabitler" }));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("the rail", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.useRealTimers());

  it("is slim at rest and lists the four teams by their two-letter mark", async () => {
    open("/", signedIn);
    await headingIs("Örnek Şirket");
    expect(rail().dataset.rail).toBe("slim");
    expect(rail().className).toContain("w-12");
    const marks = Array.from(rail().querySelectorAll("[data-team]")).map((m) => m.textContent);
    expect(marks).toEqual(["AR", "SU", "TO", "BE"]);
    // Every mark is a link with its team's name, even while the names are not drawn.
    expect(list().getByRole("link", { name: "Toplantı özeti" }).getAttribute("href")).toBe(
      "/teams",
    );
  });

  it("opens when the pointer has rested on it, slides over the page without moving it, and leaves 300 ms after the pointer does", async () => {
    open("/", signedIn);
    await headingIs("Örnek Şirket");
    vi.useFakeTimers({ shouldAdvanceTime: false });
    fireEvent.pointerEnter(rail());
    await wait(REST_MS - 20);
    expect(rail().dataset.rail).toBe("slim");
    await wait(40);
    expect(rail().dataset.rail).toBe("wide");
    // The place it holds in the row stays 48 px: the page does not move.
    expect(rail().className).toContain("w-12");
    fireEvent.pointerLeave(rail());
    await wait(LEAVE_MS - 20);
    expect(rail().dataset.rail).toBe("wide");
    await wait(40);
    expect(rail().dataset.rail).toBe("slim");
  });

  it("a pointer that only passes over does not open it", async () => {
    open("/", signedIn);
    await headingIs("Örnek Şirket");
    vi.useFakeTimers({ shouldAdvanceTime: false });
    fireEvent.pointerEnter(rail());
    await wait(100);
    fireEvent.pointerLeave(rail());
    await wait(1000);
    expect(rail().dataset.rail).toBe("slim");
  });

  it("shows each team's name and what it holds now once the teams answer", async () => {
    const { user } = open("/", {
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
    expect(await screen.findByText("2 çalışıyor · 1 bekliyor")).toBeTruthy();
    expect(screen.getByText("Boşta")).toBeTruthy();
    expect(rail().querySelector("[data-working]")).toBeTruthy();
  });

  it("keyboard focus inside opens it, and leaving lets it go", async () => {
    const { user } = open("/", signedIn);
    await headingIs("Örnek Şirket");
    act(() => list().getAllByRole("link")[0]?.focus());
    expect(rail().dataset.rail).toBe("wide");
    await user.keyboard("{Escape}");
    expect(rail().dataset.rail).toBe("slim");
  });

  it("Sabit takes its room (220 px), is kept in this browser, and the chevron lets it go", async () => {
    const { user } = open("/", signedIn);
    await headingIs("Örnek Şirket");
    await user.click(screen.getByRole("button", { name: "Genişlet" }));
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
    open("/", signedIn);
    await headingIs("Örnek Şirket");
    expect(rail().dataset.rail).toBe("wide");
    expect(rail().hasAttribute("data-pinned")).toBe(true);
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
      "SU",
      "TO",
      "BE",
    ]);
    expect(
      Array.from(rail().querySelectorAll("[data-kind]")).map((m) => m.getAttribute("data-kind")),
    ).toEqual(["brain", "task", "question"]);
    expect(list().getByRole("link", { name: "Örnek soru" }).getAttribute("href")).toBe("/ask");
  });
});
