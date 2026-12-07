// After a reload the drop this browser started, still being read, comes back as lines with their steps. A settled
// drop, a colleague's, a stale one and one cut while sending do not (SW3 review, finding 2).

import { afterEach, describe, expect, it, vi } from "vitest";
import { createUploadStore, REOPEN_WITHIN_MS } from "./queue.js";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

/** This browser started the drop, and it last moved `ago` ms back. */
const mine = (ago = 0) =>
  localStorage.setItem(
    "hq.drop.v1",
    JSON.stringify({ [SLUG]: { batch: BATCH, at: Date.now() - ago } }),
  );
const marked = () => JSON.parse(localStorage.getItem("hq.drop.v1") ?? "{}")[SLUG];

const SLUG = "ornek-yapi";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BATCH = id(1);

function server(settled: boolean, files = 3, sending = 0) {
  const lines = Array.from({ length: files }, (_, i) => ({
    id: id(100 + i),
    name: `Örnek ${i}.pdf`,
    state: "parsed",
    doc_kind: null,
    claims: 0,
    needs_you: false,
  }));
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      calls.push(path);
      const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (path.includes("/batches?limit=1"))
        return json({
          batches: [
            {
              id: BATCH,
              hint: null,
              files,
              bytes: 10,
              pages: null,
              made_at: "2026-12-07T08:21:00Z",
            },
          ],
        });
      if (path.includes(`/batches/${BATCH}`))
        return json({
          batch: {
            id: BATCH,
            hint: null,
            files,
            bytes: 10,
            pages: null,
            made_at: "2026-12-07T08:21:00Z",
          },
          settled,
          counts: {
            files,
            "file:parsed": files,
            ...(sending ? { "upload:sending": sending } : {}),
          },
          summary: null,
        });
      if (path.includes("/files?")) return json({ files: lines });
      return new Response("{}", { status: 404 });
    }),
  );
  return calls;
}

describe("reopening the running drop after a reload", () => {
  it("brings this browser's unfinished drop back as lines, once for the Brain", async () => {
    server(false);
    mine();
    const store = createUploadStore({ pollMs: 60_000 });
    await store.reopen(SLUG);
    const snap = store.snapshot();
    expect(snap.items.map((i) => i.name)).toEqual(["Örnek 0.pdf", "Örnek 1.pdf", "Örnek 2.pdf"]);
    expect(snap.items.every((i) => i.phase === "kept" && i.batch === BATCH)).toBe(true);
    expect(snap.made[SLUG]).toBe(BATCH);
    await store.reopen(SLUG);
    expect(store.snapshot().items).toHaveLength(3);
    store.reset();
  });

  it("leaves a finished drop alone and lets its mark go", async () => {
    server(true);
    mine();
    const store = createUploadStore({ pollMs: 60_000 });
    await store.reopen(SLUG);
    expect(store.snapshot().items).toHaveLength(0);
    expect(marked()).toBeUndefined();
    store.reset();
  });

  it("never opens a drop this browser did not start, such as a colleague's running one", async () => {
    const calls = server(false);
    const store = createUploadStore({ pollMs: 60_000 });
    await store.reopen(SLUG);
    expect(store.snapshot().items).toHaveLength(0);
    expect(store.snapshot().made[SLUG]).toBeUndefined();
    expect(calls).toEqual([]);
    store.reset();
  });

  it("leaves a drop that a reload cut while sending to the list of last drops", async () => {
    server(false, 3, 2);
    mine();
    const store = createUploadStore({ pollMs: 60_000 });
    await store.reopen(SLUG);
    expect(store.snapshot().items).toHaveLength(0);
    expect(marked()).toBeUndefined();
    store.reset();
  });

  it("leaves a drop that has not moved for 10 minutes", async () => {
    const calls = server(false);
    mine(REOPEN_WITHIN_MS + 1000);
    const store = createUploadStore({ pollMs: 60_000 });
    await store.reopen(SLUG);
    expect(store.snapshot().items).toHaveLength(0);
    expect(calls).toEqual([]);
    expect(marked()).toBeUndefined();
    store.reset();
  });
});
