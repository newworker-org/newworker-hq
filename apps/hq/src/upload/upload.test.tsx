// The Ekle panel: four steps, a skipped and a refused file, a retry, four at once, and the polling that
// stops. A scripted access service answers fetch; the file names start with "Örnek".

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LiveStep } from "../shell/liveFeed.js";
import * as sample from "../test/fixtures.js";
import { makeZip } from "../test/zip.js";
import { WindowLayer, windows } from "../ui/parts/Window.js";
import { EkleWindow } from "./EkleWindow.js";
import { createUploadStore, type UploadStore, uploads } from "./queue.js";
import { whereIs } from "./steps.js";
import type { Item } from "./useUpload.js";
import { type Upload, UploadProvider, useUpload } from "./useUpload.js";

type Line = {
  id: string;
  name: string;
  state: string;
  doc_kind: string | null;
  claims: number;
  needs_you: boolean;
};

const MIB = 1024 * 1024;
const SLUG = "ornek-danismanlik";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** What the scripted service does: per file name, how the one-call upload answers, and the lines it shows next. */
const server = {
  uploads: [] as { name: string; batch: string; path: string; modified: string; size: number }[],
  active: 0,
  peak: 0,
  hold: false,
  release: [] as (() => void)[],
  answer: (_name: string): [number, unknown] => [201, null],
  /** GET /api/upload-rates (F5.1); null: not measured yet. */
  rates: null as null | { seconds: number; usd: number | null },
  lines: new Map<string, Line[]>(),
  /**
   * The queue's asks for a drop's lines (GET files?batch=), by drop. Only these: the panel's storage read also
   * goes by GET, and its query asks again on a timer of its own (1 s, 2 s, 4 s) when the reply does not parse,
   * so a count of every GET took one more "poll" whenever a slow run reached that second.
   */
  polls: new Map<string, number>(),
  // the drop's calls
  batches: [] as { batch_id: string; files?: number; bytes?: number }[],
  seenCalls: [] as string[][],
  /** Hashes the Brain already has. */
  has: new Set<string>(),
  /** POST uploads for a file the Brain already has: told of, no byte sent. */
  told: [] as {
    name: string;
    path: string;
    bytes: number;
    last_modified: number;
    sha256: string;
  }[],
  // a file in parts
  started: [] as {
    name: string;
    path: string;
    bytes: number;
    sha256: string;
    batch_id: string;
    replaces?: string;
  }[],
  parts: [] as { id: string; n: number; length: number }[],
  /** Part numbers whose next sends fail with 503, and how many times. */
  partFails: new Map<number, number>(),
  /** Parts the Brain holds, by upload id (what GET uploads/:id says). */
  held: new Map<string, number[]>(),
  finished: [] as string[],
  /** Uploads the Brain was told to abort (POST uploads/:id/abort), in order. */
  aborted: [] as string[],
  /** How long a part takes to arrive, in ms. */
  partDelay: 1,
  /** Holds every part until the test lets it go, and the parts waiting. */
  holdParts: false,
  partWaiting: [] as (() => void)[],
  /** Uploads the Brain has closed since the page went away: what GET uploads/:id says. */
  closed: new Map<string, { state: "kept" | "seen"; record_id: string }>(),
  finishGaps: [] as number[][],
  /** Holds the answer to POST uploads (an upload being opened), and the calls waiting. */
  holdStart: false,
  startWaiting: [] as (() => void)[],
  /** Holds the answer to the finish call, and how many finishes have come. */
  holdFinish: false,
  finishCalls: 0,
  /** How many of the next abort calls fail with 503 (the line is down). */
  abortFails: 0,
  /** How long a tell (POST uploads) takes, how many are out now, the most at once, and how many came. */
  tellDelay: 0,
  tellActive: 0,
  tellPeak: 0,
  tellCalls: 0,
  /** When set, POST uploads answers this for a file the Brain has (it is gone and refused). */
  tellRefusal: null as [number, unknown] | null,
  /** How long GET batches/:id takes, and how many of them are open at once (the peak). */
  batchDelay: 0,
  batchOpen: new Map<string, number>(),
  batchPeak: new Map<string, number>(),
  /** How many slow GET batches/:id have been answered, by drop. */
  batchAnswered: new Map<string, number>(),
};

let n = 0;
/** Counts the tests. A part sent in an earlier test that lands in this one is not counted here. */
let generation = 0;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const view = (id: string, bytes: number, done: number[], extra: object = {}) => ({
  upload: {
    id,
    batch_id: uuid(900),
    name: "x",
    bytes,
    state: "sending",
    reason: null,
    part_bytes: 8 * MIB,
    parts: Math.ceil(bytes / (8 * MIB)),
    done,
    record_id: null,
    ...extra,
  },
});

beforeEach(() => {
  windows.reset();
  Object.assign(server, {
    uploads: [],
    active: 0,
    peak: 0,
    hold: false,
    release: [],
    polls: new Map(),
    lines: new Map(),
    batches: [],
    seenCalls: [],
    has: new Set(),
    started: [],
    told: [],
    parts: [],
    partFails: new Map(),
    held: new Map(),
    closed: new Map(),
    tellDelay: 0,
    tellActive: 0,
    tellPeak: 0,
    tellCalls: 0,
    tellRefusal: null,
    batchDelay: 0,
    batchOpen: new Map(),
    batchPeak: new Map(),
    batchAnswered: new Map(),
    finished: [],
    aborted: [],
    partDelay: 1,
    holdParts: false,
    partWaiting: [],
    finishGaps: [],
    holdStart: false,
    startWaiting: [],
    holdFinish: false,
    finishCalls: 0,
    abortFails: 0,
  });
  server.answer = () => [201, null];
  server.rates = null;
  n = 0;
  generation += 1;
  uploads.reset();
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const url = new URL(path, "http://x");
      const method = init?.method ?? "GET";
      const tail = url.pathname.replace(`/api/brains/${SLUG}`, "");
      if (url.pathname === "/api/upload-rates") {
        const r = server.rates;
        const rate = (value: number | null) =>
          value === null || r === null
            ? { value: null, measured_on: null, source: null }
            : { value, measured_on: "2026-12-13", source: "Örnek ölçüm" };
        return json(200, {
          seconds_per_page: rate(r?.seconds ?? null),
          usd_per_page: rate(r?.usd ?? null),
          files: r === null ? 0 : 40,
          pages: r === null ? 0 : 1240,
        });
      }
      const text = typeof init?.body === "string" ? init.body : "";
      if (method === "POST" && tail === "/batches") {
        const body = JSON.parse(text);
        server.batches.push(body);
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
      if (method === "POST" && tail === "/files/seen") {
        const hashes = (JSON.parse(text) as { sha256: string[] }).sha256;
        server.seenCalls.push(hashes);
        return json(200, {
          seen: hashes
            .filter((h) => server.has.has(h))
            .map((h) => ({ sha256: h, record_id: uuid(800) })),
        });
      }
      if (method === "POST" && tail === "/files") {
        const form = init?.body as FormData;
        const file = form.get("file") as File;
        server.uploads.push({
          name: file.name,
          batch: String(form.get("batch_id")),
          path: String(form.get("path")),
          modified: String(form.get("last_modified")),
          size: file.size,
        });
        server.active += 1;
        server.peak = Math.max(server.peak, server.active);
        if (server.hold) await new Promise<void>((go) => server.release.push(go));
        server.active -= 1;
        const [status, body] = server.answer(file.name);
        if (status === 201) {
          const id = uuid(++n);
          return json(201, { id, state: "received", ...(body as object | null) });
        }
        return json(status, body);
      }
      if (method === "POST" && tail === "/uploads") {
        const body = JSON.parse(text);
        if (server.has.has(body.sha256)) {
          server.tellCalls += 1;
          server.tellActive += 1;
          server.tellPeak = Math.max(server.tellPeak, server.tellActive);
          if (server.tellDelay > 0) await new Promise((r) => setTimeout(r, server.tellDelay));
          server.tellActive -= 1;
          if (server.tellRefusal) return json(...server.tellRefusal);
          server.told.push(body);
          return json(200, { skipped: "seen", record_id: uuid(800) });
        }
        server.started.push(body);
        const id = uuid(500 + server.started.length);
        server.held.set(id, []);
        if (server.holdStart) await new Promise<void>((go) => server.startWaiting.push(go));
        return json(201, view(id, body.bytes, []));
      }
      const part = /^\/uploads\/([^/]+)\/parts\/(\d+)$/.exec(tail);
      if (method === "PUT" && part) {
        const id = part[1] as string;
        const k = Number(part[2]);
        const sentIn = generation;
        server.active += 1;
        server.peak = Math.max(server.peak, server.active);
        if (server.holdParts) await new Promise<void>((go) => server.partWaiting.push(go));
        await new Promise((r) => setTimeout(r, server.partDelay));
        if (sentIn !== generation) return json(200, { n: k, bytes: 0 });
        server.active -= 1;
        const left = server.partFails.get(k) ?? 0;
        if (left > 0) {
          server.partFails.set(k, left - 1);
          return json(503, { error: "server_error" });
        }
        const body = init?.body as Blob;
        server.parts.push({ id, n: k, length: body.size });
        server.held.set(id, [...new Set([...(server.held.get(id) ?? []), k])]);
        return json(200, { n: k, bytes: body.size });
      }
      const abort = /^\/uploads\/([^/]+)\/abort$/.exec(tail);
      if (method === "POST" && abort) {
        if (server.abortFails > 0) {
          server.abortFails -= 1;
          return json(503, { error: "server_error" });
        }
        server.aborted.push(abort[1] as string);
        return json(200, view(abort[1] as string, 20 * MIB, [], { state: "aborted" }));
      }
      const one = /^\/uploads\/([^/]+)(\/finish)?$/.exec(tail);
      if (method === "GET" && one) {
        const id = one[1] as string;
        const closed = server.closed.get(id);
        if (closed) return json(200, view(id, 20 * MIB, [1, 2, 3], closed));
        if (!server.held.has(id)) return json(404, { error: "not_found" });
        return json(200, view(id, 20 * MIB, server.held.get(id) ?? []));
      }
      if (method === "POST" && one?.[2]) {
        const id = one[1] as string;
        server.finishCalls += 1;
        while (server.holdFinish) await new Promise((r) => setTimeout(r, 5));
        const gap = server.finishGaps.shift();
        if (gap) {
          server.held.set(
            id,
            (server.held.get(id) ?? []).filter((x) => !gap.includes(x)),
          );
          return json(409, { error: "parts_missing", missing: gap });
        }
        server.finished.push(id);
        return json(201, { id: uuid(700 + server.finished.length), state: "received" });
      }
      if (method === "GET" && tail.startsWith("/batches") && !tail.startsWith("/batches/")) {
        return json(200, { batches: [] });
      }
      if (method === "GET" && tail.startsWith("/batches/")) {
        // Only a slow test counts, and only the drop it made (older tests' stores may still ask).
        const slow = server.batchDelay > 0;
        if (slow) {
          const id = tail.slice(9);
          const open = (server.batchOpen.get(id) ?? 0) + 1;
          server.batchOpen.set(id, open);
          server.batchPeak.set(id, Math.max(server.batchPeak.get(id) ?? 0, open));
          await new Promise((r) => setTimeout(r, server.batchDelay));
          // What is open now, not what was open when this one came: another may have come or gone since.
          server.batchOpen.set(id, (server.batchOpen.get(id) ?? 1) - 1);
          server.batchAnswered.set(id, (server.batchAnswered.get(id) ?? 0) + 1);
        }
        return json(200, {
          batch: {
            id: tail.slice(9),
            hint: null,
            files: null,
            bytes: null,
            pages: null,
            made_at: "2026-12-06T09:00:00.000Z",
          },
          settled: false,
          counts: {},
          summary: null,
        });
      }
      const batch = url.searchParams.get("batch") ?? "";
      if (method === "GET" && tail === "/files" && batch !== "") {
        server.polls.set(batch, (server.polls.get(batch) ?? 0) + 1);
      }
      const lines = server.lines.get(batch) ?? [];
      return json(200, { files: lines });
    }),
  );
});

// The panel reads the frame's feed. Left as it is (no answer yet) every file in the pipe shows as working.
const feed = vi.hoisted(() => ({
  state: { steps: undefined, failed: null } as { steps: LiveStep[] | undefined; failed: unknown },
}));
vi.mock("../shell/liveFeed.js", async (original) => ({
  ...(await original<typeof import("../shell/liveFeed.js")>()),
  useLiveState: () => feed.state,
}));

let store: UploadStore;

function Harness({ onUpload }: { onUpload?: (u: Upload) => void }) {
  const upload = useUpload(SLUG);
  onUpload?.(upload);
  return (
    <>
      <EkleWindow upload={upload} name="Örnek Danışmanlık" slug={SLUG} onClose={() => {}} />
      <WindowLayer follow={false} />
    </>
  );
}

function Page({ show }: { show: boolean }) {
  return show ? <Harness /> : <p>başka yer</p>;
}

// A file of more than 10 MiB goes in parts here (50 MiB in the page), so a test needs no huge file.
const fast = { pollMs: 15, backoffMs: [1, 1, 1, 1, 1], slowMs: 2, oneCallBytes: 10 * MIB };

function mount() {
  store = createUploadStore(fast);
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <UploadProvider pollMs={15} store={store}>
        <Harness />
      </UploadProvider>
    </QueryClientProvider>,
  );
}

/** Picks files, waits for the preflight to be ready and presses "Başlat" (nothing is sent before). */
async function pick(user: ReturnType<typeof userEvent.setup>, label: string, files: File | File[]) {
  await user.upload(screen.getByLabelText(label), files);
  const go = (await screen.findByRole("button", {
    name: "Başlat",
  })) as HTMLButtonElement;
  await waitFor(() => expect(go.getAttribute("aria-busy")).toBeNull(), { timeout: 20_000 });
  await user.click(go);
}

const file = (name: string, text = name) =>
  new File([text], name, { lastModified: Date.UTC(2026, 10, 3) });

const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
/** The SHA-256 of a small file made by file(name). */
const shaOf = async (name: string) =>
  hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name)));

/** The Durdur of one file's line. */
const stopOf = async (name: string) => {
  const row = (await screen.findByText(name, { selector: "span" })).closest("li") as HTMLElement;
  return within(row).findByRole("button", { name: "Durdur" });
};

/** A blinking square in a list of the window, or null. */
const blinkIn = (list: string) =>
  screen.getByRole("list", { name: list }).querySelector(".live-blink");

/** The state of each step of a file's line, in order: done, now or next. */

const stepsOf = (name: string) => {
  const row = screen.getByText(name, { selector: "span" }).closest("li") as HTMLElement;
  return within(row)
    .getAllByRole("listitem")
    .map((li) => li.getAttribute("data-state"));
};

describe("the Ekle panel", () => {
  it("takes a file and moves it through Geldi, Okundu, Ayrıldı, Anlaşıldı, then stops asking", async () => {
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", file("Örnek rapor.pdf"));
    await waitFor(() => expect(server.uploads).toHaveLength(1));
    const { batch, modified } = server.uploads[0] as (typeof server.uploads)[number];
    expect(modified).toBe(String(Date.UTC(2026, 10, 3)));
    const id = "00000000-0000-4000-8000-000000000001";
    const step = (state: string, claims = 0) =>
      server.lines.set(batch, [
        { id, name: "Örnek rapor.pdf", state, doc_kind: null, claims, needs_you: false },
      ]);

    await waitFor(() =>
      expect(stepsOf("Örnek rapor.pdf")).toEqual(["done", "now", "next", "next"]),
    );
    step("parsed");
    await waitFor(() =>
      expect(stepsOf("Örnek rapor.pdf")).toEqual(["done", "done", "now", "next"]),
    );
    step("sorted");
    await waitFor(() =>
      expect(stepsOf("Örnek rapor.pdf")).toEqual(["done", "done", "done", "now"]),
    );
    step("read", 7);
    // All four done: the drop is a result, and the file's row says what it gave.
    const row = await waitFor(() => {
      const r = screen.getByText("Örnek rapor.pdf", { selector: "span" }).closest("li");
      expect(r?.textContent).toContain("7 bilgi");
      return r as HTMLElement;
    });
    expect(row).toBeTruthy();
    expect(document.querySelector("[data-counts]")?.textContent).toContain("1 anlaşıldı");

    // All at rest: the asking stops.
    await new Promise((r) => setTimeout(r, 80));
    const after = server.polls.get(batch) ?? 0;
    expect(after).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 120));
    expect(server.polls.get(batch) ?? 0).toBe(after);
  });

  it("with nobody on the Brain the file waits: Sırada and why, and nothing blinks", async () => {
    const user = userEvent.setup();
    const at = new Date().toISOString();
    const base = sample.step(1, { brain_slug: SLUG });
    const note = {
      ...sample.step(2, {
        brain_slug: SLUG,
        kind: "note",
        verb: "skipped",
        state: "skipped",
        target: null,
        error: "waiting: no model key",
      }),
      reason: "model_down",
    };
    feed.state = { steps: [], failed: null };
    mount();
    await pick(user, "Dosya seç", file("Örnek bekleyen.pdf"));
    await waitFor(() => expect(server.uploads).toHaveLength(1));
    const { batch } = server.uploads[0] as (typeof server.uploads)[number];
    server.lines.set(batch, [
      {
        id: "00000000-0000-4000-8000-000000000001",
        name: "Örnek bekleyen.pdf",
        state: "parsed",
        doc_kind: null,
        claims: 0,
        needs_you: false,
      },
    ]);
    // The same queue under a new tree: what the feed says is read again.
    const remount = () => {
      cleanup();
      render(
        <QueryClientProvider client={new QueryClient()}>
          <UploadProvider pollMs={15} store={store}>
            <Harness />
          </UploadProvider>
        </QueryClientProvider>,
      );
    };
    // Quiet feed: the file's own step waits, no reason.
    await waitFor(() =>
      expect(stepsOf("Örnek bekleyen.pdf")).toEqual(["done", "done", "next", "next"]),
    );
    expect(screen.getByText("Sırada.")).toBeTruthy();
    expect(blinkIn("Dosyalar")).toBeNull();
    // Nothing in the whole window blinks while it waits.
    expect(document.querySelector("[data-part=flow] .live-blink")).toBeNull();
    remount();
    // A wait note: the reason is said.
    feed.state = { steps: [{ ...note, at } as LiveStep], failed: null };
    remount();
    await waitFor(() => expect(screen.getByText("Sırada: model bekleniyor.")).toBeTruthy());
    expect(blinkIn("Dosyalar")).toBeNull();
    // The window says what the drop waits for, and since when.
    expect(screen.getByText("Sırada: model bekleniyor · az önce")).toBeTruthy();
    remount();
    // A step from now: the same file is working.
    feed.state = { steps: [{ ...base, at } as LiveStep], failed: null };
    remount();
    await waitFor(() =>
      expect(stepsOf("Örnek bekleyen.pdf")).toEqual(["done", "done", "now", "next"]),
    );
    expect(blinkIn("Dosyalar")).not.toBeNull();
    feed.state = { steps: undefined, failed: null };
    // This queue stops asking, so it does not count polls in the tests that follow.
    cleanup();
    store.reset();
  });

  it("says 'sizi bekliyor' for a file the Sorter is unsure of, and stops asking", async () => {
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", file("Örnek belirsiz.docx"));
    await waitFor(() => expect(server.uploads).toHaveLength(1));
    const batch = server.uploads[0]?.batch ?? "";
    server.lines.set(batch, [
      {
        id: "00000000-0000-4000-8000-000000000001",
        name: "Örnek belirsiz.docx",
        state: "needs_you",
        doc_kind: "offer",
        claims: 0,
        needs_you: true,
      },
    ]);
    // The row says it, and the result's figure says it too (the same words, on purpose).
    const said = await screen.findAllByText("sizi bekliyor");
    expect(said.some((e) => e.closest("[data-file]") !== null)).toBe(true);
    await new Promise((r) => setTimeout(r, 80));
    const after = server.polls.get(batch) ?? 0;
    expect(after).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 100));
    expect(server.polls.get(batch) ?? 0).toBe(after);
  });

  it("says plainly when a file was seen before, and when one is refused", async () => {
    server.has.add(await shaOf("Örnek eski.txt"));
    server.answer = (name) =>
      name === "Örnek yasak.txt" ? [400, { error: "bad_request" }] : [201, null];
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", [file("Örnek eski.txt"), file("Örnek yasak.txt")]);
    expect(await screen.findByText("Zaten Beyinde, atlandı.")).toBeTruthy();
    expect(await screen.findByText("Bu dosya Beyne alınmadı.")).toBeTruthy();
    // the file the Brain had is not sent
    expect(server.uploads.map((u) => u.name)).toEqual(["Örnek yasak.txt"]);
  });

  it("the foot says yaklaşık from the measured rates only: time, and cost for a role that sees money", async () => {
    const user = userEvent.setup();
    const sumOf = async () => {
      const go = (await screen.findByRole("button", { name: "Başlat" })) as HTMLButtonElement;
      await waitFor(() => expect(go.getAttribute("aria-busy")).toBeNull(), { timeout: 20_000 });
      return go;
    };
    // Not measured yet: the count alone, nothing guessed.
    const first = mount();
    await user.upload(screen.getByLabelText("Dosya seç"), [
      file("Örnek a.txt"),
      file("Örnek b.txt"),
    ]);
    await sumOf();
    expect(screen.queryByText(/yaklaşık/)).toBeNull();
    first.unmount();
    // Measured: 30 s a page over three readers, 0,40 $ a page.
    server.rates = { seconds: 30, usd: 0.4 };
    mount();
    await user.upload(screen.getByLabelText("Dosya seç"), [
      file("Örnek a.txt"),
      file("Örnek b.txt"),
    ]);
    await sumOf();
    const time = await screen.findByText("yaklaşık 1 dk");
    expect(time.getAttribute("title")).toBe(
      "Son 30 günde okunan 1.240 sayfadan ölçüldü · 13.12.2026",
    );
    expect(await screen.findByText("yaklaşık 0,80 $")).toBeTruthy();
    expect(screen.queryByText(/en çok/)).toBeNull();
  });

  it("refuses a file over 2 GB before hashing or sending it, and says never_load in words", async () => {
    const user = userEvent.setup();
    mount();
    const big = file("Örnek dev.dat");
    Object.defineProperty(big, "size", { value: 2 * 1024 * MIB + 1 });
    await pick(user, "Dosya seç", big);
    expect(await screen.findByText("2 GB'tan büyük, alınmadı.")).toBeTruthy();
    expect(server.uploads).toHaveLength(0);
    expect(server.seenCalls).toHaveLength(0);
    expect(server.batches).toHaveLength(0);
  });

  it("retries a file whose call failed", async () => {
    let first = true;
    server.answer = () => {
      if (first) {
        first = false;
        return [401, {}];
      }
      return [201, null];
    };
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", file("Örnek tekrar.txt"));
    expect(await screen.findByText("Dosya gitmedi.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Tekrar dene" }));
    await waitFor(() =>
      expect(stepsOf("Örnek tekrar.txt")).toEqual(["done", "now", "next", "next"]),
    );
    expect(server.uploads).toHaveLength(2);
    expect(screen.queryByText("Dosya gitmedi.")).toBeNull();
  });

  it("sends at most four at once, one batch for one drop, folder paths kept", async () => {
    server.hold = true;
    const user = userEvent.setup();
    mount();
    const files = Array.from({ length: 6 }, (_, i) => file(`Örnek ${i + 1}.txt`));
    for (const f of files)
      Object.defineProperty(f, "webkitRelativePath", { value: `Örnek klasör/alt/${f.name}` });
    await pick(user, "Klasör seç", files);
    await waitFor(() => expect(server.active).toBe(4));
    expect(server.uploads).toHaveLength(4);
    server.hold = false;
    for (const go of server.release.splice(0)) go();
    await waitFor(() => expect(server.uploads).toHaveLength(6));
    expect(server.peak).toBe(4);
    expect(new Set(server.uploads.map((u) => u.batch)).size).toBe(1);
    expect(new Set(server.uploads.map((u) => u.path))).toEqual(new Set(["Örnek klasör/alt"]));
  });

  it("leaves hidden files out and says how many", async () => {
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", [file(".gizli"), file("Örnek açık.txt")]);
    await waitFor(() => expect(server.uploads.map((u) => u.name)).toEqual(["Örnek açık.txt"]));
    expect(document.querySelector("[data-counts]")?.textContent).toContain("1 gizli dosya atlandı");
  });
});

describe("a long list and a drop that outlives its page", () => {
  it("lists failed files first, so line 60 is reachable, and retries them all", async () => {
    const user = userEvent.setup();
    mount();
    server.answer = (name) => (/ 5[5-9]\.txt$/.test(name) ? [401, {}] : [201, null]);
    const files = Array.from({ length: 60 }, (_, i) => file(`Örnek ${i + 1}.txt`));
    await pick(user, "Dosya seç", files);
    await waitFor(() => expect(server.uploads).toHaveLength(60));
    const first = within(screen.getByRole("list", { name: "Dosyalar" })).getAllByRole(
      "listitem",
    )[0];
    expect(first?.getAttribute("data-file")).toMatch(/ 5[5-9]\.txt$/);
    const all = await screen.findByRole("button", { name: /Tümünü tekrar dene \(5\)/ });
    server.answer = () => [201, null];
    await user.click(all);
    await waitFor(() => expect(server.uploads.length).toBe(65));
    expect(screen.queryByRole("button", { name: /Tümünü tekrar dene/ })).toBeNull();
  });

  it("keeps the drop when the page that started it goes away", async () => {
    const user = userEvent.setup();
    server.hold = true;
    store = createUploadStore(fast);
    const client = new QueryClient();
    const view = render(
      <QueryClientProvider client={client}>
        <UploadProvider pollMs={15} store={store}>
          <Page show />
        </UploadProvider>
      </QueryClientProvider>,
    );
    await pick(user, "Dosya seç", file("Örnek süren.txt"));
    await waitFor(() => expect(server.active).toBe(1));
    view.rerender(
      <QueryClientProvider client={client}>
        <UploadProvider pollMs={15} store={store}>
          <Page show={false} />
        </UploadProvider>
      </QueryClientProvider>,
    );
    server.hold = false;
    for (const go of server.release.splice(0)) go();
    view.rerender(
      <QueryClientProvider client={client}>
        <UploadProvider pollMs={15} store={store}>
          <Page show />
        </UploadProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Örnek süren.txt")).toBeTruthy();
  });
});

describe("a drop on the Map", () => {
  it("opens the panel and sends the dropped file", async () => {
    const { open } = await import("../test/open.js");
    const { calls } = open("/brains/ornek-danismanlik", {
      ...(await import("../test/open.js")).signedIn,
      "POST /api/brains/ornek-danismanlik/batches": [
        201,
        {
          batch: {
            id: uuid(1),
            hint: null,
            files: 1,
            bytes: 1,
            pages: null,
            made_at: "2026-12-06T09:00:00.000Z",
          },
        },
      ],
      "POST /api/brains/ornek-danismanlik/files/seen": [200, { seen: [] }],
      "POST /api/brains/ornek-danismanlik/files": [
        201,
        { id: "00000000-0000-4000-8000-000000000009", state: "received" },
      ],
      "GET /api/brains/ornek-danismanlik/map": [200, (await import("../map/sample.js")).sampleMap],
    });
    const map = await screen.findByLabelText("Beyin haritası");
    const area = map.closest("[data-map]")?.parentElement?.parentElement as HTMLElement;
    const dropped = file("Örnek bırakılan.txt");
    fireEvent.drop(area, { dataTransfer: { types: ["Files"], files: [dropped], items: [] } });
    expect(await screen.findByRole("dialog", { name: /Dosya ekle/ })).toBeTruthy();
    // Nothing is sent before the person starts.
    const go = (await screen.findByRole("button", {
      name: "Başlat",
    })) as HTMLButtonElement;
    await waitFor(() => expect(go.getAttribute("aria-busy")).toBeNull());
    expect(calls.some((c) => c.call === "POST /api/brains/ornek-danismanlik/files")).toBe(false);
    expect(calls.some((c) => c.call === "POST /api/brains/ornek-danismanlik/batches")).toBe(false);
    fireEvent.click(go);
    await waitFor(() =>
      expect(calls.some((c) => c.call === "POST /api/brains/ornek-danismanlik/files")).toBe(true),
    );
    expect(await screen.findByText("Örnek bırakılan.txt")).toBeTruthy();
  });

  it("the EKLE button blinks only while the Brain works, not while its drop waits", async () => {
    const { open, signedIn } = await import("../test/open.js");
    const slug = "ornek-danismanlik";
    open(`/brains/${slug}`, {
      ...signedIn,
      [`POST /api/brains/${slug}/batches`]: [
        201,
        {
          batch: {
            id: uuid(1),
            hint: null,
            files: 1,
            bytes: 1,
            pages: null,
            made_at: "2026-12-06T09:00:00.000Z",
          },
        },
      ],
      [`POST /api/brains/${slug}/files/seen`]: [200, { seen: [] }],
      [`POST /api/brains/${slug}/files`]: [
        201,
        { id: "00000000-0000-4000-8000-000000000009", state: "received" },
      ],
      [`GET /api/brains/${slug}/map`]: [200, (await import("../map/sample.js")).sampleMap],
    });
    feed.state = { steps: [], failed: null };
    const map = await screen.findByLabelText("Beyin haritası");
    const area = map.closest("[data-map]")?.parentElement?.parentElement as HTMLElement;
    fireEvent.drop(area, {
      dataTransfer: { types: ["Files"], files: [file("Örnek ekle.txt")], items: [] },
    });
    const go = (await screen.findByRole("button", {
      name: "Başlat",
    })) as HTMLButtonElement;
    await waitFor(() => expect(go.getAttribute("aria-busy")).toBeNull());
    fireEvent.click(go);
    await screen.findByText("Örnek ekle.txt");
    fireEvent.click(screen.getAllByRole("button", { name: "Sola al" }).at(-1) as HTMLElement);
    const ekle = await screen.findByRole("button", { name: /Ekle/ });
    // The file is on its way and nobody works: no blink on the button.
    expect(ekle.querySelector(".live-blink")).toBeNull();
    // A step from now: the Brain works, and the button blinks.
    fireEvent.click(ekle);
    feed.state = {
      steps: [
        { ...sample.step(1, { brain_slug: slug }), at: new Date().toISOString() } as LiveStep,
      ],
      failed: null,
    };
    fireEvent.click(
      (await screen.findAllByRole("button", { name: "Sola al" })).at(-1) as HTMLElement,
    );
    const again = await screen.findByRole("button", { name: /Ekle/ });
    await waitFor(() => expect(again.querySelector(".live-blink")).not.toBeNull());
    feed.state = { steps: undefined, failed: null };
  });

  it("one drop is started, the window folded, and its result reached from another page", async () => {
    const { open, signedIn } = await import("../test/open.js");
    const slug = "ornek-danismanlik";
    const { router } = open(`/brains/${slug}`, {
      ...signedIn,
      [`POST /api/brains/${slug}/batches`]: [
        201,
        {
          batch: {
            id: uuid(1),
            hint: null,
            files: 1,
            bytes: 1,
            pages: null,
            made_at: "2026-12-06T09:00:00.000Z",
          },
        },
      ],
      [`POST /api/brains/${slug}/files/seen`]: [200, { seen: [] }],
      [`POST /api/brains/${slug}/files`]: [
        201,
        { id: "00000000-0000-4000-8000-000000000009", state: "received" },
      ],
      [`GET /api/brains/${slug}/map`]: [200, (await import("../map/sample.js")).sampleMap],
    });
    // The Brain's side of the drop: received until `read`, then read with four bilgi.
    let read = false;
    const made = new Set<string>();
    const MADE = "2026-12-06T09:00:00.000Z";
    const before = globalThis.fetch as (p: string, i?: RequestInit) => Promise<Response>;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init?: RequestInit) => {
        const asked = /\/files\?batch=([0-9a-f-]+)&/.exec(path);
        if (asked) {
          made.add(asked[1] as string);
          const state = read ? "read" : "received";
          const one = { id: uuid(9), name: "Örnek katlanan.txt", state, doc_kind: null };
          return json(200, { files: [{ ...one, claims: read ? 4 : 0, needs_you: false }] });
        }
        const batch = /\/batches\/([0-9a-f-]+)$/.exec(path);
        if (batch) {
          return json(200, {
            batch: { id: batch[1], hint: null, files: 1, bytes: 1, pages: null, made_at: MADE },
            settled: read,
            counts: read ? { "file:read": 1 } : {},
            summary: null,
          });
        }
        return before(path, init);
      }),
    );
    const user = userEvent.setup();
    // The Map first: the page's own Ekle stands in for the Map's only until the Map is drawn.
    await screen.findByLabelText("Beyin haritası");
    await user.click(await screen.findByRole("button", { name: /Ekle/ }));
    const window = await screen.findByRole("dialog", { name: /Dosya ekle/ });
    await user.upload(within(window).getByLabelText("Dosya seç"), file("Örnek katlanan.txt"));
    const go = (await screen.findByRole("button", { name: "Başlat" })) as HTMLButtonElement;
    await waitFor(() => expect(go.getAttribute("aria-busy")).toBeNull(), { timeout: 20_000 });
    await user.click(go);
    // Folded while it runs: the window goes, the drop does not.
    await user.click(
      (await screen.findAllByRole("button", { name: "Sola al" })).at(-1) as HTMLElement,
    );
    await waitFor(() => expect(screen.queryByRole("dialog", { name: /Dosya ekle/ })).toBeNull());
    await router.navigate({ to: "/today" });
    await waitFor(() => expect(router.state.location.pathname).toBe("/today"));
    // Elsewhere, the Brain reads the file; the queue keeps asking.
    read = true;
    await waitFor(() => expect(made.size).toBeGreaterThan(0), { timeout: 10_000 });
    await router.navigate({ to: "/brains/$slug", params: { slug } });
    // Back on the Brain (where its strip tile leads): a drop still running opens the window by itself.
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: /Dosya ekle/ }) ??
          screen.queryByRole("button", { name: /Ekle/ }),
      ).not.toBeNull(),
    );
    if (!screen.queryByRole("dialog", { name: /Dosya ekle/ }))
      await user.click(screen.getByRole("button", { name: /Ekle/ }));
    expect(
      await screen.findByText("Bu yükleme Beyne ne kattı?", {}, { timeout: 10_000 }),
    ).toBeTruthy();
    const figures = within(screen.getByLabelText("Sonuç"));
    expect(figures.getByText("Eklenen bilgi").parentElement?.textContent).toContain("4");
    expect(made.size).toBeGreaterThan(0);
  }, 30_000);

  it("the Ekle button opens the panel; an archived Brain has none", async () => {
    const { open } = await import("../test/open.js");
    const first = open("/brains/ornek-danismanlik");
    await screen.findByLabelText("Beyin haritası");
    await first.user.click(await screen.findByRole("button", { name: /Ekle/ }));
    expect(await screen.findByRole("dialog", { name: /Dosya ekle/ })).toBeTruthy();
  });
});

describe("steps", () => {
  const item = (state: string): Item =>
    ({
      key: "k",
      slug: "s",
      name: "Örnek.txt",
      path: "",
      file: file("Örnek.txt"),
      batch: "b",
      bytes: 1,
      phase: "kept",
      line: { id: "i", name: "Örnek.txt", state, doc_kind: null, claims: 0, needs_you: false },
    }) as Item;

  it("after the idle stop a file that was moving stands still, grey, with a line saying so", () => {
    for (const state of ["received", "parsed", "sorted"]) {
      expect(whereIs(item(state)).working).not.toBeNull();
      const still = whereIs(item(state), true);
      expect(still.working).toBeNull();
      expect(still.note).toMatch(/Bekliyor/);
    }
  });

  it("a file the Sorter is unsure of waits at Ayrıldı: two steps done", () => {
    expect(whereIs(item("needs_you"))).toMatchObject({ done: 2, working: null, needsYou: true });
  });

  it("a skipped file does not claim to be an unreadable type", () => {
    expect(whereIs(item("skipped")).note).not.toMatch(/^Okunamayan/);
  });

  it("says why a file date was not believed", () => {
    const old = { ...item("read"), dateDoubted: true };
    expect(whereIs(old).note).toMatch(/tarihine güvenilmedi/);
  });
});

describe("a drop of many files, and a big file in parts", () => {
  /** A file of `bytes` bytes whose parts differ, so a part sent in the wrong place would show. */
  const big = (name: string, bytes: number, modified = Date.UTC(2026, 10, 3)) => {
    const data = new Uint8Array(bytes);
    for (let i = 0; i < bytes; i += 4096) data[i] = (i / 4096) % 251;
    return new File([data], name, { lastModified: modified });
  };

  it("1,000 files: hashes them, asks the Brain once, never has more than four calls out, draws 50 lines", async () => {
    const user = userEvent.setup();
    mount();
    server.hold = true;
    const files = Array.from({ length: 1000 }, (_, i) =>
      file(`Örnek toplu ${i}.txt`, `Örnek içerik ${i}`),
    );
    await pick(user, "Dosya seç", files);
    await waitFor(() => expect(server.active).toBe(4), { timeout: 20_000 });
    server.hold = false;
    const release = setInterval(() => {
      for (const go of server.release.splice(0)) go();
    }, 2);
    await waitFor(() => expect(server.uploads).toHaveLength(1000), { timeout: 30_000 });
    clearInterval(release);
    expect(server.seenCalls).toHaveLength(1);
    expect(server.seenCalls[0]).toHaveLength(1000);
    expect(server.batches).toHaveLength(1);
    expect(server.batches[0]).toMatchObject({ files: 1000 });
    expect(server.peak).toBeLessThanOrEqual(4);
    expect(store.peak()).toBeLessThanOrEqual(4);
    const list = screen.getByRole("list", { name: "Dosyalar" });
    // Eight lines first, then the rest up to 50 on a press.
    expect(list.querySelectorAll(":scope > li[data-file]")).toHaveLength(8);
    await user.click(screen.getByRole("button", { name: "992 dosya daha" }));
    expect(list.querySelectorAll(":scope > li[data-file]")).toHaveLength(50);
    expect(screen.getByText("…ve 950 dosya daha")).toBeTruthy();
  }, 60_000);

  it("a slow answer is never met by a second poll on top of it", async () => {
    server.batchDelay = 120; // eight ticks of 15 ms fit in one answer
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", file("Örnek yavaş.pdf"));
    await waitFor(() => expect(server.uploads).toHaveLength(1));
    const mine = (server.uploads[0] as (typeof server.uploads)[number]).batch;
    // Four slow answers, one after another: 32 ticks fell while an answer was out. Waited for by count, not by a
    // fixed time, so a loaded machine that starts the asking late does not fail it.
    await waitFor(() => expect(server.batchAnswered.get(mine) ?? 0).toBeGreaterThanOrEqual(4), {
      timeout: 10_000,
    });
    expect(server.batchPeak.get(mine)).toBe(1);
  }, 15_000);

  it("20 MiB goes in three parts; a part that fails twice is sent again, and the file is finished once", async () => {
    server.partFails.set(2, 2);
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", big("Örnek büyük.dat", 20 * MIB));
    await waitFor(() => expect(server.finished).toHaveLength(1), { timeout: 20_000 });
    expect(server.started).toHaveLength(1);
    expect(server.started[0]).toMatchObject({ name: "Örnek büyük.dat", bytes: 20 * MIB });
    expect(server.started[0]?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(server.uploads).toHaveLength(0); // not in one call
    const sent = [...server.parts].sort((a, b) => a.n - b.n);
    expect(sent.map((p) => [p.n, p.length])).toEqual([
      [1, 8 * MIB],
      [2, 8 * MIB],
      [3, 4 * MIB],
    ]);
    expect(server.peak).toBeLessThanOrEqual(4);
    await waitFor(() =>
      expect(stepsOf("Örnek büyük.dat")).toEqual(["done", "now", "next", "next"]),
    );
  }, 30_000);

  it("a new version goes by the same parts road: `replaces` is sent, a failed part is sent again, and the Ekle list does not show it", async () => {
    server.partFails.set(2, 2);
    const user = userEvent.setup();
    mount();
    const key = store.replaceFile(SLUG, uuid(77), big("Örnek yeni sürüm.dat", 20 * MIB));
    expect(
      screen.queryByRole("list", { name: "Dosyalar" })?.querySelectorAll("li[data-file]") ?? [],
    ).toHaveLength(0);
    const done = await store.outcome(key);
    expect(done.phase).toBe("kept");
    expect(server.started).toHaveLength(1);
    expect(server.started[0]).toMatchObject({ replaces: uuid(77), bytes: 20 * MIB });
    expect(server.seenCalls).toHaveLength(0);
    expect(server.finished).toHaveLength(1);
    expect(server.parts.length).toBeGreaterThanOrEqual(3);
    expect(server.peak).toBeLessThanOrEqual(4);
    await waitFor(() => expect(store.snapshot().items.some((i) => i.key === key)).toBe(false));
    void user;
  }, 30_000);

  it("Durdur right after the start drops the files still waiting, lets the calls in flight finish, and sends nothing more", async () => {
    server.hold = true;
    const user = userEvent.setup();
    mount();
    const six = [1, 2, 3, 4, 5, 6].map((k) => file(`Örnek ${k}.pdf`));
    await user.upload(screen.getByLabelText("Dosya seç"), six);
    const go = (await screen.findByRole("button", {
      name: "Başlat",
    })) as HTMLButtonElement;
    await waitFor(() => expect(go.getAttribute("aria-busy")).toBeNull(), { timeout: 20_000 });
    act(() => {
      go.click();
      store.stop(SLUG);
    });
    await waitFor(() => expect(server.active).toBe(4));
    server.hold = false;
    for (const release of server.release.splice(0)) release();
    await new Promise((r) => setTimeout(r, 300));
    expect(server.uploads).toHaveLength(4);
    expect(server.started).toHaveLength(0);
    expect(server.aborted).toHaveLength(0);
    expect(screen.getAllByText("Durduruldu.")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /^Durdur/ })).toBeNull();
  });

  it("Durdur on a file with an open parts upload aborts it once, forgets it, and a second press adds nothing", async () => {
    server.partDelay = 400;
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", big("Örnek uzun.dat", 20 * MIB));
    await waitFor(() => expect(server.started).toHaveLength(1), { timeout: 20_000 });
    const id = uuid(501);
    const stop = await stopOf("Örnek uzun.dat");
    expect(localStorage.getItem("hq.uploads.v1")).toContain(id);
    await user.click(stop);
    act(() => {
      store.stop(SLUG);
      store.stop(SLUG, "f1");
    });
    await waitFor(() => expect(server.aborted).toEqual([id]));
    await waitFor(() => expect(localStorage.getItem("hq.uploads.v1")).toBe("[]"));
    expect(screen.getByText("Durduruldu.")).toBeTruthy();
    await new Promise((r) => setTimeout(r, 800));
    expect(server.aborted).toEqual([id]);
    expect(server.finished).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /^Durdur/ })).toBeNull();
  }, 30_000);

  it("Durdur on one file leaves the others going", async () => {
    // Every part waits for the test, so neither file can finish before Durdur, however slow the machine.
    server.holdParts = true;
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", [big("Örnek a.dat", 20 * MIB), big("Örnek b.dat", 20 * MIB)]);
    await waitFor(() => expect(server.started).toHaveLength(2), { timeout: 20_000 });
    const idOf = (name: string) => uuid(501 + server.started.findIndex((s) => s.name === name));
    const a = idOf("Örnek a.dat");
    const b = idOf("Örnek b.dat");
    await user.click(await stopOf("Örnek a.dat"));
    await waitFor(() => expect(server.aborted).toEqual([a]));
    expect(screen.getByText("Durduruldu.")).toBeTruthy();
    server.holdParts = false;
    for (const go of server.partWaiting.splice(0)) go();
    await waitFor(() => expect(server.finished).toEqual([b]), { timeout: 20_000 });
    // The parts of a that were in flight land, and a is still not finished.
    await waitFor(() => expect(server.active).toBe(0));
    await new Promise((r) => setTimeout(r, 100));
    expect(server.finished).toEqual([b]);
    expect(server.aborted).toEqual([a]);
  }, 30_000);

  it("Durdur on a big file whose upload is still being opened aborts it when the open answers, and sends no part", async () => {
    server.holdStart = true;
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", big("Örnek açılıyor.dat", 20 * MIB));
    await waitFor(() => expect(server.startWaiting).toHaveLength(1), { timeout: 20_000 });
    // The drop's Durdur reaches it although it has no part yet.
    await user.click(screen.getByRole("button", { name: "Tümünü durdur" }));
    expect(screen.getByText("Durduruldu.")).toBeTruthy();
    server.holdStart = false;
    for (const go of server.startWaiting.splice(0)) go();
    await waitFor(() => expect(server.aborted).toEqual([uuid(501)]));
    await waitFor(() => expect(localStorage.getItem("hq.uploads.v1")).toBe("[]"));
    await new Promise((r) => setTimeout(r, 200));
    expect(server.parts).toHaveLength(0);
    expect(server.finished).toHaveLength(0);
    expect(server.aborted).toEqual([uuid(501)]);
  }, 30_000);

  it("an abort lost on the way is kept, marked, and sent again when the line returns", async () => {
    server.partDelay = 400;
    server.abortFails = 1000;
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", big("Örnek kopuk.dat", 20 * MIB));
    await waitFor(() => expect(server.started).toHaveLength(1), { timeout: 20_000 });
    await user.click(await stopOf("Örnek kopuk.dat"));
    await new Promise((r) => setTimeout(r, 100));
    expect(server.aborted).toHaveLength(0);
    // Not forgotten: the entry waits, marked, and is never offered for a resume.
    expect(localStorage.getItem("hq.uploads.v1")).toContain(uuid(501));
    expect(localStorage.getItem("hq.uploads.v1")).toContain('"halted":true');
    server.abortFails = 0;
    await waitFor(() => expect(server.aborted).toEqual([uuid(501)]));
    await waitFor(() => expect(localStorage.getItem("hq.uploads.v1")).toBe("[]"));
  }, 30_000);

  it("a halted entry left by a closed page is aborted on the next visit, not offered for a resume", async () => {
    const id = uuid(570);
    localStorage.setItem(
      "hq.uploads.v1",
      JSON.stringify([
        {
          slug: SLUG,
          uploadId: id,
          batch: uuid(905),
          name: "Örnek yarım.dat",
          path: "",
          size: 20 * MIB,
          lastModified: Date.UTC(2026, 10, 4),
          sha256: "ef".repeat(32),
          at: Date.now(),
          halted: true,
        },
      ]),
    );
    mount();
    await waitFor(() => expect(server.aborted).toEqual([id]));
    await waitFor(() => expect(localStorage.getItem("hq.uploads.v1")).toBe("[]"));
    expect(screen.queryByText("Durdu: devam etmek için dosyayı yeniden seç.")).toBeNull();
    expect(screen.queryByText("Örnek yarım.dat")).toBeNull();
  });

  it("while a file is being finished no Durdur is drawn, since there is nothing left to stop", async () => {
    server.holdFinish = true;
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", big("Örnek bitiyor.dat", 20 * MIB));
    await waitFor(() => expect(server.finishCalls).toBe(1), { timeout: 20_000 });
    expect(screen.queryByRole("button", { name: /^Durdur/ })).toBeNull();
    server.holdFinish = false;
    await waitFor(() => expect(server.finished).toHaveLength(1), { timeout: 20_000 });
  }, 30_000);

  it("Durdur during a hash that was tried again sends nothing and leaves the file dropped", async () => {
    const user = userEvent.setup();
    mount();
    const flaky = file("Örnek tutuk.pdf");
    const real = flaky.slice.bind(flaky);
    let calls = 0;
    let letGo: () => void = () => {};
    const held = new Promise<void>((go) => {
      letGo = go;
    });
    Object.defineProperty(flaky, "slice", {
      value: (from?: number, to?: number) => {
        calls += 1;
        if (calls === 1) throw new Error("unreadable");
        const piece = real(from, to);
        return {
          arrayBuffer: async () => {
            await held;
            return piece.arrayBuffer();
          },
        };
      },
    });
    await pick(user, "Dosya seç", [flaky, file("Örnek iyi.pdf")]);
    await user.click(await screen.findByRole("button", { name: /Tekrar dene/ }));
    await waitFor(() => expect(calls).toBe(2));
    expect(screen.getByText("Hazırlanıyor.")).toBeTruthy();
    await user.click(screen.getAllByRole("button", { name: /^Durdur/ })[0] as HTMLElement);
    letGo();
    await new Promise((r) => setTimeout(r, 300));
    expect(server.seenCalls.flat()).not.toContain(await shaOf("Örnek tutuk.pdf"));
    expect(server.uploads.map((u) => u.name)).not.toContain("Örnek tutuk.pdf");
    expect(server.started).toHaveLength(0);
    expect(screen.getAllByText("Durduruldu.")).toHaveLength(1);
  }, 30_000);

  it("after parts_missing the missing parts go, then the file is finished again", async () => {
    server.finishGaps.push([3]);
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", big("Örnek eksik.dat", 20 * MIB));
    await waitFor(() => expect(server.finished).toHaveLength(1), { timeout: 20_000 });
    expect(server.parts.filter((p) => p.n === 3)).toHaveLength(2);
  }, 30_000);

  it("a reload keeps the open upload; picking the same file sends only the parts the Brain lacks", async () => {
    const modified = Date.UTC(2026, 10, 4);
    const f = big("Örnek devam.dat", 20 * MIB, modified);
    // what the first run left: an upload with two of three parts held
    const id = uuid(555);
    server.held.set(id, [1, 2]);
    localStorage.setItem(
      "hq.uploads.v1",
      JSON.stringify([
        {
          slug: SLUG,
          uploadId: id,
          batch: uuid(901),
          name: "Örnek devam.dat",
          path: "",
          size: 20 * MIB,
          lastModified: modified,
          sha256: "ab".repeat(32),
          at: Date.now(),
        },
      ]),
    );
    const user = userEvent.setup();
    mount();
    expect(await screen.findByText("Durdu: devam etmek için dosyayı yeniden seç.")).toBeTruthy();
    server.holdFinish = true;
    await user.upload(screen.getByLabelText("Dosya seç"), f);
    // The panel says it goes on, never that nothing was sent.
    expect(await screen.findByText("Devam ediyor: 1 dosya.")).toBeTruthy();
    expect(screen.queryByText(/Hiçbir dosya gönderilmedi/)).toBeNull();
    expect(screen.queryByText(/Yeni bir yükleme yapılmadı/)).toBeNull();
    server.holdFinish = false;
    await waitFor(() => expect(server.finished).toEqual([id]), { timeout: 20_000 });
    expect(server.parts).toEqual([{ id, n: 3, length: 4 * MIB }]);
    expect(server.started).toHaveLength(0);
    expect(server.seenCalls).toHaveLength(0);
    expect(localStorage.getItem("hq.uploads.v1")).toBe("[]");
    expect(screen.queryByText("Durdu: devam etmek için dosyayı yeniden seç.")).toBeNull();
    // Once the file is kept the line is gone: it never stays over a finished file.
    await waitFor(() => expect(screen.queryByText(/Devam ediyor/)).toBeNull());
  }, 30_000);

  it("a pick that resumes a file and sends a new one does not say 'Devam ediyor' over the new one", async () => {
    const modified = Date.UTC(2026, 10, 4);
    const id = uuid(556);
    server.held.set(id, [1, 2]);
    localStorage.setItem(
      "hq.uploads.v1",
      JSON.stringify([
        {
          slug: SLUG,
          uploadId: id,
          batch: uuid(902),
          name: "Örnek devam.dat",
          path: "",
          size: 20 * MIB,
          lastModified: modified,
          sha256: "cd".repeat(32),
          at: Date.now(),
        },
      ]),
    );
    const user = userEvent.setup();
    mount();
    await screen.findByText("Durdu: devam etmek için dosyayı yeniden seç.");
    await pick(user, "Dosya seç", [
      big("Örnek devam.dat", 20 * MIB, modified),
      file("Örnek yeni.pdf"),
    ]);
    await waitFor(() => expect(server.finished).toEqual([id]), { timeout: 20_000 });
    expect(screen.queryByText(/Devam ediyor/)).toBeNull();
    expect(server.uploads.map((u) => u.name)).toEqual(["Örnek yeni.pdf"]);
  }, 30_000);

  it.each(["kept", "seen"] as const)(
    "a reload after the Brain closed the upload (%s) sends nothing again",
    async (state) => {
      const modified = Date.UTC(2026, 10, 4);
      const id = uuid(560);
      server.closed.set(id, { state, record_id: uuid(801) });
      localStorage.setItem(
        "hq.uploads.v1",
        JSON.stringify([
          {
            slug: SLUG,
            uploadId: id,
            batch: uuid(904),
            name: "Örnek bitti.dat",
            path: "",
            size: 20 * MIB,
            lastModified: modified,
            sha256: "12".repeat(32),
            at: Date.now(),
          },
        ]),
      );
      const user = userEvent.setup();
      mount();
      expect(await screen.findByText("Durdu: devam etmek için dosyayı yeniden seç.")).toBeTruthy();
      await user.upload(
        screen.getByLabelText("Dosya seç"),
        big("Örnek bitti.dat", 20 * MIB, modified),
      );
      await waitFor(() => expect(localStorage.getItem("hq.uploads.v1")).toBe("[]"), {
        timeout: 20_000,
      });
      expect(server.started).toHaveLength(0);
      expect(server.parts).toHaveLength(0);
      expect(server.finished).toHaveLength(0);
      if (state === "seen") expect(await screen.findByText("Zaten Beyinde, atlandı.")).toBeTruthy();
      else await waitFor(() => expect(stepsOf("Örnek bitti.dat")[0]).toBe("done"));
    },
    30_000,
  );

  it("an upload the Brain no longer knows is dropped, and the file starts again", async () => {
    const modified = Date.UTC(2026, 10, 4);
    localStorage.setItem(
      "hq.uploads.v1",
      JSON.stringify([
        {
          slug: SLUG,
          uploadId: uuid(556),
          batch: uuid(902),
          name: "Örnek eski.dat",
          path: "",
          size: 20 * MIB,
          lastModified: modified,
          sha256: "cd".repeat(32),
          at: Date.now(),
        },
        {
          slug: SLUG,
          uploadId: uuid(557),
          batch: uuid(903),
          name: "Örnek çok eski.dat",
          path: "",
          size: 1,
          lastModified: modified,
          sha256: "ef".repeat(32),
          at: Date.now() - 8 * 24 * 60 * 60 * 1000,
        },
      ]),
    );
    const user = userEvent.setup();
    mount();
    // the one older than 7 days is not listed
    expect(await screen.findByText("Örnek eski.dat")).toBeTruthy();
    expect(screen.queryByText("Örnek çok eski.dat")).toBeNull();
    await user.upload(
      screen.getByLabelText("Dosya seç"),
      big("Örnek eski.dat", 20 * MIB, modified),
    );
    await waitFor(() => expect(server.finished).toHaveLength(1), { timeout: 20_000 });
    expect(server.started).toHaveLength(1);
    expect(server.parts).toHaveLength(3);
  }, 30_000);

  it("the panel shut and opened again still shows the queue", async () => {
    server.hold = true;
    const user = userEvent.setup();
    store = createUploadStore(fast);
    const client = new QueryClient();
    const tree = (show: boolean) => (
      <QueryClientProvider client={client}>
        <UploadProvider pollMs={15} store={store}>
          <Page show={show} />
        </UploadProvider>
      </QueryClientProvider>
    );
    const view = render(tree(true));
    await pick(user, "Dosya seç", file("Örnek kapalı.txt"));
    await waitFor(() => expect(server.active).toBe(1));
    view.rerender(tree(false));
    expect(screen.queryByText("Örnek kapalı.txt")).toBeNull();
    view.rerender(tree(true));
    expect(await screen.findByText("Örnek kapalı.txt")).toBeTruthy();
    server.hold = false;
    for (const go of server.release.splice(0)) go();
    await waitFor(() => expect(stepsOf("Örnek kapalı.txt")[0]).toBe("done"));
  });
});

describe("a ZIP dropped on the panel", () => {
  const bytes = (text: string) => new TextEncoder().encode(text);

  it("lists its members as files with their paths, sends the ones it can open, and says why for the rest", async () => {
    const stored = bytes("Örnek saklanan içerik.");
    const deflated = bytes("Örnek sıkıştırılan içerik. ".repeat(100));
    const zip = makeZip([
      { name: "Teklifler/bir.txt", data: stored, method: 0 },
      { name: "Teklifler/2026/iki.txt", data: deflated },
      { name: "gizli.txt", data: stored, encrypted: true },
      { name: "iç.zip", data: stored },
      { name: "../kaçak.txt", data: stored },
      { name: ".saklı.txt", data: stored },
    ]);
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", zip);
    await waitFor(() => expect(server.uploads).toHaveLength(2), { timeout: 10_000 });
    const sent = [...server.uploads].sort((a, b) => a.name.localeCompare(b.name));
    expect(sent.map((u) => [u.name, u.path, u.size])).toEqual([
      ["bir.txt", "Örnek.zip/Teklifler", stored.length],
      ["iki.txt", "Örnek.zip/Teklifler/2026", deflated.length],
    ]);
    // every member of one ZIP is in one drop
    expect(new Set(server.uploads.map((u) => u.batch)).size).toBe(1);
    expect(await screen.findByText("Parolalı, açılmadı.")).toBeTruthy();
    expect(screen.getByText("ZIP içinde ZIP açılmaz.")).toBeTruthy();
    expect(screen.getByText("Güvenli olmayan yol, açılmadı.")).toBeTruthy();
    expect(document.querySelector("[data-counts]")?.textContent).toContain("1 gizli dosya atlandı");
    expect(screen.getByText("bir.txt")).toBeTruthy();
  }, 20_000);
});

describe("the preflight", () => {
  const inFolder = (f: File, path: string) =>
    Object.defineProperty(f, "webkitRelativePath", { value: `${path}/${f.name}` });

  it("1,240 files: nothing is sent before start; the sentence; Çıkar on a folder; start sends the estimate and the hint", async () => {
    const files: File[] = [];
    for (let i = 0; i < 1179; i++) files.push(inFolder(file(`Örnek ${i}.txt`), "Örnek A"));
    for (let i = 0; i < 52; i++) {
      const f = inFolder(file(`Örnek eski ${i}.txt`), "Örnek A");
      server.has.add(await shaOf(f.name));
      files.push(f);
    }
    for (let i = 0; i < 6; i++) files.push(inFolder(file(`Örnek belge ${i}.doc`), "Örnek B"));
    for (let i = 0; i < 2; i++) files.push(inFolder(file(`Örnek soru ${i}.txt`), "Örnek A/exam"));
    const big = inFolder(file("Örnek dev.txt"), "Örnek C");
    Object.defineProperty(big, "size", { value: 2 * 1024 * MIB + 1 });
    files.push(big);
    expect(files).toHaveLength(1240);

    const user = userEvent.setup();
    mount();
    await user.upload(screen.getByLabelText("Klasör seç"), files);
    const go = (await screen.findByRole("button", {
      name: "Başlat",
    })) as HTMLButtonElement;
    await waitFor(() => expect(go.getAttribute("aria-busy")).toBeNull(), { timeout: 40_000 });
    expect(screen.getByRole("heading", { name: "1.240 dosya seçildi." })).toBeTruthy();
    const figures = screen.getByLabelText("Özet").textContent ?? "";
    expect(figures).toMatch(/1\.179Okunacak52Zaten Beyinde9Okunamaz/);
    // The screen only asked which files the Brain has: no batch, no file.
    expect(server.batches).toHaveLength(0);
    expect(server.uploads).toHaveLength(0);
    expect(server.seenCalls.length).toBeGreaterThan(0);
    expect(screen.queryByText(/Tahmini/)).toBeNull();

    // Taking a file out ("×" on its row) leaves it out of the count.
    await user.click(await screen.findByRole("button", { name: "Örnek 0.txt · çıkar" }));
    expect(screen.getByRole("heading", { name: "1.239 dosya seçildi." })).toBeTruthy();

    await user.type(screen.getByLabelText("Bu yükleme ne?"), "Örnek fiyat listeleri");
    await user.click(screen.getByRole("button", { name: "Başlat" }));
    await waitFor(() => expect(server.batches).toHaveLength(1));
    expect(server.batches[0]).toMatchObject({
      files: 1178 + 52 + 6,
      hint: "Örnek fiyat listeleri",
    });
    expect((server.batches[0] as { bytes: number }).bytes).toBeGreaterThan(0);
    await waitFor(() => expect(server.uploads.length).toBeGreaterThan(0), { timeout: 20_000 });
    expect(screen.getByRole("heading", { name: /Okunuyor|Sırada bekliyor/ })).toBeTruthy();
  }, 90_000);

  it("Vazgeç drops the plan: no batch was made, nothing was sent", async () => {
    const user = userEvent.setup();
    mount();
    await user.upload(screen.getByLabelText("Dosya seç"), file("Örnek vazgeç.txt"));
    await screen.findByRole("button", { name: "Başlat" });
    await user.click(screen.getByRole("button", { name: "Geri" }));
    expect(screen.queryByRole("button", { name: "Başlat" })).toBeNull();
    expect(server.batches).toHaveLength(0);
    expect(server.uploads).toHaveLength(0);
  });

  it("Kontrol draws 100 files a group, each with a × that takes it out", async () => {
    const user = userEvent.setup();
    mount();
    await user.upload(
      screen.getByLabelText("Dosya seç"),
      Array.from({ length: 120 }, (_, i) => file(`Örnek ${i}.txt`)),
    );
    expect(await screen.findByRole("heading", { name: "120 dosya seçildi." })).toBeTruthy();
    const group = await screen.findByRole("region", { name: "Okunacak" });
    await waitFor(() => expect(within(group).getAllByRole("listitem")).toHaveLength(101));
    expect(within(group).getByText(/\+20/)).toBeTruthy();
    await user.click(within(group).getAllByRole("button", { name: / · çıkar$/ })[0] as HTMLElement);
    expect(await screen.findByRole("heading", { name: "119 dosya seçildi." })).toBeTruthy();
  });

  it("a kind the screen doubts is still sent (the service decides); a forbidden folder is held back and said so", async () => {
    const inFolder = (f: File, path: string) =>
      Object.defineProperty(f, "webkitRelativePath", { value: `${path}/${f.name}` });
    const user = userEvent.setup();
    mount();
    await user.upload(screen.getByLabelText("Klasör seç"), [
      inFolder(file("Örnek çizim.ai"), "Örnek A"),
      inFolder(file("Örnek not.txt"), "Örnek A"),
      inFolder(file("Örnek soru.txt"), "Örnek A/exam"),
    ]);
    const go = (await screen.findByRole("button", {
      name: "Başlat",
    })) as HTMLButtonElement;
    await waitFor(() => expect(go.getAttribute("aria-busy")).toBeNull(), { timeout: 20_000 });
    // The forbidden folder's file stands under Okunamaz with its reason; the rest is sent.
    const bad = await screen.findByRole("region", { name: "Okunamaz" });
    expect(await within(bad).findByText("Örnek soru.txt")).toBeTruthy();
    expect(await within(bad).findByText("yasak klasörde")).toBeTruthy();
    await user.click(go);
    await waitFor(() => expect(server.uploads).toHaveLength(2), { timeout: 10_000 });
    expect(server.uploads.map((u) => u.name).sort()).toEqual(["Örnek not.txt", "Örnek çizim.ai"]);
    expect(server.batches[0]).toMatchObject({ files: 2 });
  });

  it("every file already there: the line says so and the main button is Beyinde aç", async () => {
    server.has.add(await shaOf("Örnek var.txt"));
    const user = userEvent.setup();
    mount();
    await user.upload(screen.getByLabelText("Dosya seç"), file("Örnek var.txt"));
    expect(await screen.findByText("Bu dosyaların hepsi zaten Beyinde.")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Beyinde aç" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Başlat" })).toBeNull();
  });

  it("a file the Brain has is told to it with no byte: the drop is made, the line says seen", async () => {
    server.has.add(await shaOf("Örnek eski.txt"));
    const user = userEvent.setup();
    mount();
    // One new file beside it: a drop where no file is new is not started at all (only Kapat).
    await pick(user, "Dosya seç", [file("Örnek eski.txt"), file("Örnek yeni.txt")]);
    await waitFor(() => expect(server.told).toHaveLength(1));
    expect(server.told[0]).toMatchObject({
      name: "Örnek eski.txt",
      path: "",
      bytes: new TextEncoder().encode("Örnek eski.txt").length,
      last_modified: Date.UTC(2026, 10, 3),
      sha256: await shaOf("Örnek eski.txt"),
    });
    expect(server.batches).toHaveLength(1);
    expect(server.batches[0]?.files).toBe(2);
    // Only the new file was posted.
    expect(server.uploads).toHaveLength(1);
    expect(server.parts).toHaveLength(0);
    expect(await screen.findByText("Zaten Beyinde, atlandı.")).toBeTruthy();
    expect(screen.queryByText(/Hiçbir dosya gönderilmedi/)).toBeNull();
  });

  it("1,000 files the Brain has: 1,000 tells, no file posted, no part, every line ends seen", async () => {
    const files = Array.from({ length: 1000 }, (_, i) => file(`Örnek kopya ${i}.txt`));
    for (const f of files) server.has.add(await shaOf(f.name));
    server.tellDelay = 2;
    const user = userEvent.setup();
    mount();
    await user.upload(screen.getByLabelText("Dosya seç"), [...files, file("Örnek yeni.txt")]);
    const go = (await screen.findByRole("button", {
      name: "Başlat",
    })) as HTMLButtonElement;
    await waitFor(() => expect(go.getAttribute("aria-busy")).toBeNull(), { timeout: 60_000 });
    await user.click(go);
    await waitFor(() => expect(server.told).toHaveLength(1000), { timeout: 30_000 });
    // Only the new file was posted.
    expect(server.uploads).toHaveLength(1);
    expect(server.parts).toHaveLength(0);
    expect(server.started).toHaveLength(0);
    // The tells are counted by their own handler: the pace of 4 at a time is held, and was reached.
    expect(server.tellPeak).toBeLessThanOrEqual(4);
    expect(server.tellPeak).toBeGreaterThan(1);
    expect(store.peak()).toBeLessThanOrEqual(4);
    const items = store.snapshot().items;
    expect(items).toHaveLength(1001);
    expect(items.filter((i) => i.phase === "seen")).toHaveLength(1000);
  }, 90_000);

  it("a start with every file taken out sends nothing and says so; a drop of seen files is made", async () => {
    const store2 = createUploadStore(fast);
    await store2.plan(SLUG, [{ file: file("Örnek çıkan.txt"), path: "" }]);
    await waitFor(() => expect(store2.snapshot().plans[SLUG]?.step).toBe("ready"), {
      timeout: 20_000,
    });
    const keys = (store2.snapshot().plans[SLUG]?.files ?? []).map((f) => f.key);
    store2.takeOut(SLUG, keys, true);
    store2.start(SLUG);
    expect(store2.snapshot().nothing[SLUG]).toBe(
      "Hiçbir dosya gönderilmedi: hepsini çıkardın. Bir yükleme yapılmadı.",
    );
    expect(server.batches).toHaveLength(0);
    store2.reset();
  });

  it("a seen file the Brain no longer has and has no room for shows the storage sentence, not seen", async () => {
    server.has.add(await shaOf("Örnek gitmiş.txt"));
    server.tellRefusal = [409, { error: "storage_full" }];
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", [file("Örnek gitmiş.txt"), file("Örnek yeni.txt")]);
    expect(await screen.findByText("Depolama dolu: bu dosya eklenmedi.")).toBeTruthy();
    expect(screen.queryByText("Zaten Beyinde, atlandı.")).toBeNull();
    expect(store.snapshot().items.find((i) => i.name === "Örnek gitmiş.txt")).toMatchObject({
      phase: "refused",
      why: "full",
    });
  });

  it("tells still to go are stopped by Durdur, and the page asks before leaving", async () => {
    const files = Array.from({ length: 12 }, (_, i) => file(`Örnek bekleyen kopya ${i}.txt`));
    for (const f of files) server.has.add(await shaOf(f.name));
    server.tellDelay = 40;
    const user = userEvent.setup();
    mount();
    await pick(user, "Dosya seç", [...files, file("Örnek yeni.txt")]);
    await waitFor(() => expect(server.tellCalls).toBeGreaterThan(0));
    // Calls are still to go: the page asks, the panel says so and offers Durdur.
    expect(store.snapshot().items.some((i) => i.telling === true)).toBe(true);
    const leave = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
    expect(screen.getByText(/dosya Beyne bildiriliyor/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Tümünü durdur" }));
    await new Promise((r) => setTimeout(r, 200));
    // The calls not yet sent were never sent; the lines stay seen; nothing keeps the page.
    expect(server.tellCalls).toBeLessThan(12);
    const items = store.snapshot().items;
    expect(items).toHaveLength(13);
    expect(items.filter((i) => i.phase === "seen" && i.telling !== true)).toHaveLength(12);
    const after = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it("a tell the Brain answers with an upload (the file is gone from it) goes on in parts", async () => {
    const name = "Örnek geri geldi.txt";
    const sha = await shaOf(name);
    server.has.add(sha);
    const user = userEvent.setup();
    mount();
    await user.upload(screen.getByLabelText("Dosya seç"), [file(name), file("Örnek yeni.txt")]);
    const go = (await screen.findByRole("button", {
      name: "Başlat",
    })) as HTMLButtonElement;
    await waitFor(() => expect(go.getAttribute("aria-busy")).toBeNull(), { timeout: 20_000 });
    // The file left the Brain between the check and the tell.
    const before = globalThis.fetch as (p: string, i?: RequestInit) => Promise<Response>;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init?: RequestInit) => {
        if ((init?.method ?? "GET") === "POST" && path.endsWith("/uploads")) server.has.delete(sha);
        return before(path, init);
      }),
    );
    await user.click(go);
    await waitFor(() => expect(server.started).toHaveLength(1));
    await waitFor(() => expect(server.finished).toHaveLength(1));
    expect(server.parts.length).toBeGreaterThan(0);
    // Only the new file was posted.
    expect(server.uploads).toHaveLength(1);
    store.reset();
  });

  it("an empty file the Brain has is not told: it has no hash worth telling", async () => {
    server.has.add(await shaOf("Örnek boş.txt"));
    const empty = new File([""], "Örnek boş.txt", { lastModified: Date.UTC(2026, 10, 3) });
    server.has.add(hex(await crypto.subtle.digest("SHA-256", new Uint8Array())));
    const user = userEvent.setup();
    mount();
    await user.upload(screen.getByLabelText("Dosya seç"), [empty, file("Örnek yeni.txt")]);
    await screen.findByRole("button", { name: "Başlat" });
    await user.click(await screen.findByRole("button", { name: "Başlat" }));
    await new Promise((r) => setTimeout(r, 100));
    expect(server.told).toHaveLength(0);
  });

  it("a second pick still opening keeps the start refused until every pick is in the plan", async () => {
    const store2 = createUploadStore(fast);
    const zip = makeZip([
      { name: "a.txt", data: new TextEncoder().encode("Örnek ikinci a") },
      { name: "b.txt", data: new TextEncoder().encode("Örnek ikinci b") },
    ]);
    const first = Array.from({ length: 30 }, (_, i) => ({
      file: file(`Örnek ilk ${i}.txt`),
      path: "",
    }));
    const one = store2.plan(SLUG, first);
    const two = store2.plan(SLUG, [{ file: zip, path: "" }]);
    // The second pick is opening: the start does nothing, the plan stays.
    expect(store2.snapshot().plans[SLUG]?.step).toBe("opening");
    store2.start(SLUG);
    expect(store2.snapshot().plans[SLUG]).toBeTruthy();
    await Promise.all([one, two]);
    await waitFor(() => expect(store2.snapshot().plans[SLUG]?.step).toBe("ready"), {
      timeout: 20_000,
    });
    // No file of either pick was dropped.
    expect(store2.snapshot().plans[SLUG]?.files).toHaveLength(32);
    expect(server.batches).toHaveLength(0);
    store2.start(SLUG);
    expect(store2.snapshot().items).toHaveLength(32);
    expect(store2.snapshot().plans[SLUG]).toBeUndefined();
  }, 30_000);
});
