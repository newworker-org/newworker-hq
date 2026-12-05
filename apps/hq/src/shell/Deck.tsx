// The deck: the strip pulled up. Three tabs, each a list read from what the service already gives.
//   Şimdi     the newest steps of /api/live; the count is the tasks that took a step in the last
//             RUNNING_MS (a task that is working now)
//   Sırada    waiting for its turn. The queue has no read the screen can ask yet (GET /api/queue is
//             in the contract, not in the service): the tab says so and shows no number.
//   Sorunlar  the steps of /api/live that failed or were blocked, newest first. A step carries
//             its verb and its state, not a reason in words: the line says what it knows.
// Nothing here is invented: a list with no source says so in one line.

import { useId, useState } from "react";
import { stepWords, workerWord } from "../ui/words.js";
import type { LiveStep } from "./liveFeed.js";
import { ZoneButton } from "./ZoneButton.js";

export const RUNNING_MS = 15_000;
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

function Line({ step, reason = false }: { step: LiveStep; reason?: boolean }) {
  return (
    <>
      <span className="num flex-none text-grey-5">{hour(step.at)}</span>
      <span className="flex-none font-medium">{workerWord(step.worker)}</span>
      <span className="min-w-0 truncate text-grey-6">
        {stepWords(step.verb, step.target)}
        {step.brain_name ? ` · ${step.brain_name}` : ""}
      </span>
      {reason && <span className="ml-auto flex-none text-risk">{STATE_WORD[step.state]}</span>}
    </>
  );
}

const TABS = [
  ["now", "Şimdi"],
  ["queue", "Sırada"],
  ["stops", "Sorunlar"],
] as const;
type Tab = (typeof TABS)[number][0];

export function Deck({ steps, now = Date.now() }: { steps: readonly LiveStep[]; now?: number }) {
  const [tab, setTab] = useState<Tab>("now");
  const id = useId();
  const working = new Set(
    steps.filter((s) => now - new Date(s.at).getTime() < RUNNING_MS).map((s) => s.task_id),
  ).size;
  const stops = steps.filter((s) => s.state === "failed" || s.state === "blocked");
  const count: Record<Tab, number | null> = { now: working, queue: null, stops: stops.length };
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
  const empty = (words: string) => <p className="px-gutter py-2 text-grey-5">{words}</p>;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-row flex-none items-center border-b border-grey-2 pr-2 pl-gutter">
        <div role="tablist" aria-label="Alt şerit" className="flex h-full flex-1 gap-1">
          {TABS.map(([key, name]) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`${id}-${key}`}
              aria-selected={tab === key}
              aria-controls={`${id}-panel`}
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
        {tab === "now" && (rows(steps) ?? empty("Şu an çalışan bir iş yok."))}
        {tab === "queue" && empty("Sıradaki işler henüz görünmüyor.")}
        {tab === "stops" && (rows(stops, true) ?? empty("Durmuş ya da olmamış bir iş yok."))}
      </div>
    </div>
  );
}
