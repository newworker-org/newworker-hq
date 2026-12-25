// A case of the invented supplier team as a run reads it, for the tests of src/case-run. A test changes what it is about.

import type { RunCase, RunClaim, StepSaid } from "../../src/data/customer/index.js";
import { version } from "../customer/sample.js";

export const SITE = "https://ornek-ambalaj.example";
export const claim = (no: number, more: Partial<RunClaim> = {}): RunClaim => ({
  ...{ no, id: `id-${no}`, question: "owner", mark: "sourced", who: "agent:researcher" },
  ...{ verdict: null, saw: null, erased: false, place: "stands", current: true, grounded: true },
  ...{ value: null, aboutPerson: null, words: "", text: `Cümle ${no}.`, absent: false },
  ...{ event: null, happenedOn: null, address: `${SITE}/${no}`, title: `Sayfa ${no}`, day: null },
  ...{ quote: `söz ${no}`, basis: null, lookedAt: null, searched: null, restsOn: [], mine: true },
  profileLines: [],
  ...more,
});
export const guess = (no: number, restsOn: number[], more: Partial<RunClaim> = {}) =>
  claim(no, {
    ...{ mark: "guess", address: null, title: null, quote: null, basis: "Öyle duruyor.", restsOn },
    ...more,
  });
/** A line of the writer of this run. */
export const line = (no: number, restsOn: number[], more: Partial<RunClaim> = {}) =>
  guess(no, restsOn, { question: "reading_idea", who: "agent:writer", ...more });
export const runCase = (more: Partial<RunCase> = {}): RunCase => ({
  ...{ name: "Örnek Ambalaj", address: SITE, otherNames: [], fields: {}, mode: "list" },
  ...{ today: "2026-12-25", state: "reading", kind: "working", asks: null },
  ...{ customer: { names: ["Örnek Mutfak"], site: "https://ornek-mutfak.example" } },
  version: version(),
  ...{ claims: [], answers: [], ...more },
});

type Step = Partial<StepSaid> & Pick<StepSaid, "part" | "kind">;
/** Steps as the database gives them, numbered. */
export const steps = (...list: Step[]): StepSaid[] =>
  list.map((s, i) => ({
    ...{ n: i + 1, talk: null, state: "ok", pageId: null, message: null },
    ...{ at: "2026-12-25T10:00:00+00:00", ...s },
  }));
export const DOOR: Step = { part: "door", kind: "note", message: { done: true } };
/** An order that was carried out. "about": the claims of a check. */
export const did = (part: StepSaid["part"], talk: number, about?: number[]): Step[] => [
  { part, talk, kind: "order", message: { text: "", ...(about ? { about } : {}) } },
  { part, talk, kind: "hand_in", message: { done: true } },
];
