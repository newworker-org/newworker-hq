// Step (c): the model's fixed four-line reply, read by code. Anything else is thrown away.
// Pure: no database, no model.

import type { Reply, Scope, Status } from "./types.js";

const STATUSES: readonly Status[] = [
  "in_force",
  "old_value",
  "plan",
  "offer",
  "draft",
  "series",
  "other",
];
const SCOPES: readonly Scope[] = ["yes", "no", "unknown"];
const KEYS = ["replaces", "status_of_new", "same_scope", "quote"] as const;
type Key = (typeof KEYS)[number];

/**
 * Reads `replaces: none|<n>`, `status_of_new: ...`, `same_scope: ...`, `quote: ...`. Any order, any
 * case of the key, blank lines allowed. Null on an unknown key, a line with no key, a key given twice,
 * a missing key, a number outside 1..candidates, or a label outside the fixed lists. Labels and
 * "none" are read in any case too (call). The quote may be empty only with `replaces: none` (call).
 */
export function parseReply(text: string, candidates: number): Reply | null {
  const seen = new Map<Key, string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") continue;
    const m = /^([A-Za-z_]+)\s*:(.*)$/.exec(line);
    if (!m) return null;
    const key = (m[1] ?? "").toLowerCase() as Key;
    if (!KEYS.includes(key) || seen.has(key)) return null;
    seen.set(key, (m[2] ?? "").trim());
  }
  if (KEYS.some((k) => !seen.has(k))) return null;

  const r = (seen.get("replaces") as string).toLowerCase();
  let replaces: number | null;
  if (r === "none") replaces = null;
  else if (/^\d+$/.test(r)) {
    replaces = Number(r);
    if (replaces < 1 || replaces > candidates) return null;
  } else return null;

  const status = (seen.get("status_of_new") as string).toLowerCase() as Status;
  if (!STATUSES.includes(status)) return null;
  const scope = (seen.get("same_scope") as string).toLowerCase() as Scope;
  if (!SCOPES.includes(scope)) return null;
  const quote = seen.get("quote") as string;
  if (quote === "" && replaces !== null) return null;
  return { replaces, status, scope, quote };
}
