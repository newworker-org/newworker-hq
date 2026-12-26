// The open question of Onaylar: what is asked, why, what the team advises, the facts, and each answer with what it
// leads to. An answer that needs a reason, an amount or a sentence asks for it here, in place.

import type { WorkApproval } from "@hq/contracts";
import { ProductMark } from "../../hub/ProductName.js";
import { Button } from "../../ui/parts/Button.js";
import { L } from "../go.js";
import { GiveHere, useAnswering, useMayAnswer, whoAnswers } from "../kit/Answer.js";
import { Logo } from "../kit/Face.js";
import { Word } from "../kit/Say.js";
import { date, past, since } from "../say.js";
import { W } from "../words.js";
import { placeOf } from "./Approvals.js";

export function Question({ ask, onDone }: { ask: WorkApproval; onDone: () => void }) {
  const may = useMayAnswer(ask);
  const { press, busy, error, asked } = useAnswering(ask, onDone);
  const place = placeOf(ask);
  return (
    <article aria-label={ask.ask} className="border border-grey-2 bg-grey-1">
      <header className="flex items-center gap-3 border-b border-grey-2 px-5 py-3 max-rail:flex-wrap">
        {ask.about ? (
          <Logo face={ask.about} size="list" />
        ) : (
          <span className="grid size-8 flex-none place-items-center">
            <ProductMark product={ask.team.product} className="size-5" />
          </span>
        )}
        <span className="grid min-w-0 flex-1">
          <span className="truncate font-medium text-paper">
            {ask.about?.name ?? ask.team.name}
          </span>
          <span className="lbl-plain text-grey-5 max-rail:whitespace-normal">
            <Word tone={may ? "waits" : "quiet"}>{W.ask[ask.kind]}</Word> · {ask.team.name} ·{" "}
            {since(ask.since)}
            {ask.run ? ` · Çalışma ${ask.run.no}` : ""}
            {ask.owner ? ` · Sorumlu ${ask.owner}` : ""}
            {ask.due && (
              <span className={past(ask.due) ? "text-(--nw-late-word)" : ""}>
                {" "}
                · Son gün {date(ask.due)}
              </span>
            )}
          </span>
        </span>
        {place && (
          <L
            to={place.to}
            className="lbl-plain flex-none text-grey-6 underline underline-offset-4 hov:text-paper max-rail:w-full max-rail:pl-11"
          >
            {place.label}
          </L>
        )}
      </header>
      <div className="grid max-w-170 gap-3 px-5 py-4">
        <h2 className="text-head font-medium text-paper">{ask.ask}</h2>
        {ask.why && <p className="text-grey-6">{ask.why}</p>}
        {ask.advice && (
          <p className="text-paper">
            <span className="text-grey-5">Ekibin görüşü: </span>
            {ask.advice}
          </p>
        )}
        {ask.facts.length > 0 && (
          <dl className="grid grid-cols-[minmax(110px,max-content)_minmax(0,1fr)] gap-x-6 border-t border-grey-2">
            {ask.facts.map((fact) => (
              <div
                key={fact.label}
                className="col-span-2 grid grid-cols-subgrid border-b border-grey-2 py-1"
              >
                <dt className="text-grey-5">{fact.label}</dt>
                <dd className="break-words text-paper">{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      {/* The answers stay in sight where the window is high enough to show the facts above them too. */}
      <footer className="border-t border-grey-2 bg-grey-1 px-5 py-4 rail:[@media(min-height:700px)]:sticky rail:[@media(min-height:700px)]:bottom-0">
        {!may ? (
          <p className="text-grey-5">
            Bu soruyu siz yanıtlayamazsınız. Yanıtlayan: {whoAnswers(ask)}.
          </p>
        ) : asked ? (
          <GiveHere {...asked} />
        ) : (
          <ul className="grid gap-2">
            {ask.options.map((option, i) => (
              <li key={option.key} className="flex items-start gap-4 max-rail:grid max-rail:gap-1">
                <span className="grid w-52 flex-none max-rail:w-full">
                  <Button
                    kind={i === 0 ? "main" : option.kind === "danger" ? "danger" : "quiet"}
                    label={option.label}
                    loading={busy === option.key}
                    onPress={() => press(option)}
                  />
                </span>
                <span className="pt-1.5 text-grey-5 max-rail:pt-0">{option.leads}</span>
              </li>
            ))}
          </ul>
        )}
        {error && (
          <p role="alert" className="pt-3 text-(--nw-late-word)">
            {error}
          </p>
        )}
      </footer>
    </article>
  );
}
