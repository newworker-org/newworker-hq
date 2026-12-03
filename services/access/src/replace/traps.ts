// The trap run of step (c) (design section 8, part 2; task R20b). A YAML file of hand-written
// pairs, each an older fact and a newer fact, and whether a mark would be right. Each pair gets the
// real call and the code's decision, so traps that rest on the model's label (2, 3, 4, 7) are
// tested too. The command prints only "wrong replacement N of M": N marks made on pairs whose
// "right" is "none", of M pairs.
//
// The file's shape (an example: services/access/test/fixtures/replace-traps.yaml):
//
//   pairs:
//     - name: <a short label, never printed>
//       right: none | replace          # would a mark be right
//       old:
//         statement: <claim.short>
//         quote: <words of the old paper>
//         title: <the old paper's title>
//         doc_kind: <optional, e.g. contract>
//         doc_date: <optional ISO day, a stated paper date>
//         true_from: <optional ISO day>
//         date_basis: <optional, default stated when true_from is given>
//         passages: [<optional texts of the old paper; default: the quote alone>]
//         thing: <optional, default "a">     # the about thing; two names = two things
//         section: <optional, default "terms">
//         key: <optional, e.g. "contract:K-1">
//         parties: [<optional names on the paper; default none>]
//       new: <the same fields>
//
// Both papers are the Brain's own (O1 owner "own"), seen at the same level. A pair whose sides
// share a "paper" name are one file (trap 9): passages are then numbered in the order given.

import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";
import { brainKeys } from "../load/owner.js";
import { findCandidates, newSideRefusal } from "./candidates.js";
import { decide } from "./decide.js";
import { type AskResult, onNewFact } from "./pass.js";
import { replacePrompt } from "./prompt.js";
import { parseReply } from "./reply.js";
import type { FactRow, PassageText } from "./types.js";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const side = z
  .object({
    statement: z.string().min(1),
    quote: z.string().min(1),
    title: z.string().min(1),
    doc_kind: z.string().optional(),
    doc_date: day.optional(),
    true_from: day.optional(),
    date_basis: z.string().optional(),
    passages: z.array(z.string().min(1)).optional(),
    thing: z.string().optional(),
    section: z.string().optional(),
    key: z.string().optional(),
    parties: z.array(z.string().min(1)).optional(),
    paper: z.string().optional(),
  })
  .strict();
const fileShape = z
  .object({
    pairs: z
      .array(
        z
          .object({
            name: z.string().min(1),
            right: z.enum(["none", "replace"]),
            old: side,
            new: side,
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export type TrapSide = z.infer<typeof side>;
export type TrapPair = { name: string; right: "none" | "replace"; old: TrapSide; new: TrapSide };

export function parseTraps(text: string): TrapPair[] {
  return fileShape.parse(load(text, { schema: CORE_SCHEMA })).pairs;
}

/** The Brain the trap papers belong to: every paper names it, so every paper is "own". */
export const TRAP_BRAIN = "Örnek Deniz Lojistik A.Ş.";
export const TRAP_OWN: ReadonlySet<string> = brainKeys(TRAP_BRAIN, []);

type Built = { fact: FactRow; passages: PassageText[] };

/** One side as a held fact and its paper's passages. Ids are made from the pair's number. */
export function buildSide(
  s: TrapSide,
  n: number,
  which: "old" | "new",
  shared: PassageText[] | null,
): Built {
  const recordId = `trap-${n}-${s.paper ?? which}`;
  const texts = s.passages ?? [s.quote];
  const own: PassageText[] = texts.map((body, i) => ({ id: `${recordId}-p${i}`, order: i, body }));
  const passages = shared
    ? [
        ...shared,
        ...own.map((p, i) => ({
          ...p,
          id: `${recordId}-${which}-p${i}`,
          order: shared.length + i,
        })),
      ]
    : own;
  const mine = shared ? passages.slice(shared.length) : passages;
  const at = mine.find((p) => p.body.includes(s.quote)) ?? mine[0];
  const [keyKind, keyValue] = s.key ? (s.key.split(":", 2) as [string, string]) : [null, null];
  const fact: FactRow = {
    id: `trap-${n}-${which}`,
    aboutId: `thing-${s.thing ?? "a"}`,
    section: s.section ?? "terms",
    statement: s.statement,
    quote: s.quote,
    passageId: at?.id ?? null,
    passageOrder: at?.order ?? null,
    trueFrom: s.true_from ?? null,
    dateBasis: s.true_from ? (s.date_basis ?? "stated") : (s.date_basis ?? null),
    trueTo: null,
    replaces: null,
    replacedBy: false,
    keyKind,
    keyValue,
    state: "live",
    trust: "checked",
    paper: {
      recordId,
      title: s.title,
      docKind: s.doc_kind ?? null,
      docDate: s.doc_date ?? null,
      docDateBasis: s.doc_date ? "stated" : "none",
      meta: {
        owner: { names: [TRAP_BRAIN, ...(s.parties ?? [])], bodies: [], build: "trap", from: null },
      },
      seenLevel: 1,
      seenAreas: [],
    },
  };
  return { fact, passages };
}

/** Both sides of a pair. One file when both name the same "paper". */
export function buildPair(p: TrapPair, n: number): { old: Built; new: Built } {
  const old = buildSide(p.old, n, "old", null);
  const oneFile = p.old.paper !== undefined && p.old.paper === p.new.paper;
  const neu = buildSide(p.new, n, "new", oneFile ? old.passages : null);
  if (oneFile) neu.fact.paper = { ...old.fact.paper };
  return { old, new: neu };
}

/**
 * Runs each pair: one call always (the model is what is tested), then the code. A mark needs the
 * new side to pass, the old fact to be a candidate, the decision to give a mark, and its quote to
 * lie on the new fact. Returns how many marks were made on pairs where none is right.
 */
export async function runTraps(
  pairs: TrapPair[],
  ask: (newer: FactRow, prompt: string) => Promise<AskResult>,
  limits: { overlapMin: number },
): Promise<{ wrong: number; of: number; calls: number; failed: number }> {
  let wrong = 0;
  let calls = 0;
  let failed = 0;
  for (const [i, p] of pairs.entries()) {
    const { old, new: neu } = buildPair(p, i + 1);
    const answer = await ask(neu.fact, replacePrompt(neu.fact, [old.fact], neu.passages));
    calls += 1;
    if (!answer.ok) {
      failed += 1;
      continue;
    }
    const passes =
      newSideRefusal(neu.fact, neu.passages) === null &&
      findCandidates(neu.fact, [old.fact, neu.fact], TRAP_OWN, {
        max: 5,
        overlapMin: limits.overlapMin,
        direction: "older",
      }).candidates.some((c) => c.id === old.fact.id);
    if (!passes) continue;
    const d = decide(neu.fact, [old.fact], parseReply(answer.text, 1), neu.passages);
    const marked = "mark" in d && onNewFact(neu.fact, d.mark, neu.passages);
    if (marked && p.right === "none") wrong += 1;
  }
  return { wrong, of: pairs.length, calls, failed };
}
