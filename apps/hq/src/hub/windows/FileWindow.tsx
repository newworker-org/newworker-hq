// Send files: choose or drop them, say what they belong to, and see each one go. One that did not go stays with a word
// on why, and the same button sends it again.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Upload } from "lucide-react";
import { useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { FileDrop } from "../../ui/parts/FileDrop.js";
import { Pick } from "../../ui/parts/Pick.js";
import { type ActBody, homeQuery, readAgain, requestsQuery, sayCode } from "../api.js";
import { addWorking, dayMonth, placeInTime } from "../dates.js";
import { useTyped } from "../kept.js";
import { ProductMark } from "../ProductName.js";
import { atEnd, isLeft, isRefused, outbox, type Sending, useSending } from "../sending.js";
import { sizeOf } from "../size.js";
import { nextOf } from "../stages.js";
import { W } from "../words.js";
import { AnswerBy } from "./AnswerBy.js";
import { useFrame } from "./bits.js";
import { Foot } from "./MeetingWindow.js";

type To = NonNullable<ActBody<"add_file">["to"]>;
type Place = { to: To; name: string; sort?: string; product?: string };

/** What a file can belong to now: the next meeting, the stage each product is at, and the requests still open. */
function usePlaces(): Place[] {
  const { today } = useFrame();
  const home = useQuery(homeQuery).data;
  const requests = useQuery(requestsQuery).data?.requests ?? [];
  const meeting = home?.next_meeting;
  return [
    ...(meeting
      ? [
          {
            to: { kind: "meeting" as const, id: meeting.id },
            ...{ sort: W.meeting, name: dayMonth(placeInTime(meeting.starts_at).day) },
          },
        ]
      : []),
    ...(home?.products ?? []).flatMap((one) => {
      const stage = nextOf(one.stages, today);
      return stage
        ? [
            {
              to: { kind: "stage" as const, id: stage.id },
              name: stage.name,
              product: one.product,
            },
          ]
        : [];
    }),
    ...requests
      .filter((one) => one.state !== "done")
      .map((one) => ({
        to: { kind: "request" as const, id: one.id },
        sort: W.request,
        name: one.title,
      })),
  ];
}

/** The chosen place, kept like everything typed. Empty: none of them. */
function useTo() {
  const { me } = useFrame();
  const places = usePlaces();
  const [key, setKey] = useTyped(`${me.id}.file.to`);
  return { places, chosen: places.find((one) => one.to.id === key), setKey };
}

export function FileBody() {
  const files = useSending();
  const { places, chosen, setKey } = useTo();
  if (atEnd(files)) return <Sent files={files} />;
  const busy = files.some((one) => one.state === "sending");
  // While they go, where they go is settled: it stays in sight.
  const pick = (key: string) => {
    if (!busy) setKey(key);
  };
  return (
    <div className="grid gap-6 p-6 max-rail:p-4">
      <div className="grid gap-3">
        <FileDrop
          label={W.chooseFiles}
          hint={W.atMost}
          icon={<Upload aria-hidden="true" size={20} strokeWidth={1.8} />}
          onFiles={outbox.add}
          className={files.length > 0 ? "min-h-16 py-3" : "min-h-36 py-6"}
        />
        {files.length > 0 && (
          <ul aria-label={W.files} className="divide-y divide-grey-2">
            {files.map((one) => (
              <FileRow key={one.key} one={one} />
            ))}
          </ul>
        )}
      </div>
      {places.length > 0 && (
        <section aria-label={W.belongsTo} className="grid gap-3">
          <h3 className="font-medium">{W.belongsTo}</h3>
          <div className="flex flex-wrap gap-2">
            <Pick
              on={!chosen}
              closed={busy && chosen !== undefined}
              label={W.general}
              onPress={() => pick("")}
              className="h-10 px-3"
            >
              {W.general}
            </Pick>
            {places.map((one) => (
              <Pick
                key={one.to.id}
                on={chosen === one}
                closed={busy && chosen !== one}
                label={`${one.product ?? one.sort}, ${one.name}`}
                onPress={() => pick(one.to.id)}
                className="h-10 max-w-full gap-2 px-3"
              >
                {one.product ? (
                  <span data-product={one.product} className="flex-none">
                    <ProductMark product={one.product} className="size-3.5" />
                  </span>
                ) : (
                  <span className="flex-none text-grey-5">{one.sort}</span>
                )}
                <span className="truncate">{one.name}</span>
              </Pick>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

const sayWhy = (why: NonNullable<Sending["why"]>) => (why === "empty" ? W.emptyFile : sayCode(why));

function FileRow({ one }: { one: Sending }) {
  const { file, state, why } = one;
  const percent = Math.round(one.part * 100);
  return (
    <li className="grid gap-1.5 py-2">
      <span className="flex min-h-9 items-center gap-3">
        <span className="grid min-w-0 flex-1">
          <span className="truncate font-medium">{file.name}</span>
          {why ? (
            <span role="alert" className="text-(--nw-late-word)">
              {sayWhy(why)}
            </span>
          ) : (
            <span className="text-grey-5">{sizeOf(file.size)}</span>
          )}
        </span>
        {state === "sending" && <span className="num">%{percent}</span>}
        {state === "sent" && (
          <Check
            role="img"
            aria-label={W.fileSent}
            size={20}
            strokeWidth={2}
            className="mr-2 text-(--nw-good-word)"
          />
        )}
        {(state === "ready" || state === "failed") && (
          <Button
            kind="icon"
            icon="close"
            label={W.takeOut(file.name)}
            onPress={() => outbox.drop(one.key)}
          />
        )}
      </span>
      {state === "sending" && (
        <svg
          viewBox="0 0 100 4"
          preserveAspectRatio="none"
          role="progressbar"
          aria-label={file.name}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="block h-1 w-full"
        >
          <path d="M0 0H100V4H0Z" className="fill-grey-2" />
          <path d={`M0 0H${percent}V4H0Z`} className="fill-paper" />
        </svg>
      )}
    </li>
  );
}

/** When they went, worked out once: the hour we answer by counts from there. */
function Sent({ files }: { files: Sending[] }) {
  const { today } = useFrame();
  const { data } = useQuery(requestsQuery);
  const [time] = useState(() => placeInTime(new Date().toISOString()).time);
  const sent = files.filter((one) => one.state === "sent");
  const refused = files.filter((one) => one.state === "failed");
  return (
    <div className="grid gap-5 p-6 max-rail:p-4">
      <p role="status" className="text-lead font-medium text-(--nw-good-word)">
        {W.filesSent(sent.length)}
      </p>
      <ul className="grid gap-1">
        {sent.map((one) => (
          <li key={one.key} className="truncate">
            {one.file.name}
          </li>
        ))}
      </ul>
      {data && (
        <AnswerBy {...addWorking(today, time, data.answer_minutes.ask, data.working_hours)} />
      )}
      {refused.length > 0 && (
        <section
          aria-label={W.filesFailed(refused.length)}
          className="grid gap-2 border-t border-grey-2 pt-5"
        >
          <h3 className="font-medium">{W.filesFailed(refused.length)}</h3>
          <ul className="grid gap-2">
            {refused.map((one) => (
              <li key={one.key} className="grid">
                <span className="truncate">{one.file.name}</span>
                {one.why && <span className="text-(--nw-late-word)">{sayWhy(one.why)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function FileFoot() {
  const files = useSending();
  const queries = useQueryClient();
  const { chosen, setKey } = useTo();
  if (atEnd(files)) return null;
  const busy = files.some((one) => one.state === "sending");
  const left = files.filter(isLeft);
  const kept = files.filter((one) => !isRefused(one));
  const again = left.length > 0 && left.every((one) => one.state === "failed");
  const size = kept.reduce((all, one) => all + one.file.size, 0);
  return (
    <Foot sum={kept.length > 0 ? `${W.count.files(kept.length)}, ${sizeOf(size)}` : W.noFile}>
      <Button
        kind="main"
        label={again ? W.retry : W.send}
        closed={left.length === 0 && !busy}
        loading={busy}
        onPress={() =>
          void outbox.send(chosen?.to, () => {
            if (atEnd(outbox.get())) setKey("");
            void readAgain(queries);
          })
        }
      />
    </Foot>
  );
}
