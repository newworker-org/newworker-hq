// The small parts the three sheets share: the wait, a trust mark, a cut text, a folded list.

import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import type { Asked } from "../api/queries.js";
import { Failed, Loading, Unready } from "../ui/states.js";
import { markSpans, type Span } from "./pii.js";
import type { ClaimTrust } from "./types.js";
import { FIRST_ROWS, TRUST_WORD, WORDS } from "./words.js";

/** What a sheet shows while it has no answer: the wait, "not found" in words, or the failure. */
export function Waiting({ asked }: { asked: Asked<unknown> }) {
  if (asked.code === "not_found") return <Failed what={WORDS.gone} />;
  return <Unready asked={asked} />;
}

/**
 * Trust in one small square: hollow while it is a draft, grey once checked, paper once a person
 * confirmed it. Never yellow: yellow is for what is alive or waits for you. The word is for
 * screen readers and for the pointer.
 */
export function TrustMark({ trust, word }: { trust: ClaimTrust; word?: string }) {
  // `word` is said by the page itself beside the mark ("" says nothing more).
  const said = word ?? TRUST_WORD[trust];
  const look =
    trust === "draft" ? "border border-grey-4" : trust === "checked" ? "bg-grey-5" : "bg-paper";
  return (
    <span title={said || undefined} className="inline-flex flex-none">
      <i aria-hidden="true" className={`size-2 ${look}`} />
      {said !== "" && <span className="sr-only">{said}</span>}
    </span>
  );
}

/** Whether a clamped element hides text: its content is taller than the room it was given. */
export function overflows(el: { scrollHeight: number; clientHeight: number }): boolean {
  // One pixel of rounding is not hidden text.
  return el.scrollHeight - el.clientHeight > 1;
}

/** A quote or a passage as read: no space at its ends, and a run of blank lines kept as one break. */
export const tidy = (text: string) => text.trim().replace(/[ \t]*\n\s*/g, "\n");

/**
 * A text of at most three lines (design 1). The cut is the browser's own (line-clamp), and
 * "Tümünü oku" is drawn only when the text really is taller than three lines: it is measured after
 * the layout, when the panel is resized and when the fonts arrive, never guessed from the letters.
 */
export function Cut({
  text,
  className = "",
  spans,
}: {
  text: string;
  className?: string;
  /** Spans of personal data in `text`, by code point. */
  spans?: readonly Span[];
}) {
  const [all, setAll] = useState(false);
  const [over, setOver] = useState(false);
  const box = useRef<HTMLParagraphElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new text is measured again
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null || all) return;
    const measure = () => setOver(overflows(el));
    measure();
    const watch = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    watch?.observe(el);
    void document.fonts?.ready.then(measure);
    return () => watch?.disconnect();
  }, [text, all]);
  return (
    <div className="grid justify-items-start gap-1">
      <p
        ref={box}
        data-cut={over && !all ? "" : undefined}
        className={`whitespace-pre-line break-words ${all ? "" : "line-clamp-3"} ${className}`}
      >
        <Marked text={text} spans={spans} />
      </p>
      {(over || all) && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="cursor-pointer text-num text-grey-6 underline hover:text-paper"
        >
          {all ? WORDS.readLess : WORDS.readAll}
        </button>
      )}
    </div>
  );
}

/** The first rows of a list, and "Tümü (N)" that unfolds what was loaded (design 7). */
export function Fold<T>({
  items,
  row,
  first = FIRST_ROWS,
}: {
  items: readonly T[];
  row: (item: T) => ReactNode;
  first?: number;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, first);
  return (
    <div>
      <ul>{shown.map(row)}</ul>
      {items.length > first && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="mt-1 cursor-pointer text-num text-grey-6 underline hover:text-paper"
        >
          {all ? WORDS.fewer : WORDS.all(items.length)}
        </button>
      )}
    </div>
  );
}

/** A text with its personal data marked: a grey ground and a grey underline, no new colour. */
export function Marked({ text, spans }: { text: string; spans?: readonly Span[] }) {
  if (spans === undefined || spans.length === 0) return <>{text}</>;
  let at = 0;
  return (
    <>
      {markSpans(text, spans).map((piece) => {
        const key = at;
        at += piece.text.length;
        return piece.marked ? (
          <mark key={key} className="bg-grey-2 text-paper underline decoration-grey-5">
            {piece.text}
          </mark>
        ) : (
          <span key={key}>{piece.text}</span>
        );
      })}
    </>
  );
}

export const label = "lbl text-grey-5";

export { Loading };

/** What a "read on" button is doing: waiting for a press, reading, or failed the last time. */
export type ReadState = "idle" | "reading" | "failed";

/**
 * The button under a list that has more behind it. Nothing reads on by itself: a press reads one page.
 * While it reads the button is disabled and says so; a failure says its line beside the button, which stays.
 */
export function ReadOn({
  label,
  state,
  onPress,
}: {
  label: string;
  state: ReadState;
  onPress: () => void;
}) {
  const reading = state === "reading";
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <button
        type="button"
        disabled={reading}
        onClick={onPress}
        className="cursor-pointer text-num text-grey-6 underline hover:text-paper disabled:cursor-default disabled:no-underline"
      >
        {reading ? WORDS.readingOn : label}
      </button>
      {state === "failed" && (
        <span role="status" className="text-num text-grey-5">
          {WORDS.readFailed}
        </span>
      )}
    </div>
  );
}
