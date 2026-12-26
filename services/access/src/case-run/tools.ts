// The two ways an agent sees the web: a search, and one page. Each answer is written as a step before the agent gets it, so
// a run that goes on never searches or opens the same thing twice for one call.
//
// Code decides here what an agent can't: which addresses exist for it (answers.ts), which sites are open (../pages/doors.ts),
// how often it may look, and which sites "ours" are. A search is paid like a model call, through the money wrapper.

import { z } from "zod";
import type { Customers, RunPart, TakenRun } from "../data/customer/index.js";
import { findIdentifiers } from "../model/finders.js";
import type { Answer, Model } from "../model/index.js";
import type { ModelTool } from "../model/provider.js";
import { doorOf, type Lines } from "../pages/doors.js";
import { fileTitle } from "../pages/file-name.js";
import { withoutNumbers } from "../pages/numbers.js";
import type { PageReader } from "../pages/reader.js";
import { numbered } from "../pages/sheets.js";
import { failureOf } from "../work/fail.js";
import {
  type DoorOf,
  foundAnswer,
  framedPart,
  pageAnswer,
  partLine,
  partOf,
  type SearchPage,
  typedInto,
  whereTo,
} from "./answers.js";
import type { CaseRunConfig } from "./config.js";
import { ParallelError, parallelSearch } from "./parallel.js";
import { namesCustomer } from "./secret.js";
import type { Call, No, PageSeen, Said, Talk } from "./talk.js";
import { schemaOf } from "./work.js";

/**
 * How a step went. "on": the next one. "left": the run has ended or is no longer ours, or the program stops. "wait": a
 * service doesn't answer now, so the run goes on later.
 */
export type Next =
  | "on"
  | "left"
  /** "tries": nobody knows what is wrong, so it is tried so often and no more. */
  | { wait: "model_down" | "search_down" | null; tries?: number }
  | { fail: string };
export type Tool = { tool: ModelTool; run(call: Call, talk: Talk): Promise<Next> };

/** What a refused call means for the run. A limit, a missing price and a run that is not ours have ended it already. */
export function afterRefusal(answer: Exclude<Answer, { ok: true }>, cut: AbortSignal): Next {
  const { why } = answer;
  if (cut.aborted || why === "cap" || why === "no_route" || why === "no_price") return "left";
  if (why === "task_not_running") return "left";
  const failure = failureOf(answer);
  if (!failure.passing) return { fail: failure.code };
  return { wait: "model_down", ...(failure.tries === undefined ? {} : { tries: failure.tries }) };
}

/** One talk of a run: which part of it, who speaks, and what they may use. */
export type Speaker = { run: TakenRun; part: RunPart; talk: number; who: string };
export type Web = {
  reader: PageReader;
  /**
   * What is known of the sites. A run opens none that has no line, the brand's own included: "own" is the customer's own
   * site, whose terms are theirs to give. Where the terms of a site are read on the way, "read" gets its line.
   */
  doors: Lines & { listId: string | null };
  /** The brand this is about, and the customer, whose name goes to nobody. */
  brand: { names: readonly string[]; address: string | null };
  customer: { names: readonly string[]; site: string | null };
  /** Pages of the team where an agent may put words of its own into the address. */
  searchPages: readonly SearchPage[];
  /** The name of a place the company switched off, when this address belongs to it. */
  placeOff?: (address: string) => string | null;
  searchKey: string;
  fetch?: typeof fetch;
};
type Needs = Speaker & {
  db: Customers;
  model: Model;
  web: Web;
  /** Reads the terms of a site nobody has a line of. After it the site is open, shut, or still without a line. */
  terms(address: string): Promise<Next>;
  config: CaseRunConfig;
  /** How often this talk may search or open a page. */
  lookups: number;
  /** Breaks off what is on its way. */
  cut: AbortSignal;
  /** What is still open in its work, said after every answer. */
  still(talk: Talk): string;
};

const searchForm = z.strictObject({
  words: z
    .array(z.string().trim().min(2).max(200))
    .min(1)
    .max(3)
    .describe("One to three ways to say the same thing"),
  where: z
    .enum(["our_sites", "web"])
    .describe("our_sites: only sites whose terms allow us to open them. web: the whole web"),
});
const openForm = z.strictObject({
  address: z.string().min(1).max(2000).optional(),
  page: z.number().int().min(1).optional().describe("the number of a page you opened"),
  part: z.number().int().min(1).optional().describe("which part of that page"),
});

// Before each answer the model reads its whole talk again, and that is most of what a long talk costs.
const TOGETHER = `Ask for two or three searches or pages in one answer when none of them waits for what another shows. That is faster and costs less.`;
const SEARCH = `Searches the web and gives addresses with a few words of each. One search is one lookup. What a search shows is no proof: open the page.
"our_sites" finds more that you can open. "web" finds more, and some of it is closed to us.
${TOGETHER}`;
const OPEN = `Opens one public page and gives its words, its links and its day. One page is one lookup.
- "address": one you were given in this talk, in full or short as it was shown.
- "page" and "part": the next part of a long page you opened already. That is no lookup.
- A PDF opens too. Quote it like a page: code writes down on which of its pages your quote stands. Where ••• stands in it, we left out a telephone number, an identity number or an e-mail address.
${TOGETHER}`;

export function webTools(n: Needs): { search: Tool; open: Tool } {
  const { run, part, talk: no, who, db, web, config } = n;
  const write = async (kind: "note" | "page", message: Said, pageId: string | null = null) => {
    await db.addStep(run, { part, talk: no, kind, pageId, who, message });
    return "on" as const;
  };
  const status = (talk: Talk, used: 0 | 1) =>
    `Lookups left: ${Math.max(0, n.lookups - talk.lookups - used)}. ${n.still(talk)}`;
  /** An answer that found out nothing. */
  const no_ = (call: Call, talk: Talk, no: No, text: string) =>
    write("note", { tool: call.id, text: `${text}\n${status(talk, 0)}`, no, failed: true });
  const isEmpty = (talk: Talk) => talk.lookups >= n.lookups;
  const NONE_LEFT = "There are no lookups left. Hand in what you have.";

  const ours = () =>
    web.doors.sites
      .map((s) => s.host)
      .filter((host) => doorOf(host, web.doors) === "open" && !web.placeOff?.(`https://${host}/`));
  const door: DoorOf = (address) => {
    const is = doorOf(new URL(address).hostname, web.doors);
    return is === "closed" || is === "ask" ? "shut" : is;
  };
  /** Why these words don't leave the house. Null: they may. */
  const heldBack = (words: string): string | null => {
    if (findIdentifiers(words).length > 0)
      return "Leave out telephone numbers, e-mail addresses and the like.";
    return namesCustomer(words, web.customer, web.brand.names)
      ? "Leave out the customer's name: nobody outside learns whom they look at."
      : null;
  };

  async function search(call: Call, talk: Talk): Promise<Next> {
    const read = searchForm.safeParse(call.input);
    if (!read.success)
      return no_(call, talk, "form", `Nothing was searched. ${z.prettifyError(read.error)}`);
    const { words, where } = read.data;
    const held = words.map(heldBack).find((why) => why !== null);
    if (held) return no_(call, talk, "secret", `Nothing was searched. ${held}`);
    if (isEmpty(talk)) return no_(call, talk, "none_left", NONE_LEFT);
    const sites = where === "our_sites" ? ours() : undefined;
    if (sites?.length === 0)
      return no_(
        call,
        talk,
        "no_list",
        'Nothing was searched. There is no list of open sites. Search the "web".',
      );

    let cause: unknown;
    const answer = await n.model.callPriced({
      task: { id: run.id, brainId: null, worker: who },
      ...{ target: where, usd: config.search.usd, verb: "found", what: "A search" },
      send: () =>
        parallelSearch({
          ...{ config: config.search, key: web.searchKey, queries: words },
          ...(sites ? { sites } : {}),
          ...(web.fetch ? { fetch: web.fetch } : {}),
        }).catch((error) => {
          cause = error;
          throw error;
        }),
      keep: (found): Said => {
        const { text, knows } = foundAnswer(found, door);
        return {
          ...{ tool: call.id, text: `${text}\n${status(talk, 1)}`, lookup: 1, knows },
          ...{ where, found: found.length },
        };
      },
    });
    if (answer.ok) return "on";
    if (n.cut.aborted || answer.why !== "failed")
      return answer.why === "busy" ? { wait: null } : "left";
    // Refused for its words: the agent can choose others. Anything else is no fault of its own.
    if (cause instanceof ParallelError && (cause.status === 400 || cause.status === 422))
      return no_(
        call,
        talk,
        "words",
        "The search service did not take these words. Say it in another way.",
      );
    return { wait: "search_down" };
  }

  async function open(call: Call, talk: Talk): Promise<Next> {
    const read = openForm.safeParse(call.input);
    if (!read.success)
      return no_(call, talk, "form", `Nothing was opened. ${z.prettifyError(read.error)}`);
    const { address, page, part: wanted = 1 } = read.data;
    if (page !== undefined) return nextPart(call, talk, page, wanted);
    if (address === undefined)
      return no_(call, talk, "form", "Nothing was opened. Give an address or a page.");
    // Two pages of one file are one address, and it is opened once.
    const to = whereTo(address, talk.knows, web.searchPages)?.replace(/#.*$/, "") ?? null;
    if (to === null)
      return no_(
        call,
        talk,
        "not_given",
        "Nothing was opened. You were not given this address. Open one from a search or from a page.",
      );
    const held = heldBack(typedInto(to, web.searchPages) ?? "");
    if (held) return no_(call, talk, "secret", `Nothing was opened. ${held}`);
    const off = web.placeOff?.(to);
    if (off)
      return no_(
        call,
        talk,
        "place_off",
        `Nothing was opened. The company switched this place off: ${off}. Look elsewhere.`,
      );
    const had = [...talk.pages.values()].find((p) => p.address === to && isRead(p));
    if (had)
      return no_(
        call,
        talk,
        "had",
        `Nothing was opened. You have it already: it is page ${had.n}.`,
      );
    if (isEmpty(talk)) return no_(call, talk, "none_left", NONE_LEFT);

    let began = performance.now();
    let look = await web.reader.open(to, { ...web.doors, first: null }, n.cut);
    // Nobody has read the terms of this site, or of the one the page leads to. A page leads to two such sites at most.
    for (let sites = 0; sites < 2 && look.opened === "shut" && look.why === "terms"; sites += 1) {
      const site = look.final ?? look.address;
      const next = await n.terms(site);
      if (next !== "on") return next;
      if (door(site) === "unread") break;
      began = performance.now();
      look = await web.reader.open(to, { ...web.doors, first: null }, n.cut);
    }
    const ms = Math.round(performance.now() - began);
    if (n.cut.aborted) return "left";
    // A file's own title is often the one of the file it was made from.
    if ("title" in look && look.file) {
      const link = await db.linkWords(run, look.address);
      look = { ...look, title: withoutNumbers(fileTitle(link, look.title)) };
    }
    const number = talk.pages.size + 1;
    const { text, knows } = pageAnswer(look, {
      ...{ n: number, chars: config.pageChars, knows: talk.knows },
      absentNeeds: config.absentNeedsChars,
      menu: ownSite(to) ? Number.POSITIVE_INFINITY : config.menuElsewhere,
      links: ownSite(to) ? Number.POSITIVE_INFINITY : config.linksElsewhere,
    });
    // A page we stayed out of cost nobody anything.
    const used = look.opened === "shut" ? 0 : 1;
    const seen = "title" in look ? look : null;
    const mine = await db.pageRead(run, { who, look, listId: web.doors.listId }, (id) => ({
      ...{ part, talk: no, kind: id === null ? "note" : "page", pageId: id, ms },
      message: {
        ...{ tool: call.id, text: `${text}\n${status(talk, used)}` },
        ...(used ? { lookup: 1 } : {}),
        ...(id === null ? {} : { knows }),
        ...(id === null
          ? {}
          : {
              page: {
                ...{ n: number, id, address: look.address, opened: look.opened },
                ...{
                  title: seen?.title || null,
                  day: /^\d{4}-\d\d-\d\d/.exec(seen?.date ?? "")?.[0] ?? null,
                },
                ...{ own: seen?.own ?? 0, at: look.at },
              },
            }),
      } satisfies Said,
    }));
    return mine ? "on" : "left";
  }
  const isRead = (p: PageSeen) => p.opened === "content" || p.opened === "part";
  const brandSite = URL.parse(web.brand.address ?? "")?.hostname;
  const ownSite = (address: string) =>
    brandSite !== undefined &&
    doorOf(new URL(address).hostname, { closed: [], sites: [], own: [brandSite] }) === "open";

  async function nextPart(call: Call, talk: Talk, page: number, wanted: number): Promise<Next> {
    const seen = talk.pages.get(page);
    if (!seen || !isRead(seen))
      return no_(call, talk, "no_page", `There is no page ${page} with words.`);
    const text = (await db.pageWords(run, seen.id))?.[0];
    const piece = text === undefined ? null : partOf(numbered(text), config.pageChars, wanted);
    if (piece === null) return no_(call, talk, "no_page", `Page ${page} has no part ${wanted}.`);
    const answer = [`Page ${page}:`, framedPart(piece.text), partLine(page, wanted, piece.of)];
    return write("page", { tool: call.id, text: [...answer, status(talk, 0)].join("\n") }, seen.id);
  }

  return {
    search: {
      tool: { name: "search", description: SEARCH, input_schema: schemaOf(searchForm) },
      run: search,
    },
    open: {
      tool: { name: "open", description: OPEN, input_schema: schemaOf(openForm) },
      run: open,
    },
  };
}
