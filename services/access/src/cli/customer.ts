// The commands for a customer, its team and its cases (docs/contracts/customer-files.md).
//
//   pnpm customer:load <folder> --by <who>                    puts in customer.yaml, or brings the customer to what it says
//   pnpm team:check <folder>                                  reads a team's folder and lists every fault. No database
//   pnpm team:load <folder> --product <id> --by <who>         saves it as the product's next version
//   pnpm sites:load <file> --by <who>                         the sites whose terms somebody read, one list for all teams
//   pnpm sites:to-read <file>                                 the sites opened for one brand that wait for somebody to read
//                                                             their terms. The file never inside this repository
//   pnpm case:open --product <id> --mode <key> --name <name> [--address <web address>] [--other-name <name>]...
//                  [--field <key>=<value>]... [--same-name] --by <who>
//   pnpm case:add <case> <file>                               a researcher's file (claims/1): claims, answers, then the score.
//                                                             Or a writer's (reading/1): what the claims mean. No new score
//   pnpm case:check <case> <checks file>                      a checker's file, then the score again
//   pnpm case:answer <case> --about <signal or rule> --answer <full|half|none|yes|no|unknown> [--text <words>] [--test] --by <who>
//   pnpm case:move <case> --to <state> [--next <step>] [--on <day>] [--owner <who>] [--result <key>] [--rule <key>]
//                  [--reason <words>] --by <who>
//   pnpm case:show <case>                                     where it stands
//   pnpm case:write <case> <file>                             the whole case as one file, never inside this repository
//   pnpm case:page <written case> <html file> --customer <folder>
//                                                             its page, to look at. No database
//   (pnpm case:read <file> --by <who> puts it back: scripts/case-read.ts, as the owner)
//   pnpm case:run <case> --setup <a|b> --limit <dollars> [--depth quick|standard|deep] [--lookups <number>] [--goal card|file]
//                  [--dry] --by <who>                         orders a run of the team (docs/case-run.md). "--dry" only says what
//                                                             it would start. pnpm run:work is the program that works on it
//   pnpm run:show <run>                                       where it stands, and what it cost so far
//   pnpm run:stop <run> --by <who>
//   pnpm run:go-on <run> [--limit <dollars>] --by <who>       a stopped or failed run goes on where it stood
//
// <who> is ours:<id> or theirs:<id>: the person who does it. What an agent hands in names the agent itself.
// They sign in as the access service (ACCESS_DATABASE_URL). They print ids, keys, numbers and counts, never the name of a
// customer, a case or a person, and never an address: what a command prints may end up in a public log.
// Exit status: 0 done, 1 refused with nothing changed, 2 typed wrong.

import {
  existsSync,
  lstatSync,
  readFileSync,
  readlinkSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
import { parseArgs } from "node:util";
import { SCORE_ANSWERS } from "@hq/contracts";
import { z } from "zod";
import { readCaseRunConfig } from "../case-run/config.js";
import { inWords } from "../case-run/runner.js";
import {
  customerFiles,
  filesOf,
  readCustomer,
  readFile,
  readTeam,
  textOf,
} from "../customer/folder.js";
import { DEPTHS } from "../customer/forms.js";
import { casePage, writtenCase } from "../customer/page.js";
import {
  customerIn,
  NO_NAMES,
  need,
  sitesIn,
  standing,
  teamIn,
  workIn,
} from "../customer/take-in.js";
import { customers, Refused, type RunPlan, type RunStands } from "../data/customer/index.js";
import { fontFaceCss } from "../deck/fonts.js";
import { nodeClock, nodePool } from "../platform/node.js";
import type { Clock } from "../platform/types.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const USAGE = `usage: pnpm <command>
  customer:load <folder> --by <who>
  team:check <folder>
  team:load <folder> --product <id> --by <who>
  sites:load <file> --by <who>
  sites:to-read <file>
  case:open --product <id> --mode <key> --name <name> [--address <web address>] [--other-name <name>] [--field <key>=<value>] [--same-name] --by <who>
  case:add <case> <claims or reading file>
  case:check <case> <checks file>
  case:answer <case> --about <signal or rule> --answer <${SCORE_ANSWERS.join("|")}> [--text <words>] [--test] --by <who>
  case:move <case> --to <state> [--next <step>] [--on <day>] [--owner <who>] [--result <key>] [--rule <key>] [--reason <words>] --by <who>
  case:show <case>
  case:write <case> <file>
  case:page <written case> <html file> --customer <folder>
  case:run <case> --setup <key> --limit <dollars> [--depth <${DEPTHS.join("|")}>] [--lookups <number>] [--goal card|file] [--dry] --by <who>
  run:show <run>
  run:stop <run> --by <who>
  run:go-on <run> [--limit <dollars>] --by <who>
<who> is ours:<id> or theirs:<id>`;

/** Typed wrong. */
class Usage extends Error {}

type Say = (line: string) => void;
type Typed = ReturnType<typeof read>;

function read(args: readonly string[]) {
  const text = { type: "string" } as const;
  const many = { type: "string", multiple: true } as const;
  const yes = { type: "boolean" } as const;
  const options = {
    ...{
      by: text,
      product: text,
      mode: text,
      name: text,
      address: text,
      about: text,
      answer: text,
      customer: text,
    },
    ...{
      text,
      to: text,
      next: text,
      on: text,
      owner: text,
      result: text,
      rule: text,
      reason: text,
    },
    ...{ "other-name": many, field: many, "same-name": yes, test: yes },
    ...{ setup: text, limit: text, depth: text, lookups: text, goal: text, dry: yes },
  };
  try {
    return parseArgs({ args: [...args], options, allowPositionals: true });
  } catch (cause) {
    throw new Usage(cause instanceof Error ? cause.message : String(cause));
  }
}

/** The options each command takes. "!" marks one it cannot do without. */
const COMMANDS: Readonly<Record<string, { files: number; takes: string[] }>> = {
  "customer:load": { files: 1, takes: ["by!"] },
  "team:check": { files: 1, takes: [] },
  "team:load": { files: 1, takes: ["product!", "by!"] },
  "sites:load": { files: 1, takes: ["by!"] },
  "sites:to-read": { files: 1, takes: [] },
  "case:open": {
    files: 0,
    takes: ["product!", "mode!", "name!", "address", "other-name", "field", "same-name", "by!"],
  },
  "case:add": { files: 2, takes: [] },
  "case:check": { files: 2, takes: [] },
  "case:answer": { files: 1, takes: ["about!", "answer!", "text", "test", "by!"] },
  "case:move": {
    files: 1,
    takes: ["to!", "next", "on", "owner", "result", "rule", "reason", "by!"],
  },
  "case:show": { files: 1, takes: [] },
  "case:write": { files: 2, takes: [] },
  "case:page": { files: 2, takes: ["customer!"] },
  "case:run": {
    files: 1,
    takes: ["setup!", "limit!", "depth", "lookups", "goal", "dry", "by!"],
  },
  "run:show": { files: 1, takes: [] },
  "run:stop": { files: 1, takes: ["by!"] },
  "run:go-on": { files: 1, takes: ["limit", "by!"] },
};

const WHO_TYPED = /^(ours|theirs):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const OWNER_TYPED =
  /^((ours|theirs):[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|agent:[a-z][a-z0-9_]*)$/;

function checkTyped(command: string, { values, positionals }: Typed): void {
  const c = COMMANDS[command];
  if (!c || positionals.length !== c.files) throw new Usage(USAGE);
  const takes = c.takes.map((t) => t.replace("!", ""));
  for (const o of Object.keys(values))
    if (!takes.includes(o)) throw new Usage(`${command} takes no --${o}`);
  for (const t of c.takes)
    if (t.endsWith("!") && !(t.slice(0, -1) in values))
      throw new Usage(`${command} needs --${t.slice(0, -1)}`);
  if (values.by !== undefined && !WHO_TYPED.test(values.by))
    throw new Usage("--by says who does it: ours:<id> or theirs:<id>");
  if (values.owner !== undefined && !OWNER_TYPED.test(values.owner))
    throw new Usage("--owner is ours:<id>, theirs:<id> or agent:<key>");
  if (values.on !== undefined && !z.iso.date().safeParse(values.on).success)
    throw new Usage("--on is a day such as 2026-12-31");
  const id = /^(case|run):/.test(command) && command !== "case:page" ? positionals[0] : undefined;
  for (const x of [id, values.product])
    if (x !== undefined && !z.guid().safeParse(x).success) throw new Usage(`${x} is not an id`);
}

/**
 * Whether a file written to this place lands in this repository. The system itself is asked for every folder above it, so
 * links, dots behind a link and another spelling of a folder's name lead to where they really lead.
 */
function isInRepository(path: string, links = 0): boolean {
  const folder = dirname(path);
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
    if (links > 40) throw new Refused(["This link leads nowhere"]);
    const to = readlinkSync(path);
    return isInRepository(isAbsolute(to) ? to : `${folder}/${to}`, links + 1);
  }
  const place = (at: string) => {
    const s = statSync(at, { bigint: true, throwIfNoEntry: false });
    if (!s?.isDirectory()) throw new Refused(["There is no such folder. Nothing was written"]);
    return `${s.dev}:${s.ino}`;
  };
  const root = place(REPO_ROOT);
  for (let at = folder; ; at = `${at}/..`) {
    const here = place(at);
    if (here === root) return true;
    if (here === place(`${at}/..`)) return false;
  }
}

/** Writes a file of a case: outside the repository, and over an older one of the same case only. */
function keep(path: string, text: string, isSame: (there: string) => boolean): void {
  if (isInRepository(path))
    throw new Refused([
      "This repository is public, and a case holds a customer's work. Choose a place outside it",
    ]);
  if (existsSync(path) && !isSame(readFileSync(path, "utf8")))
    throw new Refused(["There is another file with this name. Nothing was written"]);
  writeFileSync(path, text);
  if (readFileSync(path, "utf8") !== text)
    throw new Error("The file does not hold what was written");
}

export async function customerCommand(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  say: Say,
  clock: Clock = nodeClock,
): Promise<number> {
  const [command = "", ...rest] = args;
  try {
    const typed = read(rest);
    checkTyped(command, typed);
    if (command === "team:check") return checkTeam(typed.positionals[0] ?? "", say);
    if (command === "case:page") return makePage(typed, say);
    const url = env.ACCESS_DATABASE_URL?.trim();
    if (!url)
      throw new Usage(
        "ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example",
      );
    const pool = nodePool(url, say);
    try {
      for (const line of await runIn(customers(pool, clock), command, typed)) say(line);
      return 0;
    } finally {
      await pool.end();
    }
  } catch (cause) {
    if (cause instanceof Refused) for (const line of cause.lines) say(line);
    else if (cause instanceof Usage) say(cause.message);
    else throw cause;
    return cause instanceof Usage ? 2 : 1;
  }
}

function checkTeam(path: string, say: Say): number {
  const { team } = need(readTeam(path)).version;
  const signals = team.score.flatMap((p) => p.signals).length;
  say(
    `ok: 100 points in ${team.score.length} parts and ${signals} signals, ${team.questions.length} questions, ${team.stop_rules.filter((r) => r.active).length} of ${team.stop_rules.length} stop rules on, ${team.states.length} states`,
  );
  say(NO_NAMES);
  return 0;
}

/** The page of a written case. HQ's own tokens are read from its style sheet, so no colour is written twice. */
function makePage({ positionals: [file = "", path = ""], values }: Typed, say: Say): number {
  const w = need(readFile(file, writtenCase));
  const customer = need(readCustomer(values.customer ?? ""));
  if (customer.id !== w.customer) throw new Refused(["This folder is of another customer"]);
  const css = readFileSync(join(REPO_ROOT, "apps", "hq", "src", "index.css"), "utf8");
  const tokens = /:root \{[^}]*\}/.exec(css)?.[0];
  if (!tokens) throw new Error("apps/hq/src/index.css has no :root with the tokens");
  const mark = `<meta name="case" content="${w.case.id}">`;
  keep(path, casePage(w, customer, { tokens, fonts: fontFaceCss() }), (there) =>
    there.includes(mark),
  );
  say(
    `case ${w.case.no}, ${w.case.id}: its page is written. It holds a customer's work: do not publish it`,
  );
  return 0;
}

async function runIn(
  db: ReturnType<typeof customers>,
  command: string,
  { values: v, positionals: [first = "", second = ""] }: Typed,
): Promise<string[]> {
  const who = v.by ?? "";
  switch (command) {
    case "customer:load":
      return customerIn(db, customerFiles(first), who);
    case "team:load": {
      const version = { productId: v.product ?? "", folder: basename(first), who };
      return teamIn(db, filesOf(first), version);
    }
    case "sites:load":
      return sitesIn(db, basename(first), textOf(first), who);
    case "sites:to-read": {
      const sites = await db.sitesToRead();
      const format = "sites_to_read/1";
      keep(first, `${JSON.stringify({ format, sites }, null, 1)}\n`, (there) =>
        there.includes(`"${format}"`),
      );
      const wanted = sites.filter((s) => s.wanted > 0).length;
      return [
        `${sites.length} ${sites.length === 1 ? "site waits" : "sites wait"} for somebody to read their terms, ${wanted} of them wanted by a second brand`,
      ];
    }
    case "case:open":
      return standing(
        await db.openCase({
          productId: v.product ?? "",
          mode: v.mode ?? "",
          name: v.name ?? "",
          address: v.address ?? null,
          otherNames: v["other-name"] ?? [],
          fields: Object.fromEntries((v.field ?? []).map(pair)),
          sameName: v["same-name"] ?? false,
          who,
        }),
      );
    case "case:add":
      return workIn(db, first, basename(second), textOf(second), ["claims/1", "reading/1"]);
    case "case:check":
      return workIn(db, first, basename(second), textOf(second), ["checks/1"]);
    case "case:answer": {
      const answer = SCORE_ANSWERS.find((a) => a === v.answer);
      if (!answer) throw new Usage(`--answer is one of ${SCORE_ANSWERS.join(", ")}`);
      const { about: key = "", text, test = false } = v;
      return standing(await db.answer({ caseId: first, key, answer, text, test, who }));
    }
    case "case:move": {
      const { to = "", next, on, owner, result, rule, reason } = v;
      const m = { caseId: first, to, next, on, owner, result, rule, reason, who };
      return standing(await db.move(m));
    }
    case "case:write": {
      const text = await db.writeOut(first);
      keep(second, text, (there) => {
        try {
          return JSON.parse(there)?.case?.id === first;
        } catch {
          return false;
        }
      });
      const c = JSON.parse(text);
      return [
        `case ${c.case.no}, ${first}: ${c.claims.length} claims, ${c.checks.length} checks, ${c.scores.length} scores, ${c.states.length} states, ${c.log.length} log lines, ${c.versions.length} team versions`,
      ];
    }
    case "case:run": {
      const { setup = "", depth = "standard", goal = "file", dry = false } = v;
      const config = readCaseRunConfig();
      const models = config.setups[setup];
      if (!models) throw new Usage(`--setup is one of ${Object.keys(config.setups).join(", ")}`);
      const order = {
        ...{ caseId: first, who, models, searchPriced: config.search.validFrom },
        goal: oneOf("goal", ["card", "file"] as const, goal),
        depth: oneOf("depth", DEPTHS, depth),
        limitUsd: dollars(v.limit, config.limitUsdMost),
        ...(v.lookups === undefined ? {} : { lookups: lookups(v.lookups) }),
      };
      const says = (plan: RunPlan) => ordered(setup, order.limitUsd, plan);
      if (dry)
        return [
          "Nothing was ordered. This is what it would start:",
          ...says(await db.planRun(order)),
        ];
      const run = await db.orderRun(order);
      return [`run ${run.id} is ordered`, ...says(run)];
    }
    case "run:show":
      return runLines(await db.runStands(first));
    case "run:stop":
      if ((await db.stopRun(first, who)) === 0)
        throw new Refused([`This run is ${(await db.runStands(first)).state} already`]);
      return runLines(await db.runStands(first));
    case "run:go-on": {
      const most = readCaseRunConfig().limitUsdMost;
      await db.goOnRun(first, who, v.limit === undefined ? undefined : dollars(v.limit, most));
      return runLines(await db.runStands(first));
    }
    default:
      return standing(await db.stands(first));
  }
}

function oneOf<T extends string>(option: string, all: readonly T[], given: string): T {
  const one = all.find((x) => x === given);
  if (one === undefined) throw new Usage(`--${option} is one of ${all.join(", ")}`);
  return one;
}
function dollars(given = "", most: number): string {
  // Ten thousandths of a dollar: a call costs that little.
  if (!/^\d{1,4}(\.\d{1,4})?$/.test(given) || Number(given) === 0 || Number(given) > most)
    throw new Usage(
      `--limit is dollars, such as 4 or 2.50, and at most ${most} for one run (config/case-run.yaml)`,
    );
  return given;
}
function lookups(given: string): number {
  if (!/^[1-9]\d{0,2}$/.test(given)) throw new Usage("--lookups is a number from 1 to 999");
  return Number(given);
}

/** What an order starts, before anything is paid. */
function ordered(name: string, limit: string, { mode, setup: s, cardEnds }: RunPlan): string[] {
  const { gather, check, write } = s.models;
  const priced = Object.entries(s.prices).map(([what, day]) => `${what} ${day}`);
  return [
    `set-up ${name}, depth ${s.depth}: ${s.questions} questions, ${s.lookups} lookups, at most ${limit} dollars`,
    `gathers ${gather}, checks ${check}, writes ${write}. Prices of ${priced.join(", ")}`,
    cardEnds === null
      ? `mode ${mode}: this case is past its quick look, so the run goes to the finished file`
      : cardEnds.length === 0
        ? `mode ${mode}: the run goes on to the finished file, whatever the quick look says. Only a stop rule ends it`
        : `mode ${mode}: the run ends after the quick look, without a file, when that says ${cardEnds.join(" or ")}. A stop rule ends it too`,
  ];
}
const runLines = (r: RunStands) => [`run ${r.id}: ${inWords(r)}`];

function pair(field: string): [string, string] {
  const at = field.indexOf("=");
  if (at < 1) throw new Usage("--field is <key>=<value>");
  return [field.slice(0, at), field.slice(at + 1)];
}

// Run as a script: pnpm customer:load, team:check, team:load, sites:load, sites:to-read, case:…, run:…
if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  customerCommand(process.argv.slice(2), process.env, (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
