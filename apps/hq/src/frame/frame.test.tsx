// The Brain frame of page 5a, task 3: the Brain bar for each kind of Brain, the Brain menu, the
// company window, and Sor as one bar at the bottom right.

import type { BrainCard } from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, signedIn } from "../test/open.js";
import { frameKind, menuOrder } from "./kind.js";

const pub: BrainCard = {
  ...sample.brains[3],
  slug: "ornek-kimya",
  name: "Örnek Kimya",
  phase: "P1",
} as BrainCard;
const cust: BrainCard = {
  ...sample.brains[4],
  slug: "ornek-tekstil",
  name: "Örnek Tekstil",
  phase: "P3",
} as BrainCard;
const replies = {
  ...signedIn,
  "GET /api/brains": [200, { brains: [...sample.brains, pub, cust] }],
  "GET /api/brains/ornek-kimya": [200, { ...sample.brain, brain: pub }],
  "GET /api/brains/ornek-tekstil": [200, { ...sample.brain, brain: cust }],
} as const;

const bar = () => document.querySelector("[data-brain-bar]") as HTMLElement;
const tabs = () =>
  within(screen.getByRole("navigation", { name: "Beynin sekmeleri" }))
    .getAllByRole("button")
    .map((b) => b.textContent);

describe("the kind of frame", () => {
  it("ours has no phase; P0 and P1 are public; P2 to P5 a customer's; the menu puts ours first", () => {
    expect(frameKind({ kind: "own", phase: null })).toBe("own");
    expect(frameKind({ kind: "company", phase: "P0" })).toBe("public");
    expect(frameKind({ kind: "company", phase: "P1" })).toBe("public");
    for (const p of ["P2", "P3", "P4", "P5"] as const) {
      expect(frameKind({ kind: "company", phase: p })).toBe("customer");
    }
    const order = menuOrder([
      pub,
      cust,
      sample.own,
      { ...cust, slug: "x", name: "Örnek X", phase: "P5" },
    ]);
    expect(order.map((b) => b.name)).toEqual([
      "Örnek Şirket",
      "Örnek X",
      "Örnek Tekstil",
      "Örnek Kimya",
    ]);
  });
});

describe("our own Brain", () => {
  it("shows the live square, no phase, our tabs, the health line and no Biz / Onlar", async () => {
    open("/", replies);
    await headingIs("Örnek Şirket");
    expect(within(bar()).getByRole("img", { name: "Çalışıyor" })).toBeTruthy();
    expect(bar().querySelector("[data-phase]")).toBeNull();
    expect(tabs()).toEqual(["Harita", "Kaynaklar", "Geçmiş"]);
    await waitFor(() =>
      expect(bar().querySelector("[data-health]")?.textContent).toMatch(
        /bilgi · .* bağ · .* boşluk/,
      ),
    );
    // The numbers in paper, the words in grey.
    expect(bar().querySelectorAll("[data-health] b.text-paper")).toHaveLength(3);
    expect(within(bar()).queryByRole("button", { name: "Onlar" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/Durdur|DURDUR|\$/);
  });

  it("a tab not built yet says so in one quiet line", async () => {
    const { user } = open("/", replies);
    await headingIs("Örnek Şirket");
    await user.click(within(bar()).getByRole("button", { name: "Kaynaklar" }));
    expect(within(bar()).getByRole("status").textContent).toBe("Kaynaklar sonraki sette.");
  });

  it("the name opens the Brain menu, and a Brain in it opens that Brain", async () => {
    const { user } = open("/", replies);
    await headingIs("Örnek Şirket");
    await user.click(screen.getByRole("button", { name: /Beyin değiştir/ }));
    const items = await screen.findAllByRole("menuitem");
    // Ours first, the archived Brain left out, customers before public Brains.
    expect(items.map((i) => i.textContent)[0]).toBe("Örnek Şirket");
    expect(items.some((i) => i.textContent?.startsWith("Örnek Arşiv"))).toBe(false);
    const names = items.map((i) => i.textContent ?? "");
    expect(names.findIndex((n) => n.startsWith("Örnek Tekstil"))).toBeLessThan(
      names.findIndex((n) => n.startsWith("Örnek Kimya")),
    );
    await user.click(items.find((i) => i.textContent?.startsWith("Örnek Kimya")) as HTMLElement);
    await headingIs("Örnek Kimya");
  });
});

describe("a public Brain", () => {
  it('shows the phase squares with "P1 Görüşüldü", the "Dış Beyin" chip with its time left and no copy, and no money', async () => {
    open("/brains/ornek-kimya", replies);
    await headingIs("Örnek Kimya");
    const phase = bar().querySelector("[data-phase]") as HTMLElement;
    expect(phase.textContent).toBe("P1 Görüşüldü");
    expect(phase.querySelectorAll("i.border-data-1")).toHaveLength(2);
    expect(within(bar()).getByText("Dış Beyin")).toBeTruthy();
    // No copy button until a read gives the real view link (review t3, 1).
    expect(within(bar()).queryByRole("button", { name: /kopyala/ })).toBeNull();
    expect(within(bar()).getByText("4g 12s")).toBeTruthy();
    expect(tabs()).toEqual(["Harita", "Rapor", "Kaynaklar", "Paylaş"]);
    expect(within(bar()).queryByRole("button", { name: "Onlar" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/Durdur|DURDUR|\$/);
  });
});

describe("a customer's Brain", () => {
  it("has Biz / Onlar: Onlar shows the phase word without its code, and the name without the menu", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    expect(bar().querySelector("[data-phase]")?.textContent).toBe("P3 Yükleniyor");
    expect(tabs()).toEqual(["Harita", "Kaynaklar", "Sözleşmeler", "Paylaş"]);
    expect(within(bar()).queryByText("Dış Beyin")).toBeNull();
    const biz = within(bar()).getByRole("button", { name: "Biz" });
    expect(biz.getAttribute("aria-pressed")).toBe("true");
    await user.click(within(bar()).getByRole("button", { name: "Onlar" }));
    expect(bar().querySelector("[data-phase]")?.textContent).toBe("Yükleniyor");
    expect(screen.queryByRole("button", { name: /Beyin değiştir/ })).toBeNull();
  });

  it("the card drawing opens the company window: groups, states, their words; Bizim için only in Biz", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    await user.click(within(bar()).getByRole("button", { name: "Şirket kartı" }));
    const win = await screen.findByRole("dialog", { name: "Örnek Tekstil" });
    await within(win).findByRole("region", { name: "Kim" });
    for (const g of ["Kim", "Biçim", "Ne yapar", "Nasıl çalışır"]) {
      expect(within(win).getByRole("region", { name: g })).toBeTruthy();
    }
    expect(within(win).getAllByRole("img", { name: "Onaylı" }).length).toBeGreaterThan(0);
    expect(within(win).getAllByRole("img", { name: "Bizden" }).length).toBeGreaterThan(0);
    expect(within(win).getAllByRole("img", { name: "Bulundu" }).length).toBeGreaterThan(0);
    expect(within(win).getByText("Kendi sözleriyle")).toBeTruthy();
    expect(win.querySelector("[data-initials]")?.textContent).toBe("ÖT");
    expect(within(win).getByRole("region", { name: "Bizim için" })).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await user.click(within(bar()).getByRole("button", { name: "Onlar" }));
    await user.click(within(bar()).getByRole("button", { name: "Şirket kartı" }));
    const theirs = await screen.findByRole("dialog", { name: "Örnek Tekstil" });
    await within(theirs).findByRole("region", { name: "Kim" });
    expect(within(theirs).queryByRole("region", { name: "Bizim için" })).toBeNull();
  });
});

describe("Sor in a Brain", () => {
  it("is one bar: typing and Enter asks this Brain in the one Ask, and the column opens", async () => {
    const { user } = open("/brains/ornek-tekstil", replies);
    await headingIs("Örnek Tekstil");
    const field = screen.getByRole("textbox", { name: "Örnek Tekstil Beynine sor" });
    await user.type(field, "Siparişler nerede?{Enter}");
    const side = screen.getByRole("complementary", { hidden: true });
    await waitFor(() => expect(side.getAttribute("aria-hidden")).toBe("false"));
    // The same conversation the column holds: the question is its turn. No second chat.
    await waitFor(() =>
      expect(within(side).getAllByText("Siparişler nerede?").length).toBeGreaterThan(0),
    );
    expect(screen.queryByRole("textbox", { name: "Örnek Tekstil Beynine sor" })).toBeNull();
    // It went to this Brain: the column's Brain pick names it.
    expect(side.querySelector("[data-brain]")?.textContent).toContain("Örnek Tekstil");
    // The column's Büyüt opens the Ask page that is built.
    await user.click(within(side).getByRole("button", { name: "Büyüt" }));
    await waitFor(() => expect(document.querySelector("[data-ask='page']")).toBeTruthy());
  });
});
