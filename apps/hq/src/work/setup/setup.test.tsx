// Starting work and configuring a team, as a person presses them, over a played service: what stands there first, what a
// press opens, what is sent, and what somebody without the right sees.

import type { WorkConfig, WorkPatch } from "@hq/contracts";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiRoot } from "../../api/client.js";
import { makeQueryClient } from "../../api/queries.js";
import { toasts } from "../../ui/parts/Toast.js";
import { makeWorkRouter, WorkApp } from "../WorkApp.js";
import { costOf, stepsOf, timeOf } from "./Plan.js";
import { config, frame, plan, settings, team } from "./sample.js";

type Sent = { method: string; path: string; body: { patch: WorkPatch; rev: number | null } };

function open(
  at: string,
  {
    role = "manager" as "manager" | "viewer",
    refuse = {} as Record<string, { status: number; error: string; line?: string }>,
    draft = null as WorkConfig["draft"],
  } = {},
) {
  setApiRoot("/api/c");
  let now: WorkConfig = { ...config, draft };
  const sent: Sent[] = [];
  const reply = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", (address: string, init?: RequestInit) => {
    const path = address.replace("/api/c/work/", "").replace("teams/ornek-ekip/", "");
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
    if (method !== "GET") sent.push({ method, path, body });
    const no = refuse[path];
    if (no && method !== "GET") return reply({ error: no.error, line: no.line }, no.status);
    if (path === "frame") return reply(frame(role));
    if (path === "teams/ornek-ekip") return reply(team);
    if (path === "settings") return reply(settings);
    if (path === "config") return reply(now);
    if (path === "plan")
      return reply({
        ...plan,
        cases: body.about.map((one: { name: string; address: string | null }) => ({
          ...one,
          state: one.name === "Örnek Bahis" ? "never" : "ready",
          line: one.name === "Örnek Bahis" ? "Bahis" : null,
          about: null,
        })),
        changes: Object.keys(body.patch),
      });
    if (path === "runs")
      return reply({
        runs: [{ id: "r9", no: 9, about: { no: 1, name: "Örnek Bal", logo: null, sector: null } }],
      });
    if (path === "config/draft") {
      const rev = (now.draft?.rev ?? 0) + 1;
      const said = { by: "Örnek Derya", at: "2026-12-25T09:00:00Z", rev };
      now = {
        ...config,
        draft:
          method === "DELETE"
            ? null
            : { patch: body.patch, changes: Object.keys(body.patch), ...said },
      };
      return reply(now);
    }
    if (path === "config/try")
      return reply({
        cases: 3,
        moved: [
          {
            about: { no: 2, name: "Örnek Otel", logo: null, sector: null },
            before: { value: 64, outcome: "passed" },
            after: { value: 64, outcome: "under_line" },
          },
        ],
        notCounted: ["Yeni sorunun yanıtı"],
      });
    if (path === "config/publish") {
      now = { ...config, live: { ...settings, version: 5 }, draft: null };
      return reply(now);
    }
    return reply({ error: "not_found" }, 404);
  });
  const router = makeWorkRouter(
    createMemoryHistory({ initialEntries: [`/c/alan/ekipler/ornek-ekip/${at}`] }),
  );
  render(<WorkApp router={router} queries={makeQueryClient()} />);
  return { router, sent, user: userEvent.setup() };
}
/** A press on the line of a section or of a thing in it. */
const fold = (name: RegExp) => screen.findByRole("button", { name });

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  toasts.remove();
  setApiRoot("/api");
});

describe("a start", () => {
  it("shows whom first and every other section closed with its default in one line", async () => {
    open("baslat");
    expect(await screen.findByLabelText("Kayıt adı")).toBeTruthy();
    expect((await fold(/^Kapsam/)).getAttribute("aria-expanded")).toBe("true");
    for (const line of [
      /^Hizmetler2 hizmetinizin tümü/,
      /^Sorular ve derinlikStandart, 2 soru/,
      /^Kaynaklar2 \/ 5 yer açık/,
      /^Kapılar ve onaylar3 kapı, 1 tanesi her zaman onay ister/,
      /^PuanlamaGeçme sınırı 60, 2 bölümde 100 puan/,
      /^Varsayımlar2 varsayım, 1 tanesi onaylanmadı/,
      /^SınırlarÇalışma başına en çok 6 \$, sınırda size sorar/,
      /^ÇıktılarDosya/,
    ])
      expect((await fold(line)).getAttribute("aria-expanded")).toBe("false");
    // The stop rules are the team's, not one start's.
    expect(screen.queryByRole("button", { name: /^Durdurma kuralları/ })).toBeNull();
  });

  it("waits for a name, then sends the order with only what was changed, and goes to the run", async () => {
    const { user, sent, router } = open("baslat");
    const [start] = await screen.findAllByRole("button", { name: /^Önce .* seçin$/ });
    if (!start) throw new Error("no start");
    expect(start.getAttribute("aria-disabled")).toBe("true");
    await user.type(await screen.findByLabelText("Kayıt adı"), "Örnek Bal");
    await user.click(await fold(/^Sorular ve derinlik/));
    await user.click(await screen.findByRole("radio", { name: "Derin" }));
    await waitFor(() => expect(start.getAttribute("aria-disabled")).toBeNull());
    await user.click(start);
    await waitFor(() => expect(router.state.location.pathname).toMatch(/\/calismalar\/r9$/));
    expect(sent.findLast((one) => one.path === "runs")?.body).toEqual({
      mode: "tek",
      about: [{ name: "Örnek Bal", address: null }],
      patch: { depth: "deep" },
    });
  });

  it("does not start when everybody named is on the list of companies it never works on", async () => {
    const { user } = open("baslat");
    await user.type(await screen.findByLabelText("Kayıt adı"), "Örnek Bahis");
    expect(await screen.findByText("Çalışmıyorsunuz")).toBeTruthy();
    for (const start of screen.getAllByRole("button", { name: "Başlat" }))
      expect(start.getAttribute("aria-disabled")).toBe("true");
  });

  it("stops at points that are not 100, shares the rest on a press, and goes back to the default", async () => {
    const { user } = open("baslat");
    await user.click(await fold(/^Puanlama/));
    await user.click(await fold(/^Neden/));
    const points = await screen.findByLabelText("Taze bir olay var mı?");
    await user.clear(points);
    await user.type(points, "50");
    // Beside the sections, and in the strip a narrow page has in its place.
    const said = await screen.findAllByText("Puanların toplamı 110. Toplam 100 olmalı.");
    expect(said).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Diğerlerine dağıt" }));
    expect(screen.getByText("100 / 100")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Varsayılana dön" }));
    await waitFor(() => expect((points as HTMLInputElement).value).toBe("40"));
    expect(screen.queryByRole("button", { name: "Varsayılana dön" })).toBeNull();
  });

  it("says who may start to somebody who may not", async () => {
    open("baslat", { role: "viewer" });
    expect(await screen.findByText(/^Çalışma başlatma yetkiniz yok/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Başlat" })).toBeNull();
  });
});

describe("the plan of a start", () => {
  it("hangs each gate under its stage, also where both have one name", () => {
    const line = (name: string) => ({ name, line: "", asks: false });
    const steps = stepsOf(
      ["Aday", "Kimlik", "Okuma", "Yeterlik", "Puan", "Puan", "Karar"].map(line),
      settings.gates.map((gate) => (gate.key === "not" ? { ...gate, name: "Puan" } : gate)),
    );
    expect(steps.map((step) => [step.stage.name, step.gates.map((gate) => gate.key)])).toEqual([
      ["Aday", ["kimlik"]],
      ["Okuma", ["yeterlik"]],
      ["Puan", ["not"]],
      ["Karar", []],
    ]);
  });

  it("says from and to, and says so when a team has no finished runs to count from", () => {
    expect([timeOf(plan), costOf(plan)]).toEqual(["20–45 dk", "1,50–3 $"]);
    const none = { ...plan, minutes: { low: 0, high: 0 }, costUsd: { low: 0, high: 6 } };
    expect([timeOf(none), costOf(none)]).toEqual(["Henüz bilinmiyor", "en çok 6 $"]);
  });
});

describe("the configuration", () => {
  it("opens the section of the address; a locked gate can be read and not changed", async () => {
    const { user } = open("yapilandirma/kapilar");
    const table = await screen.findByRole("table", { name: "Kapılar" });
    expect(within(table).queryByRole("combobox", { name: "Kimlik, koşul tutarsa" })).toBeNull();
    expect(within(table).getByRole("combobox", { name: "Yeterlik, tutmazsa" })).toBeTruthy();
    await user.click(within(table).getByRole("button", { name: /^Kimlik/ }));
    expect(within(table).getByText(/Şirketinizi koruduğu için değiştirilemez/)).toBeTruthy();
    await user.click(within(table).getByRole("button", { name: /^Yeterlik/ }));
    expect(within(table).getByLabelText("Soruların yanıtı var")).toBeTruthy();
  });

  it("saves a draft by itself, tries it, and publishes it with a reason", async () => {
    const { user, sent } = open("yapilandirma/puanlama");
    const line = await screen.findByLabelText("Geçme sınırı");
    await user.clear(line);
    await user.type(line, "70");
    expect(await screen.findByRole("button", { name: "Taslak: 1 değişiklik" })).toBeTruthy();
    expect(sent.filter((one) => one.path === "config/draft")).toEqual([
      { method: "PUT", path: "config/draft", body: { patch: { line: 70 }, rev: null } },
    ]);
    await user.click(screen.getByRole("button", { name: "Dene" }));
    const tried = await screen.findByRole("dialog");
    expect(await within(tried).findByText("Örnek Otel")).toBeTruthy();
    expect(within(tried).getByText("Yeni sorunun yanıtı")).toBeTruthy();
    const [close] = within(tried).getAllByRole("button", { name: "Kapat" });
    if (close) await user.click(close);
    await user.click(await screen.findByRole("button", { name: "Yayımla" }));
    const window_ = await screen.findByRole("dialog", { name: "Sürüm 5 yayımlanıyor" });
    const publish = within(window_).getByRole("button", { name: "Yayımla" });
    expect(publish.getAttribute("aria-disabled")).toBe("true");
    await user.type(within(window_).getByLabelText(/^Neden değiştiriyorsunuz/), "Sınır düşüktü");
    await user.click(publish);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(sent.at(-1)).toMatchObject({
      path: "config/publish",
      body: { note: "Sınır düşüktü", rev: 1 },
    });
    expect(screen.queryByText(/^Taslak/)).toBeNull();
  });

  it("holds a draft whose points are not 100, and lets a draft go when all is put back", async () => {
    const { user, sent } = open("yapilandirma/puanlama", {
      draft: {
        patch: { line: 70 },
        changes: ["Sınır"],
        by: "Örnek Kerem",
        at: "2026-12-24T09:00:00Z",
        rev: 3,
      },
    });
    await user.click(await fold(/^Yol/));
    const points = await screen.findByLabelText("Kişi belli mi?");
    await user.clear(points);
    await user.type(points, "10");
    expect(await screen.findByText(/Toplam 100 olmalı. Düzelince kaydedilir/)).toBeTruthy();
    await new Promise((done) => setTimeout(done, 800));
    expect(sent).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Varsayılana dön" }));
    await waitFor(() => expect(sent.at(-1)?.method).toBe("DELETE"));
    await waitFor(() => expect(screen.queryByText(/^Taslak/)).toBeNull());
  });

  it("takes back what the service refuses, with its sentence", async () => {
    const line = "“Dosya” kapatılamaz.";
    const { user } = open("yapilandirma/ciktilar", {
      refuse: { "config/draft": { status: 422, error: "not_possible", line } },
    });
    await user.click(await screen.findByRole("checkbox", { name: "Dosya" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      `${line} Son değişiklik geri alındı.`,
    );
    expect((screen.getByRole("checkbox", { name: "Dosya" }) as HTMLInputElement).checked).toBe(
      true,
    );
  });

  it("shows the other draft when somebody else saved first", async () => {
    const { user } = open("yapilandirma/ciktilar", {
      refuse: { "config/draft": { status: 409, error: "changed_since" } },
    });
    await user.click(await screen.findByRole("checkbox", { name: "Dosya" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/biri bu ayarları değiştirdi/);
    expect((screen.getByRole("checkbox", { name: "Dosya" }) as HTMLInputElement).checked).toBe(
      true,
    );
  });

  it("is the same page to read for somebody without the right", async () => {
    open("yapilandirma/hizmetler", { role: "viewer" });
    expect(await screen.findByText(/^Bu ayarları okuyabilirsiniz/)).toBeTruthy();
    const box = screen.getByRole("checkbox", { name: "Film" }) as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(
      within(screen.getByRole("navigation", { name: "Bölümler" })).getAllByRole("link"),
    ).toHaveLength(11);
  });

  it("says what an older version changed and what has changed since", async () => {
    const { user } = open("yapilandirma/surumler");
    await user.click(await fold(/^Sürüm 3/));
    expect(screen.getByText("O günden bugüne değişenler")).toBeTruthy();
    expect(screen.getByText("Puan sınırı: 55 yerine 60")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Taslak olarak geri getir" })).toBeTruthy();
  });
});
