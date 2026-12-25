// The bar of changes and publishing, as one of us presses it, over the played server. The customer's side of the same
// server stands beside it: what goes out is read there, and answered there.

import type { HubStage } from "@hq/contracts";
import { createMemoryHistory } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { play } from "../../../preview/played.js";
import { playOurs } from "../../../preview/played-ours.js";
import { makeQueryClient } from "../../api/queries.js";
import { windows } from "../../ui/parts/Window.js";
import { setPlace, THEIRS } from "../place.js";
import { theirEyes } from "./eyes.js";
import { oursApp } from "./OursApp.js";

const DAY = "2026-12-24";
const PLACE = "/musteriler/ornek-ajans";
function open(at = "") {
  const theirs = play("agency", DAY, 0);
  const server = playOurs("agency", DAY, 0, theirs);
  const call = (path: string, body?: string) => server(path.replace("/api/customers", ""), body);
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => call(path, init?.body as string));
  const history = createMemoryHistory({ initialEntries: [`${PLACE}${at}`] });
  render(oursApp(PLACE, makeQueryClient(), history));
  return {
    user: userEvent.setup(),
    stage: async (no: number) => (await (await theirs(`/stages/${no}`)).json()) as HubStage,
    answers: (name: string, body: object) => theirs(`/acts/${name}`, JSON.stringify(body)),
    edit: (body: object) => call("/ornek-ajans/hub/acts/edit", JSON.stringify(body)),
  };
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

const LIST = "Yayınlanmayan değişiklikler";
const bar = () => screen.findByRole("region", { name: LIST }, { timeout: 3000 });
const press = (name: string | RegExp) => screen.findByRole("button", { name });

describe("the bar at the foot", () => {
  it("counts what is not published and by whom, on every page, and not with the customer's eyes", async () => {
    const { user } = open("/plan");
    expect((await bar()).textContent).toContain("1 değişiklik yayınlanmadıÖrnek Ada");
    await user.click(await press("Kesintisiz çalışma"));
    await user.keyboard("Örnek yeni ad{Enter}");
    await waitFor(async () => expect((await bar()).textContent).toContain("2 değişiklik"));
    await user.click(await press("Müşterinin gözünden"));
    await waitFor(() => expect(screen.queryByRole("region", { name: LIST })).toBeNull());
  });

  it("goes when the last change is taken back in the list", async () => {
    const { user } = open();
    await user.click(within(await bar()).getByRole("button", { name: "Değişiklikleri gör" }));
    const win = await screen.findByRole("dialog", { name: LIST });
    expect((await within(win).findByRole("listitem")).textContent).toMatch(
      /Yeni sektörler.*Hazır olan.*%60.*%70/,
    );
    await user.click(within(win).getByRole("button", { name: "Geri al" }));
    await within(win).findByText("Yayınlanmayan değişiklik yok.");
    await waitFor(() => expect(screen.queryByRole("region", { name: LIST })).toBeNull());
  });
});

describe("publishing", () => {
  it("puts all of it out in one press, and says who finds what", async () => {
    const { user, stage, edit } = open("/plan");
    const five = await stage(9);
    const ask = { stage_id: five.id, day: "2027-02-12", reason: "Örnek neden" };
    await edit({ object: "stage_date", change: ask });
    const [accept] = await screen.findAllByRole("button", { name: "Kabul" });
    await user.click(accept as HTMLElement);
    await user.keyboard("Örnek kabul{Enter}");
    await waitFor(async () => expect((await bar()).textContent).toContain("3 değişiklik"));
    expect((await stage(9)).asked_date).toBeNull();
    await user.click(within(await bar()).getByRole("button", { name: "Yayınla" }));
    const win = await screen.findByRole("dialog", { name: "Yayınlandı" });
    expect(win.textContent).toContain("3 değişiklik müşteriye açıldı.");
    const who = within(win).getByRole("region", { name: "Yanıtı beklenenler" });
    expect(who.textContent).toContain("Örnek DeryaKesintisiz çalışma, yeni tarih 12 Şubat");
    expect(await stage(9)).toMatchObject({ date: "2027-02-05", asked_date: "2027-02-12" });
    expect((await stage(8)).ready).toBe(70);
    await waitFor(() => expect(screen.queryByRole("region", { name: LIST })).toBeNull());
  });

  it("lets one of us choose where the customer was quicker, and overwrites nothing", async () => {
    const { user, stage, edit, answers } = open();
    const eight = await stage(8);
    const open_ = eight.dates.find((one) => one.state === "asked");
    const change = { stage_id: eight.id, day: "2027-01-21", reason: "Örnek neden" };
    await edit({ object: "stage_date", change });
    await answers("answer_date", { date_id: open_?.id, answer: "accepted" });
    // The bar was read before the answer: the press finds it, and the list opens in place of the sentence that it is out.
    await user.click(within(await bar()).getByRole("button", { name: /Yayınla|karar bekliyor/ }));
    const win = await screen.findByRole("dialog", { name: LIST });
    await within(win).findByRole("group", { name: /Hangisi kalsın/ });
    expect(within(win).getAllByRole("listitem")[0]?.textContent).toContain("Yeni tarih");
    const choice = await within(win).findByRole("group", { name: /Hangisi kalsın/ });
    expect((await stage(8)).ready).not.toBe(70);
    const out = within(win).getByRole("button", { name: "Yayınla" });
    expect(out.getAttribute("aria-disabled")).toBe("true");
    within(choice).getByRole("button", { name: "Şimdiki: 14 Ocak" });
    await user.click(within(choice).getByRole("button", { name: /^Bizimki: 21 Ocak/ }));
    await waitFor(() => expect(out.getAttribute("aria-disabled")).not.toBe("true"));
    await user.click(out);
    const done = await screen.findByRole("dialog", { name: "Yayınlandı" });
    expect(within(done).queryByRole("button", { name: "Geri" })).toBeNull();
    expect(await stage(8)).toMatchObject({ date: "2027-01-14", asked_date: "2027-01-21" });
  });
});
