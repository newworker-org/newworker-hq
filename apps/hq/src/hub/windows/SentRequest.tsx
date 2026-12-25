// A request to read: its number and state, its title, the last word said about it, and by when we answer while nobody
// has. There is nothing to write in here: the whole talk stands on the page of requests.

import type { HubRequest } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { requestQuery } from "../api.js";
import { dayMonth, placeInTime } from "../dates.js";
import { Named } from "../People.js";
import { W } from "../words.js";
import { AnswerBy } from "./AnswerBy.js";
import { Reading, useFrame } from "./bits.js";

const TONE: Record<HubRequest["state"], string> = {
  sent: "bg-grey-2",
  read: "bg-grey-2",
  working: "bg-grey-2",
  waits_for_you: "bg-(--nw-wait-soft) text-(--nw-wait-word)",
  done: "bg-(--nw-good-soft) text-(--nw-good-word)",
};

export function SentRequestBody({ no }: { no: number }) {
  const query = useQuery(requestQuery(no));
  const { today } = useFrame();
  const { data } = query;
  if (!data) return <Reading query={query} blocks={["h-8", "h-20"]} />;
  const line = data.lines.at(-1);
  const last = line ?? (data.text ? { by: data.from, at: data.at, text: data.text } : null);
  const said = last && placeInTime(last.at);
  return (
    <div className="grid gap-5 p-6 max-rail:p-4">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className={`px-2 py-0.5 ${TONE[data.state]}`}>{W.requestState[data.state]}</span>
        <span className="text-grey-5">{W.requestNo(data.no)}</span>
      </p>
      {last && said && (
        <section aria-label={W.lastWord} className="grid gap-3 border-t border-grey-2 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <Named person={last.by} />
            <span className="text-grey-5">
              {said.day === today ? W.today : dayMonth(said.day)}, {said.time}
            </span>
          </div>
          <p className="text-lead text-pretty whitespace-pre-line">{last.text}</p>
        </section>
      )}
      {data.first_answer_at === null && data.state !== "done" && (
        <div className="border-t border-grey-2 pt-5">
          <AnswerBy {...placeInTime(data.answer_due)} />
        </div>
      )}
    </div>
  );
}
