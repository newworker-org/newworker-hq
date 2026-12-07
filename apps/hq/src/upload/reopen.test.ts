// After a reload the drop that was still being read comes back as lines with their steps; a settled one does not.

import { afterEach, describe, expect, it, vi } from "vitest";
import { createUploadStore } from "./queue.js";

afterEach(() => vi.unstubAllGlobals());

const SLUG = "ornek-yapi";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const BATCH = id(1);

function server(settled: boolean, files = 3) {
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
          counts: { files, "file:parsed": files },
          summary: null,
        });
      if (path.includes("/files?")) return json({ files: lines });
      return new Response("{}", { status: 404 });
    }),
  );
  return calls;
}

describe("reopening the running drop after a reload", () => {
  it("brings the unfinished drop back as lines, once for the Brain", async () => {
    server(false);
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

  it("leaves a settled drop alone", async () => {
    server(true);
    const store = createUploadStore({ pollMs: 60_000 });
    await store.reopen(SLUG);
    expect(store.snapshot().items).toHaveLength(0);
    store.reset();
  });
});
