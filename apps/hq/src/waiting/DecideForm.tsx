// The one fixed approval form (E4). Every kind of item uses it: its buttons are what DECISIONS_OF gives
// the kind, with fixed words. A "no" on a fact (Reddet on a waiting fact, Yanlış on a spot check)
// asks for one of the five reasons first. The body is checked with decideBodyFor before it is sent.

import {
  DECISIONS_OF,
  type decideBody,
  decideBodyFor,
  type QueueItemKind,
  REJECT_REASONS,
  type RejectReason,
} from "@hq/contracts";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { button } from "../ui/bits.js";
import { type Draft, readDraft, writeDraft } from "./draft.js";
import { takeRefocus } from "./hold.js";
import { cutTitle, DECISION_WORD, REASON_WORD, W } from "./words.js";

export type DecideBody = z.input<typeof decideBody>;

/** True where this decision of this item rejects a fact and so needs a reason (the rule of decideBodyFor). */
export const needsReason = (kind: QueueItemKind, fact: boolean, decision: string): boolean =>
  (kind === "score" && decision === "wrong") || (fact && decision === "dismiss");

export function DecideForm({
  kind,
  fact,
  busy,
  message,
  onSend,
  files,
  words,
  draftKey,
}: {
  kind: QueueItemKind;
  /** A waiting fact: kind approve with a claim and no change set. */
  fact: boolean;
  busy: boolean;
  /** The sentence of the last refusal, if any. */
  message: string | null;
  /** `decision` is the button that was pressed; `words` is what that button says. */
  onSend: (body: DecideBody, decision: string, words: string) => void;
  /** A clash: the two files, so the buttons say which one stays and which one passes. */
  files?: { old: string; new: string };
  /** Words of the buttons that replace the fixed ones (a match: "Aynı şirket"). */
  words?: Record<string, string>;
  /** Where what the person typed is kept (sessionStorage), and read back when the form shows again. */
  draftKey?: string;
}) {
  const takes: readonly string[] = DECISIONS_OF[kind];
  // What was typed before (a reload, a sign-in, Geri al) is still there.
  const [start] = useState<Draft | null>(() => (draftKey ? readDraft(draftKey) : null));
  const [asking, setAsking] = useState<string | null>(
    start?.decision && needsReason(kind, fact, start.decision) ? start.decision : null,
  );
  const [reason, setReason] = useState<RejectReason | null>(
    start?.reason && (REJECT_REASONS as readonly string[]).includes(start.reason)
      ? (start.reason as RejectReason)
      : null,
  );
  const [fix, setFix] = useState(start?.fix ?? "");
  const [short, setShort] = useState(start?.short ?? "");
  const unsent = start?.unsent === true;
  const row = useRef<HTMLFieldSetElement>(null);
  // Geri al gives the focus back to the button that was pressed.
  useEffect(() => {
    const back = draftKey && !busy ? takeRefocus(draftKey) : null;
    if (back === null) return;
    row.current?.querySelector<HTMLElement>(`[data-decision="${back}"]`)?.focus();
  }, [draftKey, busy]);
  const keep = (next: Partial<Draft>) => {
    if (!draftKey) return;
    const now = { decision: asking ?? undefined, reason: reason ?? undefined, fix, short, ...next };
    writeDraft(draftKey, {
      ...now,
      ...(unsent ? { unsent: true as const } : {}),
    });
  };
  const label = (decision: string): string => {
    const word = words?.[decision] ?? DECISION_WORD[decision] ?? decision;
    if (!files) return word;
    if (decision === "keep_old") return `${word}: ${cutTitle(files.old)}`;
    if (decision === "take_new") return `${word}: ${cutTitle(files.new)}`;
    return word;
  };
  const fullLabel = (decision: string): string => {
    const word = DECISION_WORD[decision] ?? decision;
    if (files && decision === "keep_old") return `${word}: ${files.old}`;
    if (files && decision === "take_new") return `${word}: ${files.new}`;
    return word;
  };

  const bodyOf = (decision: string): DecideBody => {
    if (!needsReason(kind, fact, decision)) return { decision };
    const body: DecideBody = { decision, ...(reason ? { reason } : {}) };
    if (fix.trim() !== "") {
      body.fix = { body: fix.trim(), ...(short.trim() !== "" ? { short: short.trim() } : {}) };
    }
    return body;
  };
  const press = (decision: string) => {
    if (needsReason(kind, fact, decision)) {
      const next = asking === decision ? null : decision;
      setAsking(next);
      keep({ decision: next ?? undefined });
      return;
    }
    send(decision);
  };
  const send = (decision: string) => {
    const body = bodyOf(decision);
    if (decideBodyFor(kind, fact).safeParse(body).success) onSend(body, decision, label(decision));
  };
  const ready = asking !== null && decideBodyFor(kind, fact).safeParse(bodyOf(asking)).success;

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (asking !== null && ready && !busy) send(asking);
      }}
    >
      {unsent && message === null && (
        <p role="status" className="leading-normal text-grey-6">
          {W.unsent}
        </p>
      )}
      <fieldset ref={row} aria-label="Karar" className="flex min-w-0 flex-wrap gap-2">
        {takes.map((decision) => (
          <button
            key={decision}
            type="button"
            data-decision={decision}
            title={fullLabel(decision) !== label(decision) ? fullLabel(decision) : undefined}
            disabled={busy}
            aria-pressed={needsReason(kind, fact, decision) ? asking === decision : undefined}
            className={`${button()} disabled:cursor-default disabled:text-grey-5 ${asking === decision ? "bg-grey-2" : ""}`}
            onClick={() => press(decision)}
          >
            {label(decision)}
          </button>
        ))}
      </fieldset>
      {asking !== null && (
        <>
          <div role="radiogroup" aria-label={W.reasonName} className="flex flex-wrap gap-2">
            {REJECT_REASONS.map((code) => (
              // biome-ignore lint/a11y/useSemanticElements: a chip, drawn as the buttons are
              <button
                key={code}
                type="button"
                role="radio"
                aria-checked={reason === code}
                className={`${button()} ${reason === code ? "border-paper bg-grey-2" : ""}`}
                onClick={() => {
                  setReason(code);
                  keep({ reason: code });
                }}
              >
                {REASON_WORD[code]}
              </button>
            ))}
          </div>
          <label className="grid gap-1">
            <span className="lbl text-grey-5">{W.fixBody}</span>
            <textarea
              rows={2}
              maxLength={4000}
              value={fix}
              onChange={(e) => {
                setFix(e.target.value);
                keep({ fix: e.target.value });
              }}
              className="resize-none border border-grey-3 bg-night p-2 leading-normal text-paper outline-none focus:border-paper"
            />
          </label>
          {fix.trim() !== "" && (
            <label className="grid gap-1">
              <span className="lbl text-grey-5">{W.fixShort}</span>
              <input
                type="text"
                maxLength={48}
                value={short}
                onChange={(e) => {
                  setShort(e.target.value);
                  keep({ short: e.target.value });
                }}
                className="h-7 border border-grey-3 bg-night px-2 text-paper outline-none focus:border-paper"
              />
            </label>
          )}
          <div>
            <button
              type="submit"
              disabled={!ready || busy}
              className={`${button(true)} disabled:cursor-default disabled:border-grey-3 disabled:bg-transparent disabled:text-grey-5`}
            >
              {W.send}
            </button>
          </div>
        </>
      )}
      {message !== null && (
        <p role="alert" className="leading-normal text-grey-6">
          {message}
        </p>
      )}
    </form>
  );
}
