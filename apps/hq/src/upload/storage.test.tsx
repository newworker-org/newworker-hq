// The storage line of the Ekle panel and the refusal of a file when the Brain is full (H2).
// A scripted service answers fetch with Örnek data in the shapes of the contract.

import { STORAGE_ALLOWANCE_BYTES, storageLevel, storageReply } from "@hq/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EklePanel } from "./EklePanel.js";
import { createUploadStore } from "./queue.js";
import { percentEnding, warnLine } from "./Storage.js";
import { UploadProvider, useUpload } from "./useUpload.js";

const SLUG = "ornek-depo";
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const server = { used: 0, storageCalls: 0, filePosts: 0, fileAnswer: 201 };

function Harness() {
  const upload = useUpload(SLUG);
  return <EklePanel upload={upload} name="Örnek Depo" slug={SLUG} onClose={() => {}} />;
}

function mount() {
  const store = createUploadStore({ pollMs: 15, backoffMs: [1], slowMs: 2 });
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <UploadProvider pollMs={15} store={store}>
        <Harness />
      </UploadProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  Object.assign(server, { used: 0, storageCalls: 0, filePosts: 0, fileAnswer: 201 });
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
    await new Promise((r) => setTimeout(r, 20));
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
  it("is right for 80 to 99", () => {
    const want: Record<number, string> = {
      80: "i",
      81: "i",
      82: "i",
      83: "ü",
      84: "ü",
      85: "i",
      86: "ı",
      87: "i",
      88: "i",
      89: "u",
      90: "ı",
      91: "i",
      92: "i",
      93: "ü",
      94: "ü",
      95: "i",
      96: "ı",
      97: "i",
      98: "i",
      99: "u",
    };
    for (let p = 80; p <= 99; p++) expect(percentEnding(p), `%${p}`).toBe(want[p]);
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
      name: "Yüklemeyi başlat",
    })) as HTMLButtonElement;
    await waitFor(() => expect(go.disabled).toBe(false), { timeout: 20_000 });
    server.used = STORAGE_ALLOWANCE_BYTES;
    await user.click(go);
    expect(await screen.findAllByText("Depolama dolu: bu dosya eklenmedi.")).toHaveLength(2);
    await waitFor(() => expect(server.storageCalls).toBe(2));
    expect(await screen.findByText("Yeni dosya eklenemez.", { exact: false })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(server.storageCalls).toBe(2);
    expect(server.filePosts).toBe(2);
  });
});
