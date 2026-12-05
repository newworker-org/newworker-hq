// The drop's state: each file goes up in its own call (at most four at once), then the batch calls
// tell how far the Brain has read it. Polling runs while anything moves and stops when all rest.

import type { fileLine } from "@hq/contracts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { z } from "zod";
import { api, type FailureCode, failureCode } from "../api/client.js";
import { MAX_BYTES, MAX_FILES, type Picked } from "./collect.js";

type FileLine = z.infer<typeof fileLine>;

export const AT_ONCE = 4;
export const POLL_MS = 1500;
/** Polling gives up when nothing has changed for this long (a file waiting on money, say). */
export const IDLE_MS = 3 * 60 * 1000;

/** waiting: not sent yet. sending: the call is out. kept: the Brain has it. seen: it already had it. */
export type Phase = "waiting" | "sending" | "kept" | "seen" | "refused" | "failed";
export type Why = "too_large" | "never" | "not_taken" | "archived" | "limit";

export type Item = {
  key: string;
  name: string;
  path: string;
  file: File;
  batch: string;
  phase: Phase;
  id?: string;
  /** Why it was refused, or the code of the failed call. */
  why?: Why;
  code?: FailureCode;
  line?: FileLine;
};

/** A file the Brain has taken and no longer moves: it is read, or it waits for a person or is left out. */
export const atRest = (line: FileLine | undefined): boolean =>
  line !== undefined &&
  (line.state === "read" ||
    line.state === "skipped" ||
    line.state === "failed" ||
    line.state === "needs_ocr" ||
    line.state === "needs_you");

const moving = (item: Item): boolean =>
  item.phase === "waiting" ||
  item.phase === "sending" ||
  (item.phase === "kept" && !atRest(item.line));

let counter = 0;

export type Upload = ReturnType<typeof useUpload>;

export function useUpload(slug: string, options: { pollMs?: number } = {}) {
  const pollMs = options.pollMs ?? POLL_MS;
  const [items, setItems] = useState<Item[]>([]);
  const [hiddenCount, setHidden] = useState(0);
  const started = useRef(new Set<string>());
  const changedAt = useRef(Date.now());

  const patch = useCallback((key: string, change: Partial<Item>) => {
    changedAt.current = Date.now();
    setItems((all) => all.map((i) => (i.key === key ? { ...i, ...change } : i)));
  }, []);

  /** One drop is one batch. A drop over the limit keeps its first 500 files and refuses the rest. */
  const add = useCallback((picked: Picked[], hidden = 0) => {
    if (picked.length === 0 && hidden === 0) return;
    const batch = crypto.randomUUID();
    changedAt.current = Date.now();
    setHidden((n) => n + hidden);
    setItems((all) => [
      ...all,
      ...picked.map(({ file, path }, n): Item => {
        const base = { key: `f${++counter}`, name: file.name, path, file, batch };
        if (n >= MAX_FILES) return { ...base, phase: "refused", why: "limit" };
        if (file.size > MAX_BYTES) return { ...base, phase: "refused", why: "too_large" };
        return { ...base, phase: "waiting" };
      }),
    ]);
  }, []);

  const retry = useCallback(
    (key: string) => {
      started.current.delete(key);
      patch(key, { phase: "waiting", code: undefined });
    },
    [patch],
  );

  const clear = useCallback(() => {
    setItems((all) => all.filter(moving));
    setHidden(0);
  }, []);

  // At most four calls at once: whenever the list changes, start the next waiting ones.
  useEffect(() => {
    let free = AT_ONCE - items.filter((i) => i.phase === "sending").length;
    for (const item of items) {
      if (free <= 0) break;
      if (item.phase !== "waiting" || started.current.has(item.key)) continue;
      started.current.add(item.key);
      free -= 1;
      patch(item.key, { phase: "sending" });
      const form = new FormData();
      form.set("file", item.file, item.file.name);
      form.set("batch_id", item.batch);
      form.set("path", item.path);
      form.set("last_modified", String(item.file.lastModified));
      api.upload(slug, form).then(
        (reply) => {
          if ("skipped" in reply) patch(item.key, { phase: "seen" });
          else patch(item.key, { phase: "kept", id: reply.id });
        },
        (cause: unknown) => {
          const code = failureCode(cause);
          if (code === "too_large") patch(item.key, { phase: "refused", why: "too_large" });
          else if (code === "brain_archived")
            patch(item.key, { phase: "refused", why: "archived" });
          else if (code === "bad_request") patch(item.key, { phase: "refused", why: "not_taken" });
          else patch(item.key, { phase: "failed", code });
        },
      );
    }
  }, [items, slug, patch]);

  const anyMoving = items.some(moving);

  // Ask for each batch that still moves, until every file rests.
  useEffect(() => {
    if (!anyMoving) return;
    let alive = true;
    const timer = setInterval(() => {
      if (Date.now() - changedAt.current > IDLE_MS) {
        clearInterval(timer);
        return;
      }
      const batches = [
        ...new Set(items.filter((i) => i.phase === "kept" && !atRest(i.line)).map((i) => i.batch)),
      ];
      for (const batch of batches) {
        api.files(slug, batch).then(
          (reply) => {
            if (!alive) return;
            const byId = new Map(reply.files.map((f) => [f.id, f]));
            setItems((all) => {
              let changed = false;
              const next = all.map((i) => {
                const line = i.id ? byId.get(i.id) : undefined;
                if (!line || JSON.stringify(line) === JSON.stringify(i.line)) return i;
                changed = true;
                return { ...i, line };
              });
              if (changed) changedAt.current = Date.now();
              return changed ? next : all;
            });
          },
          () => {
            // A failed ask is asked again at the next tick.
          },
        );
      }
    }, pollMs);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [anyMoving, items, slug, pollMs]);

  const claims = useMemo(() => items.reduce((n, i) => n + (i.line?.claims ?? 0), 0), [items]);
  return { items, hidden: hiddenCount, add, retry, clear, claims, moving: anyMoving };
}
