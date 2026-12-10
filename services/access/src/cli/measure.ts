// pnpm measure run --brain <slug> --file <questions.yaml> --set <name> [--exam <name>] [--by <e-mail>]
//                  [--how hand|change|schedule] [--change <ref>] [--compare <result id>] [--out <folder>] [--paid]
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

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createExamData } from "../data/exam.js";
import { createData } from "../data/index.js";
import { createResultData } from "../data/results.js";
import { EXAM_NAMES, readQuestionFile } from "../exam/questions.js";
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
  "  pnpm measure compare --brain <slug> <older result id> <newer result id>",
  "  pnpm measure list --brain <slug> [--last <n>]",
  "  pnpm measure decide --brain <slug> <result id> yes|no --by <e-mail>",
  "  Without --paid, run shows the price and runs nothing.",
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
];
const FLAGS = ["--paid"];
const HOWS = ["hand", "change", "schedule"] as const;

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
