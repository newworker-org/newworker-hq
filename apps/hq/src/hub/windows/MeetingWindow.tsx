// A meeting in a window, in both of its states. Afterwards: what was planned, what was talked about, what was decided and
// who does what. Before: what will be talked about, and what is still open from the last time.

import type { HubDecision, HubMeeting, HubTask } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, FileText, Minus } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { Tick } from "../../ui/parts/Pick.js";
import { meetingQuery, sayFailure, useAct } from "../api.js";
import { dayMonth, fullDay, howFar, placeInTime } from "../dates.js";
import { giveCalendarFile } from "../ics.js";
import { useTyped } from "../kept.js";
import { useHubNav } from "../nav.js";
import { Named, nameOf } from "../People.js";
import { ProductName } from "../ProductName.js";
import { inText, WinLink } from "../WinLink.js";
import { W } from "../words.js";
import { Part, Quiet, Reading, useFrame } from "./bits.js";

const BLOCKS = ["h-6 w-3/5", "h-48 w-full"];

export function MeetingBody({ no }: { no: number }) {
  const query = useQuery(meetingQuery(no));
  if (!query.data) return <Reading query={query} blocks={BLOCKS} />;
  return query.data.state === "planned" ? (
    <Before meeting={query.data} />
  ) : (
    <After meeting={query.data} />
  );
}

export function MeetingFoot({ no }: { no: number }) {
  const { data } = useQuery(meetingQuery(no));
  const { today } = useFrame();
  const nav = useHubNav();
  if (!data) return null;
  const { day } = placeInTime(data.starts_at);
  if (data.state === "planned")
    return (
      <Foot sum={<b>{howFar(day, today)}</b>}>
        <Button
          kind={day === today && data.link ? "quiet" : "main"}
          label={W.toCalendar}
          onPress={() => calendarOf(data)}
        />
        {/* The door of the room is the one thing to press on the day itself. Before it, the link stands beside the hour. */}
        {day === today && data.link && <Button kind="main" label={W.join} href={data.link} />}
      </Foot>
    );
  // With a next one planned, what is left to say goes on its agenda. Without one, it is planned here.
  const { next } = data;
  return (
    <Foot>
      <Button
        kind="main"
        label={next ? W.toNext(dayMonth(placeInTime(next.starts_at).day)) : W.planNext}
        onPress={() =>
          nav.open(
            next
              ? { kind: "meeting", no: next.no, step: null }
              : { kind: "meeting", no, step: "next" },
          )
        }
      />
    </Foot>
  );
}

export function Foot({ sum, children }: { sum?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <span className="min-w-0 flex-1 truncate text-grey-6">{sum}</span>
      {children}
    </div>
  );
}

const calendarOf = (m: HubMeeting) =>
  giveCalendarFile(
    {
      uid: `meeting-${m.id}`,
      title: m.title,
      start: m.starts_at,
      minutes: m.minutes,
      // A moved meeting moves in the calendar too.
      version: m.moved_from ? 1 : 0,
      place: W.place[m.place],
      ...(m.link ? { link: m.link } : {}),
    },
    `gorusme-${m.no}`,
  );

// ---------- afterwards ----------

function After({ meeting: m }: { meeting: HubMeeting }) {
  const joined = m.people.filter((one) => one.joined);
  const summary = m.notes.items.find((one) => one.topic === null);
  const talked = m.notes.items.filter((one) => one.topic !== null);
  const shared = m.notes.state === "shared";
  const line =
    m.state === "cancelled"
      ? W.cancelled
      : shared
        ? summary?.text
        : m.notes.state === "draft"
          ? W.noteComingLine
          : W.noNote;
  return (
    <div className="@container">
      <div className="grid gap-4 border-b border-grey-2 px-6 py-5 max-rail:px-4">
        <PhoneLine meeting={m} />
        {line && (
          <p className={`max-w-[68ch] text-lead ${shared ? "font-medium" : "text-grey-5"}`}>
            {line}
          </p>
        )}
        {joined.length > 0 && (
          <ul aria-label={W.joined} className="flex flex-wrap gap-x-6 gap-y-2">
            {joined.map(({ person }) => (
              <li key={person.id}>
                <Named person={person} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <div
        className={`grid grid-cols-1 ${shared ? "@min-[640px]:grid-cols-2 @min-[940px]:grid-cols-[4fr_5fr_6fr]" : ""}`}
      >
        <div className="grid content-start gap-8 p-6 max-rail:p-4">
          <Part name={W.planned} count={m.points.length}>
            <Points points={m.points} quiet={!shared} />
          </Part>
          <Files files={m.files} />
        </div>
        {shared && (
          <Part name={W.talked} className="p-6 max-rail:p-4 max-rail:pt-2">
            {talked.length === 0 && <Quiet>{W.noPoints}</Quiet>}
            <div className="grid gap-4">
              {talked.map((one) => (
                <div key={one.id} className="grid gap-0.5">
                  <h4 className="font-medium">{one.topic}</h4>
                  <p className="text-grey-6">{one.text}</p>
                </div>
              ))}
            </div>
          </Part>
        )}
        {shared && (
          // What is left of the hour: it stands on the ground of the page, apart from what was said.
          <div className="grid content-start gap-8 bg-night p-6 max-rail:p-4 @min-[640px]:col-span-2 @min-[940px]:col-span-1">
            <Part name={W.decisions} count={m.decisions.length}>
              <Decisions decisions={m.decisions} />
            </Part>
            <Part name={W.tasks} count={m.tasks.length}>
              <Tasks tasks={m.tasks} />
            </Part>
          </div>
        )}
      </div>
    </div>
  );
}

/** On a phone the head holds the title only: the day and the product stand first in the window. */
function PhoneLine({ meeting: m }: { meeting: HubMeeting }) {
  return (
    <p className="flex flex-wrap gap-x-4 text-grey-5 rail:hidden">
      {m.state !== "planned" && <span>{fullDay(placeInTime(m.starts_at).day)}</span>}
      {m.product && <ProductName product={m.product.product} />}
    </p>
  );
}

const POINT = {
  open: { icon: Minus, tone: "text-grey-5" },
  talked: { icon: Check, tone: "text-(--nw-good-word)" },
  moved: { icon: ArrowRight, tone: "text-(--nw-meet-word)" },
};
/** What was planned, and what became of it. `quiet`: nothing is said of it yet (the notes are not there). */
function Points({ points, quiet = false }: { points: HubMeeting["points"]; quiet?: boolean }) {
  if (points.length === 0) return <Quiet>{W.noPoints}</Quiet>;
  return (
    <ul className="grid gap-3">
      {points.map((point) => {
        const { icon: Mark, tone } = POINT[point.state];
        return (
          <li key={point.id} className="flex gap-2.5">
            {!quiet && (
              <Mark
                aria-hidden="true"
                size={18}
                strokeWidth={2}
                className={`mt-0.5 flex-none ${tone}`}
              />
            )}
            <span className="grid min-w-0">
              <span>{point.text}</span>
              {quiet ? null : point.moved_to ? (
                <WinLink
                  to={{ kind: "meeting", no: point.moved_to.no, step: null }}
                  className={`justify-self-start text-grey-5 ${inText}`}
                >
                  {W.movedTo(dayMonth(placeInTime(point.moved_to.starts_at).day))}
                </WinLink>
              ) : (
                <span className={point.state === "talked" ? "sr-only" : "text-grey-5"}>
                  {W.point[point.state]}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const DATE_LOOK = {
  first: "",
  asked: "bg-(--nw-wait-soft) text-(--nw-wait-word)",
  accepted: "bg-(--nw-good-soft) text-(--nw-good-word)",
  declined: "bg-(--nw-late-soft) text-(--nw-late-word)",
  withdrawn: "bg-grey-2 text-grey-6",
};
/** Each decision with the reason it was made for and the day it touches. */
function Decisions({ decisions }: { decisions: HubDecision[] }) {
  if (decisions.length === 0) return <Quiet>{W.noDecisions}</Quiet>;
  return (
    <ul className="grid gap-4">
      {decisions.map((one) => (
        <li key={one.id} className="grid gap-1">
          <span className="font-medium">{one.text}</span>
          {one.reason && <span className="text-grey-5">{one.reason}</span>}
          {one.stage && (
            <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 pt-0.5">
              <ProductName product={one.stage.product} />
              <span>{one.stage.name}</span>
              {one.date && (
                <WinLink
                  to={{ kind: "stage", no: one.stage.no, step: "date" }}
                  className={`flex items-center gap-1.5 px-2 py-0.5 hov:underline ${DATE_LOOK[one.date.state]}`}
                >
                  <s>{dayMonth(one.date.from)}</s>
                  <ArrowRight aria-hidden="true" size={14} strokeWidth={2} />
                  <b className="font-medium">{dayMonth(one.date.to)}</b>
                  <span className="sr-only">
                    {one.date.state === "asked"
                      ? W.dateWaits
                      : one.date.state === "first"
                        ? ""
                        : W.dateState[one.date.state]}
                  </span>
                </WinLink>
              )}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Who does what by when: the open ones first, a late one in red, my own with a box to tick. */
function Tasks({ tasks }: { tasks: HubTask[] }) {
  const { today, me } = useFrame();
  const tick = useAct("tick_task");
  if (tasks.length === 0) return <Quiet>{W.noTasks}</Quiet>;
  const open = (task: HubTask) => task.done_at === null;
  const sorted = [...tasks].sort((a, b) => Number(open(b)) - Number(open(a)));
  return (
    <ul className="grid gap-3">
      {sorted.map((task) => {
        const late = open(task) && task.due !== null && task.due < today;
        const mine = task.owner.id === me.id;
        return (
          <li key={task.id} className="flex gap-3">
            <span className="mt-0.5">
              <Tick
                on={!open(task)}
                label={`${W.markDone}: ${task.text}`}
                busy={tick.isPending && tick.variables?.task_id === task.id}
                onPress={open(task) && mine ? () => tick.mutate({ task_id: task.id }) : undefined}
              />
            </span>
            <span className="grid min-w-0 flex-1">
              <span className={open(task) ? "" : "text-grey-5"}>{task.text}</span>
              <span className="text-grey-5">
                {mine ? W.you : nameOf(task.owner)}
                {task.done_at !== null
                  ? `, ${W.doneOn(dayMonth(placeInTime(task.done_at).day))}`
                  : null}
                {tick.error && tick.variables?.task_id === task.id && (
                  <span role="alert" className="block text-(--nw-late-word)">
                    {sayFailure(tick.error)}
                  </span>
                )}
              </span>
            </span>
            {open(task) && task.due && (
              <span
                className={`flex-none ${late ? "self-start bg-(--nw-late-soft) px-2 text-(--nw-late-word)" : ""}`}
              >
                {dayMonth(task.due)}
                {late && <span className="sr-only">, {W.late}</span>}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Files({ files }: { files: HubMeeting["files"] }) {
  if (files.length === 0) return null;
  return (
    <Part name={W.files} count={files.length}>
      <ul className="grid gap-2">
        {files.map((file) => (
          <FileLine key={file.id} name={file.name} />
        ))}
      </ul>
    </Part>
  );
}
const FileLine = ({ name }: { name: string }) => (
  <li className="flex min-w-0 items-start gap-2.5">
    <FileText
      aria-hidden="true"
      size={18}
      strokeWidth={1.6}
      className="mt-0.5 flex-none text-grey-5"
    />
    <span className="min-w-0 break-words">{name}</span>
  </li>
);

// ---------- before ----------

function Before({ meeting: m }: { meeting: HubMeeting }) {
  const { time } = placeInTime(m.starts_at);
  return (
    <div className="@container">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-b border-grey-2 px-6 py-5 text-lead max-rail:px-4">
        <span className="font-medium">
          {fullDay(placeInTime(m.starts_at).day)}, {time}
        </span>
        <span className="text-grey-6">{W.minutes(m.minutes)}</span>
        {m.link ? (
          <a href={m.link} target="_blank" rel="noreferrer" className={inText}>
            {W.place[m.place]}
          </a>
        ) : (
          <span className="text-grey-6">{W.place[m.place]}</span>
        )}
        {m.moved_from && (
          <s className="text-grey-5">
            <span className="sr-only">{W.oldDate} </span>
            {dayMonth(placeInTime(m.moved_from).day)}
          </s>
        )}
        <PhoneLine meeting={m} />
      </div>
      <div
        className={`grid grid-cols-1 @min-[640px]:grid-cols-2 ${m.last_time ? "@min-[940px]:grid-cols-[6fr_5fr_4fr]" : ""}`}
      >
        <Part name={W.agenda} count={m.points.length} className="p-6 max-rail:p-4">
          <Agenda meeting={m} />
        </Part>
        {m.last_time && <LastTime meeting={m} last={m.last_time} />}
        <div
          className={`grid content-start gap-8 p-6 max-rail:p-4 ${m.last_time ? "@min-[640px]:col-span-2 @min-[640px]:grid-cols-2 @min-[940px]:col-span-1 @min-[940px]:grid-cols-1" : ""}`}
        >
          <Part name={W.invited} count={m.people.length}>
            <ul className="grid gap-2.5">
              {m.people.map(({ person, coming }) => (
                <li key={person.id}>
                  <Named
                    person={person}
                    line={coming === "yes" ? undefined : W.answer[coming ?? "none"]}
                  />
                </li>
              ))}
            </ul>
          </Part>
          <Files files={m.files} />
        </div>
      </div>
    </div>
  );
}

/** What will be talked about, and a line to add to it. */
function Agenda({ meeting: m }: { meeting: HubMeeting }) {
  const { me } = useFrame();
  const [text, setText] = useTyped(`${me.id}.point.${m.id}`);
  const add = useAct("add_point");
  const send = () => {
    const words = text.trim();
    if (words === "" || add.isPending) return;
    add.mutate({ meeting_id: m.id, text: words }, { onSuccess: () => setText("") });
  };
  return (
    <>
      {m.points.length === 0 && <Quiet>{W.noPoints}</Quiet>}
      <ol className="grid gap-3">
        {m.points.map((point, i) => (
          <li key={point.id} className="flex gap-3">
            <span aria-hidden="true" className="num mt-0.5 w-4 flex-none text-grey-5">
              {i + 1}
            </span>
            <span className="grid min-w-0">
              <span className="font-medium">{point.text}</span>
              {point.by && <span className="text-grey-5">{nameOf(point.by)}</span>}
              {point.file && <span className="text-grey-5">{point.file.name}</span>}
            </span>
          </li>
        ))}
      </ol>
      {m.can.add_point && (
        <div className="flex items-end gap-2 pt-2 pb-5">
          <Field
            label={W.addPoint}
            hideLabel
            example={W.pointExample}
            value={text}
            onChange={setText}
            onSend={send}
            keepOnEsc
            max={300}
            loading={add.isPending}
            error={add.error ? sayFailure(add.error) : undefined}
            className="min-w-0 flex-1"
          />
          <Button label={W.add} closed={text.trim() === ""} onPress={send} className="h-10" />
        </div>
      )}
    </>
  );
}

/** What the meetings before left open, and what the last of them decided. While its note is written, one line says so. */
function LastTime({
  meeting: m,
  last,
}: {
  meeting: HubMeeting;
  last: NonNullable<HubMeeting["last_time"]>;
}) {
  const shared = last.notes === "shared";
  const before = useQuery({ ...meetingQuery(last.no), enabled: shared });
  const decisions = before.data?.decisions ?? [];
  const tasks = last.tasks.filter((task) => task.done_at === null);
  // A point that was moved here stands on the agenda already.
  const points = last.points.filter((point) => point.moved_to?.no !== m.no);
  const day = dayMonth(placeInTime(last.starts_at).day);
  const nothing = shared && before.data && tasks.length + points.length + decisions.length === 0;
  return (
    <div className="grid content-start gap-6 bg-night p-6 max-rail:p-4">
      <h3 className="flex items-baseline justify-between gap-2 text-lead font-medium">
        {W.lastTime}
        {shared && (
          <WinLink
            to={{ kind: "meeting", no: last.no, step: null }}
            className={`text-body font-normal text-grey-6 ${inText}`}
          >
            {day}
          </WinLink>
        )}
      </h3>
      {nothing && <Quiet>{W.nothingOpen}</Quiet>}
      {points.length > 0 && (
        <Under name={W.openPoints}>
          <ul className="grid gap-2">
            {points.map((point) => (
              <li key={point.id}>{point.text}</li>
            ))}
          </ul>
        </Under>
      )}
      {tasks.length > 0 && (
        <Under name={W.openTasks}>
          <Tasks tasks={tasks} />
        </Under>
      )}
      {decisions.length > 0 && (
        <Under name={W.decisions}>
          <Decisions decisions={decisions} />
        </Under>
      )}
      {last.notes === "draft" && (
        <p className="num text-grey-5">
          <WinLink to={{ kind: "meeting", no: last.no, step: null }} className={inText}>
            {W.noteOfComing(day)}
          </WinLink>
        </p>
      )}
    </div>
  );
}
function Under({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid gap-2.5">
      <h4 className="text-grey-5">{name}</h4>
      {children}
    </div>
  );
}
