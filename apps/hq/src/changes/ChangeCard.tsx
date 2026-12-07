// One change set, everywhere it shows (B10D): what it is, the counts, the first ten lines as before and after,
// "Tümünü göster (N)", its state in words and Geri al while the 30 days last. At rest (in the list of
// changes) it shows the counts only, read when it comes into view. Nothing here says a price.

import type { ChangeSetView } from "@hq/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { changeQuery, claimQuery } from "../api/queries.js";
import { usePanel } from "../shell/panel.js";
import { button } from "../ui/bits.js";
import { readDates } from "../ui/read-dates.js";
import { refreshAfterChange } from "./after.js";
import { ChangeLines } from "./ChangeLines.js";
import { useInView } from "./useInView.js";
import {
  canUndo,
  countWord,
  dayTime,
  KIND_TITLE,
  refusalWord,
  stateWord,
  TELL,
  tenseOf,
  W,
} from "./words.js";

/** How often a set that is moving is read again. */
export const MOVING_MS = 3000;
const moving = (s: ChangeSetView) =>
  (s.state === "proposed" && s.lines === 0) ||
  s.state === "approved" ||
  s.state === "applying" ||
  s.state === "undoing";

/** The one yellow square: the set needs the person or is alive. */
export function Mark() {
  return <i aria-hidden="true" className="block size-square flex-none bg-yellow" />;
}

function Fact({ slug, id, none }: { slug: string; id: string | null; none?: string }) {
  const read = useQuery({ ...claimQuery(slug, id ?? ""), enabled: id !== null });
  if (id === null) return <p className="text-grey-5">{none}</p>;
  if (read.isError) return <p className="text-grey-5">{W.readFailed}</p>;
  if (!read.data) return <p className="text-grey-5">{W.reading}</p>;
  return <p className="line-clamp-3 leading-normal">{readDates(read.data.claim.body)}</p>;
}

export function ChangeCard({
  slug,
  id,
  rest = false,
  set: given,
  fromFact = false,
}: {
  slug: string;
  id: string;
  /** At rest: the counts only, read when the card comes into view; the lines are one press away. */
  rest?: boolean;
  /** The set as a list gave it: shown at once, before the read. */
  set?: ChangeSetView;
  /** The request was made from one fact: a set with no line says so in its own words. */
  fromFact?: boolean;
}) {
  const queries = useQueryClient();
  const panel = usePanel();
  const [ref, seen] = useInView<HTMLElement>();
  const read = useQuery({
    ...changeQuery(slug, id),
    enabled: !rest || seen,
    refetchInterval: (q) => {
      const s = q.state.data?.set ?? given;
      return s !== undefined && moving(s) ? MOVING_MS : false;
    },
  });
  const [all, setAll] = useState(false);
  const sent = useRef(false);
  const undo = useMutation({
    mutationFn: () => api.undoChange(slug, id),
    onSuccess: () => refreshAfterChange(queries, slug),
    onError: () => {
      sent.current = false;
      // Someone decided first, or the days ran out: read what is true now.
      void queries.invalidateQueries({ queryKey: ["changes", slug] });
    },
  });
  const set = read.data?.set ?? given;
  if (set === undefined)
    return (
      <p ref={ref as React.RefObject<HTMLParagraphElement>} className="text-grey-6">
        {read.isError ? (
          <>
            {W.readFailed}{" "}
            <button type="button" className="underline" onClick={() => void read.refetch()}>
              {W.again}
            </button>
          </>
        ) : (
          W.reading
        )}
      </p>
    );

  const state =
    fromFact && set.state === "failed" && set.note === "no_match"
      ? { word: TELL.fromFact, live: false }
      : stateWord(set);
  const tense = tenseOf(set.state);
  const by = read.data?.by_action;
  const examples = read.data?.examples ?? [];
  const title =
    set.kind === "fix" ? `${KIND_TITLE.fix} · ${dayTime(set.made_at)}` : KIND_TITLE[set.kind];
  const file = set.kind !== "fix" && set.note !== null && set.note !== "" ? set.note : null;
  return (
    <article ref={ref} aria-label={title} className="grid gap-3 text-name">
      <header className="grid gap-1">
        <h3 className="lbl text-grey-5">{title}</h3>
        {file !== null && <p className="break-words text-[15px] font-medium">{file}</p>}
        <p className="flex items-start gap-2 leading-normal">
          {state.live && (
            <span className="mt-1.5">
              <Mark />
            </span>
          )}
          <span role="status" data-state={set.state}>
            {state.word}
          </span>
        </p>
      </header>

      {by !== undefined && (by.replace > 0 || by.retire > 0) && (
        <ul className="num grid gap-0.5 text-grey-6">
          {by.replace > 0 && <li>{countWord(by.replace, "replace", tense)}</li>}
          {by.retire > 0 && <li>{countWord(by.retire, "retire", tense)}</li>}
        </ul>
      )}

      {!rest && examples.length > 0 && (
        <ol aria-label="Örnekler" className="grid gap-2">
          {examples.map((line) => (
            <li
              key={line.n}
              className="grid grid-cols-2 gap-3 border-t border-grey-2 pt-2 leading-normal"
            >
              <div className="grid gap-0.5">
                <span className="text-num text-grey-5">{W.before}</span>
                <Fact slug={slug} id={line.claim_id} />
              </div>
              <div className="grid gap-0.5">
                <span className="text-num text-grey-5">{W.after}</span>
                <Fact slug={slug} id={line.new_claim_id} none={W.nothingAfter} />
              </div>
            </li>
          ))}
        </ol>
      )}

      {!rest && set.lines > examples.length && examples.length > 0 && (
        <div className="grid gap-2">
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll(!all)}
            className={`${button()} w-fit`}
          >
            {all ? W.hideAll : W.showAll(set.lines)}
          </button>
          {all && <ChangeLines slug={slug} id={id} total={set.lines} />}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {rest && (
          <button
            type="button"
            onClick={() => panel.open("change", { slug, id })}
            className={button()}
          >
            {W.details}
          </button>
        )}
        {canUndo(set) && (
          <button
            type="button"
            disabled={undo.isPending}
            onClick={() => {
              if (sent.current) return;
              sent.current = true;
              undo.mutate();
            }}
            className={`${button()} disabled:cursor-default disabled:text-grey-5`}
          >
            {undo.isPending ? W.undoing : W.undo}
          </button>
        )}
      </div>
      {undo.isError && (
        <p role="alert" className="text-risk leading-normal">
          {refusalWord(failureCode(undo.error))}
        </p>
      )}
    </article>
  );
}
