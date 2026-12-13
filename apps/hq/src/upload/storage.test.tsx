// The storage line of the Ekle panel and the refusal of a file when the Brain is full (H2).
// A scripted service answers fetch with Örnek data in the shapes of the contract.

import { STORAGE_ALLOWANCE_BYTES, storageLevel, storageReply } from "@hq/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WindowLayer, windows } from "../ui/parts/Window.js";
import { EkleWindow } from "./EkleWindow.js";
import { createUploadStore } from "./queue.js";
import { percentEnding, warnLine } from "./Storage.js";
import { UploadProvider, useUpload } from "./useUpload.js";

// The panel reads the frame's feed; with no answer yet a file in the pipe shows as working.
vi.mock("../shell/liveFeed.js", async (original) => ({
  ...(await original<typeof import("../shell/liveFeed.js")>()),
  useLiveState: () => ({ steps: undefined, failed: null }),
}));

const SLUG = "ornek-depo";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const server = { used: 0, storageCalls: 0, filePosts: 0, batchPosts: 0, fileAnswer: 201 };
const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });

function Harness() {
  const upload = useUpload(SLUG);
  return (
    <>
      <EkleWindow upload={upload} name="Örnek Depo" slug={SLUG} onClose={() => {}} />
      <WindowLayer follow={false} />
    </>
  );
}

function mount() {
  const store = createUploadStore({ pollMs: 15, backoffMs: [1], slowMs: 2 });
  return render(
    <QueryClientProvider client={queries}>
      <UploadProvider pollMs={15} store={store}>
        <Harness />
      </UploadProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  windows.reset();
  Object.assign(server, { used: 0, storageCalls: 0, filePosts: 0, batchPosts: 0, fileAnswer: 201 });
  queries.clear();
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const url = new URL(path, "http://x");
      const method = init?.method ?? "GET";
      const tail = url.pathname.replace(`/api/brains/${SLUG}`, "");
      const text = typeof init?.body === "string" ? init.body : "";
      if (method === "GET" && tail === "/storage") {
        server.storageCalls += 1;
        return json(
          200,
          storageReply.parse({
            used_bytes: server.used,
            allowance_bytes: STORAGE_ALLOWANCE_BYTES,
            level: storageLevel(server.used),
          }),
        );
      }
      if (method === "POST" && tail === "/batches") {
        server.batchPosts += 1;
        const body = JSON.parse(text) as { batch_id: string };
        return json(201, {
          batch: {
            id: body.batch_id,
            hint: null,
            files: null,
            bytes: null,
            pages: null,
            made_at: "2026-12-06T09:00:00.000Z",
          },
        });
      }
      if (method === "POST" && tail === "/files/seen") return json(200, { seen: [] });
      if (method === "POST" && tail === "/files") {
        server.filePosts += 1;
        return json(server.fileAnswer, { error: "storage_full" });
      }
      return json(200, { files: [] });
    }),
  );
});

describe("the storage line", () => {
  it("shows nothing at ok", async () => {
    server.used = 1_000;
    const view = mount();
    await waitFor(() => expect(server.storageCalls).toBe(1));
    await waitFor(() => expect(queries.isFetching()).toBe(0));
    expect(view.container.querySelector('[role="status"]')).toBeNull();
    expect(screen.queryByText(/Depolama/)).toBeNull();
  });

  it("at 83% says so in Turkish, with the suffix and one decimal", async () => {
    server.used = 41_600_000_000;
    mount();
    expect(await screen.findByText("Depolama alanının %83'ü dolu (41,6 / 50 GB).")).toBeTruthy();
  });

  it("when full says it and that removed files still count, and gives no advice to remove", async () => {
    server.used = STORAGE_ALLOWANCE_BYTES;
    mount();
    expect(
      await screen.findByText("Depolama alanı doldu (50 GB). Yeni dosya eklenemez."),
    ).toBeTruthy();
    expect(screen.getByText("Kaldırılan dosyalar da yer tutmaya devam eder.")).toBeTruthy();
    expect(document.body.textContent ?? "").not.toMatch(/kaldır(?!ılan)|sil|yer aç/i);
  });
});

describe("the Turkish ending of the percent", () => {
  // Hand-checked, one row for each ten, from the way the number is said: the possessive after its last word
  // (sıfır, bir, iki, üç, dört, beş, altı, yedi, sekiz, dokuz; on, yirmi, otuz, kırk, elli, altmış, yetmiş,
  // seksen, doksan; yüz). A vowel at the end of the last word takes the buffer s.
  const rows: string[][] = [
    ["ı", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"], // 0 sıfır, 1 .. 9
    ["u", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"], // 10 on, 11 .. 19
    ["si", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"], // 20 yirmi
    ["u", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"], // 30 otuz
    ["ı", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"], // 40 kırk
    ["si", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"], // 50 elli
    ["ı", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"], // 60 altmış
    ["i", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"], // 70 yetmiş
    ["i", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"], // 80 seksen
    ["ı", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"], // 90 doksan
  ];
  const want: Record<number, string> = { 100: "ü" };
  rows.forEach((row, t) => {
    row.forEach((e, u) => {
      want[t * 10 + u] = e;
    });
  });

  it("is right for every number from 0 to 100", () => {
    expect(Object.keys(want)).toHaveLength(101);
    for (let p = 0; p <= 100; p++) expect(percentEnding(p), `%${p}`).toBe(want[p]);
  });

  it("is what the brief's examples and the buffer letter ask for", () => {
    for (const [p, e] of [
      [80, "i"],
      [82, "si"],
      [83, "ü"],
      [86, "sı"],
      [87, "si"],
      [90, "ı"],
      [100, "ü"],
    ] as const)
      expect(`%${p}'${percentEnding(p)}`).toBe(`%${p}'${e}`);
  });

  it("reads whole percent rounded down", () => {
    expect(warnLine(39_999_999_999, STORAGE_ALLOWANCE_BYTES)).toBe(
      "Depolama alanının %79'u dolu (40,0 / 50 GB).",
    );
    expect(warnLine(49_900_000_000, STORAGE_ALLOWANCE_BYTES)).toBe(
      "Depolama alanının %99'u dolu (49,9 / 50 GB).",
    );
  });
});

describe("a file the Brain refuses for storage", () => {
  it("ends refused with the line, and the storage read is asked again once", async () => {
    server.used = 49_000_000_000;
    server.fileAnswer = 409;
    const user = userEvent.setup();
    mount();
    await waitFor(() => expect(server.storageCalls).toBe(1));
    await user.upload(screen.getByLabelText("Dosya seç"), [
      new File(["Örnek bir"], "Örnek bir.txt", { lastModified: Date.UTC(2026, 10, 3) }),
      new File(["Örnek iki"], "Örnek iki.txt", { lastModified: Date.UTC(2026, 10, 3) }),
    ]);
    const go = (await screen.findByRole("button", {
      name: "Başlat",
    })) as HTMLButtonElement;
    await waitFor(() => expect(go.getAttribute("aria-busy")).toBeNull(), { timeout: 20_000 });
    server.used = STORAGE_ALLOWANCE_BYTES;
    await user.click(go);
    expect(await screen.findAllByText("Depolama dolu: bu dosya eklenmedi.")).toHaveLength(2);
    await waitFor(() => expect(server.storageCalls).toBe(2));
    expect(await screen.findByText("Yeni dosya eklenemez.", { exact: false })).toBeTruthy();
    await waitFor(() => expect(queries.isFetching()).toBe(0));
    expect(server.storageCalls).toBe(2);
    expect(server.filePosts).toBe(2);
  });
});

describe("a Brain that is full", () => {
  it("refuses the files before any byte is sent, with the same line, and makes no drop", async () => {
    server.used = STORAGE_ALLOWANCE_BYTES;
    const user = userEvent.setup();
    mount();
    expect(
      await screen.findByText("Depolama alanı doldu (50 GB). Yeni dosya eklenemez."),
    ).toBeTruthy();
    await user.upload(screen.getByLabelText("Dosya seç"), [
      new File(["Örnek bir"], "Örnek bir.txt", { lastModified: Date.UTC(2026, 10, 3) }),
      new File(["Örnek iki"], "Örnek iki.txt", { lastModified: Date.UTC(2026, 10, 3) }),
    ]);
    const go = (await screen.findByRole("button", {
      name: "Başlat",
    })) as HTMLButtonElement;
    await waitFor(() => expect(go.getAttribute("aria-busy")).toBeNull(), { timeout: 20_000 });
    await user.click(go);
    expect(await screen.findAllByText("Depolama dolu: bu dosya eklenmedi.")).toHaveLength(2);
    await waitFor(() => expect(queries.isFetching()).toBe(0));
    expect(server.filePosts).toBe(0);
    expect(server.batchPosts).toBe(0);
  });

  it("sends two files that each fit the room even when together they do not: the server decides", async () => {
    server.used = STORAGE_ALLOWANCE_BYTES - 15;
    const user = userEvent.setup();
    mount();
    await waitFor(() => expect(server.storageCalls).toBe(1));
    await waitFor(() => expect(queries.isFetching()).toBe(0));
    await user.upload(screen.getByLabelText("Dosya seç"), [
      new File(["Örnek bir"], "Örnek bir.txt", { lastModified: Date.UTC(2026, 10, 3) }),
      new File(["Örnek iki"], "Örnek iki.txt", { lastModified: Date.UTC(2026, 10, 3) }),
    ]);
    const go = (await screen.findByRole("button", {
      name: "Başlat",
    })) as HTMLButtonElement;
    await waitFor(() => expect(go.getAttribute("aria-busy")).toBeNull(), { timeout: 20_000 });
    await user.click(go);
    await waitFor(() => expect(server.filePosts).toBe(2), { timeout: 20_000 });
  });
});
