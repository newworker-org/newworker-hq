// The task trace (T3): what one task did, step by step. /tasks/<id>.
// One screen at rest: the head, the stations in the order they worked, the chosen station's steps
// (the only part that scrolls), and, folded at the foot, what it cost (newworker's people only).

import { useParams } from "@tanstack/react-router";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { traceQuery, useAsked } from "../api/queries.js";
import { NotFound } from "../places/Brain.js";
import { hhmm } from "../shell/stepLine.js";
import { button, H1, middle, useTitle } from "../ui/bits.js";
import { trDay } from "../ui/dates.js";
import { fixed } from "../ui/money.js";
import { Unready } from "../ui/states.js";
import { stepWords, workerWord } from "../ui/words.js";
import { Alive } from "../upload/Alive.js";
import { isRawId, type Station, span, stations, type TraceStep } from "./group.js";
import {
  clock,
  howLong,
  REASON_WORD,
  STEP_STOP_WORD,
  stateWord,
  stationWord,
  WORDS,
} from "./words.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Rows on one page of the chosen station's steps. */
export const ROWS = 50;
/** The call's bound (contract need 1): a trace of this many steps was cut there. */
export const STEPS_MAX = 2000;

export function TracePage() {
  const { id } = useParams({ from: "/tasks/$id" });
  if (!UUID.test(id)) return <NotFound />;
  return <Trace key={id} id={id} />;
}

/** The frame every state of the page stands in. */
function Frame({ children }: { children: ReactNode }) {
  return (
    <div
      data-middle=""
      className={`${middle} flex h-full min-h-0 flex-col gap-gutter px-gutter pt-4 pb-6 desk:pt-gutter`}
    >
      {children}
    </div>
  );
}

function Trace({ id }: { id: string }) {
  useTitle(WORDS.title);
  const asked = useAsked(traceQuery(id));
  const task = asked.data?.task;
  if (task === undefined) {
    if (asked.code === "not_found") {
      return (
        <Frame>
          <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">{WORDS.title}</H1>
          <p>{WORDS.notFound}</p>
        </Frame>
      );
    }
    return (
      <Frame>
        <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">{WORDS.title}</H1>
        <Unready asked={asked} />
      </Frame>
    );
  }
  return <TraceView task={task} />;
}

/** The page once the trace is here. */
export function TraceView({ task }: { task: Task }) {
  const groups = stations(task.steps);
  const money = task.steps.length > 0 && task.steps.every((s) => s.cost_usd !== null);
  return (
    <Frame>
      <Head task={task} />
      {groups.length === 0 ? (
        <p className="text-grey-6">{WORDS.noSteps}</p>
      ) : (
        <Body groups={groups} cut={task.steps.length >= STEPS_MAX} />
      )}
      {money && <Money groups={groups} />}
    </Frame>
  );
}

export type Task = {
  worker: string;
  state: string;
  handover: string | null;
  brain: { name: string } | null;
  steps: TraceStep[];
  grade?: { total: number; passed: boolean } | null;
};

function Head({ task }: { task: Task }) {
  const first = task.steps.reduce<TraceStep | null>(
    (old, s) => (old === null || Date.parse(s.at) < Date.parse(old.at) ? s : old),
    null,
  );
  const when = first === null ? [] : [`${trDay(first.at)} ${hhmm(first.at)}`];
  const line = [stateWord(task.state, task.handover), ...when];
  if (first !== null) line.push(howLong(span(task.steps)));
  return (
    <header className="grid flex-none gap-2">
      <H1 className="text-title leading-[1.1] font-medium tracking-[-0.01em]">
        {workerWord(task.worker)}
        {task.brain && ` · ${task.brain.name}`}
      </H1>
      <p data-trace-state="" className="flex items-center gap-2 text-grey-6">
        {task.state === "running" && <Alive className="live-blink" />}
        <span>{line.join(" · ")}</span>
      </p>
      {task.grade && (
        <p className="text-grey-6">{WORDS.grade(task.grade.total, task.grade.passed)}</p>
      )}
    </header>
  );
}

function Body({ groups, cut }: { groups: Station[]; cut: boolean }) {
  const atRest = groups.find((g) => g.stops > 0) ?? groups[0];
  const [chosen, choose] = useState<string | null>(null);
  const group = groups.find((g) => g.station === chosen) ?? atRest;
  if (group === undefined) return null;
  return (
    <>
      <Flow groups={groups} chosen={group.station} choose={choose} />
      <Steps key={group.station} group={group} cut={cut} />
    </>
  );
}

function Flow({
  groups,
  chosen,
  choose,
}: {
  groups: Station[];
  chosen: string;
  choose: (station: string) => void;
}) {
  const row = useRef<HTMLFieldSetElement>(null);
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const at = groups.findIndex((g) => g.station === chosen);
    const to = Math.min(groups.length - 1, Math.max(0, at + (event.key === "ArrowRight" ? 1 : -1)));
    const next = groups[to];
    if (next === undefined) return;
    choose(next.station);
    row.current?.querySelectorAll("button")[to]?.focus();
  };
  return (
    <section aria-labelledby="trace-flow" className="grid flex-none gap-2">
      <h2 id="trace-flow" className="text-head font-medium">
        {WORDS.flow}
      </h2>
      <fieldset
        ref={row}
        aria-labelledby="trace-flow"
        onKeyDown={onKey}
        className="flex gap-px overflow-x-auto bg-grey-2 [scrollbar-width:thin]"
      >
        {groups.map((g) => {
          const on = g.station === chosen;
          return (
            <button
              key={g.station}
              type="button"
              aria-pressed={on}
              onClick={() => choose(g.station)}
              className={`grid min-w-[132px] flex-1 basis-0 content-start gap-1 border-t-2 px-pad py-3 text-left ${
                on ? "border-paper bg-grey-1" : "border-transparent bg-night hover:bg-grey-1"
              }`}
            >
              <span className="truncate text-head font-medium">{stationWord(g.station)}</span>
              <span className="num text-grey-6">{WORDS.steps(g.steps.length)}</span>
              <span className="num text-grey-6">{howLong(g.ms)}</span>
              {g.stops > 0 && <span className="num text-risk">{WORDS.problems(g.stops)}</span>}
              {g.claims > 0 && <span className="num text-grey-6">{WORDS.claims(g.claims)}</span>}
            </button>
          );
        })}
      </fieldset>
    </section>
  );
}

function Steps({ group, cut }: { group: Station; cut: boolean }) {
  const [only, setOnly] = useState(false);
  const [page, setPage] = useState(0);
  const list = only ? group.steps.filter((s) => s.state !== "ok") : group.steps;
  const last = Math.max(0, Math.ceil(list.length / ROWS) - 1);
  const at = Math.min(page, last);
  const shown = list.slice(at * ROWS, at * ROWS + ROWS);
  const pick = (stops: boolean) => {
    setOnly(stops);
    setPage(0);
  };
  const tab = (on: boolean) =>
    `h-7 border-b-2 px-2 ${on ? "border-paper text-paper" : "border-transparent text-grey-6 hover:text-paper"}`;
  return (
    <section aria-labelledby="trace-steps" className="flex min-h-[200px] flex-1 flex-col gap-2">
      <div className="flex flex-none items-end gap-4">
        <h2 id="trace-steps" className="text-head font-medium">
          {stationWord(group.station)}
        </h2>
        <div className="flex gap-1">
          <button
            type="button"
            aria-pressed={!only}
            onClick={() => pick(false)}
            className={tab(!only)}
          >
            {WORDS.all}
          </button>
          {group.stops > 0 && (
            <button
              type="button"
              aria-pressed={only}
              onClick={() => pick(true)}
              className={tab(only)}
            >
              {WORDS.stops(group.stops)}
            </button>
          )}
        </div>
        {cut && <p className="num ml-auto text-grey-6">{WORDS.cut}</p>}
      </div>
      <ol
        data-trace-steps=""
        className="min-h-0 flex-1 overflow-y-auto border border-grey-2 [scrollbar-width:thin]"
      >
        {shown.map((step) => (
          <Row key={step.n} step={step} />
        ))}
      </ol>
      {list.length > ROWS && (
        <div className="flex flex-none items-center gap-3">
          <span className="num text-grey-6">
            {WORDS.page(at * ROWS + 1, at * ROWS + shown.length, list.length)}
          </span>
          <button
            type="button"
            className={button()}
            disabled={at === 0}
            onClick={() => setPage(at - 1)}
          >
            {WORDS.before}
          </button>
          <button
            type="button"
            className={button()}
            disabled={at === last}
            onClick={() => setPage(at + 1)}
          >
            {WORDS.next}
          </button>
        </div>
      )}
    </section>
  );
}

function Row({ step }: { step: TraceStep }) {
  const target = step.target !== null && isRawId(step.target) ? null : step.target;
  const stop =
    step.state === "ok"
      ? null
      : step.reason
        ? REASON_WORD[step.reason]
        : (STEP_STOP_WORD[step.state] ?? null);
  return (
    <li
      data-trace-step=""
      className="grid h-row grid-cols-[72px_minmax(0,1fr)_72px_minmax(0,28%)] items-center gap-4 border-t border-grey-2 px-pad first:border-t-0"
    >
      <span className="num whitespace-nowrap text-grey-5">{clock(step.at)}</span>
      <span className="truncate">{stepWords(step.verb, target)}</span>
      <span className="num whitespace-nowrap text-right text-grey-6">
        {step.ms === null ? "" : howLong(step.ms)}
      </span>
      <span className="truncate text-risk">{stop}</span>
    </li>
  );
}

/** A sum in dollars: "$0.64", and "<$0.01" under a cent. */
export function dollars(usd: number): string {
  return usd > 0 && usd < 0.01 ? "<$0.01" : `$${fixed(usd, 2)}`;
}

function Money({ groups }: { groups: Station[] }) {
  const [open, setOpen] = useState(false);
  const total = groups.reduce((sum, g) => sum + (g.cost ?? 0), 0);
  return (
    <section aria-label={WORDS.money} className="flex-none border-t border-grey-2 pt-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-7 items-center gap-2 text-grey-6 hover:text-paper"
      >
        <svg
          viewBox="0 0 10 10"
          aria-hidden="true"
          className={`size-[10px] ${open ? "rotate-90" : ""}`}
        >
          <path d="M3 1.5 6.5 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
        {WORDS.money}
      </button>
      {open && (
        <dl className="grid max-w-[420px] grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1 pt-1">
          <dt className="font-medium">{WORDS.total}</dt>
          <dd className="num text-right font-medium">{dollars(total)}</dd>
          {groups.map((g) => (
            <div key={g.station} className="contents">
              <dt className="text-grey-6">{stationWord(g.station)}</dt>
              <dd className="num text-right text-grey-6">{dollars(g.cost ?? 0)}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
