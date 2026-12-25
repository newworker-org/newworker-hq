// A made-up web, search service and model for a customer's run. The model plays the turns a test gives it, one after the
// other. Every name here is invented.

import type { ModelReply, ModelRequest } from "../../src/model/provider.js";
import { doorOf } from "../../src/pages/doors.js";
import type { PageReader } from "../../src/pages/reader.js";
import type { Look, Seen, TermsSeen } from "../../src/pages/types.js";
import { FakeModel, reply } from "./model.js";
import { TestClock } from "./platform.js";

export const SITE = "https://ornek-ambalaj.example";
/** When every page here was read. */
export const AT = new Date().toISOString();

const NOTHING: Seen = {
  ...{ title: "", date: null, changed: null, text: "", menu: [], channels: [], films: [] },
  ...{ unseen: [], links: [], pictures: { silent: 0, said: [] }, own: 700 },
};
export const page = (address: string, more: Partial<Seen>): Look => ({
  ...{ address, at: AT, final: address, status: 200, ...NOTHING },
  ...{ ...more, opened: "content" },
});

export type Turn = { name: string; input: unknown }[] | "talks" | "cut" | "refuses" | Error;
export const does = (name: string, input: unknown): Turn => [{ name, input }];

/** The talk of a request without its cache marks: what the provider compares with the turn before. */
export const wordsOf = (r: ModelRequest) =>
  JSON.parse(
    JSON.stringify(r.messages, (k, v) => (k === "cache_control" ? undefined : v)),
  ) as unknown[];

export type World = {
  fake: FakeModel;
  /** The pages there are, by address. Any other breaks the line. */
  web: Record<string, Look>;
  /** What was opened and searched, in this order. */
  opened: string[];
  asked: { words: string[]; sites?: string[] }[];
  /** The status the search service answers with, in place of what it found. */
  searchFails: number | null;
  finds: string[];
  /** What a site says of its terms, by host. Of any other the line breaks. "asked": which sites were asked for them. */
  terms: Record<string, TermsSeen>;
  termsAsked: string[];
  /** Opens what the doors let it open, as the real one does. */
  reader: PageReader;
  fetch: typeof fetch;
  /** The model answers with one turn after the other. What is left of them is given back. */
  plays(...turns: Turn[]): Turn[];
};

export function makeWorld(...pages: Look[]): World {
  const fake = new FakeModel(new TestClock());
  fake.count = 100;
  fake.usage = { input_tokens: 100, output_tokens: 100 };
  const world: World = {
    fake,
    web: Object.fromEntries(pages.map((p) => [p.address, p])),
    ...{ opened: [], asked: [], searchFails: null },
    ...{ terms: {}, termsAsked: [] },
    finds: ["https://ornek-dergi.example/zam", "https://instagram.com/ornek"],

    reader: {
      async open(address, doors) {
        const door = doorOf(new URL(address).hostname, doors);
        if (door !== "open")
          return {
            ...{ address, at: AT },
            opened: "shut",
            why: door === "unread" ? "terms" : door,
          };
        world.opened.push(address);
        const look = world.web[new URL(address).href];
        if (!look) return { ...{ address, at: AT }, opened: "failed", why: "network" };
        // Where it leads somewhere else, that site is asked too.
        const final = "final" in look ? look.final : null;
        const there = final ? doorOf(new URL(final).hostname, doors) : "open";
        if (final && there !== "open")
          return {
            ...{ address, at: AT, final },
            opened: "shut",
            why: there === "unread" ? "terms" : there,
          };
        return look;
      },
      async terms(address) {
        const { hostname } = new URL(address);
        world.termsAsked.push(hostname);
        const home: Look = { address, at: AT, opened: "failed", why: "network" };
        return world.terms[hostname] ?? { home, map: "part", pages: [] };
      },
    },

    fetch: (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      const sites = body.advanced_settings.source_policy?.include_domains;
      world.asked.push({ words: body.search_queries, ...(sites ? { sites } : {}) });
      const error = { type: "error", error: { message: "no" } };
      if (world.searchFails !== null) return Response.json(error, { status: world.searchFails });
      const results = world.finds.map((url) => ({
        ...{ url, title: "Örnek", publish_date: null, excerpts: ["zam"] },
      }));
      return Response.json({ results });
    }) as unknown as typeof fetch,

    plays(...turns) {
      let n = 0;
      fake.intercept = (request) => {
        const turn = turns.shift();
        if (turn === undefined) throw new Error("the model was asked once more than the test says");
        if (turn instanceof Error) throw turn;
        const done = reply(request.model, fake.usage);
        if (turn === "talks") return done;
        if (turn === "cut" || turn === "refuses")
          return {
            ...{ ...done, stop_reason: turn === "cut" ? "max_tokens" : "refusal" },
          } as ModelReply;
        n += 1;
        const thought = { type: "thinking", thinking: "", signature: `imza-${n}` };
        const content = turn.map((t, i) => ({ type: "tool_use", id: `call-${n}-${i}`, ...t }));
        return { ...done, stop_reason: "tool_use", content: [thought, ...content] } as ModelReply;
      };
      return turns;
    },
  };
  return world;
}
