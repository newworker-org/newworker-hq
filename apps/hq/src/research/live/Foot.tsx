// The live foot (design 1, part 10.6): 40 high across the Map's bottom. Left, the six steps (done ones grey with a
// tick, the running one paper with the yellow square, the rest grey-5) and "tur 2 / 3". Middle, four figures that
// roll when they grow. Right, money against the cap with a bar 160 by 4 (paper; yellow from 80%; the risk colour and
// "Sınıra ulaştı" at the cap), then Durdur. Money shows only to a role that sees it: for the others the part is not
// drawn at all, never "0,00 $".
//
// Also here, the block in the middle of the Map while nothing is written yet (10.7): "Sırada" and why, or
// "Takıldı · 12 dk" in the risk colour with Tekrar dene (never yellow); and before the first fact, what the round
// does now. Never a silent zero.

import { Check } from "lucide-react";
import { useState } from "react";
import { api } from "../../api/client.js";
import { dollars } from "../../ui/money.js";
import { Button } from "../../ui/parts/Button.js";
import { Alive } from "../../upload/Alive.js";
import { Rolling } from "./Rolling.js";
import {
  DOING,
  doingTail,
  minutesSince,
  type RoundLive,
  STEP_ORDER,
  STEP_WORDS,
  waitLine,
  words,
} from "./words.js";

/** The share of the cap from which the bar is yellow. */
export const WARN_AT = 0.8;

export type MoneyLook = "rest" | "warn" | "cap";
export function moneyLook(cost: number, cap: number): MoneyLook {
  if (cap <= 0) return "rest";
  if (cost >= cap) return "cap";
  // In whole cents, so 9,60 of 12 is 80% and not 79.99…%.
  return Math.round(cost * 100) >= Math.round(cap * 100) * WARN_AT ? "warn" : "rest";
}
const FILL: Record<MoneyLook, string> = {
  rest: "[&::-moz-progress-bar]:bg-paper [&::-webkit-progress-value]:bg-paper",
  warn: "[&::-moz-progress-bar]:bg-yellow [&::-webkit-progress-value]:bg-yellow",
  cap: "[&::-moz-progress-bar]:bg-risk [&::-webkit-progress-value]:bg-risk",
};

/** "1,80 / 12 $": the cost without its sign, then the cap with it. */
export function moneyWords(cost: number, cap: number): string {
  return `${dollars(cost).replace(/ \$$/, "")} / ${dollars(cap)}`;
}

/**
 * Why a started round stands still, if it does: "cap" when a cap stopped a step (the round's job waits for a person
 * with reason cap, from GET /api/jobs, which every role reads) or its money reached the cap; "person" when it waits
 * for a person for another reason. Nothing is alive then: the steps show where it stopped, in grey.
 */
export type Halt = "cap" | "person" | null;
export function haltOf(round: RoundLive, halt: Halt = null): Halt {
  if (round.waits) return null;
  if (
    halt === "cap" ||
    (round.cost_usd !== null &&
      round.cap_usd !== null &&
      moneyLook(round.cost_usd, round.cap_usd) === "cap")
  )
    return "cap";
  if (halt === "person" || round.state === "person") return "person";
  return null;
}

function Steps({ round, halt }: { round: RoundLive; halt: Halt }) {
  const at = round.step === null ? -1 : STEP_ORDER.indexOf(round.step);
  const stopped = haltOf(round, halt) !== null;
  return (
    <ol aria-label="Adımlar" className="flex items-center gap-3">
      {STEP_ORDER.map((s, i) => {
        const state = i < at ? "done" : i === at ? (stopped ? "stopped" : "now") : "later";
        return (
          <li
            key={s}
            data-step={state}
            aria-current={state === "now" ? "step" : undefined}
            className="flex items-center gap-1.5 text-num data-[step=done]:text-grey-6 data-[step=later]:text-grey-5 data-[step=now]:text-paper data-[step=stopped]:text-grey-6"
          >
            {state === "done" && <Check aria-hidden="true" size={12} strokeWidth={1.6} />}
            {state === "now" && <Alive className="live-blink" />}
            {STEP_WORDS[s]}
          </li>
        );
      })}
      {round.passes > 0 && round.pass > 0 && (
        <li className="num pl-2 text-grey-6">{words.pass(round.pass, round.passes)}</li>
      )}
    </ol>
  );
}

function Figures({ counts }: { counts: RoundLive["counts"] }) {
  const items = [
    [counts.sites, "site"],
    [counts.pages, "sayfa"],
    [counts.facts, "bilgi"],
    [counts.links, "bağ"],
  ] as const;
  return (
    <p data-live-figures="" className="flex items-baseline gap-1.5">
      {items.map(([n, word], i) => (
        <span key={word} className="flex items-baseline gap-1">
          {i > 0 && <span className="text-num text-grey-5">·</span>}
          <span className="num text-name text-paper">
            <Rolling value={n} />
          </span>
          <span className="text-num text-grey-6">{word}</span>
        </span>
      ))}
    </p>
  );
}

function Money({ cost, cap }: { cost: number; cap: number }) {
  const look = moneyLook(cost, cap);
  const share = cap > 0 ? Math.min(100, Math.floor((cost / cap) * 100)) : 0;
  return (
    <div data-live-money={look} className="flex flex-col items-end gap-1">
      <span className={`num ${look === "cap" ? "text-risk" : "text-paper"}`}>
        {look === "cap" ? `${words.atCap} · ` : ""}
        {moneyWords(cost, cap)}
      </span>
      {/* The words above say the money; the bar (160 by 4) is its picture, as Paket ve para's month bar. */}
      <progress
        aria-hidden="true"
        data-share={share}
        value={share}
        max={100}
        className={`block h-1 w-40 appearance-none bg-grey-3 [&::-webkit-progress-bar]:bg-grey-3 ${FILL[look]}`}
      />
    </div>
  );
}

export function Foot({
  round,
  halt = null,
  now = Date.now(),
}: {
  round: RoundLive;
  halt?: Halt;
  now?: number;
}) {
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const open = ["queued", "running", "waiting", "person"].includes(round.state);
  // Not started yet: no steps, no figures, no money (never a silent zero, 10.7); the middle says why it waits.
  const w = round.waits;
  return (
    <div
      data-live-foot=""
      data-waiting={w ? "" : undefined}
      className="flex h-10 items-center gap-6 border-t border-grey-3 bg-night px-gutter"
    >
      {w ? (
        <p
          data-live-wait={w.stuck ? "stuck" : "queued"}
          className={`flex flex-1 justify-center text-num ${w.stuck ? "text-risk" : "text-paper"}`}
        >
          {w.stuck
            ? words.stuck(minutesSince(w.since, now))
            : w.reason === "queue"
              ? words.queuedAhead(w.ahead ?? 0)
              : waitLine(w)}
        </p>
      ) : (
        <>
          <Steps round={round} halt={halt} />
          <div className="flex flex-1 justify-center">
            <Figures counts={round.counts} />
          </div>
          {round.cost_usd !== null && round.cap_usd !== null && (
            <Money cost={round.cost_usd} cap={round.cap_usd} />
          )}
        </>
      )}
      {/* At the cap the round has stopped: Durdur has nothing left to stop. */}
      {open && haltOf(round, halt) !== "cap" && (
        <Button
          kind="quiet"
          size="S"
          label={w ? words.leaveQueue : words.stop}
          loading={stopping}
          error={error}
          onPress={() => {
            setStopping(true);
            setError(undefined);
            api.endJob(round.task_id).then(
              () => setStopping(false),
              () => {
                setStopping(false);
                setError("Durdurulamadı. Bir daha deneyin.");
              },
            );
          }}
        />
      )}
    </div>
  );
}

/** The middle of the Map while nothing is written: why it waits, that it is stuck, or what it does now. */
export function Middle({
  round,
  now,
  halt = null,
}: {
  round: RoundLive;
  now: number;
  halt?: Halt;
}) {
  const [asked, setAsked] = useState(false);
  const [failed, setFailed] = useState<string | undefined>();
  if (round.waits) {
    const w = round.waits;
    const stuck = w.stuck;
    return (
      <div
        data-live-middle={stuck ? "stuck" : "queued"}
        className="w-[360px] border border-grey-3 bg-grey-1 p-3"
      >
        <p className={`text-head font-medium ${stuck ? "text-risk" : "text-paper"}`}>
          {stuck ? words.stuck(minutesSince(w.since, now)) : words.queued}
        </p>
        <p className="mt-1 text-name text-grey-6">{stuck ? words.stuckWhy : waitLine(w)}</p>
        {!stuck && w.next_start && new Date(w.next_start).getTime() > now && (
          <p className="num mt-1 text-grey-6">{words.startsAt(w.next_start)}</p>
        )}
        <p className="num mt-1 text-grey-5">{words.waitingSince(w.since)}</p>
        {stuck && (
          <div className="mt-3">
            <Button
              kind="quiet"
              size="S"
              label={words.retry}
              loading={asked}
              error={failed}
              onPress={() => {
                setAsked(true);
                setFailed(undefined);
                api.retryJob(round.task_id).then(
                  () => setAsked(false),
                  () => {
                    setAsked(false);
                    setFailed(words.retryFailed);
                  },
                );
              }}
            />
          </div>
        )}
      </div>
    );
  }
  // Stopped before its first fact: the top line says why; the middle does not promise a fact.
  if (round.step !== null && round.counts.facts === 0 && haltOf(round, halt) === null) {
    const tail =
      (round.step === "read" || round.step === "write") && round.now
        ? round.now.host
        : doingTail(round);
    return (
      <div data-live-middle="first" className="w-[360px] border border-grey-3 bg-grey-1 p-3">
        <p className="text-head font-medium text-paper">{words.firstFact}</p>
        <p className="mt-1 text-name text-grey-6">
          {DOING[round.step]}
          {tail ? ` · ${tail}` : ""}
        </p>
      </div>
    );
  }
  return null;
}
