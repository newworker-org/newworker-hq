// The Matcher's rules, as pure code (product/specs/engine.md, section 4). No model, no database:
// it is given what the data module read from one Brain and answers what to do about each pair.
//
//   - Candidates come from an index of names, never from all pairs (nameIndex).
//   - A hard key merges alone: a person by a work e-mail stated in a passage that names one
//     person, never a shared or team address; a company by a tax or registry number; a project by
//     a registry or contract number. A name alone is never a key.
//   - Everything else is a suggestion for a person. A pair a person refused is never suggested.
//   - A merge keeps each fact on its first thing (merged_into only), so undo is exact.
//   - "Aynı mı?" only when at least one side is a subgroup, never between two candidates (page 8 part 3, T8-4).
//   - Two companies whose names carry different legal forms (A.Ş. and Ltd.) never merge without a person,
//     whatever key they share (page 8 part 3, T8-4).

import { fold as foldCase, latin } from "./fold.js";

export type MatchClass = "person" | "company" | "project";

const CLASS_OF: Record<string, MatchClass> = {
  role: "person",
  org: "company",
  company: "company",
  project: "project",
  // A type may set the base "build" (a construction project): it has a contract number like a project (task B5).
  build: "project",
};

/** The key kinds each class may merge on. A key of another kind never merges it. */
const KEYS_OF: Record<MatchClass, readonly string[]> = {
  person: ["email"],
  company: ["tax_no", "registry_no"],
  project: ["registry_no", "contract_no"],
};

/** An address on this many things or more is a shared box, not a person's key (call). */
export const SHARED_AT = 3;

export type MatchThing = {
  id: string;
  kind: string;
  name: string;
  aliases: string[];
  mergedInto: string | null;
  /** Milliseconds. The older thing keeps its place when two merge. */
  createdMs: number;
  /** Its live facts and live links (page 8 part 3). Left out: counted as enough to be a subgroup. */
  signs?: number;
  /** A hard key on a live fact about it, or made by a person: a subgroup whatever its signs. */
  anchored?: boolean;
};

export type MatchKey = {
  claimId: string;
  aboutId: string;
  keyKind: string;
  keyValue: string;
  /**
   * How many things of the key's own kind (people, companies or projects) the key's passage names,
   * by the facts written from it. One is needed. 0: it has no passage. Names that are only in the
   * text, with no fact, are not counted.
   */
  namedInPassage: number;
};

export type MatchExisting = {
  id: string;
  aId: string;
  bId: string;
  basis: "hard_key" | "suggested";
  state: "suggested" | "merged" | "refused";
};

export type MatchInput = {
  things: MatchThing[];
  keys: MatchKey[];
  /** The first checked claim about each thing: evidence for a name-only suggestion. */
  firstClaim: Record<string, string>;
  existing: MatchExisting[];
  /** The part before the "@" of addresses that belong to a team, folded. */
  sharedLocalParts: ReadonlySet<string>;
  /** The signs that make a thing a subgroup (config/things.yaml). 0 or left out: every thing is one. */
  subgroupAt?: number;
};

export type MatchAction =
  | {
      kind: "merge";
      /** The older thing: it stays. The other one is merged into it. */
      survivor: string;
      merged: string;
      evidence: string[];
      why: string;
      /** A suggestion that already waits for this pair: it becomes this merge. */
      upgrades: string | null;
    }
  | { kind: "suggest"; a: string; b: string; evidence: string[]; why: string }
  | { kind: "apart"; a: string; b: string; why: string };

/** Turkish-aware folding for names: I and İ, ı and i, accents and punctuation are one. */
export function fold(text: string): string {
  return latin(foldCase(text))
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Whether the part before the "@" belongs to a team: all of it, or its first word, is on the list
 * ("info", "info.tr", "destek2" and "satis-ekibi" are team boxes). Words split at ".", "-", "_"
 * and digits.
 */
function isShared(address: string, list: ReadonlySet<string>): boolean {
  const at = address.lastIndexOf("@");
  const part = at < 0 ? address : address.slice(0, at);
  const words = fold(part.replace(/\d+/g, " ")).split(" ").filter(Boolean);
  return list.has(words.join("")) || (words[0] !== undefined && list.has(words[0]));
}

/**
 * The legal forms a folded name ends with, as one word each (A.Ş., Ltd. Şti., and a few foreign ones). A name with
 * none says nothing: "Örnek Gıda" may be either firm.
 */
const LEGAL_FORMS: readonly (readonly [string, readonly string[]])[] = [
  ["A.Ş.", ["a s", "as", "anonim sirketi", "anonim sirket"]],
  ["Ltd.", ["ltd sti", "ltd s", "ltd", "limited sirketi", "limited sirket", "limited"]],
  ["Inc.", ["inc"]],
  ["LLC", ["llc"]],
  ["GmbH", ["gmbh"]],
  ["PLC", ["plc"]],
];

/** The legal form a name ends with, or null. */
export function legalForm(name: string): string | null {
  const n = ` ${fold(name)}`;
  for (const [form, endings] of LEGAL_FORMS) {
    if (endings.some((e) => n.endsWith(` ${e}`))) return form;
  }
  return null;
}

const kindOf = (id: string) => id.split("|")[1]?.split(":")[0] ?? "";
const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Every contiguous run of words of a folded name that may stand for a name (call: a lone word needs 3 letters). */
function grams(name: string): string[] {
  const words = name.split(" ").filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    for (let j = i + 1; j <= words.length; j++) {
      const g = words.slice(i, j).join(" ");
      const whole = i === 0 && j === words.length;
      if (j - i === 1 && !whole && g.length < 3) continue;
      if (g.length >= 2) out.push(g);
    }
  }
  return out;
}

export type NameIndex = {
  /** Candidate pairs of ids of one class: the names are equal, or one name lies inside the other. */
  pairs: { a: string; b: string; equal: boolean }[];
  /** The work done: one for each thing sorted into its class, one for each lookup of a name part, and one for
   * each thing a lookup gave. It grows with the names and their parts, never with all pairs, and the tests hold
   * it to that instead of a time. */
  lookups: number;
};

/**
 * The name index: every full name (name and aliases, folded) points at its things. Each part of a
 * name is looked up in it. So the work grows with the names and their parts, never with all pairs.
 */
export function nameIndex(things: MatchThing[]): NameIndex {
  const byClass = new Map<MatchClass, MatchThing[]>();
  let lookups = 0;
  for (const t of things) {
    lookups++;
    const c = CLASS_OF[t.kind];
    if (!c || t.mergedInto) continue;
    const group = byClass.get(c);
    if (group) group.push(t);
    else byClass.set(c, [t]);
  }
  const found = new Map<string, { a: string; b: string; equal: boolean }>();
  for (const group of byClass.values()) {
    const names = (t: MatchThing) => [
      ...new Set([t.name, ...t.aliases].map(fold).filter((n) => n.length >= 2)),
    ];
    const whole = new Map<string, Set<string>>();
    for (const t of group) {
      for (const n of names(t)) whole.set(n, (whole.get(n) ?? new Set()).add(t.id));
    }
    for (const t of group) {
      for (const n of names(t)) {
        for (const g of grams(n)) {
          lookups++;
          for (const other of whole.get(g) ?? []) {
            lookups++;
            if (other === t.id) continue;
            const k = pairKey(t.id, other);
            const equal = g === n && (whole.get(n)?.has(other) ?? false);
            const before = found.get(k);
            if (!before) found.set(k, { a: t.id, b: other, equal });
            else if (equal) before.equal = true;
          }
        }
      }
    }
  }
  return { pairs: [...found.values()], lookups };
}

/** The decision for every pair that has a reason to be looked at. Same input, same answer. */
export function planMatches(input: MatchInput): MatchAction[] {
  const thing = new Map(input.things.map((t) => [t.id, t]));
  const parent = new Map<string, string>();
  for (const t of input.things) if (t.mergedInto) parent.set(t.id, t.mergedInto);
  const root = (id: string): string => {
    let at = id;
    for (let i = 0; i < 1000 && parent.has(at); i++) at = parent.get(at) as string;
    return at;
  };
  const classOf = (id: string) => CLASS_OF[thing.get(id)?.kind ?? ""];

  // What a pair already is: a refused pair is remembered, a merged or suggested one is not redone.
  const known = new Map<string, MatchExisting>();
  for (const e of input.existing) known.set(pairKey(e.aId, e.bId), e);

  const refused = new Set(
    input.existing.filter((e) => e.state === "refused").map((e) => pairKey(e.aId, e.bId)),
  );

  // Keys, by the thing they stand on today (a merged thing's keys count for the one it went into).
  type Held = { value: string; claims: string[]; single: boolean };
  const held = new Map<string, Map<string, Held>>(); // root id -> "kind:value" -> held
  const rootsOfValue = new Map<string, Set<string>>();
  for (const k of input.keys) {
    const c = classOf(k.aboutId);
    if (!c || !KEYS_OF[c].includes(k.keyKind)) continue;
    if (k.keyKind === "email" && isShared(k.keyValue, input.sharedLocalParts)) continue;
    const r = root(k.aboutId);
    const id = `${c}|${k.keyKind}:${k.keyValue}`;
    const mine = held.get(r) ?? new Map<string, Held>();
    const was = mine.get(id) ?? { value: k.keyValue, claims: [], single: false };
    was.claims.push(k.claimId);
    if (k.namedInPassage === 1) was.single = true;
    mine.set(id, was);
    held.set(r, mine);
    rootsOfValue.set(id, (rootsOfValue.get(id) ?? new Set()).add(r));
  }
  // An address on SHARED_AT things or more is a box, not a person (call).
  for (const [id, roots] of rootsOfValue) {
    if (id.includes("|email:") && roots.size >= SHARED_AT) {
      for (const r of roots) held.get(r)?.delete(id);
      rootsOfValue.delete(id);
    }
  }

  const index = nameIndex(input.things);
  const nearKeys = new Set(index.pairs.map((p) => pairKey(p.a, p.b)));
  const members = new Map<string, string[]>();
  for (const t of input.things) members.set(root(t.id), [...(members.get(root(t.id)) ?? []), t.id]);
  /** Names of two roots are near when any thing under one is near any thing under the other. */
  const near = (a: string, b: string) =>
    (members.get(a) ?? []).some((m) =>
      (members.get(b) ?? []).some((n) => nearKeys.has(pairKey(m, n))),
    );

  /** A person refused a match between any thing under one root and any thing under the other. */
  const refusedBetween = (a: string, b: string) =>
    (members.get(a) ?? []).some((m) =>
      (members.get(b) ?? []).some((n) => refused.has(pairKey(m, n))),
    );

  // A subgroup (page 8 part 3): the signs of a thing and of the things merged into it reach the line, or one of them
  // is anchored (a hard key or made by a person). As the Map counts it since T8-5 (data/brains.ts: facts and links of
  // a merged thing count on the thing it went into). The data module already counts them on the root, once each (a
  // link between two of them is one sign), and gives a merged thing none; the sum is for input made by hand.
  // Line 0: every thing is one.
  const line = input.subgroupAt ?? 0;
  const isSubgroup = (r: string) => {
    if (line === 0) return true;
    const all = (members.get(r) ?? []).map((m) => thing.get(m));
    if (all.some((t) => t?.anchored)) return true;
    return all.reduce((n, t) => n + (t?.signs ?? line), 0) >= line;
  };
  /** The legal forms the names of a root's things carry (name and aliases). */
  const formsOf = (r: string) =>
    new Set(
      (members.get(r) ?? []).flatMap((m) => {
        const t = thing.get(m);
        return t
          ? [t.name, ...t.aliases].map(legalForm).filter((f): f is string => f !== null)
          : [];
      }),
    );
  /** Both sides name a legal form, and no form is on both. */
  const formsDiffer = (a: string, b: string) => {
    const fa = formsOf(a);
    const fb = formsOf(b);
    return fa.size > 0 && fb.size > 0 && ![...fa].some((f) => fb.has(f));
  };

  // Candidate pairs: same key value, or near names. Sorted, so the answer does not depend on order.
  const candidates = new Map<string, { a: string; b: string }>();
  const add = (x: string, y: string) => {
    const a = root(x);
    const b = root(y);
    if (a === b || classOf(a) !== classOf(b)) return;
    const [lo, hi] = a < b ? [a, b] : [b, a];
    candidates.set(pairKey(a, b), { a: lo, b: hi });
  };
  for (const roots of rootsOfValue.values()) {
    const list = [...roots];
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) add(list[i] as string, list[j] as string);
    }
  }
  for (const p of index.pairs) add(p.a, p.b);

  const kindsOfHeld = (r: string) => new Set([...(held.get(r)?.keys() ?? [])].map(kindOf));
  const evidenceOf = (a: string, b: string) => [
    ...new Set([input.firstClaim[a], input.firstClaim[b]].filter((c): c is string => !!c)),
  ];

  const actions: MatchAction[] = [];
  const decided = new Set<string>();
  for (const { a: x, b: y } of [...candidates.values()].sort((p, q) =>
    pairKey(p.a, p.b).localeCompare(pairKey(q.a, q.b)),
  )) {
    // Earlier merges in this run may have joined them.
    const a = root(x);
    const b = root(y);
    if (a === b) continue;
    const k = pairKey(a, b);
    if (decided.has(k)) continue;
    decided.add(k);
    const c = classOf(a) as MatchClass;
    const before = known.get(k);
    if (before?.state === "refused") {
      actions.push({ kind: "apart", a, b, why: "a person refused this match before" });
      continue;
    }
    if (before?.state === "merged") continue;

    const shared = [...(held.get(a)?.keys() ?? [])].filter((id) => held.get(b)?.has(id));
    let hard: { evidence: string[]; why: string } | null = null;
    for (const id of shared.sort()) {
      const kind = kindOf(id);
      const ha = held.get(a)?.get(id) as Held;
      const hb = held.get(b)?.get(id) as Held;
      // One thing of its own kind in each passage (a person also needs names that fit). Else a
      // person decides: a number or an address from a passage that names two is not enough.
      const safe = ha.single && hb.single && (c !== "person" || near(a, b));
      if (!safe) continue;
      hard = {
        evidence: [...ha.claims, ...hb.claims],
        why:
          c === "person"
            ? "the same work e-mail, each time in a passage with one name"
            : `the same ${kind.replace("_", " ")}`,
      };
      break;
    }
    // Numbers of one kind that differ (a company or project): never merged alone.
    const differ =
      c === "person"
        ? []
        : [...kindsOfHeld(a)].filter(
            (kind) => kindsOfHeld(b).has(kind) && !shared.some((id) => kindOf(id) === kind),
          );
    const blocker = refusedBetween(a, b)
      ? "a person refused a match between these two groups of things"
      : differ.length > 0
        ? "numbers of the same kind that differ"
        : c === "company" && formsDiffer(a, b)
          ? `the legal forms differ (${[...formsOf(a)].sort().join(", ")} and ${[...formsOf(b)].sort().join(", ")})`
          : null;
    // Linked by names alone, and a person refused a pair between the two groups: they stay apart.
    // With a key in common it is new evidence, and a person is asked.
    if (!hard && shared.length === 0 && refusedBetween(a, b)) {
      actions.push({
        kind: "apart",
        a,
        b,
        why: "a person refused a match between these two groups",
      });
      continue;
    }
    if (hard && !blocker) {
      const [older, newer] = olderFirst(thing.get(a) as MatchThing, thing.get(b) as MatchThing);
      parent.set(newer, older);
      members.set(older, [...(members.get(older) ?? []), ...(members.get(newer) ?? [])]);
      // The survivor now holds the keys of the thing merged into it, so a later pair sees them.
      const into = held.get(older) ?? new Map<string, Held>();
      for (const [id, h] of held.get(newer) ?? []) {
        const was = into.get(id);
        into.set(id, {
          value: h.value,
          claims: [...(was?.claims ?? []), ...h.claims],
          single: (was?.single ?? false) || h.single,
        });
        const roots = rootsOfValue.get(id);
        roots?.delete(newer);
        roots?.add(older);
      }
      held.set(older, into);
      held.delete(newer);
      actions.push({
        kind: "merge",
        survivor: older,
        merged: newer,
        evidence: hard.evidence,
        why: hard.why,
        upgrades: before?.state === "suggested" ? before.id : null,
      });
      continue;
    }
    if (before) continue; // a suggestion that already waits stays as it is
    // "Aynı mı?" never between two candidates: the pair is looked at again once one of them is a subgroup.
    if (!isSubgroup(a) && !isSubgroup(b)) continue;

    // A person decides: a key that is not safe to merge on, differing numbers, or near names.
    const viaKey = shared.length > 0;
    const keyClaims = [
      ...new Set(
        [a, b].flatMap((r) => [...(held.get(r)?.values() ?? [])].flatMap((h) => h.claims)),
      ),
    ];
    const evidence = viaKey || differ.length > 0 ? keyClaims : evidenceOf(a, b);
    actions.push({
      kind: "suggest",
      a,
      b,
      evidence,
      why:
        blocker ??
        (viaKey ? "one key is not enough to merge on" : "the names are alike and there is no key"),
    });
  }
  return actions;
}

function olderFirst(a: MatchThing, b: MatchThing): [string, string] {
  if (a.createdMs !== b.createdMs) return a.createdMs < b.createdMs ? [a.id, b.id] : [b.id, a.id];
  return a.id < b.id ? [a.id, b.id] : [b.id, a.id];
}
