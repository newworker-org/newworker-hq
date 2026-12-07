// Masks the checked identifiers of a request before it leaves, and puts them back in the reply
// (docs/contracts/events.md, "Masking checked identifiers"). Used only by the money wrapper
// (./index.ts), the one door.
//
// findIdentifiers also finds values written with no space between them ("0528 123 45 67" glued
// to an e-mail address): it cuts the text where two may touch, runs again over the text with the
// values found blanked, and gives the whole text as one value when its passes do not finish. Each
// span it gives is one value here, so nothing of two values that touch leaves in clear.
//
// Each value a finder found whose check passed (src/model/finders.ts) is replaced by
// `[[<kind>-<n>]]` (piiPlaceholder). Numbers run per kind from 1 in each call, in the order the
// values are met; one value in one call has one placeholder. The values live only in the Map
// this returns, in the memory of one call. Nothing here logs, stores or throws a value.
//
// A request that already holds a literal placeholder (text from a Brain that happens to look
// like one) makes the numbering skip that number, so a placeholder the wrapper did not send is
// never put back.
//
// A cost of that rule, with prompt caching: the numbers start again in each call, so a literal
// that appears in a later turn (a placeholder the model wrote that the call did not send) moves
// the numbers of every value of that kind met before it, the cached system prompt and earlier
// turns included. The cached prefix then differs and each later turn misses the cache. Nothing
// leaks. Numbering by first place, or skipping only the literals of the cached prefix, would not
// help: the literal's number would then already belong to a value this call sends, so the model
// would read one placeholder for two things and a reply naming it would get the value put back.
// We keep the rule and pay the miss; it needs a literal whose number is within the count of
// values of its kind, which only a model's own invention gives. (A thinking block is sent back
// as it came and is neither masked nor read for literals.)
//
// Neighbouring text blocks of one list (the sentence blocks of a passage, cut at every line) are
// read as one text joined by line breaks, so a value wrapped across two blocks is still found
// whole. Its placeholder stands in the block where it starts and the rest of it is cut from the
// blocks it runs into; every block keeps its place, so citations by block index still hold.
// A block that would then go out with no text (it lies wholly inside the value, or holds only the
// value's tail) is never sent empty, because a provider refuses an empty text block: it gets a
// stand-in, `[[<kind>-<n>+<m>]]`, the m-th piece of that value. The reply puts a stand-in back to
// its own piece, and a placeholder followed by its own stand-ins (a citation of the blocks the
// value runs across) to the value once, so the text comes back as it was.
//
// What is masked is every string a provider reads as text: the system prompt, message text, the
// text and content of tool results, a text document, every string inside a tool call we send
// back, and every string of the citations of a text block we send back (cited_text, titles).
// Our own tool definitions, the model name, numbers and keys are left alone.

import type { PiiKind } from "@hq/contracts";
import { PII_PLACEHOLDER, PII_PLACEHOLDER_MAX, piiPlaceholder } from "@hq/contracts";
import { compactOf, findIdentifiers, WS_CHARS } from "./finders.js";
import type { ModelReply, ModelRequest } from "./provider.js";

/** More values of one kind in one call than there are placeholder numbers. */
export class MaskFull extends Error {
  constructor(readonly kind: PiiKind) {
    super(`more than ${PII_PLACEHOLDER_MAX} values of one kind of personal data in one call`);
    this.name = "MaskFull";
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

/** A copy of `value` with every string inside it (not a key) changed by `fn`. */
function mapDeep(value: unknown, fn: (text: string) => string): unknown {
  if (typeof value === "string") return fn(value);
  if (Array.isArray(value)) return value.map((item) => mapDeep(item, fn));
  if (isObj(value)) {
    const out: Obj = {};
    for (const [key, inner] of Object.entries(value)) out[key] = mapDeep(inner, fn);
    return out;
  }
  return value;
}

/**
 * Changes a run of neighbouring texts at once: the texts of one run are read as one text, so a
 * value split across two of them (a line break inside an IBAN, cut into two sentence blocks) is
 * still one value. Gives back as many texts as it was given, each in its own place.
 */
type Fn = (texts: string[]) => string[];
const one = (fn: Fn, text: string): string => fn([text])[0] as string;

const isTextBlock = (block: unknown): block is Obj & { text: string } =>
  isObj(block) && block.type === "text" && typeof block.text === "string";

/** A list of blocks, or a string, as a provider reads it as text. */
function mapContent(content: unknown, fn: Fn): unknown {
  if (typeof content === "string") return one(fn, content);
  if (!Array.isArray(content)) return content;
  const out: unknown[] = [];
  let i = 0;
  while (i < content.length) {
    const block = content[i];
    if (!isTextBlock(block)) {
      out.push(mapBlock(block, fn));
      i += 1;
      continue;
    }
    // A run of neighbouring text blocks: one text for the finders, each block keeps its place
    // (and whatever else it carries, citations among them).
    const run: (Obj & { text: string })[] = [];
    while (i < content.length && isTextBlock(content[i])) {
      run.push(content[i] as Obj & { text: string });
      i += 1;
    }
    const texts = fn(run.map((b) => b.text));
    run.forEach((b, k) => {
      out.push({ ...b, text: texts[k], ...citationsOf(b, fn) });
    });
  }
  return out;
}

/**
 * The citations of a text block we send back (an assistant turn), each string masked on its own:
 * since the reply's cited_text holds the value put back, it would go out in clear.
 */
function citationsOf(block: Obj, fn: Fn): Obj {
  if (!("citations" in block)) return {};
  return { citations: mapDeep(block.citations, (text) => one(fn, text)) };
}

function mapBlock(block: unknown, fn: Fn): unknown {
  if (!isObj(block)) return block;
  const out: Obj = { ...block };
  const single = (text: string) => one(fn, text);
  switch (block.type) {
    case "text":
      if (typeof block.text === "string") out.text = single(block.text);
      Object.assign(out, citationsOf(block, fn));
      break;
    case "tool_result":
      if ("content" in block) out.content = mapContent(block.content, fn);
      break;
    case "tool_use":
    case "server_tool_use":
      if ("input" in block) out.input = mapDeep(block.input, single);
      break;
    case "search_result":
      if ("content" in block) out.content = mapContent(block.content, fn);
      if (typeof block.title === "string") out.title = single(block.title);
      break;
    case "document": {
      if (typeof block.title === "string") out.title = single(block.title);
      if (typeof block.context === "string") out.context = single(block.context);
      const source = block.source;
      if (isObj(source)) {
        if (source.type === "text" && typeof source.data === "string") {
          out.source = { ...source, data: single(source.data) };
        } else if (source.type === "content") {
          out.source = { ...source, content: mapContent(source.content, fn) };
        }
      }
      break;
    }
    default:
      break;
  }
  return out;
}

/** A copy of the request with every text a provider reads changed by `fn`. */
function mapRequest(request: ModelRequest, fn: Fn): ModelRequest {
  const out: Obj = { ...(request as unknown as Obj) };
  if ("system" in out) out.system = mapContent(out.system, fn);
  if (Array.isArray(out.messages)) {
    out.messages = out.messages.map((message) => {
      if (!isObj(message)) return message;
      return { ...message, content: mapContent(message.content, fn) };
    });
  }
  return out as unknown as ModelRequest;
}

/** The joint between two neighbouring texts when the finders read them as one. */
const JOINT = "\n";

const KINDS = PII_PLACEHOLDER.source.slice(
  PII_PLACEHOLDER.source.indexOf("("),
  PII_PLACEHOLDER.source.indexOf(")") + 1,
);
/** A stand-in: the m-th piece of the value of `[[<kind>-<n>]]`, for a block that held only it. */
const STAND_IN = `\\[\\[${KINDS}-([1-9][0-9]{0,3})\\+([1-9][0-9]{0,3})\\]\\]`;
const standIn = (placeholder: string, m: number) => `${placeholder.slice(0, -2)}+${m}]]`;

/**
 * What one call sent, to put back in its reply: each placeholder and stand-in to its text, and
 * (`texts`) each masked text that holds one to the text it was. One value written in two ways
 * (whole and wrapped, spaced and compact) has one placeholder, put back as the first way met; a
 * cited text is the provider's copy of what we sent, so it gets back each text as it was, letter
 * for letter, and code finds it in the passage.
 */
export class MaskBack extends Map<string, string> {
  readonly texts = new Map<string, string>();
}

export function maskRequest(request: ModelRequest): {
  request: ModelRequest;
  back: MaskBack;
} {
  // First pass: the placeholders the text already holds, whose numbers are never used.
  const written = new Map<string, Set<number>>();
  const writtenStandIns = new Set<string>();
  mapRequest(request, (texts) => {
    for (const text of texts) {
      for (const m of text.matchAll(new RegExp(STAND_IN, "g"))) writtenStandIns.add(m[0]);
      for (const m of text.matchAll(new RegExp(PII_PLACEHOLDER))) {
        const kind = m[1] as string;
        const set = written.get(kind) ?? new Set<number>();
        set.add(Number(m[2]));
        written.set(kind, set);
      }
    }
    return texts;
  });

  const back = new MaskBack();
  const placeholderOf = new Map<string, string>(); // `${kind}\u0000${compact value}` -> placeholder
  const last = new Map<PiiKind, number>();
  const next = (kind: PiiKind): number => {
    let n = (last.get(kind) ?? 0) + 1;
    const skip = written.get(kind);
    while (skip?.has(n)) n++;
    if (n > PII_PLACEHOLDER_MAX) throw new MaskFull(kind);
    last.set(kind, n);
    return n;
  };

  const placeholderFor = (kind: PiiKind, value: string): string => {
    // One value seen whole in one place and wrapped in another is one value: the key leaves out
    // white space, and `back` keeps the first text met.
    const key = `${kind}\u0000${compactOf(value)}`;
    let placeholder = placeholderOf.get(key);
    if (placeholder === undefined) {
      placeholder = piiPlaceholder(kind, next(kind));
      placeholderOf.set(key, placeholder);
      back.set(placeholder, value);
    }
    return placeholder;
  };

  // The stand-ins of each placeholder: its pieces, each with its own number.
  const piecesOf = new Map<string, Map<string, string>>(); // placeholder -> piece -> stand-in
  const lastPiece = new Map<string, number>();
  const standInFor = (placeholder: string, piece: string): string => {
    const pieces = piecesOf.get(placeholder) ?? new Map<string, string>();
    piecesOf.set(placeholder, pieces);
    let made = pieces.get(piece);
    if (made === undefined) {
      let m = (lastPiece.get(placeholder) ?? 0) + 1;
      while (writtenStandIns.has(standIn(placeholder, m))) m++;
      lastPiece.set(placeholder, m);
      if (m > PII_PLACEHOLDER_MAX)
        throw new MaskFull(placeholder.slice(2).split("-")[0] as PiiKind);
      made = standIn(placeholder, m);
      pieces.set(piece, made);
      back.set(made, piece);
    }
    return made;
  };

  // The texts of one run are read joined by a line break. Each value found goes back as a
  // placeholder in the text where it starts; the rest of it is cut from the texts it runs into.
  const mask: Fn = (texts) => {
    const joined = texts.join(JOINT);
    const found = findIdentifiers(joined, Number.POSITIVE_INFINITY);
    if (found.length === 0) return texts;
    const starts: number[] = [];
    let at = 0;
    for (const text of texts) {
      starts.push(at);
      at += text.length + JOINT.length;
    }
    // The text a place of the joined text belongs to: a joint belongs to the text after it.
    const owner = (i: number): number => {
      let k = 0;
      while (k + 1 < texts.length && (starts[k + 1] as number) <= i + JOINT.length) k++;
      return k;
    };
    const parts: string[][] = texts.map(() => []);
    const from = texts.map(() => 0); // how far each text is copied, in its own offsets
    // The last value cut from each text that it does not start in, and where.
    const tail: ({ placeholder: string; cutFrom: number; cutTo: number } | undefined)[] = texts.map(
      () => undefined,
    );
    const reach = texts.map((text, k) => (starts[k] as number) + text.length);
    for (const f of found) {
      const placeholder = placeholderFor(f.kind, joined.slice(f.start, f.end));
      const first = owner(f.start);
      const last = owner(f.end - 1);
      reach[first] = Math.max(reach[first] as number, f.end);
      for (let k = first; k <= last; k++) {
        const text = texts[k] as string;
        const base = starts[k] as number;
        const cutFrom = Math.max(0, Math.min(text.length, f.start - base));
        const cutTo = Math.max(0, Math.min(text.length, f.end - base));
        (parts[k] as string[]).push(text.slice(from[k], cutFrom));
        if (k === first) (parts[k] as string[]).push(placeholder);
        else tail[k] = { placeholder, cutFrom, cutTo };
        from[k] = Math.max(from[k] as number, cutTo);
      }
    }
    const sent = texts.map((text, k) => {
      const out = (parts[k] as string[]).join("") + text.slice(from[k]);
      const cut = tail[k];
      // Nothing but white space is left: the block held only a piece of a value. A text that
      // came blank is sent as it came.
      if (cut === undefined || compactOf(out) !== "" || compactOf(text) === "") return out;
      const piece = text.slice(cut.cutFrom, cut.cutTo);
      return (
        text.slice(0, cut.cutFrom) + standInFor(cut.placeholder, piece) + text.slice(cut.cutTo)
      );
    });
    sent.forEach((out, k) => {
      if (out !== texts[k] && new RegExp(`${PII_PLACEHOLDER.source}|${STAND_IN}`).test(out)) {
        // As it was, with each value that starts in it whole (the placeholder stands for it all).
        const was = joined.slice(starts[k], reach[k]);
        if (!back.texts.has(out)) back.texts.set(out, was);
      }
    });
    return sent;
  };

  return { request: mapRequest(request, mask), back };
}

/**
 * The reply with each placeholder the call sent put back to its value: in each text block's text
 * and in the cited_text of its citations, and in every string of a tool call's input.
 */
export function unmaskReply(reply: ModelReply, back: Map<string, string>): ModelReply {
  if (back.size === 0) return structuredClone(reply);
  // A placeholder followed by its own stand-ins is the value once; then each stand-in left is its
  // piece, and each placeholder its value.
  const run = new RegExp(
    `(${PII_PLACEHOLDER.source})((?:[${WS_CHARS}]*\\[\\[\\2-\\3\\+[1-9][0-9]{0,3}\\]\\])+)`,
    "g",
  );
  const collapse = (text: string) =>
    text.replace(run, (whole, placeholder: string, _k, _n, rest: string) =>
      [...rest.matchAll(new RegExp(STAND_IN, "g"))].every((m) => back.has(m[0]))
        ? placeholder
        : whole,
    );
  const putAll = (text: string) =>
    collapse(text)
      .replace(new RegExp(STAND_IN, "g"), (whole) => back.get(whole) ?? whole)
      .replace(new RegExp(PII_PLACEHOLDER), (whole) => back.get(whole) ?? whole);
  // A cited text: each whole text we sent masked goes back to the text it was, longest first, in
  // one pass; what is left is put back as any text is.
  const texts = back instanceof MaskBack ? [...back.texts.keys()] : [];
  texts.sort((a, b) => b.length - a.length);
  const sentText =
    texts.length === 0
      ? null
      : new RegExp(texts.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  const putCited = (whole: string) => {
    if (sentText === null) return putAll(whole);
    const text = collapse(whole);
    const pieces: string[] = [];
    let at = 0;
    for (const m of text.matchAll(sentText)) {
      pieces.push(putAll(text.slice(at, m.index)), (back as MaskBack).texts.get(m[0]) as string);
      at = m.index + m[0].length;
    }
    pieces.push(putAll(text.slice(at)));
    return pieces.join("");
  };
  const out = structuredClone(reply) as unknown as Obj;
  if (Array.isArray(out.content)) {
    out.content = out.content.map((block) => {
      if (!isObj(block)) return block;
      if (block.type === "text" && typeof block.text === "string") {
        // A citation's cited_text is what the provider saw: code compares it with our passage.
        const citations = Array.isArray(block.citations)
          ? block.citations.map((c) =>
              isObj(c) && typeof c.cited_text === "string"
                ? { ...c, cited_text: putCited(c.cited_text) }
                : c,
            )
          : block.citations;
        return {
          ...block,
          text: putAll(block.text),
          ...("citations" in block ? { citations } : {}),
        };
      }
      if (block.type === "tool_use" && "input" in block) {
        return { ...block, input: mapDeep(block.input, putAll) };
      }
      return block;
    });
  }
  return out as unknown as ModelReply;
}
