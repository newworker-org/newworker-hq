// Toast (design/README.md 11.4): bottom left above the strip, 360, one line, one action, 5 s,
// stays while pointed at, one at a time (a new one replaces the old). Only for news the person did
// not cause on this spot, or an undo. A save says "Kaydedildi" in place (useSaved), never a toast.
// Copies Linear's toasts.

import { useEffect, useState, useSyncExternalStore } from "react";
import { LAYER } from "../layers.js";
import { Button } from "./Button.js";

export type ToastNews = { line: string; action?: { label: string; run: () => void } };

let now: (ToastNews & { at: number; closing?: boolean }) | null = null;
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};

export const toasts = {
  show(news: ToastNews) {
    now = { ...news, at: Date.now() };
    tell();
  },
  /** Closes in 180: marked closing, gone when its fade ends (see ToastLayer). */
  clear() {
    if (!now) return;
    now = { ...now, closing: true };
    tell();
  },
  remove() {
    now = null;
    tell();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  get: () => now,
};

/** One toast, drawn. `held`: the pointer rests on it, so it stays. */
export function ToastLine({
  news,
  held = false,
  closing = false,
  onClose,
  onClosed,
}: {
  closing?: boolean;
  onClosed?: () => void;
  news: ToastNews;
  held?: boolean;
  onClose?: () => void;
}) {
  return (
    <div
      data-part="toast"
      role="status"
      data-held={held || undefined}
      data-closing={closing || undefined}
      onTransitionEnd={() => closing && onClosed?.()}
      className="rise-in transition-opacity data-[closing]:opacity-0 flex h-10 w-[360px] items-center gap-3 border border-grey-3 bg-grey-1 pr-1 pl-3 data-[held]:border-grey-5"
    >
      <span className="min-w-0 flex-1 truncate">{news.line}</span>
      {news.action && (
        <Button
          size="S"
          label={news.action.label}
          onPress={() => {
            news.action?.run();
            onClose?.();
          }}
        />
      )}
      <Button kind="icon" size="S" icon="close" label="Kapat" onPress={onClose} />
    </div>
  );
}

/** Where the toast stands: bottom left, above the strip. `contained`: inside a box (the bench). */
export function ToastLayer({ contained = false }: { contained?: boolean }) {
  const news = useSyncExternalStore(toasts.subscribe, toasts.get);
  const [held, setHeld] = useState(false);
  // A new toast starts unheld, whatever the pointer did on the old one.
  const at = news?.at;
  useEffect(() => {
    if (at !== undefined) setHeld(false);
  }, [at]);
  useEffect(() => {
    if (!news || held || news.closing) return;
    const timer = setTimeout(() => toasts.clear(), 5000);
    return () => clearTimeout(timer);
  }, [news, held]);
  if (!news) return null;
  return (
    <div
      key={news.at}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      className={`${contained ? "absolute bottom-3" : "fixed bottom-11"} left-3 ${LAYER.toast}`}
    >
      <ToastLine
        news={news}
        held={held}
        closing={news.closing}
        onClose={() => toasts.clear()}
        onClosed={() => toasts.remove()}
      />
    </div>
  );
}
