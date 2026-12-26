// Kurulum: which step is open, what holds a step back, the assumptions one by one, and who may do it.

import type { WorkFrame, WorkSetup } from "@hq/contracts";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setApiRoot } from "../../api/client.js";
import { makeWorkRouter, WorkApp } from "../WorkApp.js";
import { config, frame as frameOf } from "./sample.js";

const FRAME = frameOf("manager");
const NAMES = [
  "Şirketiniz",
  "Bildiklerimiz",
  "Çalışmayacaklarınız",
  "Kapılar ve sınırlar",
  "Kişiler",
  "İlk çalışma",
];
const KEYS = ["company", "assumptions", "never", "gates", "people", "first_run"];
const setupWith = (done: number): WorkSetup => ({
  done: false,
  steps: KEYS.map((key, i) => ({ key, name: NAMES[i] as string, done: i < done })),
  company: { name: "Örnek Tasarım", address: "ornek-tasarim.example", logo: null },
  team: FRAME.teams[0]
    ? { key: FRAME.teams[0].key, name: FRAME.teams[0].name, product: FRAME.teams[0].product }
    : null,
});

function open(path: string, done = 0, can: Partial<WorkFrame["can"]> = {}) {
  setApiRoot("/api/c");
  const sent: string[] = [];
  let steps = done;
  const frame = { ...FRAME, can: { ...FRAME.can, manage: true, configure: true, ...can } };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const at = String(url).replace(/^.*\/api\/c\/work\//, "");
    if (init?.method && init.method !== "GET") sent.push(`${init.method} ${at}`);
    if (init?.method === "POST" && at.startsWith("setup/")) steps += 1;
    const body = at.startsWith("frame")
      ? frame
      : at.startsWith("setup")
        ? setupWith(steps)
        : at.includes("/config")
          ? config
          : null;
    return new Response(JSON.stringify(body ?? { error: "not_found" }), {
      status: body ? 200 : 404,
      headers: { "content-type": "application/json" },
    });
  });
  const router = makeWorkRouter(createMemoryHistory({ initialEntries: [`/c/alan${path}`] }));
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<WorkApp router={router} queries={queries} />);
  return { sent, router, user: userEvent.setup() };
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the first set-up", () => {
  it("opens on the first step that is not done, keeps it, and goes on to the next", async () => {
    const { sent, user } = open("/kurulum");
    expect(await screen.findByRole("heading", { name: "Bu bilgiler doğru mu?" })).toBeTruthy();
    expect(screen.getByText("ornek-tasarim.example")).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Kaydet ve devam et" }));
    expect(
      await screen.findByRole("heading", { name: "Şirketiniz hakkında bunları okuduk. Doğru mu?" }),
    ).toBeTruthy();
    expect(sent).toContain("POST setup/company");
  });

  it("does not let the first run come before the steps under it", async () => {
    const { user, sent } = open("/kurulum?adim=first_run", 2);
    await screen.findByText("Önce “Çalışmayacaklarınız” adımını bitirin.");
    await user.click(screen.getByRole("button", { name: "İlk çalışmayı hazırla" }));
    expect(sent).toEqual([]);
  });

  it("leads to the start of the team once everything else is done", async () => {
    const { user, router } = open("/kurulum", 5);
    await user.click(await screen.findByRole("button", { name: "İlk çalışmayı hazırla" }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/ekipler\/.+\/baslat$/));
  });

  it("is a manager's: another person reads why", async () => {
    open("/kurulum", 0, { manage: false });
    expect(await screen.findByText("Kurulumu yalnızca yöneticiler yapar.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Kaydet ve devam et" })).toBeNull();
  });
});
