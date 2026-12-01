// Task P9: whose paper it is, for old-against-new links. ONE small place for the owner call, so it is easy to
// put on top of O1's verdict (own / other / not known, stored in `record.meta.owner` as {names, bodies, build, from}) when that is merged. Until then:
// the names in `record.meta.owner` are compared with the Brain's name and aliases, plainly. Pure.

import { fold } from "../work/fold.js";

export type Owner = "own" | "other" | "unknown";
/** `issuers`: the company names the paper gives (O1's `names`), as written. */
export type Judged = { owner: Owner; issuers: string[] };

/** Folded, with company forms taken off, so "Örnek Foo A.Ş." and "ÖRNEK FOO Anonim Şirketi" are one. */
export function issuerKey(name: string): string {
  return fold(name)
    .replace(
      /(?<![\p{L}])(a\.?\s?[sş]\.?|anonim [sş]irketi|limited [sş]irketi|ltd\.?(\s?[sş]ti\.?)?|holding|gmbh|inc\.?|san\.? ve tic\.?)(?![\p{L}])/gu,
      " ",
    )
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * The one function to replace with O1's `tierOf` when O1 is merged. Reads O1's shape, `record.meta.owner`
 * {names, bodies}: own when a name or body is the Brain's (names compared whole, company form off); other when a
 * company is named and none is the Brain's; else not known (a body alone is not another firm). `names` are the
 * Brain's name and aliases.
 */
export function judgeOwner(meta: unknown, names: readonly string[]): Judged {
  const o = (meta as { owner?: { names?: unknown; bodies?: unknown } } | null)?.owner;
  const list = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
  const companies = list(o?.names);
  const bodies = list(o?.bodies);
  const own = new Set(names.map(issuerKey).filter((n) => n !== ""));
  if ([...companies, ...bodies].some((n) => own.has(issuerKey(n))))
    return { owner: "own", issuers: companies };
  return { owner: companies.length > 0 ? "other" : "unknown", issuers: companies };
}

/**
 * May these two papers be linked as old and new? own+own; own+unknown; unknown+unknown only with a version mark or
 * replace words; other+other only for the same issuer (a company name both give). Never other with own or unknown.
 */
export function pairAllowed(a: Judged, b: Judged, hasMarkOrWords: boolean): boolean {
  if (a.owner === "other" || b.owner === "other") {
    if (a.owner !== "other" || b.owner !== "other") return false;
    const ka = new Set(a.issuers.map(issuerKey));
    return b.issuers.some((x) => ka.has(issuerKey(x)));
  }
  if (a.owner === "unknown" && b.owner === "unknown") return hasMarkOrWords;
  return true;
}
