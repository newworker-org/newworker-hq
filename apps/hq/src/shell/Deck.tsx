// The deck: the strip pulled up. Tabs, each a list read from what the service already gives.
//   Şimdi     one row for each task that took a step in the last RUNNING_MS (a task that is working
//             now), showing that task's newest step; the count is the number of rows
//   Sorunlar  the steps of /api/live that failed or were blocked, newest first, without the ones the
//             same task has since done again (a step that failed and was tried again is not a problem).
//             It reads only the latest lines the feed keeps, so it carries no count. A step carries
//             its verb and its state, not a reason in words: the line says what it knows.
//   Sırada    (waiting for its turn) is left out until the screen has a read for the queue (GET
//             /api/queue is in the contract, not in the service). No tab, no number, nothing invented.
// Left and right arrows, Home and End move between the tabs.

import { type KeyboardEvent, useId, useRef, useState } from "react";
import { stepWords, workerWord } from "../ui/words.js";
import type { LiveStep } from "./liveFeed.js";
import { isWaitNote, RUNNING_MS, type Wait, waitOf } from "./wait.js";
import { waitingWords } from "./waitWords.js";
import { ZoneButton } from "./ZoneButton.js";

export { RUNNING_MS };
/** The lines a tab shows. */
export const DECK_LINES = 7;

const two = (n: number) => String(n).padStart(2, "0");
/** "14.30": the hour of a step, in the browser's own time. */
export function hour(moment: string): string {
  const at = new Date(moment);
  return `${two(at.getHours())}.${two(at.getMinutes())}`;
}

/** What a step that did not go through says: its state, in one word. */
export const STATE_WORD: Record<LiveStep["state"], string> = {
  ok: "tamam",
  skipped: "atlandı",
  failed: "olmadı",
  blocked: "engellendi",
};

/**
 * Task R2: why a task ended, in plain words, for the codes the loop writes on a failed end. Any other code, or none,
 * keeps the state's one word.
 */
export const PROBLEM_WORDS: Readonly<Record<string, string>> = {
  provider_refused: "model isteği geri çevirdi",
  bad_reply: "modelin yanıtı okunamadı",
  tool_errors: "üst üste üç hata",
  model_down: "model yanıt vermedi",
  timeout: "model zamanında yanıt vermedi",
  held_back: "çok fazla kişisel veri",
  other: "beklenmeyen bir hata",
  cap: "harcama sınırı doldu",
};

/** What a line of Sorunlar says at its end: the reason in words when there is one, else the state. */
export const problemWord = (step: LiveStep): string =>
  (step.reason ? PROBLEM_WORDS[step.reason] : undefined) ?? STATE_WORD[step.state];

function Line({ step, reason = false }: { step: LiveStep; reason?: boolean }) {
  return (
    <>
      <span className="num flex-none text-grey-5">{hour(step.at)}</span>
      <span className="flex-none font-medium">{workerWord(step.worker)}</span>
      <span className="min-w-0 truncate text-grey-6">
        {stepWords(step.verb, step.target)}
        {step.brain_name ? ` · ${step.brain_name}` : ""}
      </span>
      {reason && <span className="ml-auto flex-none text-risk">{problemWord(step)}</span>}
    </>
  );
}

const TABS = [
  ["now", "Şimdi"],
  ["stops", "Sorunlar"],
] as const;
type Tab = (typeof TABS)[number][0];

/** The newest step of each task that took a step within RUNNING_MS. `steps` is newest first. */
export function workingNow(steps: readonly LiveStep[], now: number): LiveStep[] {
  const seen = new Set<string>();
  const rows: LiveStep[] = [];
  for (const step of steps) {
    if (
      isWaitNote(step) ||
      now - new Date(step.at).getTime() >= RUNNING_MS ||
      seen.has(step.task_id)
    )
      continue;
    seen.add(step.task_id);
    rows.push(step);
  }
  return rows;
}

/** The steps that failed or were blocked and that the same task has not done again since. Newest first. */
export function stopped(steps: readonly LiveStep[]): LiveStep[] {
  const doneAgain = new Map<string, number>();
  for (const step of steps) {
    if (step.state === "ok")
      doneAgain.set(step.task_id, Math.max(doneAgain.get(step.task_id) ?? 0, step.seq));
  }
  return steps.filter(
    (s) =>
      !isWaitNote(s) &&
      (s.state === "failed" || s.state === "blocked") &&
      (doneAgain.get(s.task_id) ?? 0) < s.seq,
  );
}

export function Deck({
  steps,
  now = Date.now(),
  failed = null,
  wait,
}: {
  steps: readonly LiveStep[];
  now?: number;
  /** Why the last ask of the feed failed, or null. */
  failed?: unknown;
  /** The strip's own answer, so both name one reason; worked out here when the deck stands alone. */
  wait?: Pick<Wait, "reason">;
}) {
  const [tab, setTab] = useState<Tab>("now");
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const working = workingNow(steps, now);
  const stops = stopped(steps);
  const reason = (wait ?? waitOf(steps, now, failed)).reason;
  const count: Record<Tab, number | null> = { now: working.length, stops: null };
  const move = (event: KeyboardEvent) => {
    const at = TABS.findIndex(([key]) => key === tab);
    const to =
      event.key === "ArrowRight"
        ? (at + 1) % TABS.length
        : event.key === "ArrowLeft"
          ? (at + TABS.length - 1) % TABS.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? TABS.length - 1
              : null;
    if (to === null) return;
    event.preventDefault();
    const next = TABS[to];
    if (!next) return;
    setTab(next[0]);
    list.current?.querySelectorAll<HTMLElement>("[role=tab]")[to]?.focus();
  };
  const rows = (list: readonly LiveStep[], reason = false) =>
    list.length === 0 ? null : (
      <ol aria-label={reason ? "Sorunlar" : "Son satırlar"} className="grid">
        {list.slice(0, DECK_LINES).map((step) => (
          <li
            key={step.seq}
            className="flex h-row items-center gap-3 border-b border-grey-2 px-gutter last:border-b-0"
          >
            <Line step={step} reason={reason} />
          </li>
        ))}
      </ol>
    );
  const empty = (words: string, more?: string) => (
    <div className="px-gutter py-2 text-grey-5">
      <p>{words}</p>
      {more && <p>{more}</p>}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-row flex-none items-center border-b border-grey-2 pr-2 pl-gutter">
        <div
          ref={list}
          role="tablist"
          aria-label="Alt şerit"
          onKeyDown={move}
          className="flex h-full flex-1 gap-1"
        >
          {TABS.map(([key, name]) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`${id}-${key}`}
              aria-selected={tab === key}
              aria-controls={`${id}-panel`}
              tabIndex={tab === key ? 0 : -1}
              onClick={() => setTab(key)}
              className={`flex h-full cursor-pointer items-center gap-2 px-2.5 -outline-offset-2 hover:text-paper ${
                tab === key ? "border-b border-paper text-paper" : "text-grey-5"
              }`}
            >
              {name}
              {count[key] !== null && <span className="num text-grey-5">{count[key]}</span>}
            </button>
          ))}
        </div>
        <ZoneButton zone="deck" />
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-${tab}`}
        className="min-h-0 flex-1 overflow-auto [scrollbar-color:var(--color-grey-2)_transparent] [scrollbar-width:thin]"
      >
        {tab === "now" &&
          (rows(working) ??
            // Offline the strip already says the lost line, and "no work" is a claim the screen cannot know.
            (reason === "offline"
              ? empty(waitingWords("offline"))
              : empty("Şu an çalışan bir iş yok.", reason ? waitingWords(reason) : undefined)))}
        {tab === "stops" && (rows(stops, true) ?? empty("Durmuş ya da olmamış bir iş yok."))}
      </div>
    </div>
  );
}
