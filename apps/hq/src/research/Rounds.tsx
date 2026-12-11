// "Son turlar": the Brain's newest research rounds, one line of two rows each (api.md, C5).
// No money here: a finished round's cost shows in its trace and in Analiz only.

import type { researchRound } from "@hq/contracts";
import { useState } from "react";
import type { z } from "zod";
import { type JobLine, minutesStill, tileState, useJobs, waitedLine } from "../shell/jobs.js";
import { RETRY_NOTE, RetryButton } from "../shell/Stuck.js";
import { trDay } from "../ui/dates.js";
import { Alive } from "../upload/Alive.js";
import { DEPTHS, words } from "./words.js";

export type Round = z.infer<typeof researchRound>;
const OPEN = new Set(["queued", "running", "waiting"]);
export const isOpen = (round: Round) => OPEN.has(round.state);
/** A round that has not ended: open, or waiting for a person (its cap, a gate). The live Map stays on it. */
export const notEnded = (round: Round) => isOpen(round) || round.state === "person";

/** Whether an open round's job stopped moving past the stuck limit (the rule of "Tekrar dene"). */
export const roundStuck = (round: Round, jobs: readonly JobLine[] | undefined, now: number) => {
  const job = jobs?.find((j) => j.id === round.task_id);
  return isOpen(round) && job !== undefined && tileState(job, now) === "stuck";
};
const SHOWN = 3;

function Line({ round }: { round: Round }) {
  // The round is a job: when it stopped moving past the limit it says so, with "Tekrar dene".
  const job = useJobs()?.find((j) => j.id === round.task_id);
  const now = Date.now();
  const stuck = job !== undefined && isOpen(round) && tileState(job, now) === "stuck";
  // Only a round that moves blinks: one waiting its turn or stuck never pretends to work.
  // A round whose job waits for a person (a cap stopped a step) stands still, though its root still runs.
  const moving = round.state === "running" && !stuck && job?.state !== "person";
  return (
    <li className="grid gap-1 border-b border-grey-2 px-pad py-3">
      <p className="flex items-center gap-2">
        <span className="font-medium">{DEPTHS[round.depth].word}</span>
        <span className="text-grey-6">· {trDay(round.started_at)} ·</span>
        {moving && <Alive className="live-blink" />}
        {/* One state for one round: a stuck one says Takıldı in its head, in the risk colour. */}
        {stuck ? (
          <span className="text-risk">{words.stuck}</span>
        ) : (
          <span>{words.state[round.state]}</span>
        )}
        {round.make_deck && <span className="ml-auto text-grey-6">{words.deckShort}</span>}
      </p>
      {stuck ? (
        <div className="grid gap-2">
          <p className="flex items-center gap-3">
            <span className="num text-risk">{minutesStill(job, now) ?? 0} dk</span>
            <span className="ml-auto">
              <RetryButton job={job} />
            </span>
          </p>
          <p className="text-grey-5">{RETRY_NOTE}</p>
        </div>
      ) : round.state === "queued" ? (
        // Not taken yet: it says what it waits for and since when, never a row of zeros.
        <p className="num text-grey-6">{waitedLine(round.started_at, Date.now())}</p>
      ) : (
        <p className="num text-grey-6">
          {words.roundCounts(
            round.questions_answered,
            round.questions_asked,
            round.pages_read,
            round.new_claims,
            round.gaps_left,
          )}
        </p>
      )}
    </li>
  );
}

/** The newest three, and "Tümü" for the rest of the read (at most twenty by contract). */
export function Rounds({ rounds }: { rounds: Round[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? rounds : rounds.slice(0, SHOWN);
  return (
    <section aria-labelledby="rounds-head" className="border-b border-grey-2">
      <h3 id="rounds-head" className="lbl px-pad pt-3 text-grey-6">
        {words.rounds}
      </h3>
      {rounds.length === 0 ? (
        <p className="px-pad py-3 text-grey-6">{words.noRounds}</p>
      ) : (
        // After "Tümü" the list scrolls inside about three rounds' height, so the form below stays on
        // screen; it takes the focus so the keys scroll it too.
        <ul
          className={all ? "mt-2 max-h-[13rem] overflow-y-auto" : "mt-2"}
          {...(all ? { tabIndex: 0, "aria-label": words.rounds } : {})}
        >
          {shown.map((round) => (
            <Line key={round.task_id} round={round} />
          ))}
        </ul>
      )}
      {!all && rounds.length > SHOWN && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="num block w-full cursor-pointer px-pad py-3 text-left text-grey-6 -outline-offset-2 hover:bg-grey-2"
        >
          {words.allRounds(rounds.length)}
        </button>
      )}
      {all && rounds.length >= 20 && <p className="px-pad py-3 text-grey-6">{words.lastTwenty}</p>}
    </section>
  );
}
