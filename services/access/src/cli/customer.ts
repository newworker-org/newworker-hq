// The commands for a customer, its team and its cases (docs/contracts/customer-files.md).
//
//   pnpm customer:load <folder> --by <who>                    puts in customer.yaml, or brings the customer to what it says
//   pnpm team:check <folder>                                  reads a team's folder and lists every fault. No database
//   pnpm team:load <folder> --product <id> --by <who>         saves it as the product's next version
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
//
// <who> is ours:<id> or theirs:<id>: the person who does it. What an agent hands in names the agent itself.
// They sign in as the access service (ACCESS_DATABASE_URL). They print ids, keys, numbers and counts, never the name of a
// customer, a case or a person, and never an address: what a command prints may end up in a public log.
// Exit status: 0 done, 1 refused with nothing changed, 2 typed wrong.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { SCORE_ANSWERS } from "@hq/contracts";
import { z } from "zod";
import { readCustomer, readFile, readTeam } from "../customer/folder.js";
import { checksFile, claimsFile, type Read, readingFile } from "../customer/forms.js";
import { casePage, writtenCase } from "../customer/page.js";
import { type After, customers, Refused } from "../data/customer/index.js";
import { fontFaceCss } from "../deck/fonts.js";
import { nodeClock, nodePool } from "../platform/node.js";
import type { Clock } from "../platform/types.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const USAGE = `usage: pnpm <command>
  customer:load <folder> --by <who>
  team:check <folder>
  team:load <folder> --product <id> --by <who>
  case:open --product <id> --mode <key> --name <name> [--address <web address>] [--other-name <name>] [--field <key>=<value>] [--same-name] --by <who>
  case:add <case> <claims or reading file>
  case:check <case> <checks file>
  case:answer <case> --about <signal or rule> --answer <${SCORE_ANSWERS.join("|")}> [--text <words>] [--test] --by <who>
  case:move <case> --to <state> [--next <step>] [--on <day>] [--owner <who>] [--result <key>] [--rule <key>] [--reason <words>] --by <who>
  case:show <case>
  case:write <case> <file>
  case:page <written case> <html file> --customer <folder>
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
  const id = command.startsWith("case:") && command !== "case:page" ? positionals[0] : undefined;
  for (const x of [id, values.product])
    if (x !== undefined && !z.guid().safeParse(x).success) throw new Usage(`${x} is not an id`);
}

const need = <T>(r: Read<T>): T => {
  if (r.ok) return r.value;
  throw new Refused(r.faults);
};

/** Where the case stands. Never the words of the next step: a person may have typed a name into them. */
function standing(s: After): string[] {
  const lines = [`case ${s.no}, ${s.id}`];
  if (s.kind === "closed")
    lines.push(
      `state: ${s.state}, result ${s.result}${s.stopRule ? `, by the rule ${s.stopRule}` : ""}${s.stopClaim ? ` on claim ${s.stopClaim}` : ""}`,
    );
  else lines.push(`state: ${s.state}, next step by ${s.nextOn}, for ${s.owner}`);
  const z = s.score;
  if (z) {
    lines.push(
      `score ${z.n} (${z.stage}): ${z.proven} proven, ${z.possible} possible, the line is ${z.line}: ${z.outcome}${z.asks ? `, asks about ${z.asks}` : ""}${z.test ? ". A test answer stands behind it" : ""}`,
      `${z.checked} of ${z.claims} claims behind the points are checked`,
    );
  }
  if (s.stays === "unchecked") lines.push("The case waits for the checker before it goes on");
  if (s.stays === "in_hand")
    lines.push("A person has this case in hand, so the score did not move it");
  const open = (halves: boolean) =>
    (z?.openSignals ?? [])
      .filter((u) => (u.said === "half" && u.heldBack === null) === halves)
      .map(
        (u) =>
          `${u.signal} (${u.open} points open${u.heldBack ? `, the answer was ${u.said}, held back: ${u.heldBack}` : ""})`,
      )
      .join(", ");
  if (open(false)) lines.push(`Unknown: ${open(false)}`);
  if (open(true)) lines.push(`Only the customer knows the rest: ${open(true)}`);
  for (const r of z?.unknownRules ?? [])
    if (r.lookUp)
      lines.push(
        `A person looks up the stop rule "${r.rule}" before the first message: the page of the case says where`,
      );
    else
      lines.push(
        `Nobody could answer the stop rule "${r.rule}": whoever decides must know${r.heldBack ? ` (the answer was ${r.said}, held back: ${r.heldBack})` : ""}`,
      );
  return lines;
}

/** Writes a file of a case: outside the repository, and over an older one of the same case only. */
function keep(path: string, text: string, isSame: (there: string) => boolean): void {
  const inside = !relative(REPO_ROOT, resolve(path)).startsWith("..");
  if (inside)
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

const NO_NAMES =
  "A version is written once and no erase reaches it: make sure no file here holds a person's name";

function checkTeam(path: string, say: Say): number {
  const { version } = need(readTeam(path));
  const { team } = version;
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

/** The number each key of a file got in the case: later files name claims by it. */
const numbersOf = (numbers: Record<string, number>) =>
  Object.entries(numbers)
    .map(([key, no]) => `${key} = ${no}`)
    .join(", ");

async function runIn(
  db: ReturnType<typeof customers>,
  command: string,
  { values: v, positionals: [first = "", second = ""] }: Typed,
): Promise<string[]> {
  const who = v.by ?? "";
  const handIn = <S extends z.ZodType>(form: S) => ({
    caseId: first,
    file: need(readFile(second, form)),
    sha256: createHash("sha256").update(readFileSync(second)).digest("hex"),
  });
  switch (command) {
    case "customer:load": {
      const done = await db.load(need(readCustomer(first)), who);
      return [`customer ${done.id}: ${done.changed} rows written`];
    }
    case "team:load": {
      const { folder, version } = need(readTeam(first));
      const saved = await db.loadTeam({ productId: v.product ?? "", folder, version, who });
      return [
        `version ${saved.n}, ${saved.id}${saved.added ? "" : ": it was here already, nothing written"}`,
        NO_NAMES,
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
    case "case:add": {
      const { format } = need(readFile(second, z.looseObject({ format: z.string() })));
      if (format === "reading/1") {
        const { numbers, without, ...s } = await db.addReading(handIn(readingFile));
        const none = without.length > 0 ? [`No line for: ${without.join(", ")}`] : [];
        return [...standing(s), `lines: ${numbersOf(numbers)}`, ...none];
      }
      const s = await db.addClaims(handIn(claimsFile));
      return [...standing(s), `claims: ${numbersOf(s.numbers)}`];
    }
    case "case:check":
      return standing(await db.addChecks(handIn(checksFile)));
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
    default:
      return standing(await db.stands(first));
  }
}

function pair(field: string): [string, string] {
  const at = field.indexOf("=");
  if (at < 1) throw new Usage("--field is <key>=<value>");
  return [field.slice(0, at), field.slice(at + 1)];
}

// Run as a script: pnpm customer:load, team:check, team:load, case:…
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
