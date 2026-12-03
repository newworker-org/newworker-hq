// One data colour per document (record), in the order the answer first names it: data-1 to data-4,
// and a fifth document takes data-1 again (call). Whole class names, so Tailwind sees each one.

import type { Answer } from "../types.js";

export type Ink = { bg: string; fill: string; stroke: string; border: string; line: string };

const INKS: Ink[] = [
  {
    bg: "bg-data-1",
    fill: "fill-data-1",
    stroke: "stroke-data-1",
    border: "border-data-1",
    line: "decoration-data-1",
  },
  {
    bg: "bg-data-2",
    fill: "fill-data-2",
    stroke: "stroke-data-2",
    border: "border-data-2",
    line: "decoration-data-2",
  },
  {
    bg: "bg-data-3",
    fill: "fill-data-3",
    stroke: "stroke-data-3",
    border: "border-data-3",
    line: "decoration-data-3",
  },
  {
    bg: "bg-data-4",
    fill: "fill-data-4",
    stroke: "stroke-data-4",
    border: "border-data-4",
    line: "decoration-data-4",
  },
];

/** The documents of an answer, in order of first appearance: claims first, then the rest. */
export function documents(answer: Answer): string[] {
  const order: string[] = [];
  const byN = new Map(answer.sources.map((s) => [s.n, s.record_id]));
  const add = (id: string | undefined) => {
    if (id !== undefined && !order.includes(id)) order.push(id);
  };
  for (const k of answer.known) for (const n of k.sources) add(byN.get(n));
  for (const s of answer.sources) add(s.record_id);
  return order;
}

/** The ink of a source number (its document's colour). */
export function inkOf(answer: Answer, n: number): Ink {
  const record = answer.sources.find((s) => s.n === n)?.record_id;
  const at = record === undefined ? 0 : Math.max(0, documents(answer).indexOf(record));
  return INKS[at % INKS.length] as Ink;
}

export function inkOfDocument(answer: Answer, record: string): Ink {
  return INKS[Math.max(0, documents(answer).indexOf(record)) % INKS.length] as Ink;
}
