// Yol, the second tab of the Brain window (sitting 1, A3 and E), for newworker only.
//
// The six phases as one road with ticks (the day passed under each passed phase, "6 gündür" under the
// current one); "Şu an burada" with the phase name at 28 and one sentence; "Bu aşama ne ister", each ask a
// row ("sistem işaretler" or "elle işaretlenir", "İşaretle" on the hand ones); Yol geçmişi; and at the
// right "Geçince ne olur" with the move, closed until every ask is ticked, and "Eksiklerle geç" with
// its one ask. A press on another phase shows that phase's asks. The rules are in phases.ts, the words
// and the history in yol.ts, the reads and writes in phaseSource.ts.

import type { BrainCard, Phase, PhaseItem, PhaseMove } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { meQuery, phaseQuery } from "../api/queries.js";
import { Icon } from "../shell/icons.js";
import { BareButton } from "../ui/parts/Bare.js";
import { Button } from "../ui/parts/Button.js";
import { toasts } from "../ui/parts/Toast.js";
import { PHASE_LIST } from "./kind.js";
import { type PhaseSource, usePhaseSource } from "./phaseSource.js";
import { GATES, type GateItem, missingOf, nextPhase } from "./phases.js";
import { askText, passedDays, ROAD, roadHistory, sinceWords } from "./yol.js";

const label = "lbl tracking-[0.07em] text-grey-5";

/** The small yellow square of the tab: a move is ready or a hand ask waits. */
export function yolNeedsYou(phase: Phase, source: PhaseSource): boolean {
  if (phase === "P5" || source.tick === undefined) return false;
  const missing = missingOf(phase, source.ticks);
  return missing.length === 0 || missing.some((i) => !i.auto);
}

function Chip({ hand }: { hand: boolean }) {
  return (
    <span
      className={`inline-flex h-5 w-28 flex-none items-center justify-center border px-1.5 text-num whitespace-nowrap ${hand ? "border-dashed border-grey-4 text-grey-6" : "border-grey-3 text-grey-5"}`}
    >
      {hand ? "elle işaretlenir" : "sistem işaretler"}
    </span>
  );
}

function Ask({
  item,
  done,
  mine,
  onTick,
}: {
  item: GateItem;
  done: boolean;
  mine: boolean;
  onTick: () => void;
}) {
  return (
    <li
      data-item={item.id}
      data-done={done}
      className="flex h-12 items-center gap-3 border-b border-grey-2"
    >
      <span
        aria-hidden="true"
        className={`flex size-4 flex-none items-center justify-center border ${done ? "border-paper bg-paper text-night" : "border-grey-4"}`}
      >
        {done && <Icon name="check" size={12} />}
      </span>
      <span className={`min-w-0 flex-1 ${done ? "text-grey-6" : ""}`}>{askText(item.id)}</span>
      <Chip hand={!item.auto} />
      <span className="flex w-24 flex-none justify-end">
        {mine && !item.auto && (
          <Button label={done ? "Geri al" : "İşaretle"} className="min-w-[88px]" onPress={onTick} />
        )}
      </span>
    </li>
  );
}

/** The tab with its reads: the phase, its ticks and moves, and who is signed in. */
export function YolTab({ brain, phase }: { brain: BrainCard; phase: Phase }) {
  const source = usePhaseSource(brain);
  const read = useQuery(phaseQuery(brain.slug)).data;
  const me = useQuery(meQuery).data?.person.id ?? null;
  return (
    <YolView
      phase={phase}
      source={source}
      moves={read?.moves ?? []}
      items={read?.items ?? []}
      me={me}
    />
  );
}

/** The tab drawn from what it is given (the bench draws it from samples). */
export function YolView({
  phase,
  source,
  moves,
  items,
  me,
  initial,
}: {
  /** The bench: where the tab starts. */
  initial?: { sel?: Phase; miss?: boolean };
  phase: Phase;
  source: PhaseSource;
  moves: readonly PhaseMove[];
  items: readonly PhaseItem[];
  me: string | null;
}) {
  const [sel, setSel] = useState<Phase>(initial?.sel ?? phase);
  const [miss, setMiss] = useState(initial?.miss ?? false);
  // A move changes the phase: the road shows the new one.
  const was = useRef(phase);
  useEffect(() => {
    if (was.current === phase) return;
    was.current = phase;
    setSel(phase);
    setMiss(false);
  }, [phase]);

  const cur = PHASE_LIST.indexOf(phase);
  const at = PHASE_LIST.indexOf(sel);
  const days = passedDays(moves, phase);
  const since = sinceWords(moves, phase);
  const gates = sel === "P5" ? [] : GATES[sel];
  const missing = missingOf(phase, source.ticks);
  const all = missing.length === 0;
  const next = nextPhase(phase);
  const history = roadHistory(moves, items, phase, me).filter(
    (r) => sel === phase || r.phase === sel,
  );
  const words = ROAD[sel];

  async function go(skipped: GateItem[]) {
    if (!next) return;
    await source.move?.(next, skipped);
    setMiss(false);
    toasts.show({ line: `Beyin artık “${ROAD[next].name}” aşamasında` });
  }

  return (
    <div data-yol="" className="px-8 pt-6 pb-8">
      <ol aria-label="Aşamalar" className="mb-8 grid grid-cols-6">
        {PHASE_LIST.map((p, i) => {
          const done = i < cur;
          const here = i === cur;
          return (
            <li key={p} className="relative">
              {i < 5 && (
                <i
                  aria-hidden="true"
                  className={`absolute top-[22px] right-1 left-6 h-px ${done ? "bg-grey-6" : "bg-grey-3"}`}
                />
              )}
              <BareButton
                data={["road", p]}
                pressed={i === at}
                current={here ? "step" : undefined}
                onPress={() => {
                  setSel(p);
                  setMiss(false);
                }}
                className={`relative flex w-full cursor-pointer flex-col items-start gap-1 border-b-2 py-3 pr-2 text-left transition-colors hov:bg-grey-2 prs:bg-grey-3 ${i === at ? "border-paper" : "border-grey-2"} ${done || here ? "text-paper" : "text-grey-5"}`}
              >
                <span
                  aria-hidden="true"
                  className={`relative z-1 flex size-5 flex-none items-center justify-center border ${done ? "border-grey-6 bg-grey-6 text-night" : here ? "border-paper bg-grey-1" : "border-grey-4 bg-grey-1"}`}
                >
                  {done && <Icon name="check" size={12} />}
                  {here && <i className={`block size-2.5 ${all ? "bg-yellow" : "bg-paper"}`} />}
                </span>
                <span className="mt-2 text-num text-grey-5">{`P${i}`}</span>
                <span className="text-lead font-medium">{ROAD[p].name}</span>
                <span
                  className={`min-h-4 text-num leading-4 ${here ? "text-grey-6" : "text-grey-5"}`}
                >
                  {done ? days[i] : here ? since : null}
                </span>
              </BareButton>
            </li>
          );
        })}
      </ol>
      <div className="grid grid-cols-[minmax(0,1fr)_320px] items-start gap-8">
        <section aria-label={sel === phase ? "Şu an burada" : words.name} className="min-w-0">
          <h3 className={label}>
            {at < cur ? "Geçildi" : at === cur ? "Şu an burada" : "Daha sonra"}
          </h3>
          <p className="mt-2 text-title leading-[1.15] font-medium">{words.name}</p>
          <p className="mt-2 text-lead text-grey-6">{words.line}</p>
          {gates.length > 0 && (
            <>
              <h3 className={`${label} mt-8 border-b border-grey-2 pb-2`}>Bu aşama ne ister</h3>
              <ul aria-label="Geçiş listesi">
                {gates.map((item) => (
                  <Ask
                    key={item.id}
                    item={item}
                    done={sel === phase ? source.ticks[item.id] !== undefined : at < cur}
                    mine={sel === phase && source.tick !== undefined}
                    onTick={() => void source.tick?.(item, source.ticks[item.id] === undefined)}
                  />
                ))}
              </ul>
            </>
          )}
          {history.length > 0 && (
            <>
              <h3 className={`${label} mt-8 border-b border-grey-2 pb-2`}>Yol geçmişi</h3>
              <ul aria-label="Yol geçmişi">
                {history.map((r) => (
                  <li
                    key={`${r.at}-${r.what}`}
                    className="flex h-8 items-center gap-4 border-b border-grey-2"
                  >
                    <span className="w-16 flex-none text-grey-6">{r.day}</span>
                    <span className="min-w-0 flex-1 truncate">{r.what}</span>
                    <span className="flex-none text-grey-5">{r.who}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        <aside
          aria-label="Geçince ne olur"
          className="flex flex-col gap-3 border border-grey-2 bg-night p-6"
        >
          <h3 className={label}>Geçince ne olur</h3>
          {words.next && <p className="text-grey-6">{words.next}</p>}
          {sel === phase && next && source.move ? (
            <>
              <Button
                kind="main"
                label={`${ROAD[next].name} aşamasına geç`}
                icon="go"
                closed={!all}
                className="mt-2 h-10 w-full"
                onPress={() => void go([])}
              />
              {all && <p className="text-grey-5">Bütün istekler tamam.</p>}
              {!all && !miss && (
                <BareButton
                  onPress={() => setMiss(true)}
                  className="h-6 self-start text-grey-5 underline decoration-grey-3 underline-offset-4 hover:text-paper hover:decoration-paper"
                >
                  Eksiklerle geç
                </BareButton>
              )}
              {!all && miss && (
                <div data-miss="" className="flex flex-col gap-2 border-t border-grey-2 pt-3">
                  <h4 className={label}>{`Eksik · ${missing.length}`}</h4>
                  {missing.map((i) => (
                    <p key={i.id} className="flex h-8 items-center gap-3">
                      <span aria-hidden="true" className="size-4 flex-none border border-grey-4" />
                      {askText(i.id)}
                    </p>
                  ))}
                  <div className="mt-1 flex gap-2">
                    <Button kind="main" label="Eksiklerle geç" onPress={() => void go(missing)} />
                    <Button label="Vazgeç" onPress={() => setMiss(false)} />
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-grey-5">
              {at < cur
                ? "Bu aşama geçildi."
                : at > cur
                  ? `Önce ${ROAD[phase].name} aşaması bitmeli.`
                  : "Yolun sonu."}
            </p>
          )}
          <p className="mt-1 border-t border-grey-2 pt-3 text-grey-5">
            Aşamaları yalnız newworker görür ve değiştirir.
          </p>
        </aside>
      </div>
    </div>
  );
}
