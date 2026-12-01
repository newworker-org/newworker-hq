// Task P9: whose paper it is, for old-against-new links. ONE small place for the owner call, so it is easy to
// put on top of O1's verdict (own / other / not known, `record.meta.issuer`) when that is merged. Until then:
// the issuer in `record.meta.issuer` is compared with the Brain's name and aliases, plainly. Pure.

import { fold } from "../work/fold.js";

export type Owner = "own" | "other" | "unknown";
export type Judged = { owner: Owner; issuer: string | null };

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

/** The one function to replace with O1's. `names` are the Brain's name and aliases. */
export function judgeOwner(meta: unknown, names: readonly string[]): Judged {
  const raw = (meta as { issuer?: unknown } | null)?.issuer;
  const issuer = typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
  if (issuer === null) return { owner: "unknown", issuer: null };
  const k = issuerKey(issuer);
  if (k === "") return { owner: "unknown", issuer };
  const own = names.map(issuerKey).filter((n) => n !== "");
  return {
    owner: own.some((n) => n === k) ? "own" : "other",
    issuer,
  };
}

/**
 * May these two papers be linked as old and new? own+own; own+unknown; unknown+unknown only with a version mark or
 * replace words; other+other only for the same issuer. Never other with own or unknown.
 */
export function pairAllowed(a: Judged, b: Judged, hasMarkOrWords: boolean): boolean {
  if (a.owner === "other" || b.owner === "other") {
    return (
      a.owner === "other" &&
      b.owner === "other" &&
      a.issuer !== null &&
      b.issuer !== null &&
      issuerKey(a.issuer) === issuerKey(b.issuer)
    );
  }
  if (a.owner === "unknown" && b.owner === "unknown") return hasMarkOrWords;
  return true;
}
