// The drop's state: each file goes up in its own call (at most four at once), then the batch calls
// tell how far the Brain has read it. Polling runs while anything moves and stops when all rest.

import type { fileLine } from "@hq/contracts";
import {
  createContext,
  createElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
  /** The Brain it goes to: the state is kept above the pages, so a drop goes on while a person looks elsewhere. */
  slug: string;
  name: string;
  path: string;
  file: File;
  batch: string;
  phase: Phase;
  /** The file's own date was not believed (before 1980, or in the future): the Brain leaves it empty. */
  dateDoubted?: boolean;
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

/** A file date the Brain will not believe (the same rule as the access service: 1980 to a day from now). */
const doubted = (at: number): boolean =>
  !(at >= Date.UTC(1980, 0, 1) && at <= Date.now() + 24 * 60 * 60 * 1000);

/** The state of every drop, whatever Brain it goes to. One of these lives in the shell (UploadProvider). */
function useUploads(options: { pollMs?: number } = {}) {
  const pollMs = options.pollMs ?? POLL_MS;
  const [items, setItems] = useState<Item[]>([]);
  const [hidden, setHidden] = useState<Record<string, number>>({});
  // After the idle stop the lines that still move are shown still and grey, with a way to ask again.
  const [stalled, setStalled] = useState(false);
  const started = useRef(new Set<string>());
  const changedAt = useRef(Date.now());
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const patch = useCallback((key: string, change: Partial<Item>) => {
    changedAt.current = Date.now();
    setStalled(false);
    setItems((all) => all.map((i) => (i.key === key ? { ...i, ...change } : i)));
  }, []);

  /** One drop is one batch. A drop over the limit keeps its first 500 files and refuses the rest. */
  const add = useCallback((slug: string, picked: Picked[], hiddenNow = 0) => {
    if (picked.length === 0 && hiddenNow === 0) return;
    const batch = crypto.randomUUID();
    changedAt.current = Date.now();
    setStalled(false);
    setHidden((h) => ({ ...h, [slug]: (h[slug] ?? 0) + hiddenNow }));
    setItems((all) => [
      ...all,
      ...picked.map(({ file, path }, n): Item => {
        const base = {
          key: `f${++counter}`,
          slug,
          name: file.name,
          path,
          file,
          batch,
          dateDoubted: doubted(file.lastModified),
        };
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

  const retryAll = useCallback((slug: string) => {
    changedAt.current = Date.now();
    setStalled(false);
    setItems((all) =>
      all.map((i) => {
        if (i.slug !== slug || i.phase !== "failed") return i;
        started.current.delete(i.key);
        return { ...i, phase: "waiting", code: undefined };
      }),
    );
  }, []);

  /** Ask again after the idle stop. */
  const refresh = useCallback(() => {
    changedAt.current = Date.now();
    setStalled(false);
  }, []);

  const stalledRef = useRef(stalled);
  stalledRef.current = stalled;
  const clear = useCallback((slug: string) => {
    setItems((all) => all.filter((i) => i.slug !== slug || (!stalledRef.current && moving(i))));
    setHidden((h) => ({ ...h, [slug]: 0 }));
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
      api.upload(item.slug, form).then(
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
  }, [items, patch]);

  const anyMoving = !stalled && items.some(moving);

  // Ask for each batch that still moves, until every file rests. One timer for the whole stretch:
  // a change in the list does not restart it.
  useEffect(() => {
    if (!anyMoving) return;
    let alive = true;
    const timer = setInterval(() => {
      if (Date.now() - changedAt.current > IDLE_MS) {
        clearInterval(timer);
        setStalled(true);
        return;
      }
      const batches = new Map<string, string>();
      for (const i of itemsRef.current) {
        if (i.phase === "kept" && !atRest(i.line)) batches.set(i.batch, i.slug);
      }
      for (const [batch, slug] of batches) {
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
  }, [anyMoving, pollMs]);

  return { items, hidden, stalled, anyMoving, add, retry, retryAll, refresh, clear };
}

type Uploads = ReturnType<typeof useUploads>;
const Context = createContext<Uploads | null>(null);

/** In the shell, above the pages: leaving a Brain mid-drop does not stop the drop. */
export function UploadProvider({ children, pollMs }: { children: ReactNode; pollMs?: number }) {
  const state = useUploads({ pollMs });
  return createElement(Context.Provider, { value: state }, children);
}

export type Upload = ReturnType<typeof useUpload>;

/** The drop of one Brain: its lines and what can be done with them. */
export function useUpload(slug: string) {
  const all = useContext(Context);
  if (!all) throw new Error("useUpload needs an UploadProvider above it.");
  const { items: every, hidden, stalled, anyMoving, add, retry, retryAll, refresh, clear } = all;
  const items = useMemo(() => every.filter((i) => i.slug === slug), [every, slug]);
  const claims = useMemo(() => items.reduce((n, i) => n + (i.line?.claims ?? 0), 0), [items]);
  const stillMoves = anyMoving && items.some(moving);
  return {
    items,
    hidden: hidden[slug] ?? 0,
    add: useCallback((picked: Picked[], h = 0) => add(slug, picked, h), [add, slug]),
    retry,
    retryAll: useCallback(() => retryAll(slug), [retryAll, slug]),
    refresh,
    clear: useCallback(() => clear(slug), [clear, slug]),
    claims,
    moving: stillMoves,
    /** Some lines still move on the Brain's side, but we stopped asking: shown grey and still. */
    stalled: stalled && items.some(moving),
  };
}
