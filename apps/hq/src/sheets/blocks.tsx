// The quiet blocks of a fact's sheet (designs/work-area.md 11b): a named block, Güven's three steps and
// its one sentence, and a text with the source's exact words marked. Only the "?" beside a hard word
// is pressed: it opens the word's meaning in one or two plain lines (sheets/words.ts, meaning).

import { type ReactNode, useId, useState } from "react";
import type { Span } from "./pii.js";
import { markText } from "./quote.js";
import type { ClaimSheetData, ClaimTrust } from "./types.js";
import { TRUST_WORD, WORDS } from "./words.js";

/** A block of the sheet: a grey name over a line, then what it holds. */
export function Block({ name, children }: { name: string; children: ReactNode }) {
  const meaning = WORDS.meaning[name];
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section aria-label={name} className="grid gap-2 border-t border-grey-2 pt-3">
      <div className="flex items-center gap-2">
        <h4 className="lbl text-grey-5">{name}</h4>
        {meaning !== undefined && (
          <button
            type="button"
            aria-label={WORDS.meaningOf(name)}
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen((now) => !now)}
            className="grid size-4 cursor-pointer place-items-center border border-grey-3 text-lbl leading-none text-grey-5 hover:border-grey-5 hover:text-paper aria-expanded:border-paper aria-expanded:text-paper"
          >
            ?
          </button>
        )}
      </div>
      {meaning !== undefined && open && (
        <p id={id} className="text-name leading-normal text-grey-6">
          {meaning}
        </p>
      )}
      {children}
    </section>
  );
}

const STEPS: ClaimTrust[] = ["draft", "checked", "confirmed"];

/** Why the fact stands where it stands, in one sentence. */
export function trustWhy(
  claim: Pick<ClaimSheetData, "trust" | "check_verdict">,
  edited: boolean,
  replacing = true,
) {
  if (edited) return replacing ? WORDS.whyHand : WORDS.whyWritten;
  if (claim.trust === "confirmed") return WORDS.whyConfirmed;
  if (claim.trust === "checked") return WORDS.whyChecked;
  if (claim.check_verdict === "broken") return WORDS.whyBroken;
  if (claim.check_verdict === "not_sure") return WORDS.whyNotSure;
  return WORDS.whyDraft;
}

/**
 * Güven: three steps on one line (Onaysız, Denetlendi, Onaylı), the fact's step lit, and why. A fact a
 * person wrote by hand was never a machine's draft: its first step says Elle düzeltildi.
 */
export function Trust({
  trust,
  edited,
  why,
  replacing = true,
}: {
  trust: ClaimTrust;
  edited: boolean;
  why: string;
  /** False for a hand fact that took no older fact's place: its first step says Elle yazıldı. */
  replacing?: boolean;
}) {
  const now = STEPS.indexOf(trust);
  return (
    <div className="grid gap-3">
      <ol aria-label={WORDS.trustSteps} className="grid grid-cols-3">
        {STEPS.map((step, i) => {
          const reached = i <= now;
          return (
            <li
              key={step}
              aria-current={i === now ? "step" : undefined}
              className="grid min-w-0 gap-1.5"
            >
              <span className="flex items-center">
                <i
                  aria-hidden="true"
                  className={`size-2.5 flex-none ${reached ? "bg-paper" : "border border-grey-4"}`}
                />
                {i < STEPS.length - 1 && (
                  <i
                    aria-hidden="true"
                    className={`h-px flex-1 ${i < now ? "bg-grey-6" : "bg-grey-3"}`}
                  />
                )}
              </span>
              <span
                className={`text-num ${i === now ? "font-medium text-paper" : reached ? "text-grey-6" : "text-grey-5"}`}
              >
                {edited && step === "draft"
                  ? replacing
                    ? WORDS.edited
                    : WORDS.written
                  : TRUST_WORD[step]}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="text-name leading-normal text-grey-6">{why}</p>
    </div>
  );
}

/** A text as read, with the quote marked on a lighter ground and personal data on its own grey mark. */
export function MarkedText({
  text,
  quote,
  pii,
  className = "",
}: {
  text: string;
  quote: Span | null;
  pii?: readonly Span[];
  className?: string;
}) {
  let at = 0;
  return (
    <p className={`whitespace-pre-line break-words ${className}`}>
      {markText(text, quote, pii).map((piece) => {
        const key = at;
        at += piece.text.length;
        if (piece.mark === "quote")
          return (
            <mark key={key} data-quote="" className="bg-grey-3 text-paper">
              {piece.text}
            </mark>
          );
        if (piece.mark === "pii")
          return (
            <mark key={key} className="bg-grey-2 text-paper underline decoration-grey-5">
              {piece.text}
            </mark>
          );
        return <span key={key}>{piece.text}</span>;
      })}
    </p>
  );
}
