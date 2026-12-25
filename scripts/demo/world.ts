// The made-up model, search and web of "pnpm demo" (scripts/demo/main.ts). It stands on the tests' own world
// (services/access/test/support/), so the pages and hand-ins that the tests keep true are the ones a person watches here.
//
// A test gives the model its turns one after the other. Here several runs go at once, and one may stop and go on, so each
// answer is worked out from the request alone: which part is asked, for which brand, and how often it has answered this
// order already. Every name is invented.

import { setTimeout as sleep } from "node:timers/promises";
import type { ModelRequest } from "../../services/access/src/model/provider.js";
import type { Look } from "../../services/access/src/pages/types.js";
import {
  GATHER,
  HOME,
  hand,
  NEWS,
  open,
  PRESS,
  QUICK,
  QUICK_WORK,
  REPAIR,
  says,
  siteList,
  WRITE,
} from "../../services/access/test/support/case-play.js";
import {
  does,
  makeWorld,
  page,
  type Turn,
  wordsOf,
} from "../../services/access/test/support/case-world.js";
import { reply } from "../../services/access/test/support/model.js";

/** One setup, under names no provider has: the page of a run names them. Each takes the price of a real one, for the count. */
export const SETUP = "deneme";
export const MODELS = {
  gather: "ornek-model-toplar",
  check: "ornek-model-denetler",
  write: "ornek-model-yazar",
};
export const PRICED_AS: Record<keyof typeof MODELS, string> = {
  gather: "claude-opus-5-6",
  check: "claude-sonnet-5-6",
  write: "claude-opus-5-6",
};
/** About how many model calls a run to the finished file takes. The speed setting is shared out over them. */
const CALLS_A_RUN = 16;

/** A day so many days ago, so the made-up news stays fresh whenever this is started. */
const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const inTurkish = (day: string) =>
  new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(day),
  );

export type Brand = {
  name: string;
  host: string;
  pages: Look[];
  quick: Turn[];
  gather: Turn[];
  repair: Turn[];
  /** What a search about it finds. */
  finds: string[];
};

/** The tests' brand that goes all the way, under another name when asked, with its days moved up to now. */
function goesThrough(name: string, host: string, goods: string, news: string): Brand {
  const raised = daysAgo(24);
  const renamed = <T>(value: T): T =>
    JSON.parse(
      JSON.stringify(value)
        .replaceAll("Örnek Ambalaj", name)
        .replaceAll("örnek ambalaj", name.toLocaleLowerCase("tr"))
        .replaceAll("ornek-ambalaj.example", host)
        .replaceAll("ornek-dergi.example/zam", `ornek-dergi.example/${news}`)
        .replaceAll("cam kavanoz", goods)
        .replaceAll(
          "Cam kavanoz",
          goods.replace(/^./, (c) => c.toLocaleUpperCase("tr")),
        )
        .replaceAll("2026-12-02", daysAgo(23))
        .replaceAll("2026-12-01", raised)
        .replaceAll("1 Aralık", inTurkish(raised)),
    );
  return {
    ...{ name, host, pages: renamed([HOME, PRESS, NEWS]) },
    quick: renamed([...QUICK.slice(0, -1), hand(QUICK_WORK)]),
    gather: renamed(GATHER),
    repair: renamed(REPAIR),
    finds: [`https://ornek-dergi.example/${news}`],
  };
}

/** A brand a stop rule ends: its own site says that it went bankrupt. */
function bankrupt(name: string, host: string): Brand {
  const home = `https://${host}/`;
  const notice = `https://${host}/duyuru`;
  return {
    ...{ name, host, finds: [], gather: [], repair: [] },
    pages: [
      page(home, {
        ...{ title: name, text: "Örnek Holding çatısı altında şişe üretiyoruz." },
        links: [{ words: "Duyuru", address: notice }],
      }),
      page(notice, {
        ...{ title: "Duyuru", date: daysAgo(12) },
        text: `${name} hakkında mahkeme iflas kararı vermiştir.`,
      }),
    ],
    quick: [
      open(home),
      open(notice),
      hand({
        claims: [
          {
            ...{ key: "a", question: "owner", mark: "sourced", page: 1, value: "Örnek Holding" },
            ...{ text: "Şişe üretiyor.", quote: "Örnek Holding çatısı altında şişe" },
          },
          {
            ...{ key: "d", question: "trouble", mark: "sourced", page: 2, value: "yes" },
            ...{ text: "Hakkında iflas kararı var.", quote: "mahkeme iflas kararı vermiştir" },
          },
        ],
        signals: [{ signal: "steady", answer: "none", claims: ["d"], why: "Hayır: iflas etmiş." }],
        stops: [{ rule: "bankrupt", answer: "yes", claims: ["d"], why: "Evet: karar var." }],
        done: true,
      }),
    ],
  };
}

/** The one page a brand that a person added themselves can be looked up on. It has nothing about them. */
const DIRECTORY = "https://ornek-dergi.example/rehber";
const EMPTY_DIRECTORY = page(DIRECTORY, {
  title: "Rehber",
  text: "Bu rehberde aradığınız firma için bir kayıt yok.",
});

export const BRANDS: Brand[] = [
  goesThrough("Örnek Ambalaj", "ornek-ambalaj.example", "cam kavanoz", "zam"),
  bankrupt("Örnek Cam", "ornek-cam.example"),
  goesThrough("Örnek Matbaa", "ornek-matbaa.example", "karton kutu", "matbaa"),
];

/** The list of sites whose terms somebody read: the tests' own, and each brand's. */
export function sites() {
  const file = siteList();
  const line = file.sources.at(-1) as (typeof file.sources)[number];
  const own = BRANDS.filter((b) => !file.sources.some((s) => s.host === b.host));
  return { ...file, sources: [...file.sources, ...own.map((b) => ({ ...line, host: b.host }))] };
}

type Row = {
  claim: number;
  text?: string;
  quote?: string;
  event?: string;
  source?: { address: string };
  looked_at?: string[];
};
/** The claims of an order, one JSON object a line between the two marks. */
const rowsIn = (order: string): Row[] =>
  (/<claims>\n([\s\S]*?)\n<\/claims>/.exec(order)?.[1] ?? "")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));

/** The brand a talk is about, its last order, and how often the model has answered since that order. */
function orderIn(request: ModelRequest) {
  const messages = wordsOf(request) as { role: string; content: string | { text?: string }[] }[];
  let order = "";
  let answered = 0;
  // Only a talk's first orders name the brand: the repair order goes on without it.
  let brand: string | undefined;
  for (const m of messages) {
    if (m.role === "assistant") answered += 1;
    const blocks = typeof m.content === "string" ? [{ text: m.content }] : m.content;
    const text = blocks.map((b) => b.text ?? "").find((t) => t.startsWith("# Your order"));
    if (text) {
      brand ??= /^brand: (.+)$/m.exec(text)?.[1];
      order = text;
      answered = 0;
    }
  }
  return { brand, order, answered };
}

/** What the model asks for next. After its last turn it says "done" until code takes it. */
export function turnFor(request: ModelRequest): Turn {
  const { brand: name, order, answered } = orderIn(request);
  const done = hand({ done: true });
  let turns: Turn[];
  if (request.model === MODELS.check) {
    // Whatever the case holds: open the pages, then say of each claim whether it stands there.
    const rows = rowsIn(order);
    const pages = rows.flatMap((r) => (r.source ? [r.source.address] : (r.looked_at ?? [])));
    const checks = rows.flatMap((r) =>
      // The one claim that falls, so that a repair is seen: the magazine's number of plants.
      says(r.quote?.includes("üç tesisi") ? "does_not_hold" : "holds", r.claim),
    );
    turns = [...[...new Set(pages)].map(open), hand({ checks, done: true })];
  } else if (request.model === MODELS.write) {
    const rows = rowsIn(order);
    const about = rows.find((r) => r.event) ?? rows[0];
    const [first] = WRITE as [{ name: string; input: { lines: object[] } }[]];
    const lines = (first[0]?.input.lines ?? []).map((l) => ({ ...l, claims: [about?.claim] }));
    turns = about ? [hand({ lines, done: true })] : [];
  } else {
    const brand = BRANDS.find((b) => b.name === name);
    const address = /^address: (.+)$/m.exec(order)?.[1];
    if (order.includes("The repair round")) turns = brand?.repair ?? [];
    else if (brand) turns = /^stage: card$/m.test(order) ? brand.quick : brand.gather;
    // A case a person added: the model finds nothing about it. Code writes "unknown" from the pages it opened.
    else
      turns = [
        ...(address ? [open(address)] : []),
        does("search", { words: [name ?? "firma"], where: "web" }),
        open(DIRECTORY),
      ];
  }
  return turns[answered] ?? done;
}

/**
 * The world a demo runs in. "seconds": about how long one run to the finished file takes. "stop": the program ends, so
 * nothing waits any longer.
 */
export function demoWorld(seconds: number, stop: AbortSignal) {
  const world = makeWorld(...BRANDS.flatMap((b) => b.pages), EMPTY_DIRECTORY);
  const wait = (seconds * 1000) / CALLS_A_RUN;
  /** A rough count of tokens: four letters each. The money counter does the rest as it always does. */
  const tokens = (value: unknown) => Math.ceil(JSON.stringify(value ?? "").length / 4);
  const input = (r: ModelRequest) => tokens([r.system, r.tools, r.messages]);

  world.fake.countTokens = async (request) => input(request);
  let n = 0;
  world.fake.create = async (request) => {
    await sleep(wait, undefined, { signal: stop }).catch(() => {});
    const turn = turnFor(request);
    if (!Array.isArray(turn)) throw new Error("the demo's model only asks for tools");
    n += 1;
    const content = turn.map((t, i) => ({ type: "tool_use", id: `demo-${n}-${i}`, ...t }));
    const usage = { input_tokens: input(request), output_tokens: 300 + tokens(content) };
    return {
      ...reply(request.model, usage),
      ...{ stop_reason: "tool_use", content },
    } as ReturnType<typeof reply>;
  };

  const search = world.fetch;
  const fetch = (async (url: string, init: RequestInit) => {
    const words = String(JSON.parse(String(init.body)).search_queries).toLocaleLowerCase("tr");
    world.finds = BRANDS.find((b) => words.includes(b.name.toLocaleLowerCase("tr")))?.finds ?? [
      DIRECTORY,
    ];
    return search(url, init);
  }) as unknown as typeof globalThis.fetch;
  return { provider: world.fake, reader: world.reader, fetch };
}
