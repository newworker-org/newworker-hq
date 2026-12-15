// The phases for newworker only: the pure rules of phases.ts, the Brain button in the bar by scope, and
// Yol's last phase and exam gate. The Yol tab with the service behind it is phase-service.test.tsx.

import type { BrainCard, Phase } from "@hq/contracts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, OWN, open, openCard, signedIn } from "../test/open.js";
import { GATES, missingFor, type Ticks } from "./phases.js";
import { YolView } from "./YolTab.js";

const brain = (phase: Phase): BrainCard => ({
  ...(sample.brains[4] as BrainCard),
  slug: "ornek-tekstil",
  name: "Örnek Tekstil",
  phase,
});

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

  it("the exam gate needs no second founder: leaving P4 with the exam open misses only the exam", () => {
    const ticks: Ticks = { "p4-kabul": { by: "hand", note: "elle · ÖK · 5 Ara" } };
    expect(missingFor("P4", "P5", ticks).map((i) => i.id)).toEqual(["p4-sinav"]);
  });
});

describe("Yol at the ends of the road", () => {
  const source = { ticks: {}, tick: vi.fn(), move: vi.fn() };
  const view = (phase: Phase, ticks: Ticks = {}) => (
    <YolView phase={phase} source={{ ...source, ticks }} moves={[]} items={[]} me={null} />
  );

  it("the last phase has no list to leave, and no way forward", () => {
    render(view("P5"));
    expect(screen.getByText("Yolun sonu.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Geçiş listesi" })).toBeNull();
    expect(screen.queryByRole("button", { name: /aşamasına geç/ })).toBeNull();
    expect(
      within(screen.getByRole("list", { name: "Aşamalar" })).getAllByRole("button"),
    ).toHaveLength(6);
  });

  it("the exam gate's skip is the same confirm as any other: no second founder, no approval", async () => {
    const user = userEvent.setup();
    const ticks: Ticks = { "p4-kabul": { by: "hand", note: "elle · ÖK · 5 Ara" } };
    render(view("P4", ticks));
    await user.click(screen.getByRole("button", { name: "Eksiklerle geç" }));
    expect(document.querySelector("[data-miss]")?.textContent).not.toMatch(/ikinci|onay/i);
    expect(screen.getByText("Eksik · 1")).toBeTruthy();
  });
});

describe("in the app: the Brain button by scope", () => {
  const cust = brain("P3");
  const pub = { ...brain("P1"), slug: "ornek-kimya", name: "Örnek Kimya" };
  const replies = {
    ...signedIn,
    "GET /api/brains": [200, { brains: [...sample.brains.slice(0, 4), cust, pub] }],
    "GET /api/brains/ornek-tekstil": [200, { ...sample.brain, brain: cust }],
    "GET /api/brains/ornek-kimya": [200, { ...sample.brain, brain: pub }],
  } as const;
  const bar = () => within(screen.getByRole("banner"));
  const button = () =>
    screen.getByRole("banner").querySelector("[data-part=scope-button], [data-part=brain-button]");

  it("in Biz a customer's Brain has the Brain button: colour, name, the six-phase track and the phase word; no band", async () => {
    open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    expect(document.querySelector("[data-band]")).toBeNull();
    const b = button() as HTMLElement;
    expect(b.tagName).toBe("BUTTON");
    expect(b.textContent).toContain("Örnek Tekstil");
    expect(b.querySelector("[data-phase]")?.textContent).toBe("Veri yükleniyor");
    const steps = [...b.querySelectorAll("[data-track] i")].map((i) => i.getAttribute("data-step"));
    expect(steps).toEqual(["passed", "passed", "passed", "now", "coming", "coming"]);
    // The phase read has not said every ask is met: no yellow.
    expect(b.innerHTML).not.toMatch(/yellow/);
    expect(screen.getByRole("banner").querySelectorAll("[data-phase]")).toHaveLength(1);
    expect(screen.getByRole("banner").textContent).not.toMatch(/Sıradaki/);
  });

  it("in Onlar: no phase, no track; the name only, opening nothing", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    await user.click(bar().getByRole("button", { name: "Onlar" }));
    expect(document.querySelector("[data-phase]")).toBeNull();
    expect(document.querySelector("[data-track]")).toBeNull();
    expect(button()?.tagName).toBe("SPAN");
    expect(button()?.textContent).toBe("Örnek Tekstil");
    expect(screen.getByRole("banner").textContent).not.toMatch(/P[0-5]|Sıradaki/);
  });

  it("at the HQ the switch names no Brain", async () => {
    open("/brains", replies);
    await headingIs("Beyinler");
    expect(button()?.textContent).toBe("Bütün Beyinler");
    expect(document.querySelector("[data-track]")).toBeNull();
  });

  it("a Brain at the start (P1) shows its phase to newworker too", async () => {
    open("/brains/ornek-kimya", replies);
    await headingIs("Örnek Kimya");
    expect(document.querySelector("[data-phase]")?.textContent).toBe("Görüşüldü");
    expect(screen.getByRole("banner").textContent).not.toMatch(/Sıradaki/);
  });

  it("our own Brain has no phase and no Yol: its button opens the window with Şirket kartı only", async () => {
    const { user } = open(OWN, replies);
    await headingIs("Örnek Şirket");
    expect(button()?.textContent).toBe("newworkerBizim Beyin");
    expect(button()?.querySelector("i")?.className).toContain("bg-paper");
    expect(document.querySelector("[data-track]")).toBeNull();
    expect(document.querySelector("[data-phase]")?.textContent).toBe("Bizim Beyin");
    await openCard(user);
    const win = await screen.findByRole("dialog");
    expect(within(win).queryByRole("tab", { name: "Yol" })).toBeNull();
  });
});
