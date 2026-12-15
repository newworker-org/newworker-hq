// The numbers of pnpm proof and the printer that shows them. Numbers only: the repository is public, so the run logs
// are too. Brains are "Beyin 1, 2, ..." by age and files "dosya 1, 2, ...". The printer picks fixed fields of a row
// and prints each through `num` or `code`, so a name, a title or a text put in a row never reaches a line.

import type { FailRaw, FileRaw, LowRaw, ProofStage } from "../data/proof.js";
import { PROOF_STAGES } from "../data/proof.js";

export type FileNumbers = {
  brain: number;
  file: number;
  pages: number;
  passages: number;
  /** Minutes from kept to the first step of the file reader's task (the wake or timer delay). */
  wakeMin: number | null;
  /** Minutes from kept to the last step of each stage; null when the stage has not ended (or never ran). */
  doneMin: Record<ProofStage, number | null>;
  facts: { total: number; live: number; proposed: number; rejected: number };
  cards: Record<string, number>;
  reasons: Record<string, number>;
  /** The held facts that carry low_confidence, by cause: the four add up to reasons.low_confidence. */
  low: LowRaw;
  /** Steps that ended failed, by worker, verb and reason (codes). */
  fails: FailRaw[];
  /** Tasks that ended failed, by stage. Only stages with one are named. */
  failedTasks: Record<string, number>;
  usd: number;
};

const SAFE_CODE = /^[a-z][a-z0-9_]{0,29}$/;
/** A queue kind or a reason is printed only as a short code of small letters, digits and "_". */
export const code = (v: unknown): string =>
  typeof v === "string" && SAFE_CODE.test(v) ? v : "other";

/** A number, or "-" for anything that is not a finite number. */
export function num(v: unknown, digits = 0): string {
  return typeof v === "number" && Number.isFinite(v) ? v.toFixed(digits) : "-";
}

const minutes = (from: number, to: number | null): number | null =>
  to === null ? null : Math.round(((to - from) / 60) * 10) / 10;

/** Counts by code, for the lines and the output file alike: a key that is not a plain code is counted as "other". */
export function byCode(m: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(m)) {
    const c = code(k);
    out[c] = (out[c] ?? 0) + (typeof v === "number" && Number.isFinite(v) ? v : 0);
  }
  return out;
}

const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Failed steps with every word passed through `code`, and rows that fold to the same three codes added up. */
export function failList(rows: FailRaw[]): FailRaw[] {
  const out = new Map<string, FailRaw>();
  for (const r of rows) {
    const row = {
      worker: code(r.worker),
      verb: code(r.verb),
      reason: code(r.reason),
      n: count(r.n),
    };
    const key = `${row.worker} ${row.verb} ${row.reason}`;
    const had = out.get(key);
    if (had) had.n += row.n;
    else out.set(key, row);
  }
  return [...out.values()].sort((a, b) =>
    `${a.worker} ${a.verb} ${a.reason}`.localeCompare(`${b.worker} ${b.verb} ${b.reason}`),
  );
}

export function fileNumbers(raw: FileRaw, brain: number, file: number): FileNumbers {
  const doneMin = {} as Record<ProofStage, number | null>;
  const failedTasks: Record<string, number> = {};
  for (const [name] of PROOF_STAGES) {
    const s = raw.stages[name];
    // A stage is done when it ran and none of its tasks is open.
    doneMin[name] = s.tasks > 0 && s.open === 0 ? minutes(raw.kept, s.last) : null;
    if (count(s.failed) > 0) failedTasks[name] = count(s.failed);
  }
  return {
    brain,
    file,
    pages: raw.pages,
    passages: raw.passages,
    wakeMin: minutes(raw.kept, raw.stages.parser.first),
    doneMin,
    facts: raw.facts,
    cards: byCode(raw.cards),
    reasons: byCode(raw.reasons),
    low: {
      not_sure: count(raw.low.not_sure),
      file_date: count(raw.low.file_date),
      both: count(raw.low.both),
      other: count(raw.low.other),
    },
    fails: failList(raw.fails),
    failedTasks,
    usd: Math.round(raw.usd * 1e6) / 1e6,
  };
}

export const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
};

const present = (xs: (number | null)[]) => xs.filter((x): x is number => x !== null);

export type Totals = {
  files: number;
  facts: number;
  heldShare: number | null;
  cardsPerFile: number | null;
  usdPerFile: number | null;
  stages: Record<string, { median: number | null; worst: number | null }>;
  /** Held facts by reason, the low-confidence ones by cause, and the failed steps and tasks, over all the files. */
  reasons: Record<string, number>;
  low: LowRaw;
  fails: FailRaw[];
  failedTasks: Record<string, number>;
};

export function totals(rows: FileNumbers[]): Totals {
  const facts = rows.reduce((a, r) => a + r.facts.total, 0);
  const held = rows.reduce((a, r) => a + r.facts.proposed, 0);
  const cards = rows.reduce((a, r) => a + Object.values(r.cards).reduce((x, y) => x + y, 0), 0);
  const usd = rows.reduce((a, r) => a + r.usd, 0);
  const stages: Totals["stages"] = {};
  const columns: [string, (r: FileNumbers) => number | null][] = [
    ["wake", (r) => r.wakeMin],
    ...PROOF_STAGES.map(
      ([n]) => [n, (r: FileNumbers) => r.doneMin[n]] as [string, (r: FileNumbers) => number | null],
    ),
  ];
  for (const [name, pick] of columns) {
    const xs = present(rows.map(pick));
    stages[name] = { median: median(xs), worst: xs.length ? Math.max(...xs) : null };
  }
  const reasons: Record<string, number> = {};
  const failedTasks: Record<string, number> = {};
  const low: LowRaw = { not_sure: 0, file_date: 0, both: 0, other: 0 };
  for (const r of rows) {
    for (const [k, v] of Object.entries(r.reasons)) reasons[k] = (reasons[k] ?? 0) + v;
    for (const [k, v] of Object.entries(r.failedTasks)) failedTasks[k] = (failedTasks[k] ?? 0) + v;
    low.not_sure += r.low.not_sure;
    low.file_date += r.low.file_date;
    low.both += r.low.both;
    low.other += r.low.other;
  }
  return {
    files: rows.length,
    facts,
    heldShare: facts > 0 ? held / facts : null,
    cardsPerFile: rows.length ? cards / rows.length : null,
    usdPerFile: rows.length ? usd / rows.length : null,
    stages,
    reasons,
    low,
    fails: failList(rows.flatMap((r) => r.fails)),
    failedTasks,
  };
}

const list = (m: Record<string, number>) =>
  Object.entries(m)
    .map(([k, n]) => `${code(k)} ${num(n)}`)
    .sort()
    .join(", ") || "none";

/** "Checker not sure 3, date from the file 16, both 1, neither 0": the causes of low confidence, in fixed words. */
export const lowText = (l: LowRaw): string =>
  `Checker not sure ${num(l.not_sure)}, date from the file ${num(l.file_date)}, both ${num(l.both)}, neither ${num(l.other)}`;

/** "sorter not_judged bad_reply 1; ...", or "none". Codes and counts only. */
export const failText = (fs: FailRaw[]): string =>
  failList(fs)
    .map((f) => `${f.worker} ${f.verb} ${f.reason} ${num(f.n)}`)
    .join("; ") || "none";

export function fileLine(r: FileNumbers): string {
  const stages = [
    ["wake", r.wakeMin] as const,
    ...PROOF_STAGES.map(([n]) => [n, r.doneMin[n]] as const),
  ]
    .map(([n, v]) => `${n} ${num(v, 1)}`)
    .join(", ");
  return [
    `Beyin ${num(r.brain)} dosya ${num(r.file)}: pages ${num(r.pages)}, passages ${num(r.passages)}`,
    `  minutes after kept: ${stages}`,
    `  facts ${num(r.facts.total)} (live ${num(r.facts.live)}, held ${num(r.facts.proposed)}, rejected ${num(r.facts.rejected)})`,
    `  cards: ${list(r.cards)}; held facts by reason: ${list(r.reasons)}`,
    `  low confidence by cause: ${lowText(r.low)}`,
    `  failed steps (worker verb reason): ${failText(r.fails)}; failed tasks: ${list(r.failedTasks)}`,
    `  usd ${num(r.usd, 4)}`,
  ].join("\n");
}

export function totalLines(t: Totals): string[] {
  const out = [
    `Totals: files ${num(t.files)}, facts ${num(t.facts)}, held share ${t.heldShare === null ? "-" : `${num(t.heldShare * 100, 0)} percent`}`,
    `  cards per file ${num(t.cardsPerFile, 1)}, usd per file ${num(t.usdPerFile, 4)}`,
  ];
  for (const [name, v] of Object.entries(t.stages)) {
    out.push(
      `  minutes after kept, ${code(name)}: median ${num(v.median, 1)}, worst ${num(v.worst, 1)}`,
    );
  }
  out.push(
    `  held facts by reason: ${list(t.reasons)}`,
    `  low confidence by cause: ${lowText(t.low)}`,
    `  failed steps (worker verb reason): ${failText(t.fails)}; failed tasks: ${list(t.failedTasks)}`,
  );
  return out;
}

export function askLines(asks: { seconds: number | null; usd: number }[]): string[] {
  const out = [`Last ${num(asks.length)} asks (seconds from queued to last step, usd)`];
  for (const [i, a] of asks.entries())
    out.push(`  ask ${i + 1}: ${num(a.seconds, 1)} s, usd ${num(a.usd, 4)}`);
  return out;
}

export function roundLines(rs: { minutes: number | null; pages: number; usd: number }[]): string[] {
  const out = [`Last ${num(rs.length)} research rounds`];
  for (const [i, r] of rs.entries()) {
    out.push(
      `  round ${i + 1}: ${num(r.minutes, 1)} min, pages ${num(r.pages)}, usd ${num(r.usd, 4)}`,
    );
  }
  return out;
}
