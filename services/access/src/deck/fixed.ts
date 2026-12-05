// The words and pictures that are the same in every deck: newworker's own pages and the fixed
// parts of the others. The repository holds only a sample (fixed.ornek.json). The real file is
// private. Where it is kept in production is the deck worker's business; the kit takes it as an
// argument. `pnpm deck:fixed:check <path>` checks a file against this shape.

import { z } from "zod";

const s = z.string().min(1).max(400);
const pair = z.object({ no: s, name: s, text: s });
const bar = z.object({
  label: s,
  value: s,
  /** 0 to 1 of the bar's full length. */
  bar: z.number().min(0).max(1),
  hero: z.boolean().optional(),
});
const photo = z.string().regex(/^(data:image\/(jpeg|png|webp);base64,|(?!https?:|\/\/)[\w./-]+$)/);

export const FixedSchema = z.object({
  version: z.literal(1),
  previewLabel: s,
  cover: z.object({ lead: s, countLabels: z.tuple([s, s, s]) }),
  two: z.object({ section: s, title: s, lead: s, cards: z.tuple([pair, pair]) }),
  why: z.object({
    section: s,
    title: s,
    lead: s,
    cols: z.array(z.object({ tag: s, numeral: s, text: s, source: s })).length(3),
  }),
  moments: z.object({ section: s, title: s, lead: s, heads: z.tuple([s, s, s]) }),
  engine: z.object({
    section: s,
    word: s,
    version: s,
    title: s,
    text: s,
    steps: z.array(pair).length(5),
  }),
  numbers: z.object({
    section: s,
    title: s,
    blocks: z.array(z.object({ title: s, rows: z.array(bar).min(2).max(3) })).length(4),
    note: s,
  }),
  answer: z.object({
    section: s,
    title: s,
    lead: s,
    heads: z.tuple([s, s, s]),
    unknownLabel: s,
  }),
  memory: z.object({
    section: s,
    title: s,
    lead: s,
    goesLabel: s,
    staysLabel: s,
    staleLabel: s,
    currentLabel: s,
  }),
  loop: z.object({
    section: s,
    title: s,
    lead: s,
    readLabel: s,
    returnLabel: s,
    writeLabel: s,
    brainLabel: s,
    logLabel: s,
    steps: z.array(z.object({ label: s, name: s, text: s })).length(4),
    log: z.array(z.object({ time: s, who: s, text: s })).length(5),
  }),
  around: z.object({
    section: s,
    title: s,
    lead: s,
    brainLabel: s,
    brainTeam: z.object({ name: s, text: s }),
    firstBadge: s,
    agentUnit: s,
  }),
  first: z.object({
    section: s,
    titlePrefix: s,
    lead: s,
    personLabel: s,
    todayLabel: s,
    withLabel: s,
    agentLabel: s,
  }),
  doors: z.object({
    section: s,
    title: s,
    lead: s,
    liveLabel: s,
    nextLabel: s,
    closing: s,
    doors: z.array(z.object({ name: s, text: s, live: z.boolean() })).length(5),
  }),
  assurance: z.object({
    section: s,
    title: s,
    lead: s,
    wallLabel: s,
    wallText: s,
    items: z.array(pair).length(6),
  }),
  together: z.object({
    section: s,
    title: s,
    lead: s,
    path: z.array(z.object({ when: s, name: s, text: s })).length(4),
    youLabel: s,
    you: z.array(pair).length(5),
  }),
  team: z.object({
    section: s,
    title: s,
    people: z.array(z.object({ name: s, role: s, text: s, photo })).length(2),
    brain: z.object({ name: s, role: s, text: s }),
    agents: z.object({ name: s, role: s, text: s }),
    closing: s,
  }),
});

export type Fixed = z.infer<typeof FixedSchema>;
