// A new day for a stage: the agreed one, the one asked for, why, and the answer. What it shows comes from the stage
// itself, so after the answer (and after a reload) it says what was answered.

import type { HubStage } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { sayFailure, stageQuery, useAct } from "../api.js";
import { dayMonth, daysBetween } from "../dates.js";
import { giveCalendarFile } from "../ics.js";
import { useTyped } from "../kept.js";
import { Named } from "../People.js";
import { W } from "../words.js";
import { Leaf, Quiet, Reading, useFrame } from "./bits.js";
import { Foot } from "./MeetingWindow.js";

export type Saying = { saying: boolean; say: (on: boolean) => void };

/** The newest question about the day, and the day that was agreed when it was asked. */
export function questionOf(stage: HubStage) {
  const at = stage.dates.findLastIndex((one) => one.state !== "first");
  const asked = stage.dates[at];
  if (!asked) return null;
  const before = stage.dates
    .slice(0, at)
    .findLast((one) => one.state === "first" || one.state === "accepted");
  return { asked, from: before?.date ?? stage.first_date };
}

/** What can be done here now: answer it, put the agreed day in a calendar, or nothing (then the window has no foot). */
export function doable(stage: HubStage | undefined): "answer" | "calendar" | null {
  const state = stage && questionOf(stage)?.asked.state;
  if (state === "accepted") return "calendar";
  return state === "asked" && stage?.can.answer_date ? "answer" : null;
}

export function DateBody({ no, saying, say }: { no: number } & Saying) {
  const query = useQuery(stageQuery(no));
  const { me } = useFrame();
  const stage = query.data;
  const found = stage && questionOf(stage);
  const [why, setWhy] = useTyped(`${me.id}.why.${found?.asked.id ?? ""}`);
  const answer = useAnswer(stage, say);
  const box = useRef<HTMLDivElement>(null);
  // "Uygun değil" was pressed: the line to write is under the hand.
  useEffect(() => {
    if (saying) box.current?.querySelector("input")?.focus();
  }, [saying]);
  if (!stage) return <Reading query={query} blocks={["h-32 w-full", "h-12 w-full"]} />;
  if (!found)
    return (
      <div className="p-6 max-rail:p-4">
        <Quiet>{W.noQuestion}</Quiet>
      </div>
    );
  const { asked, from } = found;
  const apart = daysBetween(from, asked.date);
  const open = asked.state === "asked";
  const yes = asked.state === "accepted";
  return (
    <div className="grid gap-5 p-6 max-rail:p-4">
      {!open && (
        <p role="status" className={`text-lead font-medium ${yes ? "text-(--nw-good-word)" : ""}`}>
          {yes ? W.accepted : asked.state === "declined" ? W.declined : W.dateState.withdrawn}
        </p>
      )}
      <div className="grid grid-cols-[1fr_72px_1fr] items-end">
        <div className="grid gap-2">
          <span className="text-grey-5">{yes ? W.previous : W.agreed}</span>
          {/* The day that no longer holds goes quiet. */}
          <Leaf day={from} large look={yes ? "quiet" : open ? "plain" : "good"} />
        </div>
        <span className="grid h-32 place-items-center content-center gap-1 text-center text-grey-6">
          <ArrowRight aria-hidden="true" size={20} strokeWidth={1.6} />
          {apart > 0 ? W.later(apart) : W.earlier(-apart)}
        </span>
        <div className="grid gap-2">
          <span className="text-grey-5">{yes ? W.agreed : W.suggested}</span>
          <Leaf day={asked.date} large look={yes ? "good" : open ? "wait" : "quiet"} />
        </div>
      </div>
      {!open && !yes && <p>{W.staysOn(dayMonth(stage.date))}</p>}
      {(asked.reason || asked.asked_by) && open && (
        <div className="grid gap-2 border-t border-grey-2 pt-4">
          {asked.reason && <p>{asked.reason}</p>}
          {asked.asked_by && <Named person={asked.asked_by} />}
        </div>
      )}
      {open && saying && (
        <div ref={box}>
          <Field
            label={W.declineWhy}
            value={why}
            onChange={setWhy}
            onSend={() => answer.no()}
            keepOnEsc
            max={1000}
          />
        </div>
      )}
      {open && !stage.can.answer_date && <Quiet>{W.notYours}</Quiet>}
    </div>
  );
}

function useAnswer(stage: HubStage | undefined, say: (on: boolean) => void) {
  const { me } = useFrame();
  const found = stage && questionOf(stage);
  const id = found?.asked.id ?? "";
  const [why, setWhy] = useTyped(`${me.id}.why.${id}`);
  const act = useAct("answer_date");
  return {
    act,
    why,
    yes: () => act.mutate({ date_id: id, answer: "accepted" }),
    no: () => {
      const note = why.trim();
      if (note === "" || act.isPending) return;
      act.mutate(
        { date_id: id, answer: "declined", note },
        {
          onSuccess: () => {
            setWhy("");
            say(false);
          },
        },
      );
    },
  };
}

export function DateFoot({ no, saying, say }: { no: number } & Saying) {
  const { data: stage } = useQuery(stageQuery(no));
  const { act, why, yes, no: decline } = useAnswer(stage, say);
  const found = stage && questionOf(stage);
  if (!stage || !found) return null;
  const { asked } = found;
  const now = doable(stage);
  if (now === null) return null;
  if (now === "calendar")
    return (
      <Foot>
        <Button
          kind="main"
          label={W.toCalendar}
          onPress={() =>
            giveCalendarFile(
              {
                uid: `stage-${stage.id}`,
                title: stage.name,
                day: asked.date,
                version: stage.dates.length,
              },
              `asama-${stage.no}`,
            )
          }
        />
      </Foot>
    );
  const failed = act.error && (
    <span role="alert" className="text-(--nw-late-word)">
      {sayFailure(act.error)}
    </span>
  );
  return saying ? (
    <Foot sum={failed}>
      <Button label={W.giveUp} onPress={() => say(false)} />
      <Button
        kind="main"
        label={W.send}
        closed={why.trim() === ""}
        loading={act.isPending}
        onPress={decline}
      />
    </Foot>
  ) : (
    <Foot sum={failed}>
      <Button label={W.decline} closed={act.isPending} onPress={() => say(true)} />
      <Button kind="main" label={W.accept} loading={act.isPending} onPress={yes} />
    </Foot>
  );
}
