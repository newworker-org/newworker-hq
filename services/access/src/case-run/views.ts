// The three talks that think beside the findings: the case against, the ideas, and the attack on them (docs/case-run.md,
// "The other view and the ideas"). None has the web. Each gets the claims that stand, without a person's name, and none is
// told the points, the line or where the case goes. Code refuses what rests on nothing. Pure.

import { z } from "zod";
import type { ReadingFile, VersionFile } from "../customer/forms.js";
import { readingFaults } from "../customer/reading.js";
import {
  type Against,
  against,
  againstFaults,
  type Ground,
  type Idea,
  idea,
  ideaFaults,
  judged,
  turnedDown,
  type VerdictOn,
  verdictOn,
} from "../customer/views.js";
import type { StepSaid } from "../data/customer/index.js";
import type { AgainstFile, IdeasFile } from "../data/customer/views.js";
import type { Said } from "./talk.js";
import {
  type Author,
  bare,
  type Handed,
  handIn,
  type Known,
  unreadable,
  type Work,
  why,
  workOf,
} from "./work.js";

export type ViewJob = Author & { version: VersionFile; claims: readonly Ground[] };
/** So often a hand-in comes back. After that the run goes on without it: a view is worth no lost file. */
const TRIES = 2;
const sentBack = (talk: Known, faults: readonly string[]): Handed =>
  talk.refused.filter((r) => r === "view").length >= TRIES
    ? { said: { text: `Not taken, and left out:\n${list(faults)}`, refused: ["view"] }, file: null }
    : { said: { text: `Nothing was taken:\n${list(faults)}`, refused: ["view"], failed: true } };
const list = (faults: readonly string[]) => faults.map((f) => `- ${f}`).join("\n");

// ---------- the case against ----------
export function againstWork(job: ViewJob): Work {
  const { team } = job.version;
  const { brief } = team.front ?? {};
  async function take(input: unknown, talk: Known): Promise<Handed> {
    const read = against.safeParse(bare(input));
    if (!read.success)
      return talk.refused.length >= TRIES ? sentBack(talk, [why(read.error)]) : badly(read.error);
    const view: Against = read.data;
    const fileOf = (lines: ReadingFile["lines"]): ReadingFile => ({
      ...{ format: "reading/1", case: job.case, by: job.by, work: workOf(talk, job.clock), lines },
    });
    const { text, because, claims } = view.case_against;
    const first = { about: brief?.against ?? "", text, because, claims, profile: [] };
    const faults = [
      ...againstFaults(view, job.claims, team),
      ...readingFaults(fileOf([first]), job.version, job.claims),
    ];
    if (faults.length > 0) return sentBack(talk, [...new Set(faults)]);
    const { ask, where } = view.would_change;
    const second = { about: brief?.unknown ?? "", text: ask, because: where, claims, profile: [] };
    const isTold =
      brief?.unknown !== undefined &&
      readingFaults(fileOf([second]), job.version, job.claims).length === 0;
    const reading = fileOf(isTold ? [first, second] : [first]);
    const file: AgainstFile = { format: "against/1", by: job.by, reading, view };
    return { said: { text: "Taken.", took: view }, file };
  }
  return {
    tool: handIn(
      "Hands in your case against, whole and once. Claims are numbers of your list. Write no person's name: say what they do there.",
      against,
    ),
    take,
    still: () => "Your case against is not handed in yet.",
  };
}
const badly = (error: z.ZodError): Handed => {
  const { said } = unreadable(error);
  return { said: { ...said, refused: ["view"] } };
};

// ---------- the ideas ----------
/** The ideas this run was handed, each once. */
export const ideasSaid = (steps: readonly StepSaid[]): Idea[] =>
  steps
    .filter((s) => s.part === "ideas" && s.kind === "hand_in")
    .flatMap(
      (s) => ((s.message as Said | null)?.took as { ideas?: Idea[] } | undefined)?.ideas ?? [],
    );

export function ideasWork(job: ViewJob, wanted: number): Work {
  const whole = z.strictObject({ ideas: z.array(idea).min(1).max(wanted) });
  const piece = z.strictObject({ ideas: z.array(z.unknown()).min(1) });
  const before = (talk: Known) => (talk.took as { ideas: Idea[] }[]).flatMap((t) => t.ideas);
  async function take(input: unknown, talk: Known): Promise<Handed> {
    const read = piece.safeParse(bare(input));
    if (!read.success)
      return talk.refused.length >= TRIES ? sentBack(talk, [why(read.error)]) : badly(read.error);
    const room = wanted - before(talk).length;
    const ideas: Idea[] = [];
    const faults: string[] = [];
    for (const [n, raw] of read.data.ideas.entries()) {
      const i = idea.safeParse(raw);
      const found = i.success ? ideaFaults(i.data, job.claims, job.version.team) : [why(i.error)];
      if (found.length > 0 || !i.success) faults.push(`idea ${n + 1}: ${found.join("; ")}`);
      else if (ideas.length < room) ideas.push(i.data);
    }
    const isEnd = faults.length === 0 || room <= ideas.length || talk.refused.includes("view");
    const text = [
      ideas.length > 0 ? `Taken: ${ideas.length}.` : "Nothing was taken.",
      ...(faults.length > 0 ? [`Not taken:\n${list(faults)}`] : []),
      ...(isEnd ? [] : ["Hand those in again, better."]),
    ].join("\n");
    return {
      said: {
        ...{ text, ...(ideas.length > 0 ? { took: { ideas } } : {}) },
        ...(faults.length > 0 ? { refused: ["view"] } : {}),
      },
      ...(isEnd ? { file: null } : {}),
    };
  }
  return {
    tool: handIn(
      `Hands in your ideas, all in one call: ${wanted} different ones. Claims are numbers of your list. Write no person's name.`,
      whole,
    ),
    take,
    still: (talk) => `Ideas so far: ${before(talk).length} of ${wanted}.`,
  };
}

// ---------- the attack ----------
export function attackWork(
  job: ViewJob,
  ideas: readonly (Idea & { no: number })[],
  most: number,
): Work {
  const whole = z.strictObject({ verdicts: z.array(verdictOn).min(1).max(ideas.length) });
  const piece = z.strictObject({ verdicts: z.array(z.unknown()).default([]) });
  async function take(input: unknown, talk: Known): Promise<Handed> {
    const read = piece.safeParse(bare(input));
    if (!read.success) return badly(read.error);
    const all = new Map(
      (talk.took as { verdicts: VerdictOn[] }[]).flatMap((t) =>
        t.verdicts.map((v) => [v.idea, v] as const),
      ),
    );
    const verdicts: VerdictOn[] = [];
    const faults: string[] = [];
    for (const [n, raw] of read.data.verdicts.entries()) {
      const v = verdictOn.safeParse(raw);
      const fault = !v.success
        ? why(v.error)
        : !ideas.some((i) => i.no === v.data.idea)
          ? `there is no idea ${v.data.idea}`
          : !v.data.keep && v.data.fell_at === undefined
            ? "one that falls needs fell_at"
            : null;
      if (fault !== null || !v.success) faults.push(`verdict ${n + 1}: ${fault}`);
      else {
        verdicts.push(v.data);
        all.set(v.data.idea, v.data);
      }
    }
    // Code turned some down by itself, and nobody was asked about those.
    const { claims, version } = job;
    const open = ideas
      .filter((i) => !all.has(i.no) && turnedDown(i, claims, version.team) === null)
      .map((i) => i.no);
    if (open.length > 0) faults.push(`no verdict yet for idea ${open.join(", ")}`);
    const said = {
      ...(verdicts.length > 0 ? { took: { verdicts } } : {}),
      ...(faults.length > 0 ? { refused: ["view"] } : {}),
    };
    if (faults.length > 0 && !talk.refused.includes("view"))
      return { said: { ...said, text: `Not finished:\n${list(faults)}` } };
    const file: IdeasFile = {
      ...{ format: "attack/1", by: job.by },
      ideas: judged(ideas, [...all.values()], { most, claims, team: version.team }),
    };
    const kept = file.ideas
      .filter((i) => i.place !== null)
      .toSorted((a, b) => (a.place ?? 0) - (b.place ?? 0))
      .map((i) => i.no);
    return { said: { ...said, text: "Taken.", kept }, file };
  }
  return {
    tool: handIn(
      `Hands in one verdict for each idea, all in one call. Keep ${most} at most. Fewer is a good answer, and none is one too.`,
      whole,
    ),
    take,
    still: () => "Your verdicts are not handed in yet.",
  };
}
