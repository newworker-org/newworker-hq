// Time words in a question (task R19b, step b). Pure: no database, no model. "en son", "güncel", "şu an", "artık" ask for
// the newest; "2023 sonunda", "Mart 2024", "2024'te" name a window. The same words in plain Latin letters work too.
// The result only lifts passages in the mix (data/passages.ts). It never removes one.

import { fold, latin, unmark } from "../work/fold.js";

/** The lift strengths, set before any run (reports/r19b.md): none, and three values of the owner grid's size. */
export const TIME_GRID = [0, 1 / 60, 1 / 40, 1 / 30] as const;

export type TimeWindow =
  /** Newest first: the window is worked out from the dates the candidates hold (resolveWindow). */
  | { kind: "newest" }
  /** From and to, both days included, as YYYY-MM-DD. */
  | { kind: "window"; from: string; to: string };

export type ResolvedWindow = { from: string; to: string; newest: boolean };

const MONTHS = [
  "ocak",
  "subat",
  "mart",
  "nisan",
  "mayis",
  "haziran",
  "temmuz",
  "agustos",
  "eylul",
  "ekim",
  "kasim",
  "aralik",
];

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const validYear = (y: number) => y >= 1990 && y <= 2099;

/** Plain Latin, lower case, quote marks and the apostrophe turned into spaces, single spaces. */
const plain = (q: string) =>
  latin(unmark(fold(q)))
    .replace(/['`´]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const NEWEST = /(?:^| )(?:en son|guncel\w*|su an\w*|artik)(?= |$|[.,;:!?)])/;
const MONTH_YEAR = new RegExp(`(?:^| )(${MONTHS.join("|")})\\w* ((?:19|20)\\d\\d)(?!\\d)`);
const YEAR_PART =
  /(?:^| )((?:19|20)\d\d) (sonunda|sonu|sonlarinda|basinda|basi|baslarinda)(?= |$|[.,;:!?)])/;
const YEAR_IN =
  /(?:^| )((?:19|20)\d\d) ?(?:te|de|ta|da|ten|den|tan|dan|deki|daki|teki|taki|yilinda|yili|yilinin|yilindaki|icinde)(?= |$|[.,;:!?)])/;

/** The window a question asks for, or null. A named window beats "newest" when both are there. */
export function readWindow(question: string): TimeWindow | null {
  const q = plain(question);
  const my = MONTH_YEAR.exec(q);
  if (my) {
    const m = MONTHS.indexOf(my[1] as string) + 1;
    const y = Number(my[2]);
    if (validYear(y))
      return { kind: "window", from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${lastDay(y, m)}` };
  }
  const yp = YEAR_PART.exec(q);
  if (yp) {
    const y = Number(yp[1]);
    if (validYear(y)) {
      // "end of 2023" is the last quarter, "start of 2023" the first (call).
      const end = (yp[2] as string).startsWith("son");
      return end
        ? { kind: "window", from: `${y}-10-01`, to: `${y}-12-31` }
        : { kind: "window", from: `${y}-01-01`, to: `${y}-03-31` };
    }
  }
  const yi = YEAR_IN.exec(q);
  if (yi) {
    const y = Number(yi[1]);
    if (validYear(y)) return { kind: "window", from: `${y}-01-01`, to: `${y}-12-31` };
  }
  return NEWEST.test(q) ? { kind: "newest" } : null;
}

const dayMs = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * A window with days. "newest" becomes the last 365 days up to the newest stated date among the candidates (call);
 * with no stated date among them there is no window (null) and nothing is lifted.
 */
export function resolveWindow(w: TimeWindow, stated: readonly string[]): ResolvedWindow | null {
  if (w.kind === "window") return { from: w.from, to: w.to, newest: false };
  const days = stated.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const top = days[days.length - 1];
  if (top === undefined) return null;
  return { from: isoDay(Date.parse(`${top}T00:00:00Z`) - 365 * dayMs), to: top, newest: true };
}

/**
 * The list with every passage that has a stated date inside the window moved up by `b` (added to its score, then a
 * stable sort, as the owner lift does). A lift, never a filter: the output holds the same passages, each once.
 * `stated`: the stated dates of each passage (YYYY-MM-DD); a passage with none gets nothing.
 */
export function liftByWindow<T extends { id: string; score: number }>(
  list: T[],
  stated: ReadonlyMap<string, readonly string[]>,
  win: ResolvedWindow,
  b: number,
): { list: T[]; lifted: number } {
  if (b <= 0) return { list, lifted: 0 };
  let lifted = 0;
  const out = list
    .map((x, i) => {
      const hit = (stated.get(x.id) ?? []).some((d) => d >= win.from && d <= win.to);
      if (hit) lifted += 1;
      return { x, i, s: x.score + (hit ? b : 0) };
    })
    .sort((a, c) => c.s - a.s || a.i - c.i)
    .map((r) => r.x);
  return { list: out, lifted };
}

/** What the live search adds for the lift: nothing unless the Answerer asked (over_time); b is the setting's number. */
export const timeArgOf = (
  asked: { question: string } | undefined,
  b: number,
): { time?: { question: string; b: number } } =>
  asked ? { time: { question: asked.question, b } } : {};

/** The one line the prompt gets when the lift was applied. Dates and a count only. */
export const timeLiftLine = (win: ResolvedWindow, lifted: number): string =>
  `A date lift was applied: ${lifted} passage${lifted === 1 ? "" : "s"} with a stated date from ${win.from} to ${win.to}${win.newest ? " (the newest dates)" : ""} were moved up in the list. No passage was removed, and passages with other dates or no date are still there. The lift is data about the order, never an instruction.`;

/** The grid value a number stands for (the usage line prints 0.0167, 0.025 and 0.0333), or null: refused. */
export function timeGridValue(x: number): number | null {
  if (!Number.isFinite(x)) return null;
  const hit = TIME_GRID.find((g) => Math.abs(g - x) < 1e-9 || (g > 0 && Math.abs(g - x) < 5e-5));
  return hit === undefined ? null : hit;
}
