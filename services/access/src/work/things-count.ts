// T8-5 (page 8 part 3, point 6): our own Brain, first a count, then a merge list a person approves. Pure code: it is
// given what the data module read from one Brain (data/match.ts, readForCount) and answers numbers and pairs. No
// model, no database. The merge itself is the existing one (decideMatch): each pair is a match row, undone exactly.

import { fold as foldName, legalForm } from "./match.js";

export type CountThing = {
  id: string;
  name: string;
  kind: string;
  /** Live facts about it and live links to it (as the Map counts them). */
  signs: number;
  /** A hard key on a live fact about it, or made by a person. */
  anchored: boolean;
  createdMs: number;
  /** Every thing under it: itself and the things merged into it, through any chain. Left out: itself only. */
  members?: string[];
  /** The names and aliases of every thing under it. Left out: its own name only. */
  names?: string[];
};

export type CountInput = {
  /** The Brain's own name. */
  own: string;
  /** Every thing that is not merged. */
  things: CountThing[];
  /** The titles of the Brain's sources. */
  titles: string[];
  /** Pairs a person refused before: never on the list. */
  refused: { a: string; b: string }[];
};

/** The name with case, İ/ı, accents, punctuation and spaces folded away: "New Worker" and "newworker" are one. */
export const packed = (name: string) => foldName(name).replace(/ /g, "");

/** A source's title without a file ending: "Şirket kitabı.pdf" is "Şirket kitabı". */
const bareTitle = (title: string) => title.replace(/\.[A-Za-z0-9]{1,5}$/, "");

export type Count = {
  things: number;
  subgroups: number;
  candidates: number;
  /** Things with exactly one sign. */
  oneSign: number;
  /** Things named as a source's title. */
  titles: CountThing[];
  /** Things named as the Brain itself: one is right, more are balls to merge. */
  ownBalls: CountThing[];
};

export function countThings(input: CountInput, line: number): Count {
  const titles = new Set(input.titles.flatMap((t) => [packed(t), packed(bareTitle(t))]));
  const own = packed(input.own);
  const sub = (t: CountThing) => t.anchored || t.signs >= line;
  return {
    things: input.things.length,
    subgroups: input.things.filter(sub).length,
    candidates: input.things.filter((t) => !sub(t)).length,
    oneSign: input.things.filter((t) => t.signs === 1).length,
    titles: input.things.filter((t) => titles.has(packed(t.name))),
    ownBalls: own === "" ? [] : input.things.filter((t) => packed(t.name) === own),
  };
}

export type MergeGroup = {
  /** The older thing: it stays. */
  keep: CountThing;
  /** Each goes into "keep". */
  into: CountThing[];
};

/**
 * The merge list: things whose names fold to the same letters (case, İ/ı, accents, punctuation and spaces), across
 * kinds, except that a person only ever goes with a person (data.md rule 6). Never two names with different legal forms
 * (A.Ş. and Ltd.), and never a pair a person refused, both read across the things merged into each side, as the
 * engine reads them. The older thing of each group stays. Same input, same list.
 */
export function mergeList(input: CountInput): MergeGroup[] {
  const refused = new Set(
    input.refused.map((r) => (r.a < r.b ? `${r.a}|${r.b}` : `${r.b}|${r.a}`)),
  );
  const isRefused = (x: string, y: string) => refused.has(x < y ? `${x}|${y}` : `${y}|${x}`);
  // As the engine reads a pair (work/match.ts, refusedBetween and formsDiffer): across every thing under each side.
  const membersOf = (t: CountThing) => t.members ?? [t.id];
  const refusedBetween = (a: CountThing, b: CountThing) =>
    membersOf(a).some((m) => membersOf(b).some((n) => isRefused(m, n)));
  const formsOf = (t: CountThing) =>
    new Set((t.names ?? [t.name]).map(legalForm).filter((f): f is string => f !== null));
  const formsDiffer = (a: CountThing, b: CountThing) => {
    const fa = formsOf(a);
    const fb = formsOf(b);
    return fa.size > 0 && fb.size > 0 && ![...fa].some((f) => fb.has(f));
  };
  const groups = new Map<string, CountThing[]>();
  for (const t of input.things) {
    const key = packed(t.name);
    if (key.length < 2) continue;
    const k = `${t.kind === "role" ? "person" : "thing"}|${legalForm(t.name) ?? ""}|${key}`;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const older = (a: CountThing, b: CountThing) =>
    a.createdMs !== b.createdMs ? a.createdMs - b.createdMs : a.id < b.id ? -1 : 1;
  const out: MergeGroup[] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const [keep, ...rest] = [...list].sort(older);
    if (!keep) continue;
    const into = rest.filter((t) => !refusedBetween(keep, t) && !formsDiffer(keep, t));
    if (into.length > 0) out.push({ keep, into });
  }
  return out.sort(
    (a, b) => foldName(a.keep.name).localeCompare(foldName(b.keep.name)) || older(a.keep, b.keep),
  );
}

/** Cards at a time from the merge list (the lead's ruling, 11 Dec 2026): a person is not handed more than this. */
export const CARDS_AT_A_TIME = 20;

/** The merge list as pairs for cards: the biggest groups first, then the list's own order. Same list, same order. */
export function cardOrder(groups: MergeGroup[]): { keep: string; into: string }[] {
  return groups
    .map((g, i) => ({ g, i }))
    .sort((x, y) => y.g.into.length - x.g.into.length || x.i - y.i)
    .flatMap(({ g }) => g.into.map((t) => ({ keep: g.keep.id, into: t.id })));
}
