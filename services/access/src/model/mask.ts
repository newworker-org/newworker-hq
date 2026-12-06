// Masks the checked identifiers of a request before it leaves, and puts them back in the reply
// (docs/contracts/events.md, "Masking checked identifiers"). Used only by the money wrapper
// (./index.ts), the one door.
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
//
// What is masked is every string a provider reads as text: the system prompt, message text, the
// text and content of tool results, a text document, and every string inside a tool call we
// send back. Our own tool definitions, the model name, numbers and keys are left alone.

import type { PiiKind } from "@hq/contracts";
import { PII_PLACEHOLDER, PII_PLACEHOLDER_MAX, piiPlaceholder } from "@hq/contracts";
import { findIdentifiers } from "./finders.js";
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
      out.push({ ...b, text: texts[k] });
    });
  }
  return out;
}

function mapBlock(block: unknown, fn: Fn): unknown {
  if (!isObj(block)) return block;
  const out: Obj = { ...block };
  const single = (text: string) => one(fn, text);
  switch (block.type) {
    case "text":
      if (typeof block.text === "string") out.text = single(block.text);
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

export function maskRequest(request: ModelRequest): {
  request: ModelRequest;
  back: Map<string, string>;
} {
  // First pass: the placeholders the text already holds, whose numbers are never used.
  const written = new Map<string, Set<number>>();
  mapRequest(request, (texts) => {
    for (const text of texts) {
      for (const m of text.matchAll(new RegExp(PII_PLACEHOLDER))) {
        const kind = m[1] as string;
        const set = written.get(kind) ?? new Set<number>();
        set.add(Number(m[2]));
        written.set(kind, set);
      }
    }
    return texts;
  });

  const back = new Map<string, string>();
  const placeholderOf = new Map<string, string>(); // `${kind}\u0000${value}` -> placeholder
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
    const key = `${kind}\u0000${value}`;
    let placeholder = placeholderOf.get(key);
    if (placeholder === undefined) {
      placeholder = piiPlaceholder(kind, next(kind));
      placeholderOf.set(key, placeholder);
      back.set(placeholder, value);
    }
    return placeholder;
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
    for (const f of found) {
      const placeholder = placeholderFor(f.kind, joined.slice(f.start, f.end));
      const first = owner(f.start);
      const last = owner(f.end - 1);
      for (let k = first; k <= last; k++) {
        const text = texts[k] as string;
        const base = starts[k] as number;
        const cutFrom = Math.max(0, Math.min(text.length, f.start - base));
        const cutTo = Math.max(0, Math.min(text.length, f.end - base));
        (parts[k] as string[]).push(text.slice(from[k], cutFrom));
        if (k === first) (parts[k] as string[]).push(placeholder);
        from[k] = Math.max(from[k] as number, cutTo);
      }
    }
    return texts.map((text, k) => (parts[k] as string[]).join("") + text.slice(from[k]));
  };

  return { request: mapRequest(request, mask), back };
}

/**
 * The reply with each placeholder the call sent put back to its value: in each text block's text
 * and in the cited_text of its citations, and in every string of a tool call's input.
 */
export function unmaskReply(reply: ModelReply, back: Map<string, string>): ModelReply {
  if (back.size === 0) return structuredClone(reply);
  const putAll = (text: string) =>
    text.replace(new RegExp(PII_PLACEHOLDER), (whole) => back.get(whole) ?? whole);
  const out = structuredClone(reply) as unknown as Obj;
  if (Array.isArray(out.content)) {
    out.content = out.content.map((block) => {
      if (!isObj(block)) return block;
      if (block.type === "text" && typeof block.text === "string") {
        // A citation's cited_text is what the provider saw: code compares it with our passage.
        const citations = Array.isArray(block.citations)
          ? block.citations.map((c) =>
              isObj(c) && typeof c.cited_text === "string"
                ? { ...c, cited_text: putAll(c.cited_text) }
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
