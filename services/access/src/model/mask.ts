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

/** A list of blocks, or a string, as a provider reads it as text. */
function mapContent(content: unknown, fn: (text: string) => string): unknown {
  if (typeof content === "string") return fn(content);
  if (!Array.isArray(content)) return content;
  return content.map((block) => mapBlock(block, fn));
}

function mapBlock(block: unknown, fn: (text: string) => string): unknown {
  if (!isObj(block)) return block;
  const out: Obj = { ...block };
  switch (block.type) {
    case "text":
      if (typeof block.text === "string") out.text = fn(block.text);
      break;
    case "tool_result":
      if ("content" in block) out.content = mapContent(block.content, fn);
      break;
    case "tool_use":
    case "server_tool_use":
      if ("input" in block) out.input = mapDeep(block.input, fn);
      break;
    case "search_result":
      if ("content" in block) out.content = mapContent(block.content, fn);
      if (typeof block.title === "string") out.title = fn(block.title);
      break;
    case "document": {
      if (typeof block.title === "string") out.title = fn(block.title);
      if (typeof block.context === "string") out.context = fn(block.context);
      const source = block.source;
      if (isObj(source)) {
        if (source.type === "text" && typeof source.data === "string") {
          out.source = { ...source, data: fn(source.data) };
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
function mapRequest(request: ModelRequest, fn: (text: string) => string): ModelRequest {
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

export function maskRequest(request: ModelRequest): {
  request: ModelRequest;
  back: Map<string, string>;
} {
  // First pass: the placeholders the text already holds, whose numbers are never used.
  const written = new Map<string, Set<number>>();
  mapRequest(request, (text) => {
    for (const m of text.matchAll(new RegExp(PII_PLACEHOLDER))) {
      const kind = m[1] as string;
      const set = written.get(kind) ?? new Set<number>();
      set.add(Number(m[2]));
      written.set(kind, set);
    }
    return text;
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

  const mask = (text: string): string => {
    const found = findIdentifiers(text, Number.POSITIVE_INFINITY);
    if (found.length === 0) return text;
    let out = "";
    let at = 0;
    for (const f of found) {
      const value = text.slice(f.start, f.end);
      const key = `${f.kind}\u0000${value}`;
      let placeholder = placeholderOf.get(key);
      if (placeholder === undefined) {
        placeholder = piiPlaceholder(f.kind, next(f.kind));
        placeholderOf.set(key, placeholder);
        back.set(placeholder, value);
      }
      out += text.slice(at, f.start) + placeholder;
      at = f.end;
    }
    return out + text.slice(at);
  };

  return { request: mapRequest(request, mask), back };
}

/** The reply with each placeholder the call sent put back to its value, in text and tool input. */
export function unmaskReply(reply: ModelReply, back: Map<string, string>): ModelReply {
  if (back.size === 0) return structuredClone(reply);
  const putAll = (text: string) =>
    text.replace(new RegExp(PII_PLACEHOLDER), (whole) => back.get(whole) ?? whole);
  const out = structuredClone(reply) as unknown as Obj;
  if (Array.isArray(out.content)) {
    out.content = out.content.map((block) => {
      if (!isObj(block)) return block;
      if (block.type === "text" && typeof block.text === "string") {
        return { ...block, text: putAll(block.text) };
      }
      if (block.type === "tool_use" && "input" in block) {
        return { ...block, input: mapDeep(block.input, putAll) };
      }
      return block;
    });
  }
  return out as unknown as ModelReply;
}
