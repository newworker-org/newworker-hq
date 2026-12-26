// How a case earns its points: the line it has to reach, the parts, and in a part its signals with what earns the whole
// of it, a half and nothing. The points of all of them are 100, always.

import { useState } from "react";
import { Amount } from "../../ui/parts/Amount.js";
import { Button } from "../../ui/parts/Button.js";
import { Fold } from "../../ui/parts/Fold.js";
import { Bar, Word } from "../kit/Say.js";
import { Folds } from "./Lists.js";
import { FULL, leastOf, pointsOf, type Signal, shared, signalsOf } from "./patch.js";
import { useSetup } from "./Setup.js";

export function Scoring() {
  const { base, now, set, edit, patch } = useSetup();
  const [open, setOpen] = useState<string | null>(null);
  const sum = pointsOf(now);
  const rest = sum === FULL ? null : shared(base, patch);
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="flex items-center gap-4">
        <span className="w-44 flex-none text-grey-6">Geçme sınırı</span>
        <Amount
          label="Geçme sınırı"
          value={now.score.line}
          was={base.score.line}
          low={1}
          high={FULL}
          unit="puan"
          closed={!edit}
          onChange={(line) => set({ line })}
        />
      </div>
      <Folds>
        {now.score.parts.map((part) => (
          <Fold
            key={part.key}
            name={part.name}
            line={
              <span className="flex items-center gap-4">
                <span className="block w-40 max-rail:hidden">
                  <Bar value={part.points} of={FULL} />
                </span>
                <span className="w-16 text-right">{part.points} puan</span>
              </span>
            }
            open={open === part.key}
            onOpen={(next) => setOpen(next ? part.key : null)}
          >
            <p className="pb-3 text-grey-5">{part.why}</p>
            <ul className="grid grid-cols-1 gap-5">
              {part.signals.map((signal) => (
                <SignalRow key={signal.key} signal={signal} />
              ))}
            </ul>
          </Fold>
        ))}
        <div
          role="status"
          className="-mx-4 flex min-h-12 items-center gap-4 border-t border-grey-2 px-4"
        >
          <span className="flex-1 text-grey-6">Toplam</span>
          {sum !== FULL && (
            <>
              <Word tone="bad">
                {sum > FULL ? `${sum - FULL} puan fazla` : `${FULL - sum} puan eksik`}
              </Word>
              {rest && (
                <Button size="S" label="Diğerlerine dağıt" onPress={() => set({ points: rest })} />
              )}
            </>
          )}
          <span className="font-medium text-paper tabular-nums">
            {sum} / {FULL}
          </span>
          <span className="w-4" />
        </div>
      </Folds>
    </div>
  );
}

const LEVEL: Record<string, string> = { full: "Tam", half: "Yarım", none: "Yok" };
function SignalRow({ signal }: { signal: Signal }) {
  const { base, set, edit } = useSetup();
  return (
    <li className="grid gap-1.5">
      <div className="flex items-center gap-4">
        <span className="min-w-0 flex-1 text-paper">{signal.ask}</span>
        <Amount
          label={signal.ask}
          value={signal.points}
          was={signalsOf(base).find((one) => one.key === signal.key)?.points}
          low={leastOf(signal)}
          high={FULL}
          unit="puan"
          closed={!edit}
          onChange={(points) => set({ points: { [signal.key]: points } })}
        />
      </div>
      <dl className="grid gap-0.5">
        {signal.levels.map((level) => (
          <div key={level.key} className="flex gap-3 text-grey-5">
            <dt className="w-20 flex-none tabular-nums">
              {LEVEL[level.key]}, {level.points}
            </dt>
            <dd className="min-w-0">{level.when}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}
