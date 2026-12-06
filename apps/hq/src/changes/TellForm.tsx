// "Düzelt: söyle": the person says what is wrong and what is right, and the Düzeltici proposes one change set.
// POST changes answers a task, not a set, so the screen finds its own proposal as the first fix set that was not
// in the list before the call (contract request 7), reading the list every 2 seconds until that set leaves
// "Hazırlanıyor". What was typed stays through every failure.

import { changesBody } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { brainQuery, changesQuery } from "../api/queries.js";
import { button } from "../ui/bits.js";
import { refreshAfterChange } from "./after.js";
import { ChangeCard, Mark } from "./ChangeCard.js";
import { TELL } from "./words.js";

export const INSTRUCTION_MAX = changesBody.shape.instruction.maxLength ?? 4000;
/** How often the list is read while the Düzeltici works, and when the screen stops waiting. */
export const POLL_MS = 2000;
export const GIVE_UP_MS = 20 * 60 * 1000;

const field =
  "w-full border border-grey-3 bg-night px-2.5 py-2 text-name text-paper outline-none focus:border-grey-6";

export function TellForm({
  slug,
  area: given,
  onCancel,
}: {
  slug: string;
  /** The area of the fact it was opened from. */
  area?: string;
  onCancel?: () => void;
}) {
  const queries = useQueryClient();
  const ids = useId();
  const sections = useQuery(brainQuery(slug)).data?.sections ?? [];
  const [text, setText] = useState("");
  const [area, setArea] = useState(given ?? "");
  const [phase, setPhase] = useState<"form" | "sending" | "waiting">("form");
  const [failure, setFailure] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [known, setKnown] = useState<ReadonlySet<string>>(new Set());
  const [since, setSince] = useState(0);
  const sent = useRef(false);
  const message = useRef<HTMLParagraphElement>(null);

  const trimmed = text.trim();
  const problem =
    trimmed === ""
      ? TELL.empty
      : trimmed.length > INSTRUCTION_MAX
        ? TELL.tooLong(INSTRUCTION_MAX)
        : null;

  const submit = async () => {
    if (problem !== null) {
      setTried(true);
      // The line that says why gets the focus once it is drawn.
      setTimeout(() => message.current?.focus(), 0);
      return;
    }
    if (sent.current) return;
    sent.current = true;
    setPhase("sending");
    setFailure(null);
    try {
      // What is on the list now is not ours: the proposal is the first fix set that comes after.
      const before = await queries.fetchQuery({
        ...changesQuery(slug, { limit: 50 }),
        staleTime: 0,
      });
      await api.proposeChange(slug, { instruction: trimmed, ...(area === "" ? {} : { area }) });
      setKnown(new Set(before.sets.map((s) => s.id)));
      setSince(Date.now());
      setPhase("waiting");
      refreshAfterChange(queries, slug);
    } catch (error) {
      sent.current = false;
      const code = failureCode(error);
      setFailure(TELL.refused[code] ?? TELL.other);
      setPhase("form");
    }
  };

  const waiting = phase === "waiting";
  const list = useQuery({
    ...changesQuery(slug, { limit: 50 }),
    enabled: waiting,
    refetchInterval: POLL_MS,
    staleTime: 0,
  });
  const mine = list.data?.sets.find((s) => s.kind === "fix" && !known.has(s.id));
  const ready = mine !== undefined && !(mine.state === "proposed" && mine.lines === 0);
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!waiting || ready) return;
    const timer = setTimeout(() => setLate(true), Math.max(0, since + GIVE_UP_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [waiting, ready, since]);

  if (waiting) {
    return (
      <section aria-label={TELL.title} className="grid gap-3 border border-grey-3 p-3">
        {ready ? (
          <>
            <ChangeCard slug={slug} id={mine.id} />
            {mine.state === "proposed" && <p className="text-num text-grey-5">{TELL.onTheWay}</p>}
          </>
        ) : (
          <p role="status" className="flex items-center gap-2 text-name">
            <Mark />
            {late ? TELL.waitedLong : TELL.working}
          </p>
        )}
        {(ready || late) && (
          <div className="flex gap-2">
            <button
              type="button"
              className={button()}
              onClick={() => {
                sent.current = false;
                setPhase("form");
                setLate(false);
              }}
            >
              {TELL.another}
            </button>
          </div>
        )}
      </section>
    );
  }

  return (
    <form
      aria-label={TELL.title}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && onCancel) {
          e.preventDefault();
          onCancel();
        }
      }}
      className="grid gap-3 border border-grey-3 p-3"
    >
      <label htmlFor={`${ids}-text`} className="grid gap-1 text-num text-grey-5">
        <span className="flex justify-between">
          {TELL.field}
          <span className="num">{TELL.count(trimmed.length, INSTRUCTION_MAX)}</span>
        </span>
        <textarea
          id={`${ids}-text`}
          // biome-ignore lint/a11y/noAutofocus: the person pressed Düzelt: söyle to type here
          autoFocus
          rows={5}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={`${field} resize-y leading-normal`}
        />
      </label>
      <label htmlFor={`${ids}-area`} className="grid gap-1 text-num text-grey-5">
        {TELL.area}
        <select
          id={`${ids}-area`}
          value={area}
          onChange={(e) => setArea(e.target.value)}
          className={field}
        >
          <option value="">{TELL.allAreas}</option>
          {sections.map((s) => (
            <option key={s.code} value={s.code}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {(failure !== null || ((tried || text !== "") && problem !== null)) && (
        <p
          ref={message}
          tabIndex={-1}
          role="alert"
          className="text-name leading-normal text-risk outline-none"
        >
          {failure ?? problem}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          aria-disabled={phase === "sending" || problem !== null}
          className={`${button(true)} aria-disabled:cursor-default aria-disabled:opacity-100 aria-disabled:border-grey-3 aria-disabled:bg-grey-3 aria-disabled:text-grey-5`}
        >
          {phase === "sending" ? TELL.asking : TELL.ask}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className={button()}>
            {TELL.cancel}
          </button>
        )}
      </div>
    </form>
  );
}
