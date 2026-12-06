// The Düzeltici's own test set (job B10B): twelve made-up Örnek instructions and the lines each should give, a Brain
// that holds the facts they are about, and the count of found, missed and wrong lines. Pure: no database, no model.
// `pnpm engine:change eval` runs the cases through the real model once. It gates nothing in CI: the lead decides on
// what it prints whether the job "check" holds or the card needs a job of its own.

import { z } from "zod";

const name = z.string().startsWith("Örnek");

export const evalWorld = z
  .object({
    about: z.string().optional(),
    sources: z.array(z.object({ id: z.string(), text: z.string() })),
    facts: z.array(
      z.object({
        id: z.string(),
        thing: name,
        section: z.string(),
        source: z.string(),
        body: z.string(),
        quote: z.string(),
      }),
    ),
    cases: z.array(
      z.object({
        id: z.string(),
        what: z.string(),
        instruction: z.string().min(1).max(4000),
        expect: z.union([
          z.object({
            result: z.literal("lines"),
            lines: z.array(
              z.object({
                fact: z.string(),
                action: z.enum(["retire", "replace"]),
                body_has: z.string().optional(),
              }),
            ),
          }),
          z.object({ result: z.literal("failed"), note: z.string() }),
        ]),
      }),
    ),
  })
  .strict();
export type EvalWorld = z.infer<typeof evalWorld>;
export type EvalCase = EvalWorld["cases"][number];

/** What a case's set came to: its state, its note, and its lines (the old fact's case id, the action, the new words). */
export type EvalResult = {
  state: string;
  note: string | null;
  lines: { fact: string; action: string; body: string | null }[];
};

export type Scored = { found: string[]; missed: string[]; wrong: string[] };

const key = (fact: string, action: string) => `${fact} ${action}`;

/** Found: an expected line that came out (a replacement with its words). Missed: one that did not. Wrong: any other line (a set that failed has no line: its ending is on the case's printed line). */
export function scoreCase(c: EvalCase, got: EvalResult): Scored {
  const out: Scored = { found: [], missed: [], wrong: [] };
  if (c.expect.result === "failed") {
    if (got.state === "failed" && got.note === c.expect.note)
      out.found.push(`failed ${c.expect.note}`);
    else out.missed.push(`failed ${c.expect.note}`);
    for (const l of got.lines) out.wrong.push(key(l.fact, l.action));
    return out;
  }
  const have = new Map(got.lines.map((l) => [key(l.fact, l.action), l]));
  for (const want of c.expect.lines) {
    const line = have.get(key(want.fact, want.action));
    const words = want.body_has;
    if (line && (words === undefined || (line.body ?? "").includes(words)))
      out.found.push(key(want.fact, want.action));
    else out.missed.push(key(want.fact, want.action));
    have.delete(key(want.fact, want.action));
  }
  for (const k of have.keys()) out.wrong.push(k);
  return out;
}

export function totals(all: Scored[]): { found: number; missed: number; wrong: number } {
  return {
    found: all.reduce((n, s) => n + s.found.length, 0),
    missed: all.reduce((n, s) => n + s.missed.length, 0),
    wrong: all.reduce((n, s) => n + s.wrong.length, 0),
  };
}
