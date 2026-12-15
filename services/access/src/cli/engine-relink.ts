// pnpm engine:relink <brain> --plan                 how many of the Brain's sources have no link task, how many pieces
//                                                  the link step would read in them, and what that is expected to cost.
//                                                  Writes nothing.
// pnpm engine:relink <brain> --run --cap <usd>      the same, then one link task for each of those sources, queued by
//                                                  hand. Refused, with nothing queued, when there is no cap, when the
//                                                  cap is not a plain number of dollars above 0, when the expected cost
//                                                  is over it, or when config/links.yaml does not name the Brain.
//
// Task S1.5. The link step (src/work/linker.ts) starts only after the Reader drafted facts of a source, so the sources
// a Brain had read before config/links.yaml named it never got a link task. This queues them; the worker loop runs
// them, and the Checker follows each one as it follows a link task the Reader started.
//
// It calls no model itself. It signs in as the access service's own login (ACCESS_DATABASE_URL), as engine:things
// does. Numbers only, every line fixed text: the deploy workflow prints it in a public log, so no name, title or
// text read from the Brain is ever said. The expected cost is the pieces times piece_usd of config/links.yaml (the
// link step and its Checker, measured), rounded up to the cent.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { createData } from "../data/index.js";
import { nodePool } from "../platform/node.js";
import { linkPieces } from "../work/linker.js";
import { type LinksConfig, linksOn, readLinksConfig } from "../work/links-config.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const USE = "Use: pnpm engine:relink <brain> --plan | --run --cap <usd>";

export type RelinkArgs =
  | { ok: true; brain: string; mode: "plan" }
  | { ok: true; brain: string; mode: "run"; capUsd: number }
  | { ok: false; why: string };

/** A cap is a plain decimal number of dollars above 0: "2", "0.75". Its value, or null. */
export function capUsd(text: string): number | null {
  if (!/^\d{1,6}(\.\d{1,6})?$/.test(text)) return null;
  const usd = Number(text);
  return usd > 0 ? usd : null;
}

/** The command's words: the Brain's slug, then --plan alone, or --run with --cap <usd>. Anything else is refused. */
export function relinkArgs(args: string[]): RelinkArgs {
  const [brain, ...rest] = args.map((a) => a.trim());
  if (!brain || brain.startsWith("--") || ID.test(brain)) return { ok: false, why: USE };
  if (rest.length === 1 && rest[0] === "--plan") return { ok: true, brain, mode: "plan" };
  if (rest.includes("--plan")) return { ok: false, why: USE };
  if (!rest.includes("--run")) return { ok: false, why: USE };
  const at = rest.indexOf("--cap");
  if (at < 0)
    return {
      ok: false,
      why: "--run needs --cap <usd>, the most the run may cost. Nothing was queued.",
    };
  const others = rest.filter((_, i) => i !== at && i !== at + 1);
  if (others.length !== 1 || others[0] !== "--run") return { ok: false, why: USE };
  const cap = capUsd(rest[at + 1] ?? "");
  if (cap === null)
    return {
      ok: false,
      why: "The cap must be a plain number of dollars above 0, like 1.50. Nothing was queued.",
    };
  return { ok: true, brain, mode: "run", capUsd: cap };
}

/** The expected cost of these pieces, in cents, rounded up: never below what the run is expected to spend. */
export const expectedCents = (pieces: number, pieceUsd: number) =>
  Math.max(0, Math.ceil(pieces * pieceUsd * 100 - 1e-9));

const dollars = (cents: number) => (cents / 100).toFixed(2);

export async function engineRelink(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  options: { links?: LinksConfig } = {},
): Promise<number> {
  const parsed = relinkArgs(args);
  if (!parsed.ok) {
    say(parsed.why);
    return 2;
  }
  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  const links = options.links ?? readLinksConfig();
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    const brain = await data.brainIdOf(parsed.brain);
    const info = await data.brainSlugKindOf(parsed.brain);
    if (!brain || !info) {
      say("No Brain with that slug. Nothing was queued.");
      return 1;
    }
    // By slug, or by kind (E5), as config/links.yaml names a Brain.
    const on = linksOn(links, info);
    const sources = await data.sourcesToLink(
      brain,
      (passages) => linkPieces(passages, links.words).length,
    );
    const pieces = sources.reduce((n, s) => n + s.pieces, 0);
    const cents = expectedCents(pieces, links.pieceUsd);
    say(`Sources without links: ${sources.length}`);
    say(`Pieces: ${pieces}`);
    say(
      `Expected cost: ${dollars(cents)} USD (${pieces} pieces at ${links.pieceUsd} USD, config/links.yaml)`,
    );
    if (!on) say("The link step is off for this Brain (config/links.yaml).");
    if (parsed.mode === "plan") {
      say("Nothing was queued (--plan).");
      return 0;
    }
    if (!on) {
      say("Refused: config/links.yaml does not name this Brain or its kind. Nothing was queued.");
      return 1;
    }
    if (cents > parsed.capUsd * 100 + 1e-9) {
      say(
        `Refused: the expected cost ${dollars(cents)} USD is over the cap of ${parsed.capUsd} USD. Nothing was queued.`,
      );
      return 1;
    }
    const queued = await data.queueLinkTasks(
      brain,
      sources.map((s) => s.recordId),
    );
    if (queued === null) {
      say(
        "Refused: the link step has no current card with a budget in the database (pnpm workers:sync). Nothing was queued.",
      );
      return 1;
    }
    say(`Link tasks queued: ${queued.length}`);
    return 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  engineRelink(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
