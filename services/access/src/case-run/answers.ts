// What an agent is told after a search or a page, and which addresses it may open. Pure.
//
// The words of a page or of a search stand between two marks, and nothing of ours stands there. They are data: the agent's
// own instructions say so, and no tool can do anything with them but open another page.
//
// An agent opens only an address it was given in this talk, or a search page of its team with words of its own. So a page
// can't make it carry our words out in an address that somebody made up.

import { bareHost } from "../pages/doors.js";
import type { Link, Look, Seen } from "../pages/types.js";
import { normalise } from "../search/address.js";
import type { Found } from "./parallel.js";

export type SearchPage = { key: string; name: string; address: string };
type Told = { text: string; knows: Record<string, string> };

/** The words are not ours, so they may not end their own frame. */
const framed = (mark: string, lines: string[]) => [
  `<${mark}>`,
  lines.join("\n").replace(/<(\/?\s*(?:page|results)\b)/gi, "‹$1"),
  `</${mark}>`,
];

// ---------- addresses ----------
/** One address however it is written: with or without "www.", "https", a last slash or a "#". */
function same(address: string): string | null {
  const url = normalise(address);
  return url && `${bareHost(url.host)}${url.pathname}${url.search}`;
}
const WORDS = "{words}";
const WORDS_MOST = 100;

/** The full address behind what an agent wants to open. Null: nobody gave it that one. */
export function whereTo(
  raw: string,
  knows: ReadonlyMap<string, string>,
  searchPages: readonly SearchPage[],
): string | null {
  const wanted = raw.trim();
  const shown = knows.get(wanted);
  if (shown !== undefined) return shown;
  const key = same(wanted);
  if (key === null) return null;
  for (const address of knows.values()) if (same(address) === key) return address;
  for (const page of searchPages) {
    const [before = "", after = ""] = page.address.split(WORDS);
    if (!wanted.startsWith(before) || !wanted.endsWith(after)) continue;
    const words = wordsOf(wanted.slice(before.length, wanted.length - after.length));
    if (words !== null) return `${before}${encodeURIComponent(words)}${after}`;
  }
  return null;
}
function wordsOf(typed: string): string | null {
  if (/[&#?/]/.test(typed)) return null;
  try {
    const words = decodeURIComponent(typed.replaceAll("+", " ")).trim();
    return words.length > 0 && words.length <= WORDS_MOST ? words : null;
  } catch {
    return null;
  }
}

// ---------- a search ----------
/** `closed`: whether we stay out of that address, so nobody spends a lookup on it. */
export function foundAnswer(found: readonly Found[], closed: (address: string) => boolean): Told {
  if (found.length === 0) return { text: "The search found nothing.", knows: {} };
  const open = found.filter((f) => !closed(f.address)).map((f) => [f.address, f.address]);
  const lines = found.map((f) =>
    [
      f.address,
      `${f.title ?? "no title"} · ${f.day ?? "no day"}`,
      ...(f.words.length > 0 ? [f.words.join(" … ").replace(/\s+/g, " ")] : []),
      ...(closed(f.address) ? ["We may not open this site."] : []),
    ].join("\n"),
  );
  return {
    text: framed("results", [lines.join("\n\n")]).join("\n"),
    knows: Object.fromEntries(open),
  };
}

// ---------- a page ----------
/**
 * One part of a long text. The parts are the same each time, end at a line or a word, and lose nothing. Null: there is no
 * such part.
 */
export function partOf(text: string, chars: number, part: number) {
  const parts: string[] = [];
  for (let at = 0; at < text.length || parts.length === 0; ) {
    const most = text.slice(at, at + chars);
    const rest = at + chars < text.length;
    const end = rest ? Math.max(most.lastIndexOf("\n"), most.lastIndexOf(" ")) + 1 : 0;
    // A cut in the last half only: one word as long as a page has no better place.
    const piece = end > chars / 2 ? most.slice(0, end) : most;
    parts.push(piece);
    at += piece.length;
  }
  const mine = parts[part - 1];
  return mine === undefined ? null : { text: mine, of: parts.length };
}
export const partLine = (page: number, part: number, of: number) =>
  part < of
    ? `This is part ${part} of ${of}. The next one: open {"page": ${page}, "part": ${part + 1}}`
    : `This is part ${part} of ${of}, the last one.`;
export const framedPart = (text: string) => framed("page", [text]).join("\n");

const NOTHING = {
  needs_browser: "A script would write them",
  not_a_page: "It is a file, not a page",
  no_words: "There are none",
};
const SHUT = {
  address: "It is no public web address",
  closed: "This site is closed to us",
  ask: "The terms of this site want somebody to ask them first",
  terms: "Nobody of ours has read the terms of this site yet",
  robots: "The site's robots.txt closes this page to programs",
  robots_unread: "The site's robots.txt could not be read, so we stay out",
};
const FAILED = {
  ...{ network: "The line broke", time: "It took too long", stopped: "The run was stopped" },
};
function how(look: Look): string {
  switch (look.opened) {
    case "content":
      return "it opened.";
    case "part":
      return look.why === "cut"
        ? "only a part of it opened. It is longer than what we read of a page."
        : "only a part of it opened. The rest waits for a script, so what we don't see may still be there.";
    case "refused":
      return `it did not open. The site refused (${look.status}).`;
    case "empty":
      return `it opened and showed no words. ${NOTHING[look.why]}.`;
    case "shut":
      return `we didn't open it. ${SHUT[look.why]}.`;
    case "failed":
      return `it did not open. ${FAILED[look.why]}.`;
  }
}

export type PageFrame = {
  /** Its number in this talk. */
  n: number;
  /** How much text of it is told at once, and how many links of its menu. */
  chars: number;
  menu: number;
  /** Addresses the agent has already: they are not told again. */
  knows: ReadonlyMap<string, string>;
};

export function pageAnswer(look: Look, frame: PageFrame): Told {
  const final = "final" in look && look.final !== look.address ? look.final : undefined;
  const head = `Page ${frame.n}: ${how(look)}${final ? ` It led to ${final}` : ""}`;
  const itself = [look.address, ...(final && URL.canParse(final) ? [final] : [])];
  const knows = Object.fromEntries(itself.map((a) => [a, a]));
  if (look.opened !== "content" && look.opened !== "part") return { text: head, knows };

  const here = new URL(look.final).origin;
  const had = new Set([...frame.knows.values(), ...itself].map(same));
  /** The links nobody told it yet. On the same site the address begins with "/". */
  const linksOf = (links: readonly Link[], most: number) =>
    links
      .filter((l) => {
        const key = same(l.address);
        return key !== null && !had.has(key) && had.add(key);
      })
      .slice(0, most)
      .map((l) => {
        const short = l.address.startsWith(`${here}/`) ? l.address.slice(here.length) : l.address;
        // "/iletisim" of another site was told before: this one is told in full, so each stands for one page.
        const shown = frame.knows.has(short) ? l.address : short;
        knows[shown] = l.address;
        return `- ${l.words.slice(0, 100)}: ${shown}`;
      });
  const list = (name: string, lines: string[]) => (lines.length > 0 ? [name, ...lines] : []);

  const { text, of } = partOf(look.text, frame.chars, 1) ?? { text: "", of: 1 };
  const seen: Seen = look;
  const said = seen.pictures.said.map((s) => `"${s}"`).join("; ");
  const page = [
    `Title: ${seen.title}`,
    `Its own day: ${seen.date ?? "none"}`,
    ...(seen.changed ? [`Changed: ${seen.changed}`] : []),
    ...["", text.trimEnd(), ""],
    ...list("Links in it:", linksOf(seen.links, Number.POSITIVE_INFINITY)),
    ...list("Menu and foot:", linksOf(seen.menu, frame.menu)),
    ...(seen.channels.length > 0 ? [`Channels it names: ${seen.channels.join(" ")}`] : []),
    ...list(
      "Films on it:",
      seen.films.map((f) => `- ${f.words}: ${f.address}`),
    ),
    ...list(
      "Films that stand only in its code, so nobody saw whether it shows them:",
      seen.unseen.map((address) => `- ${address}`),
    ),
    ...(said ? [`Words of its pictures: ${said}`] : []),
  ];
  const { silent } = seen.pictures;
  const after = [
    ...(silent > 0
      ? [
          `${silent} large ${silent === 1 ? "picture" : "pictures"} on it carry no words. What they show can't be read here.`,
        ]
      : []),
    ...(of > 1 ? [partLine(frame.n, 1, of)] : []),
  ];
  return { text: [head, ...framed("page", page), ...after].join("\n"), knows };
}
