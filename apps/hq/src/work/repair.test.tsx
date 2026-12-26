// What a first reader missed, from sample answers: who may answer and what an answer did, gates in sentences, findings
// that contradict or are wrong, the report's first page, an invitation whose mail stayed here.

import type { WorkClaim } from "@hq/contracts";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { setApiRoot } from "../api/client.js";
import { makeQueryClient } from "../api/queries.js";
import { clashesOf } from "./report/clash.js";
import { footOf } from "./report/paper.js";
import { saysOf } from "./setup/Gates.js";
import { applied } from "./setup/patch.js";
import { settings } from "./setup/sample.js";
import { fewIn } from "./team/Performance.js";
import { makeWorkRouter, WorkApp } from "./WorkApp.js";

const team = { key: "arastirma", name: "Araştırma", product: "newfleet" };
const face = { no: 1, name: "Örnek Kahve", logo: null, sector: "Kahve" };
const day = "2026-12-20T10:00:00+03:00";
const CASE = "teams/arastirma/cases/1";

const frame = {
  workspace: { name: "Örnek Ajans", logo: null, timeZone: "Europe/Istanbul" },
  person: { id: "p", name: "Örnek Derya", email: "d@example.org", role: "manager", title: null },
  can: { start: true, decide: true, configure: true, manage: true },
  sides: { hub: true, panel: false },
  teams: [{ ...team, running: 0, waits: 0 }],
  products: [
    { key: "newengine", active: false, state: "building" },
    { key: "newmill", active: false, state: "done" },
  ],
  waits: 1,
  setup: { done: true, step: 1, of: 1 },
};

const go = { key: "go", label: "Görüşmeye geç", kind: "main", leads: "Aranır.", gives: null };
const ask = (n: number, more: object = {}) => ({
  ...{ id: `decision.${n}`, kind: "decision", team, run: null, advice: null, facts: [] },
  about: { ...face, no: n, name: `Örnek ${n}` },
  ...{ ask: `Örnek ${n} ile ne yapalım?`, why: "Sıra onda.", since: day, due: null, owner: null },
  options: [{ ...go, needsReason: false }],
  ...more,
});
const answered = (undoUntil: string | null) => ({
  ...{ id: "decision.1", kind: "decision", about: { ...face, name: "Örnek 1" }, reason: null },
  ...{ ask: "Örnek 1 ile ne yapalım?", answer: "Görüşmeye geç", by: "Örnek Derya", at: day },
  ...{ effect: "Dosya görüşmeye alındı.", next: "Örnek Defne aranacak.", undoUntil },
});

const claim = (no: number, more: Partial<WorkClaim> = {}): WorkClaim => ({
  ...{ no, text: `Bulgu cümlesi ${no}`, part: { key: "ajans", name: "Ajans" }, quote: null },
  ...{ mark: "sourced", check: "holds", because: null, certainty: null, event: null },
  ...{ question: null, carries: [], against: [] },
  source: {
    ...{ address: `https://ornek.example/${no}`, name: `Sayfa ${no}`, kind: "Haber" },
    ...{ publishedOn: null, readOn: "2026-12-20", grade: "C" },
  },
  ...more,
});

const advice = {
  ...{ service: "Ambalaj ile girin.", contact: null, opening: "“İki fotoğraf gösterelim.”" },
  steps: [{ what: "Örnek Defne aranacak", who: "Örnek Kerem", when: "5 Ocak" }],
  budget: { text: "Yatırım açıkladı.", claims: [1] },
  today: { text: "Örnek Atölye ile çalışıyor.", claims: [2] },
};
const file = {
  ...{ ...face, team, address: null, otherNames: [], openedAt: day, openedBy: "Örnek Derya" },
  ...{ lookedAt: null, stage: { key: "karar", name: "Karar", kind: "waiting" }, waits: null },
  ...{ outcome: "passed", verdict: "Aranmalı.", reasons: [], unknown: null, advice, runs: [] },
  against: { text: "Sorun tezgâhta olabilir.", claims: [1] },
  score: { value: 61, possible: 70, line: 65, parts: [] },
  gates: [
    {
      ...{ key: "kapsama", name: "Kapsama", state: "passed", line: "20 yerin 12’si okundu" },
      ...{ by: "Örnek Derya", waved: true, at: day },
    },
  ],
  ...{ evidence: null, hasReport: true },
};
const line = (text: string, claims: number[]) => ({ text, claims, mark: "sourced" });
const report = {
  ...{ about: face, team, title: "Örnek Kahve: Araştırma", at: day, version: 2, runNo: 3 },
  ...{ outcome: "passed", verdict: "Aranmalı.", advice, score: null },
  summary: [
    { text: "Büyüyor.", claims: [2] },
    { text: "Sorun tezgâhta olabilir.", claims: [1] },
  ],
  parts: [
    {
      ...{ key: "ajans", name: "Ajans", lead: "Kiminle çalıştığı belli değil.", table: null },
      means: "Kapı açık olabilir.",
      lines: [line("Birlikte iş yok.", [1]), line("İşi dışarı yaptırıyor.", [2])],
    },
    {
      ...{ key: "karsi", name: "Karşı", lead: null, table: null },
      lines: [line("Sorun tezgâhta olabilir.", [1])],
    },
  ],
  claims: [claim(1), claim(2, { against: [1] })],
  method: {
    ...{ questions: 1, answered: 1, pagesRead: 2, pagesShut: 0, claims: 2, held: 2, costUsd: 1 },
    ms: 1000,
  },
};

type Sent = { key: string; body: unknown };
/** `after`: what the service answers to an order, from then on also to the page that asks again. */
function open(path: string, replies: Record<string, unknown>, after: Record<string, unknown> = {}) {
  setApiRoot("/api/c");
  const sent: Sent[] = [];
  const answers: Record<string, unknown> = { frame, ...replies };
  vi.stubGlobal("fetch", async (address: string, init?: RequestInit) => {
    const key = address.replace("/api/c/work/", "").split("?")[0] as string;
    if (init?.method === "POST") {
      sent.push({ key, body: JSON.parse(String(init.body)) });
      Object.assign(answers, after);
    }
    const found = answers[key];
    return new Response(JSON.stringify(found ?? { error: "not_found" }), {
      status: found ? 200 : 404,
      headers: { "content-type": "application/json" },
    });
  });
  const router = makeWorkRouter(createMemoryHistory({ initialEntries: [`/c/alan${path}`] }));
  render(<WorkApp router={router} queries={makeQueryClient()} />);
  return { router, sent, user: userEvent.setup() };
}

describe("Onaylar", () => {
  it("keeps what others answer apart, with who may", async () => {
    const approvals = { open: [ask(1), ask(2, { mine: false, who: "Yönetici" })], answered: [] };
    const { user } = open("/onaylar", { approvals });
    const mine = await screen.findByRole("region", { name: /^Sizi bekleyenler/ });
    expect(within(mine).queryByText("Örnek 2")).toBeNull();
    const others = screen.getByRole("region", { name: /^Başkasını bekleyenler/ });
    await user.click(within(others).getByRole("link", { name: /Örnek 2/ }));
    expect(await screen.findByText(/Yanıtlayan: Yönetici\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Görüşmeye geç" })).toBeNull();
  });

  it("says what the answer did, opens the next one, and takes the answer back", async () => {
    const soon = new Date(Date.now() + 60_000).toISOString();
    const next = { open: [ask(2)], answered: [answered(soon)] };
    const { user, router, sent } = open(
      "/onaylar",
      { approvals: { open: [ask(1), ask(2)], answered: [] } },
      { approvals: next, "approvals/decision.1": next, "approvals/decision.1/undo": next },
    );
    await user.click(await screen.findByRole("button", { name: "Görüşmeye geç" }));
    const told = await screen.findByRole("status", { name: "Son yanıt" });
    expect(told.textContent).toContain("Dosya görüşmeye alındı.");
    expect(told.textContent).toContain("Örnek Defne aranacak.");
    await waitFor(() => expect(router.state.location.pathname).toContain("decision.2"));
    expect(screen.getByRole("article", { name: "Örnek 2 ile ne yapalım?" })).toBeTruthy();
    expect(screen.queryByText(/artık beklemiyor/)).toBeNull();
    await user.click(within(told).getByRole("button", { name: "Geri al" }));
    await waitFor(() => expect(sent.at(-1)?.key).toBe("approvals/decision.1/undo"));
  });

  it("offers no way back once the time is over", async () => {
    const past = { open: [], answered: [answered(day)] };
    open("/onaylar/decision.1", { approvals: past });
    expect(await screen.findByRole("status", { name: "Son yanıt" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Geri al" })).toBeNull();
  });
});

describe("a company's page", () => {
  const claims = { parts: [], claims: [claim(7, { carries: ["Bütçe"] })] };

  it("never shows a gate that a person let through as passed", async () => {
    open("/ekipler/arastirma/dosyalar/1", { [CASE]: file, [`${CASE}/claims`]: claims });
    expect(await screen.findByText("Sizin onayınızla geçti")).toBeTruthy();
    expect(screen.queryByText("Geçti")).toBeNull();
  });

  it("says what happens before a finding is called wrong, and asks why", async () => {
    const { user, sent } = open(
      "/ekipler/arastirma/dosyalar/1/bulgular",
      { [CASE]: file, [`${CASE}/claims`]: claims },
      { [`${CASE}/claims/7/refute`]: file },
    );
    await user.click(await screen.findByRole("button", { name: /Bulgu cümlesi 7/ }));
    await user.click(screen.getByRole("button", { name: "Bu yanlış" }));
    expect(screen.getByText(/Etkilenecek yer: Bütçe/)).toBeTruthy();
    const mark = screen.getByRole("button", { name: "Yanlış olarak işaretle" });
    expect(mark.getAttribute("aria-disabled")).toBe("true");
    await user.type(screen.getByRole("textbox", { name: /Neden yanlış/ }), "Rakam eski");
    await user.click(mark);
    await waitFor(() =>
      expect(sent).toEqual([{ key: `${CASE}/claims/7/refute`, body: { why: "Rakam eski" } }]),
    );
    expect(await screen.findByText(/Bulgu 7 artık sayılmıyor\. Puan 61, sınır 65\./)).toBeTruthy();
  });
});

describe("the report", () => {
  it("names the objection, gives the next steps, and says a contradiction where it is read", async () => {
    open("/ekipler/arastirma/dosyalar/1/rapor", {
      [`${CASE}/report`]: report,
      [`${CASE}/claims`]: { parts: [], claims: report.claims },
      [CASE]: file,
    });
    const summary = await screen.findByRole("region", { name: "Özet" });
    await waitFor(() => expect(within(summary).getByText("Karşı görüş")).toBeTruthy());
    expect(within(summary).getAllByRole("listitem")).toHaveLength(1);
    // The part that held only the objection is not printed a second time.
    expect(screen.queryByRole("region", { name: "Karşı" })).toBeNull();
    const steps = within(screen.getByRole("region", { name: "Öneri" }));
    expect(steps.getByText("Örnek Kerem")).toBeTruthy();
    expect(steps.getByText("Bütçe izi")).toBeTruthy();
    expect(steps.getByText("Bugün kiminle çalışıyor")).toBeTruthy();
    const part = within(screen.getByRole("region", { name: "Ajans" }));
    expect(part.getByText("Bizim için anlamı")).toBeTruthy();
    expect(part.getAllByText(/Bulgu 1 ile bulgu 2 çelişiyor/)).toHaveLength(1);
    expect(screen.getByText(/A ilk elden, B güvenilir, C orta/)).toBeTruthy();
  });

  it("finds a contradiction from either side, once", () => {
    const all = [claim(1), claim(2, { against: [1] }), claim(3)];
    const told = new Set<string>();
    expect(clashesOf(all, [1], told).map((one) => one.other.no)).toEqual([2]);
    expect(clashesOf(all, [2], told)).toEqual([]);
    expect(clashesOf(all, [3], new Set())).toEqual([]);
  });

  it("writes the company at the foot of a sheet, whatever its name holds", () => {
    expect(footOf("Örnek Çay")).toContain('content: "Örnek Çay"');
    expect(footOf('Örnek "Ç\\ay"; }')).toContain('content: "Örnek \\22 Ç\\5c ay\\22 ; }"');
  });
});

describe("the gates of the settings", () => {
  it("say their sentence, and the conditions with the new numbers once one is changed", () => {
    const now = applied(settings, { gates: { yeterlik: { checks: { oran: 90 } } } });
    const said = (from: typeof now) =>
      saysOf(from.gates.find((one) => one.key === "yeterlik") as never, settings);
    expect(said(applied(settings, {}))).toBe("Soruların en az %80’i yanıtlanmış olmalı.");
    expect(said(now)).toBe("Soruların yanıtı var: en az %90.");
  });
});

describe("the rest of the workspace", () => {
  it("says of each product how it stands here", async () => {
    open("/", { home: { waits: [], teams: [], events: [] } });
    expect(await screen.findByText("kuruluyor")).toBeTruthy();
    expect(screen.getByText("tamamlandı")).toBeTruthy();
  });

  it("says when an invitation was written and its mail did not go out, and withdraws it", async () => {
    const mail = "nil@example.org";
    const invited = [{ id: "i1", name: "Örnek Nil", email: mail, role: "viewer", until: day }];
    const roles = [{ key: "viewer", name: "İzleyen", may: ["Okur"] }];
    const people = { people: [], invited, roles };
    const { user, sent } = open(
      "/kisiler",
      { people },
      { "people/invite": { ...people, sent: false }, "people/invite/i1/withdraw": people },
    );
    await user.click(await screen.findByRole("button", { name: "Yeniden gönder" }));
    // In the line at the foot, and it stays in the row.
    expect(await screen.findAllByText("Davet yazıldı, e-posta gönderilemedi.")).toHaveLength(2);
    expect(sent[0]?.body).toEqual({ name: "Örnek Nil", email: mail, role: "viewer" });
    await user.click(screen.getByRole("button", { name: "Geri çek" }));
    await waitFor(() => expect(sent.at(-1)?.key).toBe("people/invite/i1/withdraw"));
  });

  it("knows a share of very few cases", () => {
    expect(fewIn("2 kararın 1’i")).toBe(true);
    expect(fewIn("1.113 denetimin 1.111’i")).toBe(false);
  });
});
