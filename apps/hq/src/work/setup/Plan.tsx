// The plan of a start, always in sight: on whom, through which stages and gates, where it stops for a person, how long,
// how much, and what differs from the team's settings. It is the service's own sum, nothing is counted here.

import type { WorkPlan } from "@hq/contracts";
import { type ReactNode, useState } from "react";
import { BareButton } from "../../ui/parts/Bare.js";
import { LoadLine } from "../../ui/parts/Busy.js";
import { Logo } from "../kit/Face.js";
import { Word } from "../kit/Say.js";
import { lasted, usd } from "../say.js";
import type { Gate } from "./patch.js";
import { isOut } from "./Scope.js";

const range = (low: number, high: number, say: (n: number) => string) =>
  say(low) === say(high) ? say(high) : `${say(low)}–${say(high)}`;
/** A team without finished runs knows neither: then the limit is all there is to say. */
export const costOf = ({ costUsd: { low, high } }: WorkPlan) =>
  low === 0 && high > 0 ? `en çok ${usd(high)}` : range(low, high, usd).replace(" $–", "–");
export const timeOf = ({ minutes: { low, high } }: WorkPlan) =>
  high === 0
    ? "Henüz bilinmiyor"
    : high < 60
      ? range(low, high, (n) => `${n} dk`).replace(" dk–", "–")
      : range(low, high, (n) => lasted(n * 60_000));

type Step = WorkPlan["stages"][number];
/** The gates of the plan under the stage they stand behind. The settings say which line of the plan is a gate. */
export function stepsOf(stages: Step[], gates: Gate[]) {
  const steps: { stage: Step; gates: Gate[] }[] = [];
  for (const line of stages) {
    const last = steps.at(-1);
    const gate = gates.find((one) => one.name === line.name && one.after === last?.stage.name);
    if (last && gate && !last.gates.includes(gate)) last.gates.push(gate);
    else steps.push({ stage: line, gates: [] });
  }
  return steps;
}
const asksOf = (gate: Gate) =>
  gate.locked
    ? null
    : gate.onPass === "ask"
      ? "Her zaman sorar"
      : gate.onFail === "ask"
        ? "Koşul tutmazsa sorar"
        : null;

const FACES = 3;

export function PlanBody({
  plan,
  empty,
  words,
  gates,
  onGate,
}: {
  plan: WorkPlan;
  /** Nobody is chosen yet: what one start costs cannot be said. */
  empty: boolean;
  words: { case: string; cases: string };
  /** As this start has them. */
  gates: Gate[];
  /** Shows where the gates are set. */
  onGate: () => void;
}) {
  const going = plan.cases.filter((one) => !isOut(one));
  const later = `${words.case} seçilince`;
  return (
    <div className="grid gap-4">
      {plan.notes
        .filter((note) => note.kind === "stops")
        .map((note) => (
          <p key={note.text}>
            <Word tone={empty ? "plain" : "bad"}>{note.text}</Word>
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
        {plan.monthLeftUsd !== null && <Fact name="Bu ay kalan">{usd(plan.monthLeftUsd)}</Fact>}
        <Fact name="Soru ve yer">
          {plan.questions} soru, {plan.places} yer
        </Fact>
      </Facts>
      <ol aria-label="Aşamalar" className="-mx-4 border-y border-grey-2">
        {stepsOf(plan.stages, gates).map(({ stage, gates: behind }) => (
          <li
            key={stage.name}
            className="flex items-baseline gap-4 border-b border-grey-2 px-4 py-0.5 last:border-b-0"
          >
            <span className="flex-1 text-paper" title={stage.line}>
              {stage.name}
            </span>
            <span className="flex min-w-0 flex-wrap items-baseline justify-end gap-x-3 text-right">
              {behind.map((gate) => {
                const asks = asksOf(gate);
                return (
                  <BareButton
                    key={gate.key}
                    label={`${gate.name} kapısını aç`}
                    onPress={onGate}
                    className={`text-right hov:text-paper ${asks ? "text-paper" : "text-grey-5"}`}
                  >
                    {gate.name}
                    {asks && `, ${asks.toLocaleLowerCase("tr")}`}
                  </BareButton>
                );
              })}
              {stage.asks && <span className="text-paper">Size sorar</span>}
            </span>
          </li>
        ))}
      </ol>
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

const FEW = 4;
/** What one must have read before the press, so it stands right above the button: what may be spent, what differs from the
 * team's settings, and what the service warns of. */
export function Before({ plan }: { plan: WorkPlan }) {
  const [all, setAll] = useState(false);
  const warned = plan.notes.filter((note) => note.kind === "warns");
  const shown = all ? plan.changes : plan.changes.slice(0, FEW);
  return (
    <div className="grid gap-2">
      <Facts>
        <Fact name="En çok harcayacağı">{usd(plan.limitUsd)}</Fact>
      </Facts>
      {plan.changes.length > 0 && (
        <div className="grid justify-items-start gap-0.5">
          <h3 className="lbl-plain font-normal text-grey-5">Bu çalışmada farklı</h3>
          <ul className="grid gap-0.5 text-paper">
            {shown.map((change) => (
              <li key={change}>{change}</li>
            ))}
          </ul>
          {!all && plan.changes.length > FEW && (
            <BareButton
              onPress={() => setAll(true)}
              className="text-grey-6 underline underline-offset-4 hov:text-paper"
            >
              {plan.changes.length - FEW} değişiklik daha
            </BareButton>
          )}
        </div>
      )}
      {warned.map((note) => (
        <p key={note.text} className="text-paper">
          {note.text}
        </p>
      ))}
    </div>
  );
}

/** At the foot of the page there is room for one line only. */
export const planLine = (plan: WorkPlan, empty: boolean, words: { case: string }) =>
  empty
    ? `Henüz ${words.case.toLocaleLowerCase("tr")} seçilmedi`
    : [
        timeOf(plan),
        costOf(plan),
        `sınır ${usd(plan.limitUsd)}`,
        ...(plan.changes.length > 0 ? [`${plan.changes.length} değişiklik`] : []),
      ].join(", ");

/** The line that says the plan is being asked again. */
export const Renewing = ({ on }: { on: boolean }) =>
  on ? (
    <span className="relative block h-0">
      <span className="sr-only">Plan yenileniyor</span>
      <LoadLine />
    </span>
  ) : null;
