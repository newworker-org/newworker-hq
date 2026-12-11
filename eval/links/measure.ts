// pnpm links:measure --set maker --maker <folder> [--half tune|held] [--words 400] [--effort low] [--check quote]
//   [--at-once 6] [--out <file>] [--again <file>] [--dry]
// pnpm links:measure --set hand --text <folder> --hand <folder> --own <name> [same options]
//
// Task T8-1: the link step (workers/linker.yaml) on an answer key, before it is wired into the loop. It prints
// "found X of Y" and how many written links are right, on one half of the key: odd pages (odd file numbers for the
// maker) are the tuning half, even ones are held for the report. Only the half's own text is read.
//
//   --set maker   the maker's invented company: --maker is the folder `pnpm maker make` wrote (key.json, files/).
//                 Its own name is the key's company.
//   --set hand    real files and two hand readers' lists: --text holds one .txt per file, pages split by form feeds
//                 (eval/links/pages.py makes them with the record service's own reader), --hand holds readerA.json
//                 and readerB.json. Neither folder is ever in this repository: they hold a real company's papers.
//   --own         the name of the company whose Brain this is (the hand set only).
//   --check       what code keeps (eval/links/link.ts, checkLink): "quote" both names in the quote, "piece" one in
//                 the quote and the other in the piece.
//   --job         the routing job to ask on (config/models.yaml routes); "read", the card's job, unless a larger
//                 model is being tried for this step.
//   --budget      the task's cap in dollars instead of the card's (a larger model holds more for each call).
//   --pieces      "lines": a page cut at line ends; "passages": the reader's passages, each under its heading path
//                 (the hand set only, from pages.py's <file>.passages.json), as the Reader is given them.
//   --dry         no model call: prints the key, its halves and the pieces, and stops.
//   --again <f>   no model call: checks and scores again the replies kept in an --out file of the same half and size.
//
// Every call goes through the money wrapper (services/access/src/model/), job "read", inside one dry-run task of our
// own Brain with the card's budget: the task stops at that cap. Nothing is written to any Brain but the task and its
// steps. It needs the database (ACCESS_DATABASE_URL) and the model key, as `pnpm model:try` does.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { RoutingJob } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { createData } from "../../services/access/src/data/index.js";
import { anthropicProvider } from "../../services/access/src/model/anthropic.js";
import { createModel } from "../../services/access/src/model/index.js";
import { folderCards, nodeClock, nodePool } from "../../services/access/src/platform/node.js";
import { readModelSettings } from "../../services/access/src/settings.js";
import { type HandList, handKey, type MakerKey, makerFileNumber, makerKey } from "./keys.js";
import {
  type Block,
  blocksOf,
  type CheckRule,
  checkLink,
  dedupe,
  type Half,
  halfOf,
  type KeyLink,
  type Link,
  type Passage,
  type Piece,
  parseLinks,
  passagePieces,
  pct,
  piecesOf,
  type Refusal,
  requestText,
  score,
} from "./link.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..");
export const WORKER = "linker";
/** Room for low effort's thinking and a long list of links. */
export const MAX_TOKENS = 8_000;

type Loaded = {
  own: string;
  blocks: Block[];
  /** The reader's passages by file, when pages.py kept them. */
  passages?: Map<string, Passage[]>;
  key: KeyLink[];
  either: { a: string; b: string; file: string }[];
};

type Effort = "low" | "medium" | "high";

/** One piece and what its reply held: null when the reply was not the one form (or no reply came). */
type Reply = { piece: Piece; links: Link[] | null; why?: string };

function loadMaker(folder: string): Loaded {
  const key = JSON.parse(readFileSync(join(folder, "key.json"), "utf8")) as MakerKey;
  const read = (f: string) => readFileSync(join(folder, "files", f), "utf8");
  const blocks: Block[] = readdirSync(join(folder, "files"))
    .sort()
    .map((file) => {
      const n = makerFileNumber(file);
      return { file, n, half: halfOf(n), text: read(file).trim() };
    });
  return { own: key.company.name, blocks, key: makerKey(key, read), either: [] };
}

function loadHand(
  textFolder: string,
  handFolder: string,
  own: string,
): Loaded & { notPlaced: number } {
  const blocks = new Map<string, Block[]>();
  const passages = new Map<string, Passage[]>();
  for (const name of readdirSync(textFolder).sort()) {
    if (!name.endsWith(".txt")) continue;
    const file = name.replace(/\.txt$/, "");
    blocks.set(file, blocksOf(file, readFileSync(join(textFolder, name), "utf8")));
    const kept = join(textFolder, `${file}.passages.json`);
    if (existsSync(kept)) passages.set(file, JSON.parse(readFileSync(kept, "utf8")) as Passage[]);
  }
  const read = (n: string) => JSON.parse(readFileSync(join(handFolder, n), "utf8")) as HandList;
  const k = handKey(read("readerA.json"), read("readerB.json"), (f) => {
    const b = blocks.get(f);
    if (!b) throw new Error(`no text for ${f} in ${textFolder}`);
    return b;
  });
  return {
    own,
    blocks: [...blocks.values()].flat(),
    passages,
    key: k.key,
    either: k.either,
    notPlaced: k.notPlaced,
  };
}

/** Runs `work` on every item, at most `n` at once. */
async function eachAtOnce<T>(
  items: T[],
  n: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const i = next++;
      await work(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, lane));
}

const fence = () => Math.random().toString(36).slice(2, 10);

export async function measure(
  argv: string[],
  env: NodeJS.ProcessEnv,
  say: (l: string) => void,
): Promise<number> {
  const { values: v } = parseArgs({
    args: argv,
    options: {
      set: { type: "string" },
      maker: { type: "string" },
      text: { type: "string" },
      hand: { type: "string" },
      own: { type: "string" },
      half: { type: "string", default: "tune" },
      words: { type: "string", default: "400" },
      effort: { type: "string", default: "low" },
      check: { type: "string", default: "quote" },
      pieces: { type: "string", default: "lines" },
      job: { type: "string", default: "read" },
      budget: { type: "string" },
      "at-once": { type: "string", default: "6" },
      out: { type: "string" },
      again: { type: "string" },
      dry: { type: "boolean", default: false },
    },
  });
  const half = v.half as Half;
  if (half !== "tune" && half !== "held") throw new Error("--half is tune or held");
  const rule = v.check as CheckRule;
  if (rule !== "quote" && rule !== "piece") throw new Error("--check is quote or piece");
  const words = Number(v.words);
  const atOnce = Number(v["at-once"]);
  let loaded: Loaded;
  if (v.set === "maker" && v.maker) loaded = loadMaker(v.maker);
  else if (v.set === "hand" && v.text && v.hand && v.own) {
    const h = loadHand(v.text, v.hand, v.own);
    say(
      `hand key: ${h.key.length} links both readers took; ${h.notPlaced} not placed by quote (half by pair)`,
    );
    loaded = h;
  } else throw new Error("usage: see the head of eval/links/measure.ts");

  const key = loaded.key.filter((k) => k.half === half);
  if (v.pieces !== "lines" && v.pieces !== "passages")
    throw new Error("--pieces is lines or passages");
  const byPassage = v.pieces === "passages";
  if (byPassage && !loaded.passages?.size)
    throw new Error("--pieces passages needs <file>.passages.json (pages.py)");
  const pieces = byPassage
    ? [...(loaded.passages ?? new Map<string, Passage[]>()).entries()].flatMap(([file, ps]) =>
        passagePieces(
          file,
          ps,
          loaded.blocks.filter((b) => b.file === file),
          words,
        ).filter((p) => p.half === half),
      )
    : piecesOf(
        loaded.blocks.filter((b) => b.half === half),
        words,
      );
  const tuneCount = loaded.key.filter((k) => k.half === "tune").length;
  say(
    `key: ${loaded.key.length} links (tune ${tuneCount}, held ${loaded.key.length - tuneCount}); this run: ${half}, ${key.length} links, ${pieces.length} pieces of up to ${words} words`,
  );
  if (v.dry) return 0;

  let replies: Reply[];
  let cost = 0;
  let failed = 0;
  if (v.again) {
    // The same replies checked and scored again: no call, no money.
    const before = JSON.parse(readFileSync(v.again, "utf8")) as { replies: Reply[]; cost: number };
    replies = before.replies;
    if (replies.length !== pieces.length) {
      throw new Error(
        `${v.again} holds ${replies.length} replies, this run has ${pieces.length} pieces`,
      );
    }
    say(`checked again from ${v.again} (it cost $${before.cost.toFixed(4)})`);
  } else {
    const asked = await askAll(
      env,
      loaded.own,
      pieces,
      atOnce,
      v.effort as Effort,
      v.job as RoutingJob,
      v.budget,
      say,
    );
    if (asked === null) return 2;
    ({ replies, cost, failed } = asked);
  }

  const refused: Record<Refusal, (Link & { file: string })[]> = {
    quote_not_in_text: [],
    name_not_in_quote: [],
    same_thing: [],
  };
  const kept: (Link & { file: string; piece: string })[] = [];
  let notJson = 0;
  for (const r of replies) {
    if (r.links === null) {
      notJson += 1;
      if (r.why) say(`piece ${r.piece.file} ${r.piece.block}.${r.piece.n}: ${r.why}`);
      continue;
    }
    for (const l of r.links) {
      const why = checkLink(l, r.piece.text, loaded.own, rule);
      if (why) refused[why].push({ ...l, file: r.piece.file });
      else kept.push({ ...l, file: r.piece.file, piece: `${r.piece.block}.${r.piece.n}` });
    }
  }
  const written = dedupe(kept);
  const s = score(written, key, loaded.either);
  const refusedAll = Object.values(refused).flat();
  const refusedRight = score(refusedAll, key, loaded.either);
  say(`== ${v.set} set, ${half} half, check "${rule}" ==`);
  say(`found ${s.found} of ${s.key} (${pct(s.found, s.key)})`);
  say(
    `written ${s.written}: ${s.right} match a key link${v.set === "hand" ? " or a link either reader took" : ""} (${pct(s.right, s.written)}), ${s.unknown.length} to mark by hand`,
  );
  say(
    `refused by the check: ${refusedAll.length} (quote not in text ${refused.quote_not_in_text.length}, name not in quote ${refused.name_not_in_quote.length}, same thing ${refused.same_thing.length}); of them ${refusedRight.right} would have been right`,
  );
  say(
    `pieces ${pieces.length}, no answer ${failed}, not JSON ${notJson}; cost $${cost.toFixed(4)}`,
  );
  if (v.out) {
    const out = {
      set: v.set,
      half,
      words,
      rule,
      found: s.found,
      key: s.key,
      written,
      unknown: s.unknown,
      missed: s.missed,
      refused,
      cost,
      replies,
    };
    writeFileSync(v.out, JSON.stringify(out, null, 1));
    say(`wrote ${v.out}`);
  }
  return failed > 0 ? 1 : 0;
}

/** Every piece asked once, through the money wrapper, in one dry-run task of our own Brain with the card's budget. */
async function askAll(
  env: NodeJS.ProcessEnv,
  own: string,
  pieces: Piece[],
  atOnce: number,
  effort: Effort,
  job: RoutingJob,
  budget: string | undefined,
  say: (l: string) => void,
): Promise<{ replies: Reply[]; cost: number; failed: number } | null> {
  const settings = readModelSettings(env);
  if (settings.anthropicApiKey === null) {
    say(`${settings.missing} No call was made.`);
    return null;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say(
      "ACCESS_DATABASE_URL is not set (the hq_access login, see .env.example). No call was made.",
    );
    return null;
  }
  const cardFile = load(readFileSync(join(REPO_ROOT, "workers", `${WORKER}.yaml`), "utf8"), {
    schema: CORE_SCHEMA,
  }) as { instructions: string; budget: { usd: number } };
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    const brainId = await data.ownBrainId();
    if (!brainId) {
      say("There is no own Brain yet. Run pnpm db:seed first.");
      return null;
    }
    const taskId = await data.startTask({
      brainId,
      worker: WORKER,
      kind: "test",
      trigger: "hand",
      askedBy: null,
      budgetUsd: budget ?? String(cardFile.budget.usd),
      dryRun: true,
    });
    const model = createModel({
      data,
      provider: anthropicProvider({ apiKey: settings.anthropicApiKey }),
      cards: folderCards(join(REPO_ROOT, "workers")),
      clock: nodeClock,
      log: () => {},
    });
    let cost = 0;
    let failed = 0;
    const replies: Reply[] = pieces.map((piece) => ({ piece, links: null }));
    await eachAtOnce(replies, atOnce, async (r: Reply) => {
      const p = r.piece;
      const answer = await model.ask({
        job,
        task: { id: taskId, brainId, worker: WORKER },
        target: `links:${p.file} ${p.block}.${p.n}`,
        system: [
          { type: "text", text: cardFile.instructions, cache_control: { type: "ephemeral" } },
        ],
        messages: [{ role: "user", content: requestText(own, p, fence()) }],
        maxTokens: MAX_TOKENS,
        effort,
      });
      if (!answer.ok) {
        failed += 1;
        say(`piece ${p.file} ${p.block}.${p.n}: no answer (${answer.why}): ${answer.reason}`);
        return;
      }
      cost += Number(answer.costUsd);
      const text = answer.message.content
        .flatMap((b) => (b.type === "text" ? [b.text] : []))
        .join("");
      const parsed = parseLinks(text);
      if (parsed.ok) r.links = parsed.links;
      else
        r.why = answer.message.stop_reason === "max_tokens" ? "cut at the token cap" : parsed.why;
    });
    await data.endTask(taskId, failed > 0 ? "failed" : "done", null);
    say(`task ${taskId}`);
    return { replies, cost, failed };
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  measure(process.argv.slice(2), process.env, (l) => console.log(l)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
