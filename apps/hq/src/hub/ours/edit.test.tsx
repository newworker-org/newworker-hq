// Editing in place as one of us presses it, over the played server: every change by the keyboard too.

import { createMemoryHistory } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { playOurs } from "../../../preview/played-ours.js";
import { makeQueryClient } from "../../api/queries.js";
import { windows } from "../../ui/parts/Window.js";
import { setPlace, THEIRS } from "../place.js";
import { theirEyes } from "./eyes.js";
import { oursApp } from "./OursApp.js";

const PLACE = "/musteriler/ornek-ajans";
function open(at: string) {
  const server = playOurs("agency", "2026-12-24", 0);
  const sent: { act: string; body: unknown }[] = [];
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
    const body = typeof init?.body === "string" ? init.body : undefined;
    if (body) sent.push({ act: path.split("/").at(-1) ?? "", body: JSON.parse(body) });
    return server(path.replace("/api/customers", ""), body);
  });
  const history = createMemoryHistory({ initialEntries: [`${PLACE}${at}`] });
  render(oursApp(PLACE, makeQueryClient(), history));
  return { sent, user: userEvent.setup() };
}
const STAND = windows.standMs;
beforeEach(() => {
  windows.standMs = 0;
});
afterEach(() => {
  act(() => windows.reset());
  windows.standMs = STAND;
  theirEyes.set(false);
  setPlace(THEIRS);
  document.documentElement.removeAttribute("data-look");
});

/** The row of a stage in the plan. */
const row = async (name: string) =>
  (await screen.findByRole("button", { name })).closest("li") as HTMLElement;
const names = () =>
  within(screen.getByRole("region", { name: "newshift" }))
    .getAllByRole("button", { name: /, sırasını değiştir$/ })
    .map((one) => one.getAttribute("aria-label")?.split(",")[0]);
const press = (name: string | RegExp) => screen.findByRole("button", { name });

describe("the plan on our side", () => {
  it("changes a name where it stands, says it is not published, and takes it back", async () => {
    const { user, sent } = open("/plan");
    await user.click(await press("Kesintisiz çalışma"));
    await user.keyboard("Örnek{Escape}");
    expect(sent).toEqual([]);
    await user.click(await press("Kesintisiz çalışma"));
    await user.keyboard("Örnek yeni ad{Enter}");
    const made = await press("Örnek yeni ad, Yayınlanmadı");
    expect(sent[0]?.body).toMatchObject({ object: "stage", change: { name: "Örnek yeni ad" } });
    const line = made.closest("li") as HTMLElement;
    await user.click(within(line).getByRole("button", { name: "Örnek yeni ad, seçenekler" }));
    await user.click(await screen.findByRole("menuitem", { name: "Geri al" }));
    await press("Kesintisiz çalışma");
  });

  it("begins a stage from its word, and picks who approves it", async () => {
    const { user, sent } = open("/plan");
    const line = await row("Kesintisiz çalışma");
    await user.click(within(line).getByRole("button", { name: "Planlandı" }));
    await user.click(await screen.findByRole("menuitem", { name: "Sürüyor" }));
    await within(line).findByRole("button", { name: /^Sürüyor/ });
    await user.click(within(line).getByRole("button", { name: "Örnek Kerem" }));
    await user.click(await screen.findByRole("menuitem", { name: "Örnek Nil" }));
    await within(line).findByRole("button", { name: /^Örnek Nil/ });
    expect(sent).toHaveLength(2);
  });

  it("moves a stage with the arrow keys", async () => {
    const { user } = open("/plan");
    const handle = await press("Kabul, sırasını değiştir").catch(() =>
      screen.getAllByRole("button", { name: "Kabul, sırasını değiştir" }).at(0),
    );
    expect(names()).toEqual(["Yeni sektörler", "Kesintisiz çalışma", "Kabul"]);
    act(() => handle?.focus());
    await user.keyboard("{ArrowUp}");
    await waitFor(() => expect(names()).toEqual(["Yeni sektörler", "Kabul", "Kesintisiz çalışma"]));
  });

  it("adds a stage under another one, and opens it before it is published", async () => {
    const { user } = open("/plan");
    const line = await row("Yeni sektörler");
    await user.click(within(line).getByRole("button", { name: /seçenekler$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Altına aşama ekle" }));
    await user.type(screen.getByRole("textbox", { name: "Ad" }), "Örnek aşama{Enter}");
    expect(screen.getByRole("alert").textContent).toBe("Günü 14 Ocak gibi yazın.");
    await user.type(screen.getByRole("textbox", { name: "Gün" }), "20 Ocak{Enter}");
    await waitFor(() => expect(names()[1]).toBe("Örnek aşama"));
    await user.click(screen.getByRole("link", { name: "Örnek aşama, aç" }));
    const win = await screen.findByRole("dialog");
    await user.click(await within(win).findByRole("button", { name: "Teslim ekle" }));
    await user.keyboard("Örnek teslim{Enter}");
    await within(win).findByRole("button", { name: "Örnek teslim, Yayınlanmadı" });
    await user.click(within(win).getByRole("button", { name: "Kaldır" }));
    await waitFor(() => expect(names()).not.toContain("Örnek aşama"));
  });

  it("asks for another day with a reason, and the agreed one stays", async () => {
    const { user, sent } = open("/plan");
    const line = await row("Kesintisiz çalışma");
    await user.click(within(line).getByRole("button", { name: "5 Şubat" }));
    const win = await screen.findByRole("dialog", { name: "Yeni tarih" });
    const day = await within(win).findByRole("textbox", { name: "Gün" });
    await user.clear(day);
    await user.type(day, "12 şubat");
    const ask = await within(win).findByRole("button", { name: "Müşteriye sor" });
    expect(ask.getAttribute("aria-disabled")).toBe("true");
    await user.type(within(win).getByRole("textbox", { name: "Neden" }), "Örnek neden");
    await user.click(ask);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(line.textContent).toMatch(/5 Şubat.*12 Şubat/));
    expect(sent.at(-1)?.body).toMatchObject({
      object: "stage_date",
      change: { day: "2027-02-12", reason: "Örnek neden" },
    });
  });
});

describe("a stage's window on our side", () => {
  it("writes a test's result, and the approval names the one that failed", async () => {
    const { user } = open("/plan?ac=asama-8");
    const win = await screen.findByRole("dialog");
    const [first] = await within(win).findAllByRole("button", { name: "Sonuç yaz" });
    await user.click(first as HTMLElement);
    await user.click(within(win).getByRole("button", { name: "Geçmedi" }));
    await user.type(within(win).getByRole("textbox", { name: "Sonuç" }), "6{Enter}");
    await waitFor(() => expect(within(win).queryByRole("textbox", { name: "Sonuç" })).toBeNull());
    await user.click(within(win).getByRole("button", { name: "Onay iste" }));
    const ask = await screen.findByRole("dialog", { name: "Onay iste" });
    await within(ask).findByText("Bir test geçmedi");
    await user.click(await within(ask).findByRole("button", { name: "Müşteriye sor" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const line = await row("Yeni sektörler");
    await waitFor(() => expect(line.textContent).toContain("Onay bekliyor"));
  });

  it("takes a question of the customer's back, and leaves it when that is taken back", async () => {
    const { user, sent } = open("/plan?ac=asama-11");
    await user.click(await press("Onay isteğini geri al"));
    await user.click(await press("Onay iste"));
    await press("Onay isteğini geri al");
    expect(sent.map((one) => one.act)).toEqual(["edit", "take_back"]);
  });

  it("gives a stage up with a reason only", async () => {
    const { user } = open("/plan");
    const line = await row("Kesintisiz çalışma");
    await user.click(within(line).getByRole("button", { name: /seçenekler$/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Aşamadan vazgeç" }));
    const win = await screen.findByRole("dialog", { name: "Aşamadan vazgeç" });
    await user.type(await within(win).findByRole("textbox", { name: "Neden" }), "Örnek{Enter}");
    await waitFor(() => expect(line.textContent).toContain("Vazgeçildi"));
  });
});

describe("the main page on our side", () => {
  const pick = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
    await user.click(await press("Diğer işlemler"));
    await user.click(await screen.findByRole("menuitem", { name }));
    return screen.findByRole("dialog");
  };
  it("takes a note about a person at once, and lets it be written again", async () => {
    const { user, sent } = open("");
    const win = await pick(user, "Not ekle");
    await user.type(await within(win).findByRole("textbox", { name: "Not" }), "Örnek kişi notu");
    await user.click(within(win).getByRole("button", { name: "Müşterinin geneli" }));
    await user.click(await screen.findByRole("menuitem", { name: "Örnek Nil" }));
    await user.click(within(win).getByRole("button", { name: "Kaydet" }));
    const notes = await screen.findByRole("region", { name: "Notlarımız" });
    await user.click(
      await within(notes).findByRole("button", { name: /^Örnek kişi notuÖrnek Nil/ }),
    );
    const again = await screen.findByRole("textbox", { name: "Not" });
    await user.type(again, " iki");
    await user.click(await press("Kaydet"));
    await within(notes).findByRole("button", { name: /^Örnek kişi notu iki/ });
    expect(sent[1]?.body).toHaveProperty("corrects");
  });
  it("writes the first day's note, a value and an access into drafts", async () => {
    const { user, sent } = open("");
    let win = await pick(user, "İlk gün notu");
    const text = await within(win).findByRole("textbox", { name: "İlk gün notu" });
    await user.clear(text);
    await user.type(text, "Örnek merhaba");
    await user.click(within(win).getByRole("button", { name: "Kaydet" }));
    expect((await screen.findByRole("region", { name: "İlk gün notu" })).textContent).toContain(
      "Örnek merhaba",
    );
    win = await pick(user, "Ölçüm değeri yaz");
    await user.type(await within(win).findByRole("textbox", { name: /^Değer/ }), "12,5{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    win = await pick(user, "Sistem erişimi");
    await user.click(await within(win).findByRole("button", { name: "Seçin" }));
    await user.click(await screen.findByRole("menuitem", { name: "newshift" }));
    await user.type(within(win).getByRole("textbox", { name: "Sistem" }), "Örnek sistem");
    await user.type(within(win).getByRole("textbox", { name: "Yetkisi" }), "Okuma{Enter}");
    await within(win).findByText("Örnek sistem");
    expect(sent.map((one) => (one.body as { object: string }).object)).toEqual([
      ...["letter", "measure_value", "system_access"],
    ]);
  });
  it("with the customer's eyes nothing can be changed and no change is seen", async () => {
    const { user } = open("/plan");
    await user.click(await press("Kesintisiz çalışma"));
    await user.keyboard("Örnek yeni ad{Enter}");
    await press("Örnek yeni ad, Yayınlanmadı");
    await user.click(await press("Müşterinin gözünden"));
    await screen.findAllByRole("link", { name: /Kesintisiz çalışma.*Planlandı/ });
    expect(screen.queryByText(/Örnek yeni ad/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Aşama ekle" })).toBeNull();
  });
});
