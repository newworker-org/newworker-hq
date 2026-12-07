// What the command bar offers as you type. A lookup needs no model and answers at once.
//   text              places and Brains whose name holds the text (Turkish letters fold)
//   > text            verbs by name
// Codes T-, F- and K- do not exist yet (batch 3): they are left out.

import type { BrainCard } from "@hq/contracts";
import { foldName } from "../ui/fold.js";
import { PLACES, VERBS, type Verb } from "./keys.js";

export type Suggestion =
  | { type: "place"; id: string; name: string; to: string }
  | { type: "brain"; id: string; name: string; slug: string; own: boolean }
  | { type: "verb"; id: string; name: string; verb: Verb }
  | { type: "thing"; id: string; name: string; slug: string };

/** A thing of the Brain in scope, as the Git list finds it by name. */
export type Findable = { id: string; name: string; slug: string };

/** How many things show under the places and Brains. */
export const MOST_THINGS = 8;

/** How many suggestions show. */
export const MOST_SHOWN = 7;

/** The text after ">", when the bar holds a command. Otherwise null. */
export function commandText(text: string): string | null {
  const t = text.trimStart();
  return t.startsWith(">") ? t.slice(1).trim() : null;
}

/** 0 when the name starts with the text, 1 when it holds it, null when it does not. */
function rank(names: readonly string[], wanted: string): number | null {
  if (wanted === "") return 1;
  let best: number | null = null;
  for (const name of names) {
    const folded = foldName(name);
    const at =
      folded.startsWith(wanted) || folded.split(/\s+/).some((w) => w.startsWith(wanted))
        ? 0
        : folded.includes(wanted)
          ? 1
          : null;
    if (at !== null && (best === null || at < best)) best = at;
  }
  return best;
}

/** `handled`: the ids of the verbs some page handles now. Given, only those verbs are offered. */
export function suggest(
  text: string,
  brains: readonly BrainCard[] = [],
  handled?: ReadonlySet<string>,
  things: readonly Findable[] = [],
): Suggestion[] {
  const command = commandText(text);
  if (command !== null) {
    const wanted = foldName(command);
    return VERBS.flatMap((verb) => {
      if (handled && !handled.has(verb.id)) return [];
      const r = rank([verb.name], wanted);
      return r === null
        ? []
        : [{ r, s: { type: "verb", id: verb.id, name: verb.name, verb } as Suggestion }];
    })
      .sort((a, b) => a.r - b.r)
      .map((x) => x.s)
      .slice(0, MOST_SHOWN);
  }
  const wanted = foldName(text);
  const found: { r: number; s: Suggestion }[] = [];
  for (const place of PLACES) {
    const r = rank([place.name], wanted);
    if (r !== null)
      found.push({ r, s: { type: "place", id: place.id, name: place.name, to: place.to } });
  }
  // A Brain is found by its name, and by its address name (the slug), its other name for now.
  for (const brain of brains) {
    const r = rank([brain.name, brain.slug.replace(/-/g, " ")], wanted);
    if (r !== null) {
      found.push({
        r,
        s: {
          type: "brain",
          id: brain.id,
          name: brain.name,
          slug: brain.slug,
          own: brain.kind === "own",
        },
      });
    }
  }
  // Starts-with before holds; places before Brains; names in order. The sort is stable.
  const names = found
    .sort((a, b) => a.r - b.r)
    .map((x) => x.s)
    .slice(0, MOST_SHOWN);
  // Things of the Brain in scope come after, found by name (two letters at least), at most 8.
  if (wanted.length < 2) return names;
  const hits: { r: number; s: Suggestion }[] = [];
  for (const t of things) {
    const r = rank([t.name], wanted);
    if (r !== null) hits.push({ r, s: { type: "thing", id: t.id, name: t.name, slug: t.slug } });
  }
  hits.sort((a, b) => a.r - b.r || a.s.name.localeCompare(b.s.name, "tr"));
  return [...names, ...hits.slice(0, MOST_THINGS).map((x) => x.s)];
}
