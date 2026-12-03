// The working sign: seven records. Ara: attention sweeps over them. Oku: it rests on some and keeps
// them. Yaz: it links the kept ones, one link per hop. Denetle: it walks the links again and each one
// turns firm. It moves only while the Brain works. The drawing is the approved preview's
// (preview/ask-look-2, "thoughtSVG", "hop", "paint").
//
// Which step is lit comes only from the steps the task reports (GET tasks/:id/steps), read by
// `phaseOf` below. Nothing here is timed to look busy.

import { useEffect, useRef, useState } from "react";
import type { Answer, Step } from "./types.js";

/**
 * The names the screen shows. Oku and Yaz are one model call today (the engine reports no end of
 * reading), so they are one step with one name until the engine reports reading apart.
 */
export const STEP_NAMES = ["Ara", "Oku ve yaz", "Denetle"] as const;
/** Which of the drawing's four steps (0 Ara, 1 Oku, 2 Yaz, 3 Denetle) each name stands for. */
const NAME_STEPS: readonly (readonly number[])[] = [[0], [1, 2], [3]];

/** Where a working answer stands, from what its task reported. */
export type Phase = {
  /** The steps running now (0 Ara, 1 Oku, 2 Yaz, 3 Denetle). Oku and Yaz are one model call, so they light together. */
  on: number[];
  /** The steps that really ran to their end. */
  done: number[];
  /** The live sentence. */
  sentence: string;
};

/**
 * The real verbs, in the order the Answerer writes them (services/access/src/work/answerer.ts):
 * asked (the sort call), split, ran (meaning search), sent (passages chosen), extra, asked (the
 * answer call: it reads the passages and writes the answer in one go), read "answer" (the code
 * checks each citation and quote), timed. The recorded mode writes found, read, checked.
 * Any other verb (skipped, flagged, failed, ...) says nothing about the step and moves nothing.
 */
export function phaseOf(steps: readonly Step[]): Phase {
  let reached = 0; // 0 searching, 1 reading and writing, 2 checking, 3 all done
  let sawSent = false;
  let rewriting = false;
  let cut = false;
  for (const s of steps) {
    if (s.state === "failed" && s.verb === "failed" && sawSent && CUT.test(s.error ?? "")) {
      // The answer came back cut at its cap (services/access/src/work/reply.ts): it is asked once
      // more, so it is being written again, not checked. A second cut ends the writing.
      rewriting = AGAIN.test(s.error ?? "");
      cut = !rewriting;
      reached = Math.min(reached, 1);
      continue;
    }
    if (s.state !== "ok") continue;
    if (s.verb === "sent" || s.verb === "found") {
      sawSent = true;
      reached = Math.max(reached, 1);
    } else if (s.verb === "asked" && sawSent) {
      reached = Math.max(reached, 2);
      rewriting = false;
    } else if (s.verb === "read" && s.target !== "answer") {
      // The recorded mode: the model call that read the passages and wrote the answer.
      reached = Math.max(reached, 2);
    } else if ((s.verb === "read" && s.target === "answer") || s.verb === "checked") {
      reached = 3;
    }
  }
  if (cut) return { on: [], done: [0, 1, 2], sentence: "Bitiriyor" };
  if (reached === 1 && rewriting)
    return { on: [1, 2], done: [0], sentence: "Cevap yarıda kesildi, yeniden yazıyor" };
  if (reached === 0) return { on: [0], done: [], sentence: "Kaynakları arıyor" };
  if (reached === 1) return { on: [1, 2], done: [0], sentence: "Okuyor ve cevabı yazıyor" };
  if (reached === 2)
    return { on: [3], done: [0, 1, 2], sentence: "Her cümleyi kaynağıyla karşılaştırıyor" };
  return { on: [], done: [0, 1, 2, 3], sentence: "Bitiriyor" };
}

/** A failed step of a reply cut at its cap, and the words that say it is asked once more. */
const CUT = /cut at its cap/;
const AGAIN = /asking once more/;

/** How many of the four steps really ran, for the folded line. */
export function stepsRan(steps: readonly Step[]): number {
  return phaseOf(steps).done.length;
}

/** "4 adımda buldu · 6,8 sn", or "Buldu · 6,8 sn" when the task reported no step. */
export function foldLine(answer: Answer, steps: readonly Step[], secs: string): string {
  const n = stepsRan(steps);
  const verb = answer.found ? "buldu" : "baktı";
  const head = n > 0 ? `${n} adımda ${verb}` : verb === "buldu" ? "Buldu" : "Baktı";
  return secs === "" ? head : `${head} · ${secs} sn`;
}

// ---------- the drawing ----------

const PTS: [number, number][] = [
  [3, 8],
  [12, 3],
  [22, 9],
  [33, 5],
  [8, 21],
  [19, 17],
  [30, 23],
];
const EVERY = [150, 420, 380, 300];

type Link = { key: string; a: number; b: number; ok: boolean };
type Thought = {
  kept: number[];
  links: Link[];
  at: number;
  chk: number;
  hot?: string;
  prev?: Link;
};

const fresh = (): Thought => ({ kept: [], links: [], at: 0, chk: 0 });

function hop(th: Thought, i: number) {
  const n = PTS.length;
  const other = (set: number[]) => {
    let k: number;
    do {
      k = set[Math.floor(Math.random() * set.length)] as number;
    } while (k === th.at && set.length > 1);
    return k;
  };
  if (i === 0) th.at = (th.at + 3) % n;
  if (i === 1) {
    th.at = other(
      [...Array(n).keys()]
        .filter((k) => !th.kept.includes(k))
        .concat(th.kept.length >= 5 ? th.kept : []),
    );
    if (th.kept.length < 5 && !th.kept.includes(th.at)) th.kept.push(th.at);
  }
  if (i === 2) {
    if (th.kept.length < 2) th.kept = [0, 2, 4, 5, 6];
    const from = th.kept.includes(th.at) ? th.at : (th.kept[0] as number);
    const to = other(th.kept.filter((k) => k !== from));
    const key = [from, to].sort().join("-");
    if (!th.links.some((l) => l.key === key) && th.links.length < 6)
      th.links.push({ key, a: from, b: to, ok: false });
    th.hot = key;
    th.at = to;
  }
  if (i === 3) {
    if (th.links.length === 0) return;
    const l = th.links[th.chk % th.links.length] as Link;
    if (th.prev) th.prev.ok = true;
    th.hot = l.key;
    th.prev = l;
    th.at = l.b;
    th.chk++;
  }
}

/** A still frame of a step, for prefers-reduced-motion and for the first paint. */
function still(i: number): Thought {
  const th = fresh();
  if (i >= 1) th.kept = [0, 2, 4, 5, 6];
  if (i === 1) th.at = 5;
  if (i >= 2) {
    const pairs: [number, number][] = [
      [0, 2],
      [2, 5],
      [5, 4],
      [5, 6],
    ];
    th.links = pairs.map(([a, b]) => ({ key: `${a}-${b}`, a, b, ok: i === 3 }));
    th.at = 6;
  }
  return th;
}

const reduced = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The seven points. `step` is the step the sign plays (-1: none, it stands still). */
export function Thought({ step }: { step: number }) {
  const th = useRef<Thought>(fresh());
  const [, paint] = useState(0);
  useEffect(() => {
    if (step < 0) return;
    if (reduced()) {
      th.current = still(step);
      paint((n) => n + 1);
      return;
    }
    // Oku and Yaz light together (one model call): the sign reads first, then links what it kept.
    let i = step;
    const timer = setInterval(() => {
      if (i === 1 && th.current.kept.length >= 5 && th.current.at === th.current.kept.at(-1)) i = 2;
      hop(th.current, i);
      paint((n) => n + 1);
    }, EVERY[step]);
    return () => clearInterval(timer);
  }, [step]);
  const t = th.current;
  return (
    <svg
      data-thought=""
      viewBox="0 0 36 26"
      aria-hidden="true"
      className="h-[30px] w-10 flex-none overflow-visible"
    >
      <g>
        {t.links.map((l) => {
          const [x1, y1] = PTS[l.a] as [number, number];
          const [x2, y2] = PTS[l.b] as [number, number];
          const tone =
            step >= 0 && l.key === t.hot
              ? "stroke-yellow"
              : l.ok
                ? "stroke-paper"
                : "stroke-grey-6";
          return (
            <line
              key={l.key}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              strokeWidth={1}
              className={`${tone} transition-[stroke]`}
            />
          );
        })}
      </g>
      {PTS.map(([cx, cy], k) => {
        const head = step >= 0 && k === t.at;
        const tone = head ? "fill-yellow" : t.kept.includes(k) ? "fill-paper" : "fill-grey-4";
        return (
          <circle
            // biome-ignore lint/suspicious/noArrayIndexKey: the seven points never move
            key={k}
            cx={cx}
            cy={cy}
            r={head ? 2.6 : 1.7}
            data-head={head || undefined}
            className={`${tone} transition-[fill]`}
          />
        );
      })}
    </svg>
  );
}

/** The working line: the sign, the live sentence, and the four step names with the current one lit. */
export function Working({ steps }: { steps: readonly Step[] }) {
  const phase = phaseOf(steps);
  // The sign plays the first step that runs now; with none running it stands still.
  const playing = phase.on[0] ?? -1;
  return (
    <div
      role="status"
      aria-live="polite"
      data-working=""
      className="flex min-h-[30px] flex-wrap items-center gap-x-4 gap-y-1"
    >
      <Thought step={playing} />
      <span className="text-[15px] text-paper">
        {phase.sentence}
        <span className="text-grey-5">…</span>
      </span>
      {/* On a phone the names are left out: the sentence says the step (preview, phone). */}
      <span className="ml-auto flex gap-1.5 text-[12px] text-grey-5 max-[640px]:hidden">
        {STEP_NAMES.map((name, i) => {
          const own = NAME_STEPS[i] ?? [];
          const on = own.some((k) => phase.on.includes(k));
          const done = own.every((k) => phase.done.includes(k));
          return (
            <span key={name} className="flex gap-1.5 py-0.5">
              {i > 0 && <span aria-hidden="true">·</span>}
              <span
                data-on={on || undefined}
                className={on ? "text-paper" : done ? "text-grey-6" : "text-grey-5"}
              >
                {name}
              </span>
            </span>
          );
        })}
      </span>
    </div>
  );
}
