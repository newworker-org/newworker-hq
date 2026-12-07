// "Düzelt: söyle": the person says what is wrong and what is right, and the Düzeltici proposes one change set.
// POST changes answers a task, not a set, so the screen finds its own proposal as the first fix set that was not
// in the list before the call (contract request 7), reading the list every 2 seconds until that set leaves
// "Hazırlanıyor". What was typed stays through every failure.

import { changesBody } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { api, failureCode } from "../api/client.js";
import { brainQuery, changeQuery, changesQuery } from "../api/queries.js";
import { typingIn } from "../shell/keys.js";
import { button } from "../ui/bits.js";
import { refreshAfterChange } from "./after.js";
import { ChangeCard, Mark } from "./ChangeCard.js";
import { TELL } from "./words.js";

export const INSTRUCTION_MAX = changesBody.shape.instruction.maxLength ?? 4000;
/** How often the list is read while the Düzeltici works, and when the screen stops waiting. */
export const WAIT = { poll: 2000, giveUp: 20 * 60 * 1000 };

const field =
  "w-full border border-grey-3 bg-night px-2.5 py-2 text-name text-paper outline-none focus:border-grey-6";

/**
 * The fix set this form made: of the sets new since the send (the list is newest first) the OLDEST, since the
 * form's own call came before any read and a set another person made meanwhile came after it.
 */
function oldestNew<T extends { id: string; kind: string }>(
  sets: T[],
  known: ReadonlySet<string>,
): T | undefined {
  return sets.filter((s) => s.kind === "fix" && !known.has(s.id)).at(-1);
}

export function TellForm({
  slug,
  area: given,
  claimId,
  claimWaiting = false,
  onCancel,
}: {
  slug: string;
  /** The area of the fact it was opened from. */
  area?: string;
  /** The fact it was opened from: the request always holds this fact. */
  claimId?: string;
  /** That fact is still waiting in Bekleyen (it is `proposed`). */
  claimWaiting?: boolean;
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
  // The set is found once and kept: from then on nobody else's fix can take the form over.
  const [mineId, setMineId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [late, setLate] = useState(false);
  const root = useRef<HTMLElement>(null);
  const sent = useRef(false);
  const message = useRef<HTMLParagraphElement>(null);

  // The contract's POST changes has no field for a fact: it goes as the first line, `[bilgi:<id>]`, which the
  // service takes off the words and keeps as the task's target.
  const mark = claimId === undefined ? "" : `[bilgi:${claimId}]\n`;
  const room = INSTRUCTION_MAX - mark.length;
  const trimmed = text.trim();
  // A typed marker would name a fact with no sheet behind it, or be a second one: the service refuses both.
  const problem =
    trimmed === ""
      ? TELL.empty
      : /^\[bilgi:/i.test(trimmed)
        ? TELL.marker
        : trimmed.length > room
          ? TELL.tooLong(room)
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
    let before: ReadonlySet<string> = new Set();
    let posted = false;
    const wait = (setOf: string | null) => {
      setKnown(before);
      setMineId(setOf);
      setReady(false);
      setLate(false);
      setSince(Date.now());
      setPhase("waiting");
      refreshAfterChange(queries, slug);
    };
    try {
      // What is on the list now is not ours: the proposal is the first fix set that comes after.
      const first = await queries.fetchQuery({
        ...changesQuery(slug, { limit: 50 }),
        staleTime: 0,
      });
      before = new Set(first.sets.map((s) => s.id));
      posted = true;
      const started = await api.proposeChange(slug, {
        instruction: `${mark}${trimmed}`,
        ...(area === "" ? {} : { area }),
      });
      void started;
      wait(null);
    } catch (error) {
      sent.current = false;
      const code = failureCode(error);
      // A lost reply does not say the call was lost: the set may be written already. Look once before offering
      // another send, so one typed text never makes two proposals (the contract has no key to make a send safe).
      if (posted && (code === "no_answer" || code === "offline")) {
        try {
          const list = await queries.fetchQuery({
            ...changesQuery(slug, { limit: 50 }),
            staleTime: 0,
          });
          const found = oldestNew(list.sets, before);
          if (found !== undefined) {
            sent.current = true;
            return wait(found.id);
          }
        } catch {
          // Nothing readable: the person is told, and may send again.
        }
      }
      setFailure(TELL.refused[code] ?? TELL.other);
      setPhase("form");
    }
  };

  const waiting = phase === "waiting";
  // The form is gone after Öneri iste: the focus goes to the waiting line, not to the page.
  useEffect(() => {
    if (waiting) root.current?.focus();
  }, [waiting]);
  // One loop: find the set once (the first read after the 202 already holds it), then read that one set until it
  // leaves "Hazırlanıyor". It stops when the set is ready, at the time limit, when the form goes away, and it
  // reads nothing while the panel is shut (the panel stays drawn but `inert`).
  useEffect(() => {
    if (!waiting || ready || late) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let id = mineId;
    const tick = async () => {
      if (stopped) return;
      if (Date.now() - since >= WAIT.giveUp) return setLate(true);
      if (!root.current?.closest("[inert]")) {
        try {
          if (id === null) {
            const list = await queries.fetchQuery({
              ...changesQuery(slug, { limit: 50 }),
              staleTime: 0,
            });
            if (stopped) return;
            id = oldestNew(list.sets, known)?.id ?? null;
            if (id !== null) setMineId(id);
          }
          if (id !== null) {
            const read = await queries.fetchQuery({ ...changeQuery(slug, id), staleTime: 0 });
            if (stopped) return;
            // A set that failed has left Hazırlanıyor: the card says why, in the sentence of its code.
            if (!(read.set.state === "proposed" && read.set.lines === 0)) return setReady(true);
          }
        } catch {
          // The next turn reads again.
        }
      }
      timer = setTimeout(() => void tick(), WAIT.poll);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [waiting, ready, late, slug, since, known, mineId, queries]);

  if (waiting) {
    return (
      <section
        ref={root}
        tabIndex={-1}
        aria-label={TELL.title}
        className="grid gap-3 border border-grey-3 p-3 outline-none"
      >
        {ready && mineId !== null ? (
          <ChangeCard slug={slug} id={mineId} fromFact={claimId !== undefined} />
        ) : (
          <p role="status" className="flex items-center gap-2 text-name">
            <Mark />
            {late ? TELL.waitedLong : TELL.working}
          </p>
        )}
        {claimWaiting && <p className="text-grey-6 leading-normal">{TELL.stillWaiting}</p>}
        {(ready || late) && (
          <div className="flex gap-2">
            {late && (
              <button
                type="button"
                className={button()}
                onClick={() => {
                  setSince(Date.now());
                  setLate(false);
                }}
              >
                {TELL.lookAgain}
              </button>
            )}
            <button
              type="button"
              className={button()}
              onClick={() => {
                sent.current = false;
                setPhase("form");
                setMineId(null);
                setReady(false);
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
        // The first Esc leaves the text field (the frame does that) and keeps what was typed; Esc from the
        // area or a button lets go of the form.
        if (e.key === "Escape" && onCancel && !typingIn(e.target)) {
          e.preventDefault();
          onCancel();
        }
      }}
      className="grid gap-3 border border-grey-3 p-3"
    >
      <label htmlFor={`${ids}-text`} className="grid gap-1 text-num text-grey-5">
        <span className="flex justify-between">
          {TELL.field}
          <span className="num">{TELL.count(trimmed.length, room)}</span>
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
