// Everything that changes from one company's deck to the next, and nothing else.
//
// The deck worker fills these slots with checked facts. It never writes HTML or CSS. Each text
// slot has a longest length in characters, set from the approved deck of 3 Dec 2026 (the longest
// text on that page, with a little room), so a filled slot does not run over its box. A fact slot
// also names the claims it rests on (the links of the `output_claim` table, migration 0017).
// `pnpm deck:check` measures the real boxes, because characters are not all one width.

import { z } from "zod";

/** The longest length of each text slot, by name. One list: the schema and the check read it. */
export const MAX = {
  companyName: 16,
  host: 40,
  areaLabel: 22,
  areaShort: 14,
  worldTag: 32,
  worldText: 180,
  momentName: 40,
  momentWithout: 40,
  momentWith: 52,
  question: 52,
  answerHead: 16,
  answerText: 84,
  sourceName: 38,
  sourceDate: 14,
  unknownText: 120,
  memoryName: 34,
  memoryNote: 36,
  staleQuestion: 60,
  staleLabel: 28,
  staleText: 32,
  teamName: 34,
  teamText: 64,
  firstTeamName: 30,
  agentVerb: 14,
  agentText: 52,
  shiftLabel: 24,
  shiftToday: 28,
  shiftWith: 30,
  partner: 12,
} as const;

/** The answer on page 07 is a box of five lines of about 72 characters. */
export const ANSWER_LINE = 72;
export const ANSWER_LINES = 5;

const text = (max: number) => z.string().trim().min(1).max(max);
const claims = z.array(z.string().uuid()).min(1);
/** A fact: its words and the claims they rest on. */
const fact = (max: number) => z.object({ text: text(max), claims });
const count = z.number().int().min(0).max(999_999);

/** The company areas a deck may show. Sorunlar (H) and Uygunluk (F) are ours only, never on a deck. */
export const COMPANY_AREA_CODES = ["I", "B", "D", "N", "P", "Y"] as const;

export const AreaSlot = z.object({
  /** The section code of config/sections.yaml. */
  code: z.enum(COMPANY_AREA_CODES),
  label: text(MAX.areaLabel),
  short: text(MAX.areaShort),
  count,
});

export const SlotsSchema = z
  .object({
    version: z.literal(1),
    // 01 and 15
    company: z.object({ name: text(MAX.companyName), host: text(MAX.host) }),
    // 01
    cover: z.object({
      pages: count,
      records: count,
      links: count,
      areas: z.array(AreaSlot).length(6),
    }),
    // 03
    world: z.object({ tag: text(MAX.worldTag), line: fact(MAX.worldText) }),
    // 04
    moments: z
      .array(
        z.object({
          name: text(MAX.momentName),
          without: text(MAX.momentWithout),
          with: text(MAX.momentWith),
        }),
      )
      .length(6),
    // 07
    answer: z.object({
      question: text(MAX.question),
      items: z
        .array(
          z.object({
            head: text(MAX.answerHead),
            text: text(MAX.answerText),
            /** Which sources (1 to 5) it stands on. */
            refs: z.array(z.number().int().min(1).max(5)).min(1).max(2),
            claims,
          }),
        )
        .min(3)
        .max(4),
      sources: z
        .array(z.object({ name: text(MAX.sourceName), date: text(MAX.sourceDate) }))
        .min(3)
        .max(5),
      unknown: fact(MAX.unknownText),
    }),
    // 08
    memory: z.object({
      goes: z
        .array(z.object({ name: text(MAX.memoryName), note: text(MAX.memoryNote) }))
        .min(3)
        .max(5),
      stays: z
        .array(z.object({ name: text(MAX.memoryName), note: text(MAX.memoryNote) }))
        .min(3)
        .max(5),
      /** A fact: its words rest on the claims that closed and that now hold. */
      stale: z.object({
        question: text(MAX.staleQuestion),
        closedLabel: text(MAX.staleLabel),
        closedText: text(MAX.staleText),
        currentText: text(MAX.staleText),
        claims,
      }),
    }),
    // 10
    teams: z
      .array(
        z.object({
          name: text(MAX.teamName),
          text: text(MAX.teamText),
          agents: z.number().int().min(1).max(4),
        }),
      )
      .length(4),
    // 11
    firstTeam: z.object({
      name: text(MAX.firstTeamName),
      agents: z.array(z.object({ verb: text(MAX.agentVerb), text: text(MAX.agentText) })).length(4),
      person: z.object({ verb: text(MAX.agentVerb), text: text(MAX.agentText) }),
      shifts: z
        .array(
          z.object({
            label: text(MAX.shiftLabel),
            today: text(MAX.shiftToday),
            with: text(MAX.shiftWith),
            /** How long each bar is, from 0.1 to 1 of the column. */
            todayBar: z.number().min(0.1).max(1),
            withBar: z.number().min(0.1).max(1),
          }),
        )
        .length(3),
    }),
    // 13
    partners: z.array(z.object({ name: text(MAX.partner), claims })).length(3),
  })
  .superRefine((s, ctx) => {
    const seen = new Set<string>();
    for (const [i, a] of s.cover.areas.entries()) {
      if (seen.has(a.code)) {
        ctx.addIssue({
          code: "custom",
          path: ["cover", "areas", i, "code"],
          message: "area used twice",
        });
      }
      seen.add(a.code);
    }
    // The answer's box holds five lines of 72 characters: one item may take two, or one item
    // two and one more, but not four items of two lines.
    const lines = s.answer.items.reduce((n, it) => n + Math.ceil(it.text.length / ANSWER_LINE), 0);
    if (lines > ANSWER_LINES) {
      ctx.addIssue({
        code: "custom",
        path: ["answer", "items"],
        message: `the items need ${lines} lines of ${ANSWER_LINE} characters, the box holds ${ANSWER_LINES}`,
      });
    }
    for (const [i, it] of s.answer.items.entries()) {
      for (const r of it.refs) {
        if (r > s.answer.sources.length) {
          ctx.addIssue({
            code: "custom",
            path: ["answer", "items", i, "refs"],
            message: `source ${r} does not exist`,
          });
        }
      }
    }
  });

export type Slots = z.infer<typeof SlotsSchema>;

/** Every claim id a deck rests on, once each: what `output_claim` gets. */
export function claimIds(s: Slots): string[] {
  const all = [
    ...s.world.line.claims,
    ...s.answer.items.flatMap((i) => i.claims),
    ...s.answer.unknown.claims,
    ...s.memory.stale.claims,
    ...s.partners.flatMap((p) => p.claims),
  ];
  return [...new Set(all)];
}
