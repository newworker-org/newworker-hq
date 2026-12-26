// A request whole: its state, everything that was said and sent, by whom and when, by when we answer while nobody has,
// and one field to write in. Once an answer is sent, it says who goes on with it.

import type { HubRequest } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { type Tone, Word } from "../../work/kit/Say.js";
import { fileHref, requestQuery, sayFailure, useAct } from "../api.js";
import { dayMonth, placeInTime } from "../dates.js";
import { useTyped } from "../kept.js";
import { Named } from "../People.js";
import { ProductName } from "../ProductName.js";
import { isOurs } from "../place.js";
import { inText } from "../WinLink.js";
import { W } from "../words.js";
import { AnswerBy } from "./AnswerBy.js";
import { Reading, useFrame } from "./bits.js";
import { Foot } from "./MeetingWindow.js";

const TONE: Partial<Record<HubRequest["state"], Tone>> = { waits_for_you: "waits", done: "good" };

/** `replied`: the answer has just gone from this window. */
export type Replying = { no: number; replied: boolean; onReplied: (on: boolean) => void };

/** This person may write under it. On our side it is only read. */
export const canReply = (request: HubRequest | undefined) =>
  request?.can.write === true && !isOurs();

const useReply = (no: number) => useTyped(`${useFrame().me.id}.reply.${no}`);

export function SentRequestBody({ no, replied }: Replying) {
  const query = useQuery(requestQuery(no));
  const { today } = useFrame();
  const { data } = query;
  if (!data) return <Reading query={query} blocks={["h-8", "h-20"]} />;
  if (replied) return <Replied request={data} />;
  const said = [
    ...(data.text || data.files.length > 0
      ? [{ id: data.id, by: data.from, at: data.at, text: data.text ?? "", files: data.files }]
      : []),
    ...data.lines.map(({ file, ...one }) => ({ ...one, files: file ? [file] : [] })),
  ];
  return (
    <div className="grid gap-5 p-5 max-rail:p-4">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-grey-5">
        <Word tone={TONE[data.state]}>{W.requestState[data.state]}</Word>
        <span>{W.requestNo(data.no)}</span>
        <span>{W.kind[data.kind]}</span>
        {data.product && <ProductName product={data.product.product} />}
      </p>
      {said.length > 0 && (
        <ol aria-label={W.talk} className="grid gap-4 border-t border-grey-2 pt-5">
          {said.map((one) => {
            const { day, time } = placeInTime(one.at);
            return (
              <li key={one.id} className="grid gap-1.5">
                <span className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <Named person={one.by} />
                  <span className="lbl-plain font-normal text-grey-5">
                    {day === today ? W.today : dayMonth(day)}, {time}
                  </span>
                </span>
                {one.text && <p className="pl-9.5 text-pretty whitespace-pre-line">{one.text}</p>}
                {one.files.map((file) => (
                  <a
                    key={file.id}
                    href={fileHref(file.no)}
                    download={file.name}
                    className={`ml-9.5 justify-self-start ${inText}`}
                  >
                    {file.name}
                  </a>
                ))}
              </li>
            );
          })}
        </ol>
      )}
      {canReply(data) && <Reply no={no} state={data.state} />}
      {data.first_answer_at === null && data.state !== "done" && (
        <div className="border-t border-grey-2 pt-5">
          <AnswerBy {...placeInTime(data.answer_due)} />
        </div>
      )}
    </div>
  );
}

/** Our question asks for an answer; else one may add a word, and a word under a done one opens it again. */
function Reply({ no, state }: { no: number; state: HubRequest["state"] }) {
  const [text, setText] = useReply(no);
  return (
    <Field
      kind="many"
      label={
        state === "waits_for_you" ? W.yourAnswer : state === "done" ? W.writeAgain : W.writeMore
      }
      value={text}
      onChange={setText}
      keepOnEsc
      max={5000}
    />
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
