// pnpm measure run --brain <slug> --file <questions.yaml> --set <name> [--exam <name>] [--by <e-mail>]
//                  [--how hand|change|schedule] [--change <ref>] [--compare <result id>] [--out <folder>] [--paid]
// pnpm measure brain --brain <slug> --set <M1|M2|H|A> --key <path> [--text <folder>] [--marks <file>] [--unknown-out <file>]
//                    [--by <e-mail>] [--how hand|change|schedule] [--change <ref>] [--compare <result id>]
// pnpm measure compare --brain <slug> <older result id> <newer result id>
// pnpm measure list --brain <slug> [--last <n>]
// pnpm measure decide --brain <slug> <result id> yes|no --by <e-mail>
//
// One command, one result row (page 2 of the plan, task M1). "run" shows the price first. Without
// --paid it stops there and runs nothing. With --paid it refuses when this Brain's measuring would
// pass the month's cap (config/measure.yaml), then runs the exam (pnpm engine:exam run), marks it
// by the file's answer keys (engine:exam key-mark), and writes one measure_result row: counts, cost,
// seconds, code and config version, and, with --compare, what the keep rule says. Only ids and
// counts are printed: never a question, a true answer or an answer.
//
// "brain" is the counting half of the Brain line (config/brain-line.yaml, eval/brain-line/README.md). It counts a
// set that a local database has already read, against a key kept outside the repository, prints each number beside
// its pass mark (numbers only: never a name, a quote or a line of a key or a Brain) and writes one result row of
// kind maker (M1, M2) or reading (H). Counting is free: the row's cost is 0. Reading the set is not part of it.

import { existsSync, readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { countHand } from "../../../../eval/brain-line/hand-count.js";
import { countMaker, countMakerLinks, ownBalls } from "../../../../eval/brain-line/maker-count.js";
import type { Counts, LineSource } from "../../../../eval/brain-line/source.js";
import { createBrainLineData } from "../data/brain-line.js";
import { createExamData } from "../data/exam.js";
import { createData } from "../data/index.js";
import { createResultData } from "../data/results.js";
import { realPath } from "../exam/folders.js";
import { EXAM_NAMES, readQuestionFile } from "../exam/questions.js";
import {
  type BrainLineConfig,
  readBrainLineConfig,
  type Verdict,
  verdictLine1,
  verdictLine2,
  verdictLine5,
  verdictLine6,
  verdictLine7,
  verdictLinks,
} from "../measure/brain-line.js";
import { readMeasureConfig } from "../measure/config.js";
import { refusedPath } from "../measure/file.js";
import { type KeepResult, keepRule, type ResultMark } from "../measure/keep.js";
import { codeVersion, configVersion } from "../measure/versions.js";
import { nodePool } from "../platform/node.js";
import { engineExam } from "./engine-exam.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const USAGE = [
  "Use:",
  "  pnpm measure run --brain <slug> --file <questions.yaml> --set <name> [--exam <name>] [--by <e-mail>]",
  "                   [--how hand|change|schedule] [--change <ref>] [--compare <result id>] [--out <folder>] [--paid]",
  "  pnpm measure brain --brain <slug> --set <M1|M2|H|A> --key <path> [--text <folder>] [--marks <file>] [--unknown-out <file>]",
  "                     [--by <e-mail>] [--how hand|change|schedule] [--change <ref>] [--compare <result id>]",
  "  pnpm measure compare --brain <slug> <older result id> <newer result id>",
  "  pnpm measure list --brain <slug> [--last <n>]",
  "  pnpm measure decide --brain <slug> <result id> yes|no --by <e-mail>",
  "  Without --paid, run shows the price and runs nothing. brain only counts: it reads nothing and costs nothing.",
];
const VALUES = [
  "--brain",
  "--file",
  "--set",
  "--exam",
  "--by",
  "--how",
  "--change",
  "--compare",
  "--out",
  "--last",
  "--key",
  "--text",
  "--marks",
  "--unknown-out",
];
const FLAGS = ["--paid"];
const HOWS = ["hand", "change", "schedule"] as const;
const BRAIN_SETS = ["M1", "M2", "H", "A"] as const;

/** True when the path is the repository or inside it. A key, a text folder and a sheet of names stay outside. */
function insideRepo(path: string): boolean {
  const real = realPath(path);
  const root = realPath(REPO_ROOT);
  return real === root || real.startsWith(root + sep);
}

/** The exam command, handed in so tests run without a model. */
export type ExamCommand = (
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
) => Promise<number>;

function parse(args: string[]) {
  const values = new Map<string, string>();
  const on = new Set<string>();
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? "";
    if (VALUES.includes(a)) {
      const v = args[i + 1];
      if (v === undefined || v.startsWith("--")) return null;
      values.set(a, v);
      i += 1;
    } else if (FLAGS.includes(a)) on.add(a);
    else if (a.startsWith("--")) return null;
    else rest.push(a);
  }
  return { values, on, rest };
}

type KeyMarksFile = {
  marks: { id: string; mark: ResultMark; answered_absent: boolean }[];
  scoreboard: { answers: { id: string; dollars: number | null; seconds: number | null }[] };
};

/** The counts of one marked run. Ids and marks only. */
export function countsOf(file: KeyMarksFile) {
  const n = (m: ResultMark) => file.marks.filter((r) => r.mark === m).length;
  const marks: Record<string, ResultMark> = {};
  for (const r of file.marks) marks[r.id] = r.mark;
  const madeUp = file.marks.filter((r) => r.answered_absent).map((r) => r.id);
  const cost = file.scoreboard.answers.reduce((s, a) => s + (a.dollars ?? 0), 0);
  return {
    counts: {
      questions: file.marks.length,
      right: n("right"),
      partly: n("partly"),
      wrong: n("wrong"),
      not_key_marked: n("not_key_marked"),
      made_up: madeUp.length,
      // The guard of engine:exam run refuses a run when a passage holds a true answer, so a run
      // that reached marking had no leak.
      leaks: 0,
      marks,
      made_up_ids: madeUp,
    },
    cost,
  };
}

/** The keep rule between two stored rows. Null when either has no marks to weigh. */
export function weigh(
  older: Record<string, unknown>,
  newer: Record<string, unknown>,
  alpha: number,
): KeepResult | null {
  const o = older as { marks?: Record<string, ResultMark>; made_up_ids?: string[] };
  const n = newer as { marks?: Record<string, ResultMark>; made_up_ids?: string[]; leaks?: number };
  if (!o.marks || !n.marks) return null;
  return keepRule({
    old: o.marks,
    new: n.marks,
    oldMadeUp: o.made_up_ids ?? [],
    newMadeUp: n.made_up_ids ?? [],
    leaks: n.leaks ?? 0,
    alpha,
  });
}

function keepLines(k: KeepResult): string[] {
  return [
    `Keep rule: ${k.verdict}. Shared questions ${k.shared}, wins ${k.wins}, losses ${k.losses}, p ${k.p.toFixed(3)}.`,
    ...k.reasons.map((r) => `  ${r}`),
    ...(k.right_to_worse.length > 0 ? [`  Right to worse: ${k.right_to_worse.join(", ")}`] : []),
  ];
}

type BrainLineRun = {
  say: (line: string) => void;
  results: ReturnType<typeof createResultData>;
  brainId: string;
  brainName: string;
  data: ReturnType<typeof createBrainLineData>;
  /** The keep rule's chance level. */
  config: number;
  set: (typeof BRAIN_SETS)[number];
  key: string;
  text: string | undefined;
  marksPath: string | undefined;
  unknownOut: string | undefined;
  how: (typeof HOWS)[number];
  by: string | null;
  change: string | null;
  compare: string | null;
};

const mark = (n: number | null | undefined) =>
  n === null || n === undefined ? "no mark" : String(n);

/** The counting half of the Brain line: count one set, print numbers beside their marks, write one row. */
async function brainLine(r: BrainLineRun): Promise<number> {
  const startedAt = new Date();
  const marks = readBrainLineConfig();
  const m: BrainLineConfig["lines"] = marks.lines;
  const source: LineSource = {
    ownName: r.brainName,
    things: () => r.data.things(r.brainId),
    writtenLinks: () => r.data.writtenLinks(r.brainId),
    longestPassages: () => r.data.longestPassages(r.brainId),
  };
  let marked: Set<string> | null = null;
  if (r.marksPath) {
    const raw = JSON.parse(readFileSync(r.marksPath, "utf8")) as unknown;
    if (!Array.isArray(raw) || !raw.every((x) => typeof x === "string")) {
      r.say("The marks file is a JSON list of link ids. Nothing was counted.");
      return 1;
    }
    marked = new Set(raw as string[]);
  }
  const sheet = r.unknownOut
    ? (rows: unknown[]) =>
        writeFile(r.unknownOut as string, JSON.stringify(rows, null, 1), { mode: 0o600 })
    : undefined;
  let pending: Promise<void> | undefined;
  const sheetCall = sheet
    ? (rows: unknown[]) => {
        pending = sheet(rows);
      }
    : undefined;
  const wrongOf = (ids: string[]) =>
    marked ? ids.filter((id) => (marked as Set<string>).has(id)).length : null;

  const counts: Record<string, unknown> = { set: r.set };
  const lines: Record<string, Verdict | string> = {};
  const say = (n: string, what: string, value: string, markText: string, v: Verdict | string) => {
    lines[n] = v;
    r.say(`Line ${n} ${what}: ${value} (mark ${markText}): ${v}`);
  };

  r.say(`Set ${r.set}: counting only. Nothing is read, and nothing is paid.`);
  if (r.set === "H") {
    const things = await source.things();
    const balls = ownBalls(things, source.ownName);
    counts.own_balls = balls;
    say(
      "2",
      "the Brain's own company, balls",
      String(balls),
      String(m["2"].own_balls),
      verdictLine2(marks, null, balls),
    );
    r.say("Line 2 cut names: not counted on set H (it has no truth list).");
    const h = await countHand(r.key, r.text as string, source, sheetCall);
    counts.links = h.counts;
    const c = h.counts as Counts;
    const wrong = wrongOf(h.unknownIds);
    if (wrong !== null) counts.wrong_marked = wrong;
    say(
      "4",
      "links of the key found",
      `${c.found} of ${c.key_links}`,
      `${m["4"].found_min_percent}% of the key`,
      verdictLinks(
        m["4"],
        c.found ?? 0,
        c.key_links ?? 0,
        c.written_once ?? 0,
        wrong,
        c.unknown ?? 0,
      ),
    );
    r.say(`Line 4 held half: ${c.held_found} of ${c.held_key} found.`);
    r.say(
      `Line 4 written links: ${c.written_once} (once per file and pair), matching a reader ${c.matching_a_reader}, matching none ${c.unknown}, on a source that is none of his files ${c.unmatched_sources}.`,
    );
    r.say(
      wrong === null
        ? `Line 4 written links wrong (mark at most ${m["4"].wrong_max_percent}%): waits for a person's marks.`
        : `Line 4 written links wrong: ${wrong} of ${c.written_once} marked (mark at most ${m["4"].wrong_max_percent}%).`,
    );
  } else {
    const k = await countMaker(r.key, source);
    const c = k.counts;
    counts.maker = c;
    const bad = (c.titles ?? 0) + (c.kinds ?? 0) + (c.company_again ?? 0) + (c.empty_names ?? 0);
    say(
      "1",
      "bad subgroups",
      String(bad),
      String(m["1"].bad_subgroups_max),
      verdictLine1(marks, bad),
    );
    r.say(
      `Line 1 parts: titles ${c.titles}, document kinds ${c.kinds}, company under another name ${c.company_again}, empty names ${c.empty_names}. Names in no truth list, for a person to look at: ${c.not_in_truth}.`,
    );
    say(
      "2",
      "cut names",
      String(c.cut_names),
      String(m["2"].cut_names_max),
      verdictLine2(marks, c.cut_names ?? 0, c.own_balls ?? 0),
    );
    r.say(
      `Line 2 the Brain's own company as balls: ${c.own_balls} (mark ${m["2"].own_balls}). Names with a longer self among the balls: ${c.longer_self}.`,
    );
    if (r.set === "M2") {
      if (!r.text) {
        r.say("Line 3 maker links: waits for the maker's files: add --text <folder>. Not counted.");
      } else {
        const l = await countMakerLinks(r.key, r.text, source, sheetCall);
        counts.links = l.counts;
        const lc = l.counts;
        const wrong = wrongOf(l.unknownIds);
        if (wrong !== null) counts.wrong_marked = wrong;
        say(
          "3",
          "links of the key found",
          `${lc.found} of ${lc.key_links}`,
          `${m["3"].found_min_percent}% of the key`,
          verdictLinks(
            m["3"],
            lc.found ?? 0,
            lc.key_links ?? 0,
            lc.written_once ?? 0,
            wrong,
            lc.unknown ?? 0,
          ),
        );
        r.say(
          `Line 3 written links: ${lc.written_once} (once per file and pair), matching the key ${lc.matching_key}, matching none ${lc.unknown}, on a source that is none of the files ${lc.unmatched_sources}.`,
        );
        r.say(
          wrong === null
            ? `Line 3 written links wrong (mark at most ${m["3"].wrong_max_percent}%): the unknown ones are the most that can be wrong; a person's marks settle it.`
            : `Line 3 written links wrong: ${wrong} of ${lc.written_once} marked (mark at most ${m["3"].wrong_max_percent}%).`,
        );
      }
    }
    say(
      "5",
      "two-firm pairs merged without a person",
      `${c.pairs_merged} of ${c.pairs}`,
      String(m["5"].merged_max),
      verdictLine5(marks, c.pairs_merged ?? 0),
    );
    say(
      "7",
      "real things found",
      `${c.truth_found} of ${c.truth_things}`,
      mark(m["7"].found_min),
      verdictLine7(marks, c.truth_found ?? 0),
    );
    if (r.set === "M2") {
      const exam = (await r.results.latest(r.brainId, 200)).find(
        (x) => x.kind === "answers" && x.set_name === r.set,
      );
      const ec = exam?.counts as { right?: number; questions?: number } | undefined;
      if (ec && ec.questions === m["6"].of && typeof ec.right === "number") {
        counts.exam_right = ec.right;
        say(
          "6",
          "exam answers right",
          `${ec.right} of ${ec.questions}`,
          `${m["6"].right_min} of ${m["6"].of}`,
          verdictLine6(marks, ec.right),
        );
      } else {
        r.say(
          `Line 6 exam answers right: no exam row of ${m["6"].of} questions for set ${r.set} yet (mark ${m["6"].right_min} of ${m["6"].of}): no mark. Run pnpm measure run.`,
        );
      }
    }
  }
  await pending;
  counts.lines = lines;

  // The keep rule weighs two rows by their marks per question. A counting row has none, so it needs answers.
  let verdict: "keep" | "drop" | "needs_yes" | null = null;
  let comparedTo: string | null = null;
  if (r.compare) {
    const older = await r.results.one(r.brainId, r.compare);
    if (!older) {
      r.say(`Result ${r.compare} is not in this Brain. Nothing was written.`);
      return 1;
    }
    if (older.set_name !== r.set) {
      r.say(`Result ${r.compare} ran on set ${older.set_name}, not ${r.set}. Nothing was written.`);
      return 1;
    }
    comparedTo = older.id;
    const k = weigh(older.counts, counts, r.config);
    if (k) {
      verdict = k.verdict;
      for (const l of keepLines(k)) r.say(l);
    } else {
      r.say(
        "Keep rule: needs answers. A counting row has no mark for each question, so no verdict is given.",
      );
    }
  }
  const seconds = (Date.now() - startedAt.getTime()) / 1000;
  const id = await r.results.add(r.brainId, {
    kind: r.set === "H" ? "reading" : "maker",
    setName: r.set,
    codeVersion: codeVersion(),
    configVersion: configVersion(),
    brainState: null,
    changeRef: r.change,
    examRunId: null,
    counts,
    costUsd: 0,
    seconds,
    startedHow: r.how,
    startedBy: r.by,
    startedAt,
    comparedTo,
    verdict,
  });
  r.say(`Result ${id}: set ${r.set}, 0.00 USD, ${seconds.toFixed(0)} s.`);
  return 0;
}

export async function measure(
  env: NodeJS.ProcessEnv,
  args: string[],
  say: (line: string) => void,
  exam: ExamCommand = engineExam,
): Promise<number> {
  const [command, ...tail] = args;
  const p = parse(tail);
  const usage = () => {
    for (const l of USAGE) say(l);
    return 2;
  };
  if (!p || !command) return usage();
  const slug = p.values.get("--brain");
  if (!slug) return usage();
  const config = readMeasureConfig();

  let file: string | undefined;
  let questions = 0;
  let examName = "brain";
  if (command === "run") {
    file = p.values.get("--file");
    const set = p.values.get("--set");
    if (!file || !set || p.rest.length > 0) return usage();
    examName = p.values.get("--exam") ?? "brain";
    if (!(EXAM_NAMES as readonly string[]).includes(examName)) {
      say(`There is no exam called "${examName}". The names are: ${EXAM_NAMES.join(", ")}.`);
      return 2;
    }
    const how = p.values.get("--how") ?? "hand";
    if (!(HOWS as readonly string[]).includes(how)) return usage();
    if (how === "hand" && !p.values.get("--by")) {
      say("A run by hand names its person: add --by <e-mail>.");
      return 2;
    }
    if (!existsSync(file)) {
      say(`nothing at ${file}`);
      return 1;
    }
    const read = readQuestionFile(await readFile(file, "utf8"));
    if (!read.ok) {
      say("The question file is not in the form. Nothing was run.");
      return 1;
    }
    questions = read.file.questions.length;
    const estimate = questions * config.answer_usd;
    say(
      `Set ${set}: ${questions} questions, about ${estimate.toFixed(2)} USD (estimate: ${config.answer_usd} USD an answer).`,
    );
    const out = p.values.get("--out") ?? join(tmpdir(), "exam", `measure-${Date.now()}`);
    const refused = refusedPath(out);
    if (refused) {
      say(`${refused} Nothing was run.`);
      return 2;
    }
    if (!p.on.has("--paid")) {
      say("Nothing was run. Add --paid to run it and pay for it.");
      return 0;
    }
  } else if (command === "brain") {
    const set = p.values.get("--set");
    if (!set || p.rest.length > 0) return usage();
    if (!(BRAIN_SETS as readonly string[]).includes(set)) {
      say(`There is no set called "${set}". The sets are: ${BRAIN_SETS.join(", ")}.`);
      return 2;
    }
    const how = p.values.get("--how") ?? "hand";
    if (!(HOWS as readonly string[]).includes(how)) return usage();
    if (how === "hand" && !p.values.get("--by")) {
      say("A run by hand names its person: add --by <e-mail>.");
      return 2;
    }
    if (set === "A") {
      say(
        "Gate A has no counting yet: it waits for the 25 files and the 30 questions. No row was written.",
      );
      return 0;
    }
    const key = p.values.get("--key");
    if (!key) return usage();
    if (set === "H" && !p.values.get("--text")) {
      say("Set H needs the text of his files: add --text <folder>.");
      return 2;
    }
    for (const [flag, path] of [
      ["--key", key],
      ["--text", p.values.get("--text")],
      ["--marks", p.values.get("--marks")],
      ["--unknown-out", p.values.get("--unknown-out")],
    ] as const) {
      if (path === undefined) continue;
      if (insideRepo(path)) {
        say(
          `${flag} ${path} is inside the repository. A key, its texts and the names of a Brain stay outside it. Nothing was counted.`,
        );
        return 2;
      }
      if (flag !== "--unknown-out" && !existsSync(path)) {
        say(`nothing at ${path}`);
        return 1;
      }
    }
  } else if (command === "compare") {
    if (p.rest.length !== 2) return usage();
  } else if (command === "decide") {
    if (p.rest.length !== 2 || !p.values.get("--by")) return usage();
    if (p.rest[1] !== "yes" && p.rest[1] !== "no") return usage();
  } else if (command !== "list" || p.rest.length > 0) return usage();

  const url = env.ACCESS_DATABASE_URL?.trim();
  if (!url) {
    say("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
    return 2;
  }
  const pool = nodePool(url, say);
  try {
    const data = createData(pool);
    await data.checkLogin();
    const results = createResultData(pool);
    const brain = await data.brainBySlug(slug);
    if (!brain) {
      say(`There is no Brain "${slug}".`);
      return 1;
    }
    const by = p.values.get("--by");
    const person = by ? await data.personByEmail(by) : null;
    if (by && !person) {
      say(`There is no person with the e-mail ${by}.`);
      return 1;
    }

    if (command === "list") {
      const last = Number(p.values.get("--last") ?? "10");
      if (!Number.isInteger(last) || last < 1 || last > 200) return usage();
      for (const r of await results.latest(brain.id, last)) {
        const c = r.counts as { right?: number; questions?: number };
        const score = c.questions !== undefined ? ` ${c.right ?? 0}/${c.questions}` : "";
        say(
          `${r.id} ${r.ended_at} ${r.kind} ${r.set_name}${score} ${Number(r.cost_usd).toFixed(2)} USD${r.verdict ? ` ${r.verdict}` : ""}${r.decision ? ` (${r.decision})` : ""}`,
        );
      }
      return 0;
    }
    if (command === "compare") {
      const [a, b] = p.rest as [string, string];
      const older = await results.one(brain.id, a);
      const newer = await results.one(brain.id, b);
      if (!older || !newer) {
        say("One of the two results is not in this Brain.");
        return 1;
      }
      if (older.set_name !== newer.set_name) {
        say("The two results ran on different sets. They cannot be weighed.");
        return 1;
      }
      const k = weigh(older.counts, newer.counts, config.keep_alpha);
      if (!k) {
        say("One of the two results has no marks to weigh.");
        return 1;
      }
      for (const l of keepLines(k)) say(l);
      return 0;
    }
    if (command === "decide") {
      const [id, decision] = p.rest as [string, "yes" | "no"];
      const done = person ? await results.decide(brain.id, id, decision, person.id) : false;
      say(
        done
          ? `Result ${id}: ${decision}.`
          : `Result ${id} is not a needs_yes result still waiting.`,
      );
      return done ? 0 : 1;
    }

    if (command === "brain") {
      return await brainLine({
        say,
        results,
        brainId: brain.id,
        brainName: brain.name,
        data: createBrainLineData(pool),
        config: config.keep_alpha,
        set: p.values.get("--set") as (typeof BRAIN_SETS)[number],
        key: p.values.get("--key") as string,
        text: p.values.get("--text"),
        marksPath: p.values.get("--marks"),
        unknownOut: p.values.get("--unknown-out"),
        how: (p.values.get("--how") ?? "hand") as (typeof HOWS)[number],
        by: person?.id ?? null,
        change: p.values.get("--change") ?? null,
        compare: p.values.get("--compare") ?? null,
      });
    }

    // command === "run" with --paid
    const set = p.values.get("--set") as string;
    const loaded = (await createExamData(pool).questions(brain.id, examName)).length;
    if (loaded !== questions) {
      say(
        `Exam ${examName} of this Brain holds ${loaded} questions and the file ${questions}. The run asks what the Brain holds, so the price would be wrong. Load the file first (pnpm engine:exam load). Nothing was run.`,
      );
      return 1;
    }
    const estimate = questions * config.answer_usd;
    const spent = await results.spentThisMonth(brain.id);
    if (spent + estimate > config.brain_month_cap_usd) {
      say(
        `Refused: this Brain's measuring spent ${spent.toFixed(2)} USD this month; with about ${estimate.toFixed(2)} more it would pass the cap of ${config.brain_month_cap_usd} USD. Nothing was run.`,
      );
      return 1;
    }
    const compareId = p.values.get("--compare") ?? null;
    const older = compareId ? await results.one(brain.id, compareId) : null;
    if (compareId && !older) {
      say(`Result ${compareId} is not in this Brain. Nothing was run.`);
      return 1;
    }
    if (older && (older.set_name !== set || !(older.counts as { marks?: unknown }).marks)) {
      say(
        `Result ${compareId} is not a marked run of set ${set}, so it cannot be weighed. Nothing was run.`,
      );
      return 1;
    }
    const out = p.values.get("--out") ?? join(tmpdir(), "exam", `measure-${Date.now()}`);
    const startedAt = new Date();
    const runArgs = ["run", "--brain", slug, "--exam", examName, "--out", out, "--quiet"];
    if (by) runArgs.push("--by", by);
    const stopped = async (step: "run" | "mark") => {
      // Answers may have been paid for, so the row counts the estimate against the cap.
      const id = await results.add(brain.id, {
        kind: "answers",
        setName: set,
        codeVersion: codeVersion(),
        configVersion: configVersion(),
        brainState: null,
        changeRef: p.values.get("--change") ?? null,
        examRunId: null,
        counts: { stopped_at: step, questions },
        costUsd: estimate,
        seconds: (Date.now() - startedAt.getTime()) / 1000,
        startedHow: (p.values.get("--how") ?? "hand") as (typeof HOWS)[number],
        startedBy: person?.id ?? null,
        startedAt,
        comparedTo: null,
        verdict: null,
      });
      say(
        `The ${step === "run" ? "exam run" : "marking"} did not finish. Result ${id} records the stop, with the estimate as its cost.`,
      );
      return 1;
    };
    if ((await exam(env, runArgs, say)) !== 0) return await stopped("run");
    const markArgs = [
      "key-mark",
      "--brain",
      slug,
      "--exam",
      examName,
      "--file",
      file as string,
      "--out",
      out,
    ];
    if ((await exam(env, markArgs, say)) !== 0) return await stopped("mark");
    const marked = JSON.parse(await readFile(join(out, "key-marks.json"), "utf8")) as KeyMarksFile;
    const { counts, cost } = countsOf(marked);
    const examRun = await createExamData(pool).latestKnown(brain.id, examName);
    const seconds = (Date.now() - startedAt.getTime()) / 1000;
    const k = older ? weigh(older.counts, counts, config.keep_alpha) : null;
    const id = await results.add(brain.id, {
      kind: "answers",
      setName: set,
      codeVersion: codeVersion(),
      configVersion: configVersion(),
      brainState: null,
      changeRef: p.values.get("--change") ?? null,
      examRunId: examRun.run?.id ?? null,
      counts,
      costUsd: cost,
      seconds,
      startedHow: (p.values.get("--how") ?? "hand") as (typeof HOWS)[number],
      startedBy: person?.id ?? null,
      startedAt,
      comparedTo: k ? (older?.id ?? null) : null,
      verdict: k ? k.verdict : null,
    });
    say(
      `Result ${id}: right ${counts.right}, partly ${counts.partly}, wrong ${counts.wrong}, not key-marked ${counts.not_key_marked}, made up ${counts.made_up}, of ${counts.questions}. ${cost.toFixed(2)} USD, ${seconds.toFixed(0)} s.`,
    );
    if (k) for (const l of keepLines(k)) say(l);
    return 0;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  measure(process.env, process.argv.slice(2), (line) => console.log(line)).then(
    (status) => process.exit(status),
    (cause: unknown) => {
      console.error(cause instanceof Error ? cause.message : String(cause));
      process.exit(1);
    },
  );
}
