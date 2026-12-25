// A run of a customer's team, from its order to the finished file (docs/case-run.md). It asks steps.ts what comes next, does
// that one thing, and asks again. Nothing is remembered between two of them, so it makes no difference whether one program
// does the whole run or ten do a piece each.

import { isPerson } from "../customer/current.js";
import { peopleIn } from "../customer/labels.js";
import type { RunCase, RunPart, StepSaid, TakenRun } from "../data/customer/index.js";
import type { PageReader } from "../pages/reader.js";
import type { Clock } from "../platform/types.js";
import { checksWork } from "./checks.js";
import { claimsWork } from "./claims.js";
import { linesWork } from "./lines.js";
import { converse, type Runner, type Talking } from "./loop.js";
import {
  checkOrder,
  gatherOrder,
  live,
  quickOrder,
  repairOrder,
  systemOf,
  writeOrder,
} from "./orders.js";
import { agentOf, answersNow, gateDue, RESEARCH, type Todo, toRepair, whatNext } from "./steps.js";
import { readTalk, type Said } from "./talk.js";
import { tallyOf } from "./tally.js";
import type { Web } from "./tools.js";
import type { Author } from "./work.js";

/** How long a runner holds a run without a word, and how often it says that it is still there. */
export const LEASE_SECONDS = 180;
export const KEEP_EVERY_MS = 45_000;

export type Runs = Runner & {
  clock: Clock;
  reader: PageReader;
  searchKey: string;
  fetch?: typeof fetch;
  keepEveryMs?: number;
};
type ToTalk = Extract<Todo, { do: "talk" }>;
type Role = "gather" | "check" | "write";
const ROLE: Partial<Record<RunPart, Role>> = {
  ...{ quick: "gather", gather: "gather", repair: "gather" },
  ...{ check: "check", recheck: "check", write: "write" },
};

/**
 * Works on a run until it ends, waits or is somebody else's. What went wrong and was not foreseen is thrown: then nobody
 * says a word for the run any more, and after its lease another take goes on where its steps stand.
 */
export async function workRun(r: Runs, run: TakenRun): Promise<void> {
  const { db } = r;
  // Stopped by a person or taken by another runner: a call on its way is broken off, and its money still counts.
  const lost = new AbortController();
  const cut = AbortSignal.any([r.cut, lost.signal]);
  const timer = setInterval(() => {
    // A database that doesn't answer once is no reason to stop. The lease holds longer than one word.
    db.keepRun(run, LEASE_SECONDS).then(
      (mine) => {
        if (!mine) lost.abort();
      },
      () => {},
    );
  }, r.keepEveryMs ?? KEEP_EVERY_MS);
  try {
    await goOn({ ...r, cut }, run);
  } finally {
    clearInterval(timer);
  }
  await db.saveTally(run, tallyOf(await db.stepsSaid(run), await db.claimsOfRun(run)));
}

async function goOn(r: Runs, run: TakenRun): Promise<void> {
  const { db, config } = r;
  for (;;) {
    const c = await db.runCase(run);
    if (c === null) return;
    const steps = await db.stepsSaid(run);
    const todo = whatNext(run.goal, c, steps, config.checkClaims);
    const due = gateDue(run.goal, c, steps, todo);
    if (due) await db.gate(run, due);
    else if (todo.do === "door") await db.door(run);
    else if (todo.do === "end") await db.endRun(run, todo.end);
    else if (todo.do === "finish") await db.finishRun(run);
    else if ((await converse(r, await talkOf(r, run, c, steps, todo))) === "left") return;
  }
}

/** The talk that is due: who holds it, with which model, on what order, and what they may use. */
async function talkOf(
  r: Runs,
  run: TakenRun,
  c: RunCase,
  steps: readonly StepSaid[],
  { part, talk, about }: ToTalk,
): Promise<Talking> {
  const { db, config, clock } = r;
  const role = ROLE[part];
  const agent = agentOf(c, part);
  if (!role || !agent) throw new Error(`nobody of the team does the part "${part}"`);
  const model = run.setup.models[role];
  const author: Author = {
    ...{ case: c.address ?? c.name, by: { agent: agent.key, model }, clock },
  };
  const { team } = c.version;
  const deep = run.goal === "card" ? "quick" : run.setup.depth;
  const system = systemOf(c, agent.instructions, deep, role);
  const base = {
    ...{ run, part, talk, who: `agent:${agent.key}`, model, effort: config.effort[role] },
  };
  const absentNeeds = config.absentNeedsChars;

  if (role === "write")
    return {
      ...{ ...base, web: null, lookups: 0 },
      work: linesWork({ ...author, version: c.version, claims: c.claims }),
      order: () => ({ system, text: writeOrder(c), knows: [] }),
    };

  const web: Web = {
    reader: r.reader,
    // A run opens no site before somebody read its terms, the brand's own neither. The customer's own is theirs to give.
    doors: {
      ...(await db.doors(run.caseId, config.terms.days)),
      own: c.customer.site === null ? [] : [c.customer.site],
    },
    ...{ brand: { names: [c.name, ...c.otherNames], address: c.address }, customer: c.customer },
    searchPages: team.search_pages ?? [],
    ...{ searchKey: r.searchKey, ...(r.fetch ? { fetch: r.fetch } : {}) },
  };
  if (role === "check") {
    const claims = c.claims.filter((k) => about?.includes(k.no));
    // A conclusion is held against the claims under it. It has no page, so there is nothing to look up.
    const isInside = claims.every((k) => k.mark === "guess");
    const lookups = isInside ? 0 : config.checkLookups;
    return {
      ...{
        ...base,
        web: isInside ? null : web,
        lookups,
        work: checksWork({ ...author, claims, absentNeeds }),
      },
      order: () => ({ system, ...checkOrder(c, claims, lookups), about: claims.map((k) => k.no) }),
    };
  }

  const mine = steps.filter((s) => s.talk === RESEARCH);
  const back = part === "repair" ? toRepair(c) : null;
  const isQuick = part === "quick";
  const depth = isQuick ? "quick" : run.setup.depth;
  const sentBack =
    part === "gather" && steps.some((s) => (s.message as Said | null)?.again === part);
  const lookups = isQuick
    ? Math.min(team.limits.lookups.quick, run.setup.lookups)
    : back || sentBack
      ? usedBefore(mine, part) + config.repairLookups
      : run.setup.lookups;
  const fallen = new Set(toRepair(c).claims.map((k) => k.no));
  const stands = live(c).filter((k) => !fallen.has(k.no) && (isPerson(k.who) || k.grounded));
  const work = claimsWork({
    ...{ ...author, stage: isQuick ? "card" : "file", depth, version: c.version, mode: c.mode },
    before: new Map(live(c).map((k) => [k.no, k])),
    has: new Set(stands.map((k) => k.question)),
    said: new Set(
      answersNow(c)
        .filter((a) => a.said !== "unknown" && !a.claims.some((no) => fallen.has(no)))
        .map((a) => a.key),
    ),
    ...(back
      ? {
          only: {
            questions: new Set(back.questions),
            answers: new Set(back.answers.map((a) => a.key)),
          },
        }
      : {}),
    people: peopleIn(
      c.claims.map((k) => ({ ...k, about_person: k.aboutPerson })),
      team,
    ),
    company: [c.name, ...c.otherNames],
    words: async (p) => (await db.pageWords(run, p.id)) ?? [],
    absentNeeds,
  });
  const known = c.address === null ? [] : [c.address];
  return {
    ...{ ...base, web, lookups, work, about: c.address },
    order: () => ({
      ...{ system, knows: known },
      text: isQuick
        ? quickOrder(c, lookups)
        : back
          ? repairOrder(c, back, config.repairLookups)
          : gatherOrder(c, { depth, lookups, goesOn: mine.length > 0, sentBack }),
    }),
  };
}

/** How often the researcher had looked something up when this part was ordered, or until now. */
function usedBefore(mine: readonly StepSaid[], part: RunPart): number {
  const orders = mine.filter((s) => s.part === part && s.kind === "order");
  // An order that is carried out already is the one before: the new one is not written yet.
  const last = orders.at(-1);
  const isDone = mine.some(
    (s) => last && s.n > last.n && s.part === part && (s.message as Said | null)?.done === true,
  );
  const at = last && !isDone ? mine.indexOf(last) : -1;
  return readTalk(at < 0 ? mine : mine.slice(0, at)).lookups;
}
