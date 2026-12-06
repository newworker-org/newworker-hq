// The small parts the three sheets share: the wait, a trust mark, a cut text, a folded list.

import { type ReactNode, useState } from "react";
import type { Asked } from "../api/queries.js";
import { Failed, Loading, Unready } from "../ui/states.js";
import type { ClaimTrust } from "./types.js";
import { CUT_LINES, FIRST_ROWS, TRUST_WORD, WORDS } from "./words.js";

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
export function TrustMark({ trust }: { trust: ClaimTrust }) {
  const look =
    trust === "draft" ? "border border-grey-4" : trust === "checked" ? "bg-grey-5" : "bg-paper";
  return (
    <span title={TRUST_WORD[trust]} className="inline-flex flex-none">
      <i aria-hidden="true" className={`size-2 ${look}`} />
      <span className="sr-only">{TRUST_WORD[trust]}</span>
    </span>
  );
}

/** A text of at most three lines; more opens with "Tümünü oku" (design 1). */
export function Cut({ text, className = "" }: { text: string; className?: string }) {
  const [all, setAll] = useState(false);
  // About three lines of the panel: a long text, or one with many line breaks.
  const long = text.length > 140 || text.split("\n").length > CUT_LINES;
  return (
    <div className="grid justify-items-start gap-1">
      <p
        data-cut={long && !all ? "" : undefined}
        className={`whitespace-pre-line break-words ${long && !all ? "line-clamp-3" : ""} ${className}`}
      >
        {text}
      </p>
      {long && (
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

export const label = "lbl text-grey-5";

export { Loading };
