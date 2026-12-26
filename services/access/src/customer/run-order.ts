// An order for a run as somebody typed it, on a command line (src/cli/customer.ts) or in a form (src/routes/cases.ts): read
// once, refused in the same words, and said back before anything is paid. Ids, keys and numbers only, so the lines may
// stand in a public log. Pure.

import type { NewRun, RunPlan, RunSetup, RunStands } from "../data/customer/index.js";
import { DEPTHS } from "./forms.js";

/** What this HQ can start (config/models.yaml, config/case-run.yaml). */
export type RunOffer = {
  /** Which model does which part, by the name of the set-up. */
  setups: Readonly<Record<string, RunSetup["models"]>>;
  /** The day of the price of a search. */
  searchPriced: string;
  /** The highest limit one order may ask for, in dollars. */
  limitUsdMost: number;
  /** So many days what was said in a run is kept (config/pages.yaml). */
  wordsDays?: number;
};
/** The words of an order. Left out: a run to the finished file, at the usual depth, with the team's own lookups. */
export type TypedOrder = Partial<
  Record<"setup" | "limit" | "depth" | "lookups" | "goal", string | undefined>
>;
export const GOALS = ["card", "file"] as const;

/** Typed wrong: which word of the order, and what it may be. */
export class Mistyped extends Error {
  constructor(
    readonly field: string,
    readonly says: string,
  ) {
    super(`${field} ${says}`);
  }
}

export function orderOf(t: TypedOrder, offer: RunOffer): Omit<NewRun, "caseId" | "who"> {
  const models = Object.hasOwn(offer.setups, t.setup ?? "") ? offer.setups[t.setup ?? ""] : null;
  if (!models) throw new Mistyped("setup", `is one of ${Object.keys(offer.setups).join(", ")}`);
  if (t.lookups !== undefined && !/^[1-9]\d{0,2}$/.test(t.lookups))
    throw new Mistyped("lookups", "is a number from 1 to 999");
  return {
    ...{ models, searchPriced: offer.searchPriced },
    goal: oneOf("goal", GOALS, t.goal ?? "file"),
    depth: oneOf("depth", DEPTHS, t.depth ?? "standard"),
    limitUsd: limitOf(t.limit, offer.limitUsdMost),
    ...(t.lookups === undefined ? {} : { lookups: Number(t.lookups) }),
  };
}
function oneOf<T extends string>(field: string, all: readonly T[], given: string): T {
  const one = all.find((x) => x === given);
  if (one === undefined) throw new Mistyped(field, `is one of ${all.join(", ")}`);
  return one;
}
/** Dollars, to ten thousandths: a call costs that little. */
export function limitOf(given = "", most: number): string {
  if (!/^\d{1,4}(\.\d{1,4})?$/.test(given) || Number(given) === 0 || Number(given) > most)
    throw new Mistyped(
      "limit",
      `is dollars, such as 4 or 2.50, and at most ${most} for one run (config/case-run.yaml)`,
    );
  return given;
}

/** What an order starts, before anything is paid. */
export function planned(
  setup: string,
  order: Pick<NewRun, "goal" | "limitUsd">,
  { mode, setup: s, cardEnds }: RunPlan,
): string[] {
  const { gather, check, write } = s.models;
  const priced = Object.entries(s.prices).map(([what, day]) => `${what} ${day}`);
  return [
    `set-up ${setup}, depth ${s.depth}: ${s.questions} questions, ${s.lookups} lookups, at most ${order.limitUsd} dollars`,
    `gathers ${gather}, checks ${check}, writes ${write}. Prices of ${priced.join(", ")}`,
    order.goal === "card"
      ? `mode ${mode}: only the quick look was ordered, so the run ends after it, without a file`
      : cardEnds === null
        ? `mode ${mode}: this case is past its quick look, so the run goes to the finished file`
        : cardEnds.length === 0
          ? `mode ${mode}: the run goes on to the finished file, whatever the quick look says. Only a stop rule ends it`
          : `mode ${mode}: the run ends after the quick look, without a file, when that says ${cardEnds.join(" or ")}. A stop rule ends it too`,
  ];
}

/** How a run stands, in one line. */
export function inWords(s: RunStands): string {
  const why = [s.reason, s.detail].filter((x) => x !== null).join(", ");
  const since = s.waitsSince ? ` since ${s.waitsSince}` : "";
  const minutes = s.seconds === null ? "" : `, ${Math.ceil(s.seconds / 60)} min`;
  return (
    `${s.state}${why ? `, ${why}` : ""}${since}. ` +
    `${s.calls} calls, ${s.lookups} lookups, ${dollars(s.usd)} of ${dollars(s.limitUsd)} dollars${minutes}`
  );
}
const dollars = (usd: string) => String(Math.round(Number(usd) * 10_000) / 10_000);
