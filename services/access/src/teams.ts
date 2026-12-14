// A team is a file, config/teams.yaml (docs/contracts/api.md, "Teams and their window (C6)"): its
// steps in flow order and the edges between them. This file checks it. It reads no file, so it
// runs on the Worker as well as on Node; the file is read in ./teams-file.ts (Node) or bundled (the Worker).

import { QUEUE_ITEM_KINDS, slug } from "@hq/contracts";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";
import { CONDITION_NAMES, isCondition } from "./work/team-runner.js";

const KEY = /^[a-z][a-z0-9-]{0,23}$/;
const STEP_ID = /^[a-z][a-z0-9-]{0,31}$/;
/** Contract line F7.3: the longest agent's name and step sentence the file may give a step. */
export const STEP_NAME_MAX = 40;
export const STEP_LINE_MAX = 120;

const stepSchema = z.strictObject({
  /** The step's place in the team's flow. Left out: the worker's name. */
  id: z.string().regex(STEP_ID).optional(),
  worker: z.string().regex(/^[a-z][a-z0-9-]{0,47}$/),
  /** A worker that has no card in workers/ yet. Any other unknown worker is refused. */
  planned: z.literal(true).optional(),
  /** A step the record service does, not a worker of the loop. It has no card here. */
  service: z.literal("record").optional(),
  /**
   * The step the work goes to next: always (a step id), or only when the condition holds. It points on, never
   * back or at itself: only `loop` goes back. Left out: the next step in the list; the last has none.
   */
  next: z
    .union([
      z.string().regex(STEP_ID),
      z.strictObject({ to: z.string().regex(STEP_ID), when: z.string().min(1) }),
    ])
    .optional(),
  /** Back to an earlier step, at most `limit` times. A number, or one number for each depth. */
  loop: z
    .strictObject({
      to: z.string().regex(STEP_ID),
      when: z.string().min(1),
      limit: z.union([
        z.number().int().positive(),
        z.strictObject({
          light: z.number().int().positive(),
          standard: z.number().int().positive(),
          deep: z.number().int().positive(),
        }),
      ]),
    })
    .optional(),
  /** On to another team when the condition holds. */
  branch: z.strictObject({ team: z.string().regex(KEY), when: z.string().min(1) }).optional(),
  /** A person decides here: one item in Bekleyen. */
  gate: z.strictObject({ item: z.string().min(1), label: z.string().min(1) }).optional(),
  /** Contract line F7.3: the agent's name on the team's road, in plain Turkish ("Okuyucu"). */
  name: z.string().trim().min(1).max(STEP_NAME_MAX).optional(),
  /** Contract line F7.3: one sentence, in plain Turkish, on what the step does in this team, for the lit node. */
  line: z.string().trim().min(1).max(STEP_LINE_MAX).optional(),
});

const teamSchema = z.strictObject({
  key: z.string().regex(KEY, "lower-case letters, digits and -, starting with a letter"),
  mark: z.string().regex(/^[A-Z]{2}$/, "two capital letters"),
  name: z.string().min(1),
  /** Contract list 6, A2-R1: one line on what the team does, in plain Turkish, for its card and page. */
  line: z.string().min(1).max(160).optional(),
  steps: z.array(stepSchema).min(1),
  starts_on: z.array(z.string().min(1)).min(1),
  /**
   * The Brains that have this team (ruling P34: each Brain owns its teams): `all`, or a list of Brain slugs. Left
   * out: our own Brain only (the Brain of kind `own`).
   */
  brains: z.union([z.literal("all"), z.array(slug).min(1)]).optional(),
  /**
   * A3.1: the team runner (src/work/team-runner.ts) moves its jobs from step to step by this file: its next, loop and
   * gate. Left out: its steps start each other by events (a card's starts_on), as before.
   */
  runner: z.literal(true).optional(),
});

export const teamsFileSchema = z.strictObject({
  teams: z.array(teamSchema).min(1),
  /**
   * After how many minutes with no move an open job is stuck, and "Tekrar dene" may put it back in line. A stand-in
   * until the loop is timed, the same as the app's STUCK_MINUTES. Read by stuckMinutesFromText.
   */
  stuck_minutes: z.number().int().positive().optional(),
});

export type TeamStep = z.infer<typeof stepSchema> & { id: string };
export type Team = Omit<z.infer<typeof teamSchema>, "steps"> & { steps: TeamStep[] };

/** The workers a team may name: those with a card in workers/. */
export type KnownWorkers = ReadonlySet<string>;

/** The two steps the record service does (services/record): reading files into text, and fetching pages. */
export const RECORD_SERVICE_WORKERS: readonly string[] = ["parser", "fetcher"];

function dup(values: string[], what: string): void {
  const seen = new Set<string>();
  for (const v of values) {
    if (seen.has(v)) throw new Error(`config/teams.yaml: ${what} "${v}" appears twice`);
    seen.add(v);
  }
}

/**
 * The file as text parsed by YAML, checked. A mistake throws with the file's name. `known` is the cards of
 * workers/; where there is no folder to read (the Worker), leave it out: the check against the cards has
 * then been made already, when the file was loaded by the build and by pnpm check.
 */
export function parseTeams(raw: unknown, known?: KnownWorkers): Team[] {
  const parsed = teamsFileSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`config/teams.yaml is not valid:\n${z.prettifyError(parsed.error)}`);
  }
  const file = parsed.data;
  dup(
    file.teams.map((t) => t.key),
    "team key",
  );
  dup(
    file.teams.map((t) => t.mark),
    "team mark",
  );
  const keys = new Set(file.teams.map((t) => t.key));

  return file.teams.map((team) => {
    const steps: TeamStep[] = team.steps.map((s) => ({ ...s, id: s.id ?? s.worker }));
    const where = `config/teams.yaml, team ${team.key}`;
    dup(
      steps.map((s) => s.id),
      `${where}: step`,
    );
    const position = new Map(steps.map((s, i) => [s.id, i]));
    for (const [i, s] of steps.entries()) {
      if (s.service !== undefined && !RECORD_SERVICE_WORKERS.includes(s.worker)) {
        throw new Error(
          `${where}: step ${s.id} is a record service step, but "${s.worker}" is not one of ${RECORD_SERVICE_WORKERS.join(", ")}`,
        );
      }
      if (s.gate !== undefined && !(QUEUE_ITEM_KINDS as readonly string[]).includes(s.gate.item)) {
        throw new Error(
          `${where}: step ${s.id} has a gate item "${s.gate.item}", which is not a Queue item kind (${QUEUE_ITEM_KINDS.join(", ")})`,
        );
      }
      if (known && s.service === undefined && s.planned !== true && !known.has(s.worker)) {
        throw new Error(
          `${where}: step ${s.id} names the worker "${s.worker}", which has no card in workers/ and is not marked planned: true`,
        );
      }
      if (known && s.planned === true && known.has(s.worker)) {
        throw new Error(
          `${where}: step ${s.id} is marked planned but "${s.worker}" has a card in workers/`,
        );
      }
      if (s.planned === true && s.service !== undefined) {
        throw new Error(`${where}: step ${s.id} is both planned and a record service step`);
      }
      if (s.next !== undefined) {
        const next = typeof s.next === "string" ? s.next : s.next.to;
        const at = position.get(next);
        if (at === undefined) {
          throw new Error(
            `${where}: step ${s.id} has next "${next}", which is not a step of the team`,
          );
        }
        if (at <= i) {
          throw new Error(
            `${where}: step ${s.id} has next "${next}", which is itself or an earlier step; only a loop goes back`,
          );
        }
      }
      if (s.loop !== undefined) {
        const to = position.get(s.loop.to);
        if (to === undefined) {
          throw new Error(
            `${where}: step ${s.id} loops to "${s.loop.to}", which is not a step of the team`,
          );
        }
        if (to > i)
          throw new Error(
            `${where}: step ${s.id} loops forward to "${s.loop.to}"; a loop goes back`,
          );
      }
      for (const when of [
        s.next !== undefined && typeof s.next !== "string" ? s.next.when : null,
        s.loop?.when ?? null,
        s.branch?.when ?? null,
      ]) {
        if (when !== null && !isCondition(when)) {
          throw new Error(
            `${where}: step ${s.id} names the condition "${when}", which is not one of ${CONDITION_NAMES.join(", ")}`,
          );
        }
      }
      if (team.runner === true && s.service !== undefined) {
        throw new Error(
          `${where}: step ${s.id} is a record service step, which the runner cannot start`,
        );
      }
      if (team.runner === true && s.branch !== undefined) {
        throw new Error(`${where}: step ${s.id} branches, which the runner does not do yet`);
      }
      if (s.branch !== undefined && (!keys.has(s.branch.team) || s.branch.team === team.key)) {
        throw new Error(
          `${where}: step ${s.id} branches to "${s.branch.team}", which is not another team of the file`,
        );
      }
    }
    if (team.runner === true) {
      // The runner finds a step by its worker: a worker is one step of the team.
      dup(
        steps.map((s) => s.worker),
        `${where}: worker`,
      );
    }
    return { ...team, steps };
  });
}

/** The file's text, parsed and checked. With `known`, against the cards of workers/ as well. */
export function teamsFromText(text: string, known?: KnownWorkers): Team[] {
  return parseTeams(load(text, { schema: CORE_SCHEMA }), known);
}

/** True when the Brain has the team: `brains: all`, its slug in the list, or (left out) it is our own Brain. */
export function teamOfBrain(team: Pick<Team, "brains">, brain: { slug: string; kind: string }) {
  if (team.brains === "all") return true;
  if (team.brains === undefined) return brain.kind === "own";
  return team.brains.includes(brain.slug);
}

/** config/teams.yaml's stuck_minutes from the file's text. The file must name it. */
export function stuckMinutesFromText(text: string): number {
  const parsed = teamsFileSchema.shape.stuck_minutes.safeParse(
    (load(text, { schema: CORE_SCHEMA }) as { stuck_minutes?: unknown } | null)?.stuck_minutes,
  );
  if (!parsed.success || parsed.data === undefined) {
    throw new Error("config/teams.yaml has no stuck_minutes (a whole number of minutes above 0)");
  }
  return parsed.data;
}

/**
 * S2.1. The teams by their first step: worker -> team key. A job is a team's when its first task's worker is the
 * team's first step (the rule of the team pause, 0053). A first step two teams share names the first of them.
 */
export function teamFirstsOf(teams: readonly Team[]): Record<string, string> {
  const firsts: Record<string, string> = {};
  for (const team of teams) {
    const first = team.steps[0]?.worker;
    if (first !== undefined && !(first in firsts)) firsts[first] = team.key;
  }
  return firsts;
}
