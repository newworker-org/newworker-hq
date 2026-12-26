// A talk with one agent, built again from the steps the database keeps, before every call. So a talk that goes on after a
// stop is the same as one that never stopped, word for word. The provider needs that: it refuses a talk whose earlier words
// changed, and it reads the part it knows from its cache for a twentieth of the price. So nothing here depends on the time,
// on the config or on anything else outside the steps, and what a tool answers is written once, when it answers. Pure.

import type { StepSaid } from "../data/customer/runs.js";
import type { ModelMessage, ModelTool } from "../model/provider.js";
import type { Look, TermsLine } from "../pages/types.js";

/** A page the reader opened, or tried to, in this talk. An agent names it by its number. */
export type PageSeen = {
  n: number;
  /** Its row in case_page. */
  id: string;
  address: string;
  opened: Look["opened"];
  title: string | null;
  day: string | null;
  /** How many letters of it are the page itself, without its menu and foot. */
  own: number;
  /** When it was read. */
  at: string;
};

/** What the message of a step holds, by who speaks: we, the model, or a tool. */
export type Said = {
  /** The numbers of the ideas that stayed, the best first. */
  kept?: readonly number[];
  /** We: the first order of a talk also has our words that never change, and the tools. */
  system?: string;
  tools?: ModelTool[];
  /** We, or a tool. */
  text?: string;
  /** We: the numbers of the claims a check is about. */
  about?: number[];
  /** The model: its content as it came, as one text, so that nobody changes a letter of it, and why it stopped. */
  reply?: string;
  stop?: string | null;
  /** Code: a gate of the team it measured, and what came of it. "again": the part that is done once more. */
  gate?: string;
  gateSaid?: "passed" | "repair";
  again?: "gather" | "write";
  /** A tool: which call it answers, and whether it could not. */
  tool?: string;
  failed?: true;

  // What code learnt with it.
  /** Why a call did nothing, for whoever reads the run. */
  no?: No;
  lookup?: 1;
  /** A search: where it looked, and how much it found. */
  where?: "our_sites" | "web";
  found?: number;
  page?: PageSeen;
  /** Addresses it may open from now on: as they were shown, and in full. */
  knows?: Record<string, string>;
  /** What was handed in and taken, and the keys of what was not. */
  took?: unknown;
  refused?: string[];
  /** Claims refused twice. They stay out, and a person should know which question that hit. */
  left?: LeftOut[];
  /** What the agent wants a person to know, in its own words. */
  note?: string;
  /** The addresses of pages that told the agent what to do, as it reported them. */
  gaveOrders?: string[];
  /** What was read in the terms of a site. */
  site?: SiteSaid;
  /** The work is handed in. */
  done?: true;
};
/** "line" null: the site had an error of its own, or no model answered. Another run tries it again. */
export type SiteSaid = { host: string; line: TermsLine | null };

/**
 * "secret": its words would have told somebody outside whom the customer looks at, or held a number of a person.
 * "not_given": an address nobody gave the agent. "idle": it asked for nothing, and was told what is open.
 */
export type No =
  | "form"
  | "secret"
  | "none_left"
  | "place_off"
  | "no_list"
  | "words"
  | "not_given"
  | "had"
  | "no_page"
  | "no_tool"
  | "handed_in"
  | "idle";

export type Way = NonNullable<Said["where"]>;
/** What stays of a run when its words are gone (tally.ts). It stands here because the page of a run names it, on a Worker too. */
export type Tally = {
  /**
   * The researcher's searches, by where they looked: how many, what they found, how many of these pages opened, and how many
   * claims stand on one of them and held in their check. A page that both ways found counts for the first.
   */
  searches: Record<Way, { made: number; found: number; opened: number; held: number }>;
  /** Claims left out after two refusals, by question. */
  left: Record<string, number>;
};

export type LeftOut = { key: string; question: string; page: number | null };
export type Call = { id: string; name: string; input: unknown };
export type Talk = {
  system: string;
  tools: ModelTool[];
  messages: ModelMessage[];
  /** What the agent asked for and has no answer to yet. */
  calls: Call[];
  /** When the last order was given. */
  orderedAt: string;
  /** How often the model answered since then. */
  turns: number;
  /** Its last answer was cut off, so it is asked once more. */
  cut: boolean;
  /** It asked for nothing in its last answer, and we said nothing since. */
  idle: boolean;
  lookups: number;
  pages: Map<number, PageSeen>;
  knows: Map<string, string>;
  took: unknown[];
  refused: string[];
  left: LeftOut[];
  done: boolean;
};

type Block = Exclude<ModelMessage["content"], string>[number];
/** Answers that are part of the talk. Every other one is asked for again, or ends the run. */
const WHOLE = new Set(["tool_use", "end_turn"]);

export function readTalk(steps: readonly StepSaid[]): Talk {
  const talk: Talk = {
    ...{ system: "", tools: [], messages: [], calls: [], cut: false, idle: false },
    ...{ orderedAt: "", turns: 0 },
    ...{ lookups: 0, pages: new Map(), knows: new Map(), took: [], refused: [] },
    ...{ left: [], done: false },
  };
  let ours: Block[] = [];
  const weSaid = () => {
    if (ours.length > 0) talk.messages.push({ role: "user", content: ours });
    ours = [];
  };
  for (const step of steps) {
    const said = step.message as Said | null;
    if (said === null) continue;
    // Another order is another piece of work in the same talk. What it has seen, it keeps.
    if (step.kind === "order")
      Object.assign(talk, {
        ...{ took: [], refused: [], left: [], done: false },
        ...{ orderedAt: step.at, turns: 0 },
      });
    if (said.reply !== undefined) {
      talk.turns += 1;
      talk.cut = said.stop === "max_tokens";
      if (!WHOLE.has(said.stop ?? "")) continue;
      const content = JSON.parse(said.reply) as Block[];
      talk.calls = content.flatMap((b) =>
        b.type === "tool_use" ? [{ id: b.id, name: b.name, input: b.input }] : [],
      );
      talk.idle = talk.calls.length === 0;
      if (content.length === 0) continue;
      weSaid();
      talk.messages.push({ role: "assistant", content });
    } else if (said.tool !== undefined) {
      talk.calls = talk.calls.filter((c) => c.id !== said.tool);
      ours.push({
        ...{ type: "tool_result", tool_use_id: said.tool },
        content: [{ type: "text", text: said.text ?? "" }],
        ...(said.failed ? { is_error: true } : {}),
      });
    } else if (said.text !== undefined) {
      talk.system ||= said.system ?? "";
      if (talk.tools.length === 0) talk.tools = said.tools ?? [];
      talk.idle = false;
      ours.push({ type: "text", text: said.text });
    }
    talk.lookups += said.lookup ?? 0;
    if (said.page) talk.pages.set(said.page.n, said.page);
    for (const [shown, address] of Object.entries(said.knows ?? {})) talk.knows.set(shown, address);
    if (said.took !== undefined) talk.took.push(said.took);
    talk.refused.push(...(said.refused ?? []));
    talk.left.push(...(said.left ?? []));
    talk.done ||= said.done === true;
  }
  weSaid();
  return talk;
}

/**
 * The talk as the provider takes it. Three marks tell it what to keep: our words, and the ends of our last two messages. The
 * second of them is where the call before this one ended, so all before it is read from the cache however many pages came
 * in between.
 */
export function requestOf({ system, tools, messages }: Talk) {
  const mark = { cache_control: { type: "ephemeral" as const } };
  const ends = messages.flatMap((m, i) => (m.role === "user" ? [i] : [])).slice(-2);
  return {
    system: [{ type: "text" as const, text: system, ...mark }],
    tools,
    messages: messages.map((m, i): ModelMessage => {
      if (!ends.includes(i) || typeof m.content === "string") return m;
      const last = m.content.length - 1;
      const content = m.content.map((b, j) => (j === last ? { ...b, ...mark } : b));
      return { ...m, content } as ModelMessage;
    }),
  };
}
