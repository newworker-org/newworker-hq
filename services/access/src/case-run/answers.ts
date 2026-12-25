// What an agent is told after a search or a page, and which addresses it may open. Pure.
//
// The words of a page or of a search stand between two marks, and nothing of ours stands there. They are data: the agent's
// own instructions say so, and no tool can do anything with them but open another page.
//
// An agent opens only an address it was given in this talk, or a search page of its team with words of its own. So a page
// can't make it carry our words out in an address that somebody made up.

import { bareHost } from "../pages/doors.js";
import { numbered } from "../pages/sheets.js";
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
export function same(address: string): string | null {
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
    const words = typedInto(wanted, [page]);
    if (words !== null) return page.address.replace(WORDS, () => encodeURIComponent(words));
  }
  return null;
}
/** The words that stand in a search page of the team. Null: this is no such address. */
export function typedInto(address: string, searchPages: readonly SearchPage[]): string | null {
  for (const page of searchPages) {
    const [before = "", after = ""] = page.address.split(WORDS);
    if (!address.startsWith(before) || !address.endsWith(after)) continue;
    const words = wordsOf(address.slice(before.length, address.length - after.length));
    if (words !== null) return words;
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
/** Whether a site is open to us. "unread": nobody has read its terms yet. They are read first when an agent opens it. */
export type DoorOf = (address: string) => "open" | "shut" | "unread";
const MARK = {
  open: [],
  shut: ["We may not open this site."],
  unread: ["Its terms are not read yet. That happens first, when you open it."],
};
export function foundAnswer(found: readonly Found[], door: DoorOf): Told {
  if (found.length === 0) return { text: "The search found nothing.", knows: {} };
  const known = found.filter((f) => door(f.address) !== "shut").map((f) => [f.address, f.address]);
  const lines = found.map((f) =>
    [
      f.address,
      `${f.title ?? "no title"} · ${f.day ?? "no day"}`,
      ...(f.words.length > 0 ? [f.words.join(" … ").replace(/\s+/g, " ")] : []),
      ...MARK[door(f.address)],
    ].join("\n"),
  );
  const isAny = found.some((f) => door(f.address) === "unread");
  return {
    text: [
      ...framed("results", [lines.join("\n\n")]),
      ...(isAny
        ? [
            "A site whose terms are not read yet may turn out to be closed to us. Finding that out costs you no lookup.",
          ]
        : []),
    ].join("\n"),
    knows: Object.fromEntries(known),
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

const NOT_READ =
  "So what stands there is unknown, not missing, and a person is asked to look at this file";
const NOTHING = {
  needs_browser: "A script would write them",
  not_a_page: "It is a file we can't read",
  picture: `Its pages may be pictures, which we can't read. ${NOT_READ}`,
  no_words: "There are none, or they stand in a picture",
};
const SHUT = {
  address: "It is no public web address",
  closed: "This site is closed to us",
  ask: "The terms of this site want somebody to ask them first",
  terms: "The terms of this site could not be read this time, so we stay out",
  robots: "The site's robots.txt closes this page to programs",
  robots_unread: "The site's robots.txt could not be read, so we stay out",
  pause: "The site asks programs for a longer pause between two pages than we can wait",
};
const FAILED = {
  ...{ network: "The line broke", time: "It took too long", stopped: "The run was stopped" },
};
function half({ why, pictures: { silent } }: Extract<Look, { opened: "part" }>): string {
  switch (why) {
    case "cut":
      return "It is longer than what we read of a page.";
    case "picture":
      return `${silent} of its pages ${silent === 1 ? "shows no words and may be a picture" : "show no words and may be pictures"}, which we can't read. ${NOT_READ}.`;
    case "script":
      return "The rest waits for a script, so what we don't see may still be there.";
  }
}
function how(look: Look): string {
  switch (look.opened) {
    case "content":
      return "it opened.";
    case "part":
      return `only a part of it opened. ${half(look)}`;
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
  /** How much text of it is told at once, and how many links of its menu and inside it. */
  chars: number;
  menu: number;
  links: number;
  /** Addresses the agent has already: they are not told again. */
  knows: ReadonlyMap<string, string>;
  /** A page with fewer letters of its own shows nothing missing. */
  absentNeeds: number;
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
  const linksOf = (links: readonly Link[], most: number) => {
    const fresh = links.filter((l) => {
      const key = same(l.address);
      return key !== null && !had.has(key) && had.add(key);
    });
    const lines = fresh.slice(0, most).map((l) => {
      const short = l.address.startsWith(`${here}/`) ? l.address.slice(here.length) : l.address;
      // "/iletisim" of another site was told before: this one is told in full, so each stands for one page.
      const shown = frame.knows.has(short) ? l.address : short;
      knows[shown] = l.address;
      const beside = l.row ? `beside it "${l.row}"` : "";
      if (l.words !== "") return `- ${l.words.slice(0, 100)}${beside && ` (${beside})`}: ${shown}`;
      return `- (no words of its own${beside && `, ${beside}`}): ${shown}`;
    });
    return { lines, left: fresh.length - lines.length };
  };
  const list = (name: string, lines: string[]) => (lines.length > 0 ? [name, ...lines] : []);

  const { text, of } = partOf(numbered(look.text), frame.chars, 1) ?? { text: "", of: 1 };
  const seen: Seen = look;
  const inside = linksOf(seen.links, frame.links);
  const left = inside.left + (seen.linksLeft ?? 0);
  const said = seen.pictures.said.map((s) => `"${s}"`).join("; ");
  const page = [
    `Title: ${seen.title}`,
    `Its own day: ${seen.date ?? "none"}`,
    ...(seen.changed ? [`Changed: ${seen.changed}`] : []),
    ...["", text.trimEnd(), ""],
    ...list("Links in it:", inside.lines),
    // What it isn't told it can't know: a report it looks for may be among them.
    ...(left > 0
      ? [`(${left} more ${left === 1 ? "link in it is" : "links in it are"} not told here)`]
      : []),
    ...list("Menu and foot:", linksOf(seen.menu, frame.menu).lines),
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
    ...(look.opened === "content" && seen.own < frame.absentNeeds
      ? [
          `It has only ${seen.own} letters of its own. Quote what stands there, and never say because of it that something is missing.`,
        ]
      : []),
    ...(silent > 0 && !(look.opened === "part" && look.why === "picture")
      ? [
          `${silent} large ${silent === 1 ? "picture" : "pictures"} on it carry no words. What they show can't be read here.`,
        ]
      : []),
    ...(of > 1 ? [partLine(frame.n, 1, of)] : []),
  ];
  return { text: [head, ...framed("page", page), ...after].join("\n"), knows };
}
