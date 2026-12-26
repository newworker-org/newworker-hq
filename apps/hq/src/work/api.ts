// What the workspace asks the service (docs/contracts/workspace.md). Every answer is checked against its shape. The
// company is never named: the service knows it from the sign-in.

import {
  type WorkAnswer,
  workApprovals,
  workCase,
  workCaseClaims,
  workCasePlaces,
  workCaseQuestions,
  workCaseScore,
  workCases,
  workCatalogue,
  workConnections,
  workFrame,
  workHome,
  workLog,
  workMemory,
  workOutputs,
  workPeople,
  workPerformance,
  workReport,
  workRun,
  workRunRow,
  workRunSteps,
  workSettings,
  workSetup,
  workSystem,
  workTeam,
  workUsage,
} from "@hq/contracts";
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { ApiFailure, ask } from "../api/client.js";
import type { Search } from "./go.js";

const KEY = "work";
/** One question to the service: its name in the memory of the page is its path. */
export const read = <T>(shape: z.ZodType<T>, path: string, every?: number) =>
  queryOptions({
    queryKey: [KEY, path],
    queryFn: ({ signal }) => ask(shape, `/work/${path}`, undefined, signal),
    refetchInterval: every,
  });
const asked = (path: string, search: Search) => {
  const words = Object.entries(search).filter(([, v]) => v) as string[][];
  return words.length > 0 ? `${path}?${new URLSearchParams(words)}` : path;
};

/** While something runs, the page asks again this often. */
const LIVE_MS = 5000;

export const runsReply = z.object({ rows: z.array(workRunRow), total: z.number() });
export const frameQuery = read(workFrame, "frame", 30_000);
export const homeQuery = read(workHome, "home", 30_000);
export const approvalsQuery = read(workApprovals, "approvals");
export const teamQuery = (team: string) => read(workTeam, `teams/${team}`, LIVE_MS * 2);
export const casesQuery = (team: string, search: Search = {}) =>
  read(workCases, asked(`teams/${team}/cases`, search));
export const caseQuery = (team: string, no: number) => read(workCase, `teams/${team}/cases/${no}`);
export const claimsQuery = (team: string, no: number) =>
  read(workCaseClaims, `teams/${team}/cases/${no}/claims`);
export const scoreQuery = (team: string, no: number) =>
  read(workCaseScore, `teams/${team}/cases/${no}/score`);
export const questionsQuery = (team: string, no: number) =>
  read(workCaseQuestions, `teams/${team}/cases/${no}/questions`);
export const placesQuery = (team: string, no: number) =>
  read(workCasePlaces, `teams/${team}/cases/${no}/places`);
export const caseLogQuery = (team: string, no: number) =>
  read(workLog, `teams/${team}/cases/${no}/log`);
export const reportQuery = (team: string, no: number) =>
  read(workReport, `teams/${team}/cases/${no}/report`);
export const runsQuery = (team: string, search: Search = {}) =>
  read(runsReply, asked(`teams/${team}/runs`, search), LIVE_MS * 2);
export const runQuery = (team: string, id: string) =>
  read(workRun, `teams/${team}/runs/${id}`, LIVE_MS);
export const stepsQuery = (team: string, id: string, stage: string) =>
  read(workRunSteps, asked(`teams/${team}/runs/${id}/steps`, { stage }));
export const outputsQuery = (team: string) => read(workOutputs, `teams/${team}/outputs`);
export const performanceQuery = (team: string) =>
  read(workPerformance, `teams/${team}/performance`);
export const settingsQuery = (team: string) => read(workSettings, `teams/${team}/settings`);
export const logQuery = (search: Search = {}) => read(workLog, asked("log", search));
export const memoryQuery = (search: Search = {}) => read(workMemory, asked("memory", search));
export const systemQuery = read(workSystem, "system");
export const catalogueQuery = read(workCatalogue, "catalogue");
export const usageQuery = read(workUsage, "usage");
export const peopleQuery = read(workPeople, "people");
export const connectionsQuery = read(workConnections, "connections");
export const setupQuery = read(workSetup, "setup");

/** The refusal's own word, or "no_answer". */
export const refusalOf = (error: unknown): string =>
  error instanceof ApiFailure ? (error.said?.error ?? error.code) : "no_answer";

/** The service's own sentence on why it said no, where it sent one. */
export const sentenceIn = (error: unknown): string | undefined =>
  error instanceof ApiFailure ? error.said?.line : undefined;

/**
 * One order to the service. After it, everything the workspace has read is read again: an answer moves the counts of
 * the menu, a case, a run and the log at once.
 */
export function useSend<In, Out>(
  shape: z.ZodType<Out>,
  path: (sent: In) => string,
  method: "POST" | "PUT" | "DELETE" = "POST",
  body: (sent: In) => unknown = (sent) => sent,
) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: (sent: In) => ask(shape, `/work/${path(sent)}`, { method, body: body(sent) }),
    onSuccess: () => queries.invalidateQueries({ queryKey: [KEY] }),
  });
}
/** An answer to something that waits. */
export const useAnswer = () =>
  useSend<{ id: string; answer: WorkAnswer }, z.infer<typeof workApprovals>>(
    workApprovals,
    ({ id }) => `approvals/${encodeURIComponent(id)}`,
    "POST",
    ({ answer }) => answer,
  );
