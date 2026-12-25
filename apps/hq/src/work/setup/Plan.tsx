// The plan of a start, always in sight: on whom, through which stages and gates, where it stops for a person, how long,
// how much, and what differs from the team's settings. It is the service's own sum, nothing is counted here.

import type { WorkPlan } from "@hq/contracts";
import type { ReactNode } from "react";
import { LoadLine } from "../../ui/parts/Busy.js";
import { Logo } from "../kit/Face.js";
import { Word } from "../kit/Say.js";
import { lasted, usd } from "../say.js";
import { isOut } from "./Scope.js";

const range = (low: number, high: number, say: (n: number) => string) =>
  say(low) === say(high) ? say(high) : `${say(low)} ile ${say(high)}`;
export const costOf = ({ costUsd: { low, high } }: WorkPlan) =>
  range(low, high, usd).replace(" $ ile", " ile");
export const timeOf = ({ minutes: { low, high } }: WorkPlan) =>
  high < 60
    ? range(low, high, (n) => `${n} dk`).replace(" dk ile", " ile")
    : range(low, high, (n) => lasted(n * 60_000));

const FACES = 3;

export function PlanBody({
  plan,
  empty,
  words,
}: {
  plan: WorkPlan;
  /** Nobody is chosen yet: what one start costs cannot be said. */
  empty: boolean;
  words: { case: string; cases: string };
}) {
  const going = plan.cases.filter((one) => !isOut(one));
  const later = `${words.case} seçilince`;
  return (
    <div className="grid gap-4">
      {plan.notes.map((note) => (
        <p key={note.text}>
          <Word tone={note.kind === "stops" && !empty ? "bad" : "plain"}>{note.text}</Word>
        </p>
      ))}
      {going.length > 0 && (
        <ul className="grid gap-2">
          {going.slice(0, FACES).map((one) => (
            <li key={one.name} className="flex min-w-0 items-center gap-3">
              <Logo face={one.about ?? { name: one.name, logo: null }} />
              <span className="truncate text-paper">{one.name}</span>
            </li>
          ))}
          {going.length > FACES && (
            <li className="text-grey-5">
              ve {going.length - FACES} {words.case.toLocaleLowerCase("tr")} daha
            </li>
          )}
        </ul>
      )}
      <Facts>
        <Fact name="Süre">{empty ? later : timeOf(plan)}</Fact>
        <Fact name="Maliyet">{empty ? later : costOf(plan)}</Fact>
        <Fact name="Çalışma sınırı">{usd(plan.limitUsd)}</Fact>
      </Facts>
      <ol aria-label="Aşamalar" className="-mx-4 border-y border-grey-2">
        {plan.stages.map((stage) => (
          <li key={stage.name} className="border-b border-grey-2 px-4 py-1.5 last:border-b-0">
            <span className="flex items-baseline justify-between gap-3">
              <span className="flex-none text-paper">{stage.name}</span>
              {/* Where it stops for a person takes a line of its own. */}
              {stage.asks ? (
                <span className="flex-none text-paper">Size sorar</span>
              ) : (
                <span className="truncate text-grey-5" title={stage.line}>
                  {stage.line}
                </span>
              )}
            </span>
            {stage.asks && <span className="block text-grey-5">{stage.line}</span>}
          </li>
        ))}
      </ol>
      <Facts>
        {plan.monthLeftUsd !== null && <Fact name="Bu ay kalan">{usd(plan.monthLeftUsd)}</Fact>}
        <Fact name="Soru ve yer">
          {plan.questions} soru, {plan.places} yer
        </Fact>
      </Facts>
      {plan.changes.length > 0 && (
        <div className="grid gap-1">
          <h3 className="font-medium">Bu çalışmada farklı</h3>
          <ul className="grid gap-1 text-grey-6">
            {plan.changes.map((change) => (
              <li key={change}>{change}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const Facts = ({ children }: { children: ReactNode }) => (
  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">{children}</dl>
);
const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <>
    <dt className="text-grey-5">{name}</dt>
    <dd className="text-right text-paper tabular-nums">{children}</dd>
  </>
);

/** What the start does first, in one line. */
export const firstOf = (plan: WorkPlan) => {
  const first = plan.stages[0];
  return first ? `İlk aşama: ${first.name}. ${first.line}` : "";
};

/** At the foot of the page there is room for one line only. */
export const planLine = (plan: WorkPlan, empty: boolean, words: { case: string }) =>
  empty
    ? `Henüz ${words.case.toLocaleLowerCase("tr")} seçilmedi`
    : `${timeOf(plan)}, ${costOf(plan)}`;

/** The line that says the plan is being asked again. */
export const Renewing = ({ on }: { on: boolean }) =>
  on ? (
    <span className="relative block h-0">
      <span className="sr-only">Plan yenileniyor</span>
      <LoadLine />
    </span>
  ) : null;
