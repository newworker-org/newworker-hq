// The pages every team shares, from sample answers: what stands first, what a press sends, what a page says when there
// is nothing, and what a person without the right does not get.

import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { setApiRoot } from "../api/client.js";
import { makeQueryClient } from "../api/queries.js";
import { makeWorkRouter, WorkApp } from "./WorkApp.js";

const team = { key: "arastirma", name: "Araştırma", product: "newfleet" };
const face = { no: 1, name: "Örnek Kahve", logo: null, sector: "Kahve" };
const at = "2026-12-20T10:00:00+03:00";

const frame = (may: boolean) => ({
  workspace: { name: "Örnek Ajans", logo: null, timeZone: "Europe/Istanbul" },
  person: { id: "p", name: "Örnek Derya", email: "derya@example.org", role: "viewer", title: null },
  can: { start: may, decide: may, configure: may, manage: may },
  sides: { hub: false, panel: false },
  teams: [{ ...team, running: 0, waits: 0 }],
  products: [{ key: "newengine", active: false }],
  waits: 0,
  setup: { done: true, step: 1, of: 1 },
});

const ask = (n: number) => ({
  id: `decision.${n}`,
  kind: "decision",
  team,
  about: { ...face, no: n, name: `Örnek ${n}` },
  run: null,
  ask: `Örnek ${n} ile ne yapalım?`,
  why: "Liste üç ayda bir yapılıyor.",
  advice: null,
  since: `2026-12-2${n}T10:00:00+03:00`,
  due: null,
  owner: null,
  facts: [],
  options: [
    {
      key: "go",
      label: "Görüşmeye geç",
      kind: "main",
      leads: "Görüşmeye alınır.",
      needsReason: false,
      gives: null,
    },
    {
      key: "drop",
      label: "Vazgeç",
      kind: "danger",
      leads: "Dosya kapanır.",
      needsReason: true,
      gives: null,
    },
  ],
});

const line = (id: string, state: string, text: string) => ({
  id,
  kind: "rule",
  text,
  state,
  team: null,
  about: null,
  from: "Örnek Derya",
  why: null,
  by: "Örnek Derya",
  at,
  used: 2,
  usedAt: at,
  history: [],
});
const memory = {
  rows: [line("a", "active", "Bahis markaları gelmez."), line("b", "proposed", "Aralıkta arama.")],
  facets: { kind: [], state: [], team: [] },
};

let sent: { key: string; body: unknown }[] = [];
function open(path: string, replies: Record<string, unknown>, may = true) {
  setApiRoot("/api/c");
  sent = [];
  const answers: Record<string, unknown> = { frame: frame(may), ...replies };
  vi.stubGlobal("fetch", async (address: string, init?: RequestInit) => {
    const key = address.replace("/api/c/work/", "").split("?")[0] as string;
    if (init?.method === "POST") sent.push({ key, body: JSON.parse(String(init.body)) });
    const body = answers[key] ?? (key.startsWith("approvals/") ? answers.approvals : undefined);
    const found = body ?? (key.startsWith("memory/") ? answers.memory : undefined);
    return new Response(JSON.stringify(found ?? { error: "not_found" }), {
      status: found ? 200 : 404,
      headers: { "content-type": "application/json" },
    });
  });
  const router = makeWorkRouter(createMemoryHistory({ initialEntries: [`/c/alan${path}`] }));
  render(<WorkApp router={router} queries={makeQueryClient()} />);
  return { router, user: userEvent.setup() };
}

describe("Onaylar", () => {
  const approvals = { open: [ask(2), ask(1)], answered: [] };

  it("opens the oldest, asks a reason in place, and goes on to the next", async () => {
    const { router, user } = open("/onaylar", { approvals });
    expect(await screen.findByRole("article", { name: "Örnek 1 ile ne yapalım?" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Vazgeç" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.type(screen.getByRole("textbox", { name: /Neden/ }), "Bize uymuyor");
    await user.click(screen.getByRole("button", { name: "Vazgeç" }));
    await waitFor(() => expect(router.state.location.pathname).toContain("decision.2"));
    expect(sent).toEqual([
      { key: "approvals/decision.1", body: { option: "drop", reason: "Bize uymuyor" } },
    ]);
  });

  it("moves with J and opens the company with Enter", async () => {
    const { router, user } = open("/onaylar", { approvals });
    await screen.findByRole("article");
    await user.keyboard("j");
    await waitFor(() => expect(router.state.location.pathname).toContain("decision.2"));
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/ekipler/arastirma/dosyalar/2"),
    );
  });

  it("gives a person without the right no answer to press", async () => {
    open("/onaylar", { approvals }, false);
    expect(await screen.findByText(/Yanıtlayan: Karar veren/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Görüşmeye geç" })).toBeNull();
  });

  it("says so when nothing waits", async () => {
    open("/onaylar", { approvals: { open: [], answered: [] } });
    expect(await screen.findByText("Sizi bekleyen bir şey yok.")).toBeTruthy();
  });
});

describe("Hafıza", () => {
  it("counts the lines in force and lets a manager accept a proposal", async () => {
    const { user } = open("/hafiza", { memory });
    expect(await screen.findByText(/Yürürlükte: 1\./)).toBeTruthy();
    const proposed = within(screen.getByRole("region", { name: /Önerilenler/ }));
    await user.click(proposed.getByRole("button", { name: "Kabul et" }));
    await waitFor(() => expect(sent).toEqual([{ key: "memory/b", body: { state: "active" } }]));
  });

  it("opens a line whole in the window", async () => {
    const { user } = open("/hafiza", { memory });
    await user.click(await screen.findByRole("link", { name: "Bahis markaları gelmez." }));
    const box = within(await screen.findByRole("dialog"));
    expect(box.getByRole("button", { name: "Yürürlükten kaldır" })).toBeTruthy();
  });

  it("offers a viewer neither the adding nor the accepting", async () => {
    open("/hafiza", { memory }, false);
    await screen.findByText(/Yürürlükte/);
    expect(screen.queryByRole("button", { name: "Kayıt ekle" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Kabul et" })).toBeNull();
  });
});

describe("Kayıtlar, Sistem, Ekip ekle", () => {
  const log = {
    rows: [
      {
        id: "1",
        at,
        who: "Örnek Derya",
        whoKind: "person",
        line: "Çalışma başlattı",
        kind: "run",
        team: "arastirma",
        about: face,
        to: "/ekipler/arastirma/dosyalar/1",
      },
    ],
    total: 1,
    page: 1,
    pageSize: 50,
    facets: { who: [], kind: [], team: [] },
  };

  it("puts a day over its lines, and each line leads to the thing", async () => {
    open("/kayitlar", { log });
    const day = await screen.findByRole("region", { name: "20.12.2026" });
    expect(
      within(day)
        .getByRole("link", { name: /Çalışma başlattı/ })
        .getAttribute("href"),
    ).toBe("/c/alan/ekipler/arastirma/dosyalar/1");
  });

  it("says what a product would take over here and sends the wish", async () => {
    const product = {
      key: "newengine",
      active: false,
      does: "Bilgiyi toplar.",
      takes: ["Kayıtlar"],
      gives: ["Yanıtlar"],
      works: [{ product: "newfleet" as const, text: "Bulduklarını ona bırakır." }],
      teams: [],
      points: [{ text: "soru kendi kayıtlarınızda", n: 3, to: null }],
      asked: false,
    };
    const { user } = open("/sistem/newengine", {
      system: { products: [product] },
      "system/newengine/ask": { products: [{ ...product, asked: true }] },
    });
    expect(await screen.findByText("Bu alanda henüz yok.")).toBeTruthy();
    expect(screen.getByText("soru kendi kayıtlarınızda")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Görüşme iste" }));
    // The window says what goes out before anything does.
    expect(await screen.findByText("newengine üzerine görüşme")).toBeTruthy();
    expect(sent).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Talebi gönder" }));
    expect(sent.map((one) => one.key)).toEqual(["system/newengine/ask"]);
  });

  it("says so when there is no team to add", async () => {
    open("/ekip-ekle", { catalogue: { teams: [] } });
    expect(await screen.findByText("Şimdilik eklenebilecek bir ekip yok.")).toBeTruthy();
  });
});

describe("Yönetim", () => {
  const people = {
    people: [
      {
        id: "k",
        name: "Örnek Kerem",
        title: null,
        email: null,
        role: "decider",
        lastSeen: null,
        you: false,
      },
    ],
    invited: [],
    roles: [
      { key: "viewer", name: "İzleyen", may: ["Her sayfayı okur"] },
      { key: "decider", name: "Karar veren", may: [] },
    ],
  };

  it("sends an invitation with its role", async () => {
    const { user } = open("/kisiler", { people, "people/invite": people });
    await user.click(await screen.findByRole("button", { name: "Kişi davet et" }));
    await user.type(screen.getByRole("textbox", { name: "Adı ve soyadı" }), "Örnek Ece");
    await user.type(screen.getByRole("textbox", { name: "E-posta adresi" }), "ece@example.org");
    await user.click(screen.getByRole("button", { name: "Davet gönder" }));
    expect(sent).toEqual([
      {
        key: "people/invite",
        body: { name: "Örnek Ece", email: "ece@example.org", role: "viewer" },
      },
    ]);
  });

  it("says so where nothing is connected and nothing was spent", async () => {
    open("/baglantilar", { connections: { rows: [] } });
    expect(await screen.findByText("Henüz bir bağlantı yok.")).toBeTruthy();
  });
});
