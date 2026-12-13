// Okuma and Sonuç on the F3.4 numbers (F1.e2): the bars and the figures come from the upload job's `steps`
// and counts, an old upload's Sonuç stands with no files in the queue, the two bad days that need no
// contract say their one sentence, and no toast says "Yükleme bitti" while the window shows the result.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LiveProvider } from "../shell/liveFeed.js";
import { toasts } from "../ui/parts/Toast.js";
import { WindowLayer, windows } from "../ui/parts/Window.js";
import { EkleWindow } from "./EkleWindow.js";
import { openEkleResult, useEkleResult } from "./ekleWindow.js";
import type { Item, Upload } from "./useUpload.js";

const SLUG = "ornek-lojistik";
const BATCH = "00000000-0000-4000-8000-0000000000b1";

beforeEach(() => windows.reset());
afterEach(() => {
  cleanup();
  act(() => useEkleResultReset());
});
let reset: (() => void) | null = null;
const useEkleResultReset = () => reset?.();
function Reset() {
  const [, set] = useEkleResult(SLUG);
  reset = () => set(null);
  return null;
}

const line = (state: string, claims = 0) => ({
  id: "00000000-0000-4000-8000-000000000001",
  name: "x",
  state,
  doc_kind: null,
  claims,
  needs_you: false,
});
const item = (n: number, state: string, claims = 0, over: Partial<Item> = {}): Item =>
  ({
    key: `k${n}`,
    slug: SLUG,
    name: `Örnek ${n}.pdf`,
    path: "",
    file: null,
    batch: BATCH,
    phase: "kept",
    bytes: 10,
    line: line(state, claims),
    ...over,
  }) as Item;

const fakeUpload = (items: Item[], over: Partial<Upload> = {}): Upload =>
  ({
    items,
    hidden: 0,
    plan: () => {},
    planned: null,
    start: () => {},
    cancel: () => {},
    takeOut: () => {},
    takeOutFolder: () => {},
    lastBatch: items.length > 0 ? BATCH : null,
    nothing: null,
    retry: () => {},
    storageRoom: () => {},
    stop: () => {},
    retryAll: () => {},
    refresh: () => {},
    clear: () => {},
    claims: items.reduce((n, i) => n + (i.line?.claims ?? 0), 0),
    read: 0,
    moving: false,
    stalled: false,
    ...over,
  }) as Upload;

const job = (upload: Record<string, unknown>) => ({
  id: "00000000-0000-4000-8000-0000000000a1",
  worker: "beyin",
  kind: "upload",
  brain: { slug: SLUG, name: "Örnek Lojistik" },
  started_by: null,
  state: "running",
  wait: null,
  at: null,
  stop_reason: null,
  ended_by: null,
  started_at: "2026-12-13T08:00:00Z",
  ended_at: null,
  cost_usd: 0,
  result: { id: BATCH },
  upload: { files: 3, at_rest: 0, needs_you: 0, problems: 0, ...upload },
});

function show(u: Upload, upload?: Record<string, unknown>, map?: unknown) {
  const client = new QueryClient();
  client.setQueryData(["jobs"], { jobs: upload ? [job(upload)] : [] });
  // The Map as given, not asked again (in development the read falls back to an invented Map).
  if (map)
    client.setQueryDefaults(["brains", SLUG, "map"], { staleTime: Number.POSITIVE_INFINITY });
  if (map) client.setQueryData(["brains", SLUG, "map"], map);
  return render(
    <QueryClientProvider client={client}>
      <LiveProvider>
        <Reset />
        <EkleWindow upload={u} name="Örnek Lojistik" slug={SLUG} onClose={() => {}} />
        <WindowLayer follow={false} />
      </LiveProvider>
    </QueryClientProvider>,
  );
}

describe("Okuma on the job's numbers", () => {
  it("draws four bars and the found figure from steps and facts_added", async () => {
    const items = [item(1, "parsed"), item(2, "parsed"), item(3, "received")];
    show(fakeUpload(items, { moving: true }), {
      steps: { arrived: 3, read: 2, sorted: 1, understood: 0 },
      facts_added: 41,
    });
    const win = await screen.findByRole("dialog", { name: /Dosya ekle/ });
    expect(within(win).getByText("Okunuyor.")).toBeTruthy();
    const bar = (n: string) => win.querySelector(`[data-bar="${n}"]`)?.textContent;
    expect(bar("Geldi")).toContain("3/3");
    expect(bar("Okundu")).toContain("2/3");
    expect(bar("Ayrıldı")).toContain("1/3");
    expect(bar("Anlaşıldı")).toContain("0/3");
    expect(win.querySelector("[data-found]")?.textContent).toBe("41");
    expect(within(win).getByText("Pencereyi kapatabilirsiniz.")).toBeTruthy();
    expect(within(win).getAllByRole("button", { name: "Sola al" }).length).toBeGreaterThan(0);
  });

  it("says which step stuck and since when, with Tekrar dene", async () => {
    show(fakeUpload([item(1, "parsed")], { moving: true, stalled: true }));
    const win = await screen.findByRole("dialog", { name: /Dosya ekle/ });
    expect(within(win).getByText("Okuma takıldı.")).toBeTruthy();
    expect(win.querySelector('[data-now="stuck"]')?.textContent).toMatch(
      /takıldı · \d+ dk\. Dosyalar güvende\./,
    );
    expect(within(win).getByRole("button", { name: "Tekrar dene" })).toBeTruthy();
  });

  it("a start that sent nothing says so, with one Tekrar dene", async () => {
    const failed = [item(1, "x", 0, { phase: "failed", line: undefined })];
    show(fakeUpload(failed, { lastBatch: null }));
    const win = await screen.findByRole("dialog", { name: /Dosya ekle/ });
    expect(within(win).getByText("Başlatılamadı.")).toBeTruthy();
    expect(within(win).getByText("Hiçbir şey gönderilmedi.")).toBeTruthy();
    expect(within(win).getAllByRole("button", { name: "Tekrar dene" })).toHaveLength(1);
  });
});

describe("Sonuç", () => {
  it("the four figures come from the job, and no toast says Yükleme bitti", async () => {
    const items = [item(1, "read", 5), item(2, "read", 4)];
    show(fakeUpload(items), {
      steps: { arrived: 2, read: 2, sorted: 2, understood: 2 },
      facts_added: 93,
      changed: 4,
      facts_waiting: 3,
      unreadable: 2,
      links_added: 7,
    });
    const win = await screen.findByRole("dialog", { name: /Dosya ekle/ });
    expect(within(win).getByText("Bu yükleme Beyne ne kattı?")).toBeTruthy();
    const figs = within(within(win).getByLabelText("Sonuç"));
    const of = (label: string) => figs.getByText(label).parentElement?.textContent;
    expect(of("Eklenen bilgi")).toContain("93");
    expect(of("Değişen")).toContain("4");
    expect(of("Sizi bekleyen")).toContain("3");
    expect(of("Okunamayan")).toContain("2");
    expect(within(win).getByText("yeni bağ", { exact: false }).textContent).toContain("7");
    expect(within(win).getByRole("button", { name: "Bekleyenleri aç · 3" })).toBeTruthy();
    expect(within(win).getByRole("button", { name: /Haritada gör/ })).toBeTruthy();
    expect(toasts.get()).toBeNull();
  });

  it("an old upload shows its Sonuç from the job with no files in the queue", async () => {
    const view = show(fakeUpload([]), {
      steps: { arrived: 37, read: 37, sorted: 37, understood: 37 },
      facts_added: 212,
      changed: 14,
      facts_waiting: 3,
      unreadable: 1,
    });
    act(() => openEkleResult(SLUG, BATCH));
    const win = await screen.findByRole("dialog", { name: /Dosya ekle/ });
    expect(await within(win).findByText("Bu yükleme Beyne ne kattı?")).toBeTruthy();
    const figs = within(within(win).getByLabelText("Sonuç"));
    expect(figs.getByText("Eklenen bilgi").parentElement?.textContent).toContain("212");
    expect(within(win).getByRole("button", { name: "Geri" })).toBeTruthy();
    view.unmount();
  });

  it("Dosya dosya: each file's areas as squares in the Map's colours, and their key on the head (F5.3)", async () => {
    const area = (code: string, name: string, pos: number, claims: number) => ({
      code,
      name,
      pos,
      us_only: false,
      color: "data-1",
      claims,
      holes: 0,
    });
    const map = {
      sections: [
        area("teklif", "Teklifler", 1, 40),
        area("musteri", "Müşteriler", 2, 90),
        area("para", "Para", 3, 5),
      ],
    };
    const a = item(1, "read", 12, {
      line: { ...line("read", 12), sections: ["musteri", "teklif"] } as Item["line"],
    });
    const b = item(2, "read", 3, {
      line: { ...line("read", 3), sections: ["para", "gizli"] } as Item["line"],
    });
    const c = item(3, "read", 0, { line: { ...line("read", 0), sections: [] } as Item["line"] });
    show(fakeUpload([a, b, c]), { facts_added: 15 }, map);
    const win = await screen.findByRole("dialog", { name: /Dosya ekle/ });
    await within(win).findByText("Bu yükleme Beyne ne kattı?");
    // Müşteriler is the largest area: the Map's first colour; Teklifler the second; Para the third.
    const squares = (name: string) =>
      Array.from(
        (within(win).getByText(name).closest("li") as HTMLElement).querySelectorAll("i"),
      ).map((i) => [i.getAttribute("title"), i.className.match(/bg-data-\d/)?.[0]]);
    expect(squares("Örnek 1.pdf")).toEqual([
      ["Müşteriler", "bg-data-1"],
      ["Teklifler", "bg-data-2"],
    ]);
    // An area the Map does not show (hidden, or not there) has no square.
    expect(squares("Örnek 2.pdf")).toEqual([["Para", "bg-data-3"]]);
    expect(squares("Örnek 3.pdf")).toEqual([]);
    const key = win.querySelector("[data-area-key]") as HTMLElement;
    expect(key.textContent).toBe("MüşterilerTekliflerPara");
  });
});
