// A request to read: its number and state, its title, the last word said about it, and by when we answer while nobody
// has. Where our question waits for an answer there is one line to write it in, and once sent, who goes on with it. The
// whole talk stands on the page of requests.

import type { HubRequest } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { requestQuery, sayFailure, useAct } from "../api.js";
import { dayMonth, placeInTime } from "../dates.js";
import { useTyped } from "../kept.js";
import { Named } from "../People.js";
import { W } from "../words.js";
import { AnswerBy } from "./AnswerBy.js";
import { Reading, useFrame } from "./bits.js";
import { Foot } from "./MeetingWindow.js";

const TONE: Record<HubRequest["state"], string> = {
  sent: "bg-grey-2",
  read: "bg-grey-2",
  working: "bg-grey-2",
  waits_for_you: "bg-(--nw-wait-soft) text-(--nw-wait-word)",
  done: "bg-(--nw-good-soft) text-(--nw-good-word)",
};

/** `replied`: the answer has just gone from this window. */
export type Replying = { no: number; replied: boolean; onReplied: (on: boolean) => void };

/** We asked something, and this person may answer it. */
export const canReply = (request: HubRequest | undefined) =>
  request?.state === "waits_for_you" && request.can.write;

const useReply = (no: number) => useTyped(`${useFrame().me.id}.reply.${no}`);

export function SentRequestBody({ no, replied }: Replying) {
  const query = useQuery(requestQuery(no));
  const { today } = useFrame();
  const { data } = query;
  if (!data) return <Reading query={query} blocks={["h-8", "h-20"]} />;
  if (replied) return <Replied request={data} />;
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
      {canReply(data) && <Reply no={no} />}
      {data.first_answer_at === null && data.state !== "done" && (
        <div className="border-t border-grey-2 pt-5">
          <AnswerBy {...placeInTime(data.answer_due)} />
        </div>
      )}
    </div>
  );
}

function Reply({ no }: { no: number }) {
  const [text, setText] = useReply(no);
  return (
    <Field kind="many" label={W.yourAnswer} value={text} onChange={setText} keepOnEsc max={5000} />
  );
}

function Replied({ request }: { request: HubRequest }) {
  return (
    <div className="grid gap-5 p-6 max-rail:p-4">
      <p role="status" className="text-lead font-medium text-(--nw-good-word)">
        {W.replySent}
      </p>
      {request.owner ? (
        <div className="grid gap-2">
          <span className="text-grey-5">{W.goesOn}</span>
          <Named person={request.owner} />
        </div>
      ) : (
        <p>{W.weGoOn}</p>
      )}
    </div>
  );
}

export function SentRequestFoot({ no, onReplied }: Replying) {
  const { data } = useQuery(requestQuery(no));
  const [text, setText] = useReply(no);
  const act = useAct("write_line");
  const words = text.trim();
  if (!data) return null;
  return (
    <Foot
      sum={
        act.error && (
          <span role="alert" className="text-(--nw-late-word)">
            {sayFailure(act.error)}
          </span>
        )
      }
    >
      <Button
        kind="main"
        label={W.send}
        closed={words === ""}
        loading={act.isPending}
        onPress={() =>
          act.mutate(
            { request_id: data.id, text: words },
            {
              taken: () => {
                onReplied(true);
                setText("");
              },
            },
          )
        }
      />
    </Foot>
  );
}
