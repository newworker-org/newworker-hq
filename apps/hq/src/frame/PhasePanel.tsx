// The phase, for newworker only: Yol, the band's tile (frame/Band.tsx), six squares and the phase's
// name, which are one button when the source can tick and move, and the panel it opens: the gate's list with the system's ticks and the hand
// ticks ("elle"), drawn as a road of the six phases (a press on one asks to move there, backwards
// too, nothing is deleted), "Şu an burada" with what the phase asks, "Geçince ne olur" with the move,
// and the confirm window that lists what is missing. The rules are in phases.ts.
//
// What the screen can read and write is a PhaseSource. The app's source is usePhaseSource: the
// service's GET phase, POST phase/ticks and POST phase/move (docs/contracts/api.md, "Phases"). A
// control that does nothing is never drawn (design/README.md 9a): while the phase read has not
// arrived or has failed, the tile shows the six squares and the phase's name as plain text, and
// nothing else. The button, the panel, the boxes, the picker and the move appear only when the
// source has both `tick` and `move`. What is next is read in the panel, which lists it.

import { Dialog } from "@base-ui/react/dialog";
import type { BrainCard, Phase } from "@hq/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api/client.js";
import { phaseQuery } from "../api/queries.js";
import { Icon } from "../shell/icons.js";
import { trDay } from "../ui/dates.js";
import { PHASE_FILL, PHASE_LIST, PHASE_TEXT, PHASE_WORD } from "./kind.js";
import {
  GATES,
  type GateItem,
  MOVE_NOTE,
  missingFor,
  missingOf,
  nextPhase,
  ON_ENTER,
  PHASE_LINE,
  phaseName,
  type Tick,
  type Ticks,
} from "./phases.js";

export type PhaseSource = {
  ticks: Ticks;
  /** Hand tick on or off. Absent while the phase has not been read (then nothing of the panel is drawn). */
  tick?: (item: GateItem, on: boolean) => void | Promise<void>;
  /** The move, with the items it leaves open. Absent while the phase has not been read (then nothing of the panel is drawn). */
  move?: (to: Phase, skipped: GateItem[]) => void | Promise<void>;
};

const NONE: PhaseSource = { ticks: {} };

/**
 * The app's source of ticks and moves, from the service. While the phase read has not arrived or has
 * failed it has no `tick` and no `move`, so the bar shows only the squares and the name. A write that
 * fails changes nothing on screen: the box shows what the service says after the read is asked again.
 */
export function usePhaseSource(brain: BrainCard): PhaseSource {
  const queries = useQueryClient();
  const read = useQuery(phaseQuery(brain.slug));
  const items = read.data?.items;
  if (items === undefined) return NONE;
  const ticks: Record<string, Tick> = {};
  for (const item of items) {
    if (item.tick === null) continue;
    ticks[item.id] = {
      by: item.tick.by ? "hand" : "system",
      note: item.tick.by
        ? `elle · ${item.tick.by.name} · ${trDay(item.tick.at)}`
        : `sistem · ${trDay(item.tick.at)}`,
    };
  }
  const refetch = () => queries.invalidateQueries({ queryKey: phaseQuery(brain.slug).queryKey });
  return {
    ticks,
    tick: async (item, on) => {
      try {
        await api.tick(brain.slug, { item: item.id, on });
      } catch {
        // The box shows what the service says after the read below.
      }
      await refetch();
    },
    move: async (to) => {
      try {
        await api.move(brain.slug, { to });
      } catch {
        // The phase shown is the one the service answers with, below.
      }
      await queries.invalidateQueries({ queryKey: ["brains"] });
    },
  };
}

/** Six squares, filled up to the phase, in the phase's colour. */
export function PhaseSquares({ phase }: { phase: Phase }) {
  const at = PHASE_LIST.indexOf(phase);
  return (
    <span
      data-phase={phase}
      title={PHASE_WORD[phase]}
      className="flex flex-none items-center gap-2 text-name whitespace-nowrap"
    >
      <span aria-hidden="true" className="flex gap-[3px]">
        {PHASE_LIST.map((p, i) => (
          <i
            key={p}
            className={`block size-2 border transition-colors duration-(--nw-fast) ease-(--nw-ease) ${i <= at ? PHASE_FILL[phase] : "border-grey-3"}`}
          />
        ))}
      </span>
      <b className={`font-medium ${PHASE_TEXT[phase]}`}>{phaseName(phase)}</b>
    </span>
  );
}

const button =
  "h-8 cursor-pointer border border-grey-3 px-3 text-paper -outline-offset-2 hover:bg-grey-2 disabled:cursor-default disabled:text-grey-5 disabled:hover:bg-transparent";
const main =
  "h-8 cursor-pointer bg-paper px-3 font-medium text-night -outline-offset-2 hover:bg-grey-7 disabled:cursor-default disabled:bg-grey-3 disabled:text-grey-5 disabled:hover:bg-grey-3";

function Item({ item, source }: { item: GateItem; source: PhaseSource }) {
  const tick = source.ticks[item.id];
  const done = tick !== undefined;
  return (
    <li
      data-item={item.id}
      data-done={done}
      className="flex items-baseline gap-3 border-b border-grey-2 py-2 last:border-b-0"
    >
      {item.auto ? (
        <i
          role="img"
          aria-label={done ? "Tamam" : "Açık"}
          className={`block size-2.5 flex-none self-center border ${done ? "border-data-5 bg-data-5" : "border-grey-5"}`}
        />
      ) : (
        <input
          type="checkbox"
          id={`gate-${item.id}`}
          checked={done}
          onChange={(event) => void source.tick?.(item, event.target.checked)}
          className="size-2.5 flex-none cursor-pointer appearance-none self-center border border-grey-5 checked:border-paper checked:bg-paper"
        />
      )}
      <span className="min-w-0 flex-1">
        {item.auto ? (
          <span>{item.text}</span>
        ) : (
          <label htmlFor={`gate-${item.id}`}>{item.text}</label>
        )}
        <span className="block text-num text-grey-5">
          {tick ? tick.note : item.auto ? "Otomatik: henüz olmadı" : "Elle işaretlenir"}
        </span>
      </span>
    </li>
  );
}

/** What the move does, written for the confirm window. */
function Confirm({
  brain,
  to,
  source,
  onClose,
}: {
  brain: BrainCard & { phase: Phase };
  to: Phase;
  source: PhaseSource;
  onClose: (moved: boolean) => void;
}) {
  const from = brain.phase;
  const missing = missingFor(from, to, source.ticks);
  const back = PHASE_LIST.indexOf(to) < PHASE_LIST.indexOf(from);
  const crossesP1 = !back && PHASE_LIST.indexOf(from) <= 1 && PHASE_LIST.indexOf(to) >= 2;
  const note = crossesP1 ? MOVE_NOTE.P1 : null;
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose(false)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-[60] bg-night opacity-80" />
        <Dialog.Popup
          data-confirm=""
          className="fixed top-1/2 left-1/2 z-[70] max-h-[calc(100%-48px)] w-[min(520px,calc(100%-32px))] -translate-1/2 overflow-auto border border-grey-3 bg-grey-1 p-5 outline-none"
        >
          <Dialog.Title className="text-head font-medium">
            {phaseName(from)} → {phaseName(to)}
          </Dialog.Title>
          {missing.length > 0 && (
            <section aria-label="Eksik olanlar" className="mt-4">
              <h3 className="lbl mb-2 text-grey-5">Eksik olanlar</h3>
              <ul>
                {missing.map((item) => (
                  <li key={item.id} className="border-b border-grey-2 py-1.5 last:border-b-0">
                    {item.text}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-grey-6">
                Geçiş Geçmiş’e yazılır. Eksikler, Beynin açık işleri olarak kalır.
              </p>
            </section>
          )}
          {note && <p className="mt-3 text-grey-6">{note}</p>}
          {back && <p className="mt-3 text-grey-6">Hiçbir şey silinmez.</p>}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className={button} onClick={() => onClose(false)}>
              Vazgeç
            </button>
            <button
              type="button"
              className={main}
              onClick={async () => {
                await source.move?.(to, missing);
                onClose(true);
              }}
            >
              {missing.length > 0 ? "Yine de geç" : "Geç"}
            </button>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The six phases as a road: done, here, ahead. A press on another phase asks to move there. */
function Road({ phase, onPick }: { phase: Phase; onPick: (p: Phase) => void }) {
  const at = PHASE_LIST.indexOf(phase);
  return (
    <ol aria-label="Aşamalar" className="grid grid-cols-6 border-b border-grey-2">
      {PHASE_LIST.map((p, i) => {
        const here = i === at;
        const done = i < at;
        return (
          <li key={p} className="relative">
            {/* The road: a line from this square to the next one. */}
            {i < PHASE_LIST.length - 1 && (
              <i
                aria-hidden="true"
                className={`absolute top-[23px] right-0 left-[34px] block h-px ${done ? "bg-paper" : "bg-grey-3"}`}
              />
            )}
            <button
              type="button"
              data-road={p}
              aria-label={phaseName(p)}
              aria-current={here ? "step" : undefined}
              disabled={here}
              onClick={() => onPick(p)}
              className={`relative grid w-full cursor-pointer justify-items-start gap-1 pt-4 pb-3 text-left hover:bg-grey-2 disabled:cursor-default disabled:hover:bg-transparent ${here ? "border-b-2 border-paper" : "border-b-2 border-transparent"}`}
            >
              <span
                aria-hidden="true"
                className={`grid size-4 place-items-center border ${done ? "border-paper bg-paper text-night" : here ? "border-paper" : "border-grey-4"}`}
              >
                {done && <Icon name="check" size={12} />}
                {here && <i className={`block size-1.5 ${PHASE_FILL[p]}`} />}
              </span>
              <span className="num text-lbl text-grey-5">{p}</span>
              <span className={`font-medium ${i > at ? "text-grey-5" : "text-paper"}`}>
                {phaseName(p)}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** The phase panel (Yol) in the middle of the screen. Opened today from the company card's Yol; the Brain window takes it next. */
export function PhaseWindow({
  brain,
  source,
  open,
  onOpenChange,
}: {
  brain: BrainCard & { phase: Phase };
  source: PhaseSource;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const phase = brain.phase;
  const next = nextPhase(phase);
  const missing = missingOf(phase, source.ticks);
  const [to, setTo] = useState<Phase | null>(null);
  return (
    <>
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-40 bg-night opacity-80" />
          <Dialog.Popup
            data-phase-panel=""
            className="fixed top-1/2 left-1/2 z-50 max-h-[calc(100%-48px)] w-[min(1080px,calc(100%-32px))] -translate-1/2 overflow-auto border border-grey-3 bg-grey-1 outline-none"
          >
            <div className="flex items-center justify-between gap-4 border-b border-grey-2 py-3 pr-2 pl-5">
              <Dialog.Title className="flex items-baseline gap-3">
                <span className="text-head font-medium">{brain.name}</span>
                <span className="text-name text-grey-5">Yol · aşamalar</span>
              </Dialog.Title>
              <Dialog.Close
                aria-label="Kapat"
                className="grid size-[34px] flex-none cursor-pointer place-items-center text-grey-6 hover:bg-grey-2"
              >
                <Icon name="close" />
              </Dialog.Close>
            </div>
            <div className="px-5">
              <Road phase={phase} onPick={setTo} />
            </div>
            <div className="grid gap-6 px-5 py-5 desk:grid-cols-[1fr_320px]">
              <section aria-label="Şu an burada" className="min-w-0">
                <h3 className="lbl text-grey-5">Şu an burada</h3>
                <p className="mt-1 text-title font-medium">{phaseName(phase)}</p>
                <p className="mt-1 text-grey-6">{PHASE_LINE[phase]}</p>
                {phase !== "P5" && (
                  <>
                    <h3 className="lbl mt-5 mb-1 text-grey-5">Bu aşama ne ister</h3>
                    <ul aria-label="Geçiş listesi" className="border-t border-grey-2">
                      {GATES[phase].map((item) => (
                        <Item key={item.id} item={item} source={source} />
                      ))}
                    </ul>
                  </>
                )}
              </section>
              {!next && (
                <p className="self-start border border-grey-2 p-4 text-grey-6">
                  Son aşama. Geçilecek bir şey kalmadı.
                </p>
              )}
              {next && (
                <section
                  aria-label="Geçince ne olur"
                  className="grid content-start gap-3 border border-grey-2 p-4"
                >
                  <h3 className="lbl text-grey-5">Geçince ne olur</h3>
                  <p className="text-grey-7">{ON_ENTER[next as Exclude<Phase, "P0">]}</p>
                  <button type="button" className={main} onClick={() => setTo(next)}>
                    {missing.length === 0
                      ? `${phaseName(next)} aşamasına geç`
                      : `Eksiklerle ${phaseName(next)} aşamasına geç`}
                  </button>
                  {missing.length > 0 && (
                    <p className="text-num text-grey-5">
                      {missing.length} istek açık; geçerseniz Beynin açık işleri olarak kalır.
                    </p>
                  )}
                </section>
              )}
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
      {to !== null && (
        <Confirm
          brain={brain}
          to={to}
          source={source}
          onClose={(moved) => {
            setTo(null);
            if (moved) onOpenChange(false);
          }}
        />
      )}
    </>
  );
}

/**
 * Yol, the phase's tile in the band (frame/Band.tsx): the six squares and the phase's name, and under
 * them what the gate still asks ("1 istek kaldı: Kabul imzası"). With a source that can tick and move
 * the tile is a button that opens the panel in the middle of the screen; without one it is plain, as in
 * the bar before (a control that does nothing is never drawn).
 */
export function PhaseTile({
  brain,
  source,
  tile,
}: {
  brain: BrainCard & { phase: Phase };
  source: PhaseSource;
  /** The tile's frame, from the band, so both tiles look alike. */
  tile: string;
}) {
  const [open, setOpen] = useState(false);
  const missing = missingOf(brain.phase, source.ticks);
  const ready = source.tick !== undefined && source.move !== undefined;
  const body = (
    <>
      <span className="flex min-w-0 flex-col items-start gap-0.5">
        <PhaseSquares phase={brain.phase} />
        {ready && (
          <span id={`${brain.slug}-yol`} className="max-w-[260px] truncate text-num text-grey-5">
            {missing.length === 0
              ? brain.phase === "P5"
                ? "Son aşama"
                : "İstekler tamam"
              : `${missing.length} istek kaldı: ${missing[0]?.text}`}
          </span>
        )}
      </span>
    </>
  );
  if (!ready) {
    return (
      <div data-tile="yol" className={tile}>
        {body}
      </div>
    );
  }
  return (
    <>
      <button
        type="button"
        data-tile="yol"
        aria-label={`Yol: ${PHASE_WORD[brain.phase]}`}
        aria-describedby={`${brain.slug}-yol`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={`${tile} cursor-pointer hover:border-grey-5 hover:bg-grey-1`}
      >
        {body}
      </button>
      <PhaseWindow brain={brain} source={source} open={open} onOpenChange={setOpen} />
    </>
  );
}
