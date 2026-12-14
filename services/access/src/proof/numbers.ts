// The numbers of pnpm proof and the printer that shows them. Numbers only: the repository is public, so the run logs
// are too. Brains are "Beyin 1, 2, ..." by age and files "dosya 1, 2, ...". The printer picks fixed fields of a row
// and prints each through `num` or `code`, so a name, a title or a text put in a row never reaches a line.

import type { FileRaw, ProofStage } from "../data/proof.js";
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

export function fileNumbers(raw: FileRaw, brain: number, file: number): FileNumbers {
  const doneMin = {} as Record<ProofStage, number | null>;
  for (const [name] of PROOF_STAGES) {
    const s = raw.stages[name];
    // A stage is done when it ran and none of its tasks is open.
    doneMin[name] = s.tasks > 0 && s.open === 0 ? minutes(raw.kept, s.last) : null;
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
  return {
    files: rows.length,
    facts,
    heldShare: facts > 0 ? held / facts : null,
    cardsPerFile: rows.length ? cards / rows.length : null,
    usdPerFile: rows.length ? usd / rows.length : null,
    stages,
  };
}

const list = (m: Record<string, number>) =>
  Object.entries(m)
    .map(([k, n]) => `${code(k)} ${num(n)}`)
    .sort()
    .join(", ") || "none";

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
