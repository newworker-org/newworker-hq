// Our side as one of us presses it, over the preview's played server: the customer's own pages with our tools over them,
// and the same without them.

import { createMemoryHistory } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Who } from "../../../preview/played.js";
import { playOurs } from "../../../preview/played-ours.js";
import { makeQueryClient } from "../../api/queries.js";
import { windows } from "../../ui/parts/Window.js";
import { setPlace, THEIRS } from "../place.js";
import { theirEyes } from "./eyes.js";
import { oursApp } from "./OursApp.js";

function open(at: string, who: Who = "agency", day = "2026-12-24") {
  const server = playOurs(who, day, 0);
  const asked: string[] = [];
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
    asked.push(path);
    const body = typeof init?.body === "string" ? init.body : undefined;
    return server(path.replace("/api/customers", ""), body);
  });
  const history = createMemoryHistory({ initialEntries: [at] });
  render(oursApp(at.split("?")[0] ?? at, makeQueryClient(), history));
  return { asked, user: userEvent.setup(), at: () => history.location.href };
}
const heading = (name: string | RegExp) => screen.findByRole("heading", { level: 1, name });
const region = (name: string) => screen.findByRole("region", { name });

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

describe("all customers", () => {
  it("are in a list, each a way into its place", async () => {
    open("/musteriler");
    await heading("Müşteriler");
    const link = await screen.findByRole("link", { name: /Örnek Ajans/ });
    expect(link.getAttribute("href")).toBe("/musteriler/ornek-ajans");
  });
  it("say so where an address names none", async () => {
    open("/musteriler/ornek-yok");
    expect(await screen.findByText("Bu adreste bir müşteri yok.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Bütün müşteriler" }).getAttribute("href")).toBe(
      "/musteriler",
    );
  });
});

describe("a customer's place", () => {
  const HOME = "/musteriler/ornek-ajans";

  it("has the customer's pages under a bar that says it is our side", async () => {
    const { asked, user, at } = open(HOME);
    await heading("Bizi bekleyen konu yok");
    const bar = screen.getAllByRole("banner")[0] as HTMLElement;
    expect(within(bar).getByText("Örnek Ajans")).toBeTruthy();
    expect(within(bar).getByText("Bizim taraf")).toBeTruthy();
    expect(within(bar).getByRole("link", { name: "Bütün müşteriler" }).getAttribute("href")).toBe(
      "/musteriler",
    );
    expect(within(bar).queryByRole("navigation", { name: "Alan" })).toBeNull();
    expect(document.documentElement.getAttribute("data-look")).toBe("dark");
    await user.click(screen.getByRole("link", { name: "Plan" }));
    await heading("Plan");
    expect(at()).toBe(`${HOME}/plan`);
    expect(asked.every((path) => path.startsWith("/api/customers/ornek-ajans/hub/"))).toBe(true);
  });

  it("says what waits for the customer, what they do not see, and our notes", async () => {
    const { user, at } = open(HOME);
    const theirs = await region("Müşteriyi bekleyenler");
    expect(within(theirs).getAllByRole("link")[0]?.textContent).toMatch(
      /^Yeni sektörler.*Yeni tarih, 8 Ocak yerine 14 Ocak$/,
    );
    expect((await region("Notlarımız")).textContent).toContain("Örnek iç not.");
    // What is not published is said by the bar at the foot, once, and its list opens the stage.
    await user.click(await screen.findByRole("button", { name: "Değişiklikleri gör" }));
    await user.click(await screen.findByRole("link", { name: "Yeni sektörler" }));
    expect(at()).toBe(`${HOME}/?ac=asama-8`);
    const win = await screen.findByRole("dialog");
    expect(within(win).getByRole("region", { name: "Notlarımız" }).textContent).toContain(
      "Örnek aşama notu.",
    );
    // The customer's answer is not ours to give, and the step where they give it opens the stage.
    expect(within(win).queryByRole("button", { name: "Tarihi yanıtla" })).toBeNull();
  });

  it("asks for a next meeting where none is planned, and says which stage is late", async () => {
    open("/musteriler/ornek-ajans", "agency", "2027-03-20");
    const ours = await region("Bizi bekleyenler");
    expect(within(ours).getAllByRole("link").length).toBeGreaterThan(2);
    expect(ours.textContent).toMatch(/\d+ gün gecikti/);
  });

  it("with the customer's eyes, nothing of ours is left and nothing can be pressed for them", async () => {
    const { user } = open(HOME);
    await region("Notlarımız");
    const eyes = screen.getByRole("button", { name: "Müşterinin gözünden" });
    await user.click(eyes);
    await heading("Üç konu sizi bekliyor");
    expect(eyes.getAttribute("aria-pressed")).toBe("true");
    for (const name of ["Notlarımız", "Müşterinin görmedikleri", "Bizi bekleyenler"])
      expect(screen.queryByRole("region", { name })).toBeNull();
    for (const name of ["Görüşme iste", "Talep oluştur", "Dosya gönder"]) {
      const button = screen.getByRole("button", { name });
      expect(button.getAttribute("aria-disabled")).toBe("true");
      await user.click(button);
    }
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("link", { name: /^Yeni sektörler.*8 Ocak.*14 Ocak/ }));
    const win = await screen.findByRole("dialog");
    expect(within(win).getByRole("heading", { level: 2 }).textContent).toBe("Yeni sektörler");
    expect(within(win).queryByRole("region", { name: "Notlarımız" })).toBeNull();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(eyes);
    await region("Notlarımız");
  });

  it("opens no window where the customer would write", async () => {
    open(`${HOME}?ac=talep-yeni`);
    await heading("Bizi bekleyen konu yok");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
