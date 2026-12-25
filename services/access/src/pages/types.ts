// What the page reader says of a page. Types only, and no Node module: the data module names them too, and it runs on a
// Worker as well.

import type { Shut } from "./doors.js";

/** `words` is empty where the link has none: an icon. `row`: what stands beside a link whose own words say nothing. */
export type Link = { words: string; row?: string; address: string };
export type Seen = {
  title: string;
  /** The day the page gives for itself, and the day it says it was changed. As written there. */
  date: string | null;
  changed: string | null;
  text: string;
  /** The links in the page's own menu and foot that stay on the site. */
  menu: Link[];
  /** Links to the social channels it names. */
  channels: string[];
  /** The films that stand on it, its own files and those of a film site, each with the heading above it. */
  films: Link[];
  /** Films whose address stands only in the page's code. A script may show them, and nobody saw it. */
  unseen: string[];
  /** The links inside the page, outside its menu, those in its text first. To any site. */
  links: Link[];
  /** How many more links it has inside: they are left out here. */
  linksLeft?: number;
  /** It is a file, and no page. */
  file?: true;
  /** How many letters of its text are the page itself, and not its menu or foot. */
  own: number;
  /** Its large pictures: how many say nothing, and the words the others carry. What a picture shows is not read. Of a file:
   * how many of its pages show no words. */
  pictures: { silent: number; said: string[] };
};
export type Asked = { address: string; at: string };
/** Where the address led, and what its server answered. */
type There = { final: string; status: number };
export type Look = Asked &
  (
    | (There & Seen & { opened: "content" })
    /** We saw only a part of it: the rest waits for a script, the page is longer than what we keep, or some pages of a file
     * show no words. */
    | (There & Seen & { opened: "part"; why: "script" | "cut" | "picture" })
    /** The site said no: an error, or a wall that asks for a person. */
    | (There & { opened: "refused" })
    /** It opened, and we saw no words: a script would write them, it is a file we can't read, the pages of a file may be
     * pictures, or there are none. */
    | (There & {
        opened: "empty";
        why: "needs_browser" | "not_a_page" | "picture" | "no_words";
      })
    /** We did not open it. */
    | {
        opened: "shut";
        why: "address" | Shut | "robots" | "robots_unread" | "pause";
        final?: string;
      }
    /** Nobody refused: the line broke, it took too long, or our run was stopped. It may be tried again. */
    | { opened: "failed"; why: "network" | "time" | "stopped" }
  );

/** What a site says of its terms, before anybody judged it. */
export type TermsSeen = {
  home: Look;
  /** Its site map: read, or it has none, or we saw it in part only, or not at all. */
  map: "read" | "none" | "part";
  /** Its pages of terms that were asked for, those that say it plainest first. */
  pages: Look[];
  /** Its page on privacy, where it has one. It is no page of terms, and some sites forbid there what they forbid. */
  privacy?: Look;
};

/** "programs": no program may read the site. "copying": nothing may be copied or quoted. "private": for private use only. */
export type Forbids = "programs" | "copying" | "private";
/**
 * Why a site is open to us or not. "not_seen": it has terms, or may have some, and we didn't see all of them. "not_proven":
 * a model named a sentence that doesn't stand there. "no_terms": its home page and its site map name none.
 */
export type TermsWhy = Forbids | "robots" | "not_seen" | "not_proven" | "nothing_said" | "no_terms";
export type TermsLine = {
  verdict: "open" | "ask" | "closed";
  why: TermsWhy;
  /** The page it rests on. Null: the site as a whole. */
  address: string | null;
  /** The sentence that forbids us something, as it stands on that page. */
  sentence: string | null;
};
