// T8-3: the link step's pure parts, shared by the loop (src/work/linker.ts) and the measure of task T8-1
// (eval/links/link.ts re-exports them). No database, no model, no files.

/** One link as the link step writes it (contracts: linkerLink). */
export type Link = { a: string; rel: string; b: string; quote: string };

/** The Reader's nine kinds (contracts: LINK_THING_KINDS). */
const THING_KIND_WORDS = new Set([
  "person",
  "company",
  "product",
  "brand",
  "project",
  "system",
  "place",
  "unit",
  "document",
]);
/** One named thing of the reply with its kind (contracts: linkerThing). */
export type LinkThing = { name: string; kind: string };

/** Case, the Turkish dotted and dotless i, accents kept apart from letters, and every run of non-letters folded. */
export function fold(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/İ/g, "i")
    .replace(/I/g, "ı")
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/['’`]\p{L}*/gu, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** The JSON object of a reply: the text from its first "{" to its last "}" (a reply may wrap it in a code fence). */
function jsonText(text: string): string {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  return a >= 0 && b > a ? text.slice(a, b + 1) : text;
}

/** The reply read item by item: every item with four non-empty strings is kept, the rest counted. */
export function parseLinks(
  text: string,
): { ok: true; links: Link[]; bad: number; things: LinkThing[] } | { ok: false; why: string } {
  let value: unknown;
  try {
    value = JSON.parse(jsonText(text));
  } catch {
    // One slip (a stray quote mark, a reply cut at its cap) must not lose the piece: every whole link object that
    // parses on its own is kept. Code still checks each quote against the piece.
    const items = (text.match(/\{[^{}]*"quote"[^{}]*\}/g) ?? []).flatMap((t) => {
      try {
        return [JSON.parse(t) as unknown];
      } catch {
        return [];
      }
    });
    if (items.length === 0) return { ok: false, why: "not JSON" };
    value = { links: items };
  }
  if (
    typeof value !== "object" ||
    value === null ||
    !Array.isArray((value as { links?: unknown }).links)
  ) {
    return { ok: false, why: 'no "links" list' };
  }
  const links: Link[] = [];
  let bad = 0;
  for (const item of (value as { links: unknown[] }).links) {
    const l = item as Record<string, unknown>;
    const s = (k: string) => (typeof l?.[k] === "string" ? (l[k] as string).trim() : "");
    const link = { a: s("a"), rel: s("rel"), b: s("b"), quote: s("quote") };
    if (link.a && link.b && link.rel && link.quote) links.push(link);
    else bad += 1;
  }
  // The named things with a kind of the nine; a bare name, or a thing of another kind, gives its end no kind.
  const things: LinkThing[] = [];
  const raw = (value as { things?: unknown }).things;
  for (const item of Array.isArray(raw) ? raw : []) {
    const t = item as Record<string, unknown>;
    const name = typeof t?.name === "string" ? t.name.trim() : "";
    const kind = typeof t?.kind === "string" ? t.kind.trim().toLowerCase() : "";
    if (name !== "" && THING_KIND_WORDS.has(kind)) things.push({ name, kind });
  }
  return { ok: true, links, bad, things };
}

/** `name` shows in `text` as whole words (both folded). */
export function hasName(text: string, name: string): boolean {
  const t = ` ${fold(text)} `;
  const n = fold(name);
  // "The front door" is in "a load balancer stands in front of the front door" and in "Front door: ...".
  const bare = n.replace(/^(the|a|an) /, "");
  return bare !== "" && (t.includes(` ${n} `) || t.includes(` ${bare} `));
}

export type Refusal = "quote_not_in_text" | "name_not_in_quote" | "same_thing";

/**
 * "quote": both ends are named in the quote. "piece": one end is named in the quote and the other in the piece: a
 * section's subject often stands only in its heading ("Storage. PostgreSQL with pgvector" under "Hindsight").
 */
export type CheckRule = "quote" | "piece";

/**
 * What code keeps. The Brain's own company needs not be named: its own papers say "we" in many forms (Turkish puts it
 * in a suffix: "müşterimiz", "kurarız"), so an end that is the Brain's own name is always taken.
 */
export function checkLink(
  link: Link,
  piece: string,
  own: string,
  rule: CheckRule = "quote",
): Refusal | null {
  const q = fold(link.quote);
  if (q === "" || !` ${fold(piece)} `.includes(` ${q} `)) return "quote_not_in_text";
  if (sameName(link.a, link.b)) return "same_thing";
  // The own name only when it is that name, folded: a longer or shorter name is no licence to skip the quote.
  const ownFold = fold(own);
  const inQuote = (name: string) =>
    hasName(link.quote, name) || (ownFold !== "" && fold(name) === ownFold);
  const a = inQuote(link.a);
  const b = inQuote(link.b);
  if (a && b) return null;
  if (rule === "piece" && (a || b) && hasName(piece, a ? link.b : link.a)) return null;
  return "name_not_in_quote";
}

/**
 * Two names are one thing: the same when folded, or one is the other's whole words inside it (at least 3 letters),
 * as the link diagnosis compared them (reports/link-diagnosis/compare.py).
 */
export function sameName(x: string, y: string): boolean {
  const a = fold(x);
  const b = fold(y);
  if (a === "" || b === "") return false;
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 3 && ` ${long} `.includes(` ${short} `);
}
