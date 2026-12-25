// Raporlar: a sheet's card is titled by its headline over its topic's name, an old line stays as it was, and the
// two filters (Konu, Durum) narrow the cards. Invented replies; every name starts with "Örnek".

import { reportListReply } from "@hq/contracts";
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { open, type Replies, signedIn } from "../test/open.js";
import { topicName } from "./topics.js";

const SLUG = "ornek-danismanlik";
const api = `/api/brains/${SLUG}`;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const one = (n: number, more: object) => ({
  id: uuid(8100 + n),
  number: n,
  kind: "our_view",
  written_at: `2026-12-0${n}T10:00:00+03:00`,
  title: `Örnek ilk cümle ${n}`,
  frozen: true,
  pdf: null,
  printing: false,
  topic: null,
  headline: null,
  ...more,
});
const LIST = reportListReply.parse({
  made: "research",
  reports: [
    one(5, { topic: "pazar", headline: "Örnek pazar başlığı", frozen: false }),
    one(4, { topic: "ag", headline: "Örnek ağ başlığı" }),
    one(3, { topic: "pazar", headline: "Örnek ikinci pazar başlığı" }),
    one(2, { title: "" }),
    one(1, { kind: "guest" }),
  ],
});
const replies = (list = LIST): Replies => ({ ...signedIn, [`GET ${api}/reports`]: [200, list] });
const labels = () =>
  within(screen.getByRole("list", { name: "Raporlar" }))
    .getAllByRole("article")
    .map((c) => c.getAttribute("aria-label"));
const press = async (user: ReturnType<typeof open>["user"], group: string, name: string) =>
  user.click(within(screen.getByRole("group", { name: group })).getByRole("button", { name }));

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
});

describe("Raporlar by headline and topic", () => {
  it("a sheet line shows its headline and its topic name; an old line is as it was", async () => {
    open(`/brains/${SLUG}/reports`, replies());
    await screen.findByRole("list", { name: "Raporlar" });
    expect(labels()).toEqual([
      "R-0005 Örnek pazar başlığı",
      "R-0004 Örnek ağ başlığı",
      "R-0003 Örnek ikinci pazar başlığı",
      "R-0002 Bizim görüşümüz",
      "R-0001 Örnek ilk cümle 1",
    ]);
    const cards = within(screen.getByRole("list", { name: "Raporlar" })).getAllByRole("article");
    expect(within(cards[0] as HTMLElement).getByText(/Pazar/)).toBeTruthy();
    expect(within(cards[1] as HTMLElement).getByText(/Ağ/)).toBeTruthy();
    // Old lines carry no topic and nothing after their date.
    expect(within(cards[3] as HTMLElement).getByText("02.12.2026")).toBeTruthy();
    expect(within(cards[4] as HTMLElement).getByText("01.12.2026")).toBeTruthy();
  });

  it("Konu lists only the topics present and narrows; Durum narrows; both together", async () => {
    const { user } = open(`/brains/${SLUG}/reports`, replies());
    await screen.findByRole("list", { name: "Raporlar" });
    const konu = screen.getByRole("group", { name: "Konu süzgeci" });
    expect(
      within(konu)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Hepsi", "Pazar", "Ağ"]);
    await press(user, "Konu süzgeci", "Pazar");
    expect(labels()).toEqual(["R-0005 Örnek pazar başlığı", "R-0003 Örnek ikinci pazar başlığı"]);
    await press(user, "Durum süzgeci", "Taslak");
    expect(labels()).toEqual(["R-0005 Örnek pazar başlığı"]);
    await press(user, "Durum süzgeci", "Hazır");
    expect(labels()).toEqual(["R-0003 Örnek ikinci pazar başlığı"]);
    await press(user, "Konu süzgeci", "Hepsi");
    expect(labels()).toHaveLength(4);
    await press(user, "Durum süzgeci", "Hepsi");
    expect(labels()).toHaveLength(5);
  });

  it("a filter that matches nothing says so and one press goes back to Hepsi", async () => {
    const { user } = open(`/brains/${SLUG}/reports`, replies());
    await screen.findByRole("list", { name: "Raporlar" });
    await press(user, "Konu süzgeci", "Ağ");
    await press(user, "Durum süzgeci", "Taslak");
    expect(screen.getByText("Bu süzgeçle eşleşen rapor yok.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Raporlar" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Hepsini göster" }));
    expect(labels()).toHaveLength(5);
  });

  it("the topic names mirror the ten files; an unknown key shows the key", () => {
    expect(topicName("sirket-ozeti")).toBe("Şirket özeti");
    expect(topicName("ornek-yeni")).toBe("ornek-yeni");
  });
});
