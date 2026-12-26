// What an answer did: its effect, what comes next, and the way back while there is one. It stands where the question
// stood, so nobody has to guess whether the press arrived.

import { type WorkApprovals, workApprovals } from "@hq/contracts";
import { useEffect, useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { refusalOf, sentenceIn, useSend } from "../api.js";
import { clock, when } from "../say.js";
import { failure } from "../words.js";

export type AnsweredRow = WorkApprovals["answered"][number];

/** May the answer still be taken back? The page notices by itself when the time is over. */
export function useUndoable(until: string | null): boolean {
  const left = until ? Date.parse(until) - Date.now() : 0;
  const [, over] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    // A timer holds at most about 24 days: a longer one would ring at once.
    const timer = setTimeout(() => over((n) => n + 1), Math.min(left, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [left]);
  return left > 0;
}

export function Undo({ row, onDone }: { row: AnsweredRow; onDone?: () => void }) {
  const may = useUndoable(row.undoUntil);
  const undo = useSend<string, WorkApprovals>(
    workApprovals,
    (id) => `approvals/${encodeURIComponent(id)}/undo`,
    "POST",
    () => ({}),
  );
  if (!may) return null;
  return (
    <span className="grid flex-none justify-items-start gap-1">
      <Button
        size="S"
        label="Geri al"
        loading={undo.isPending}
        error={undo.error ? failure(refusalOf(undo.error), sentenceIn(undo.error)) : undefined}
        // The list is read again before this ends, so the way on hangs on the promise.
        onPress={() =>
          void undo.mutateAsync(row.id).then(
            () => onDone?.(),
            () => {},
          )
        }
      />
      <span className="lbl-plain text-grey-5">En geç {clock(row.undoUntil as string)}</span>
    </span>
  );
}

/** The last answer, above the next question. */
export function JustAnswered({ row, onUndone }: { row: AnsweredRow; onUndone: () => void }) {
  return (
    <section
      aria-label="Son yanıt"
      role="status"
      className="flex items-start gap-4 border border-grey-2 bg-grey-1 px-5 py-3"
    >
      <div className="grid min-w-0 flex-1 gap-1">
        <p className="lbl-plain whitespace-normal text-grey-5">
          {row.about?.name ?? row.ask} · {row.by}, {when(row.at)}
        </p>
        <p className="text-grey-6">
          <span className="font-medium text-paper">{row.answer}</span>
          {row.effect && <span>. {row.effect}</span>}
        </p>
        {row.next && (
          <p className="text-grey-6">
            <span className="text-grey-5">Sırada: </span>
            {row.next}
          </p>
        )}
      </div>
      <Undo row={row} onDone={onUndone} />
    </section>
  );
}
