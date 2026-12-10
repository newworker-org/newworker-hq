// "Son turlar": the Brain's newest research rounds, one line of two rows each (api.md, C5).
// No money here: a finished round's cost shows in its trace and in Analiz only.

import type { researchRound } from "@hq/contracts";
import { useState } from "react";
import type { z } from "zod";
import { queuedLine } from "../shell/jobs.js";
import { trDay } from "../ui/dates.js";
import { Alive } from "../upload/Alive.js";
import { DEPTHS, words } from "./words.js";

export type Round = z.infer<typeof researchRound>;
const OPEN = new Set(["queued", "running", "waiting"]);
export const isOpen = (round: Round) => OPEN.has(round.state);
const SHOWN = 3;

function Line({ round }: { round: Round }) {
  return (
    <li className="grid gap-1 border-b border-grey-2 px-pad py-3">
      <p className="flex items-center gap-2">
        <span className="font-medium">{DEPTHS[round.depth].word}</span>
        <span className="text-grey-6">· {trDay(round.started_at)} ·</span>
        {isOpen(round) && <Alive className="live-blink" />}
        <span>{words.state[round.state]}</span>
        {round.make_deck && <span className="ml-auto text-grey-6">{words.deckShort}</span>}
      </p>
      {round.state === "queued" ? (
        // Not taken yet: it says what it waits for and since when, never a row of zeros.
        <p className="num text-grey-6">{queuedLine(round.started_at, Date.now())}</p>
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
