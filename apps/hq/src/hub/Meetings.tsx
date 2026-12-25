// Görüşmeler: a month with its meetings and, beside it, the next one with its day, people and agenda. Under them the past
// ones, where a line says what each was about, and a search through every note and decision that was shared. A phone gets
// the next one and the list first. Each meeting opens in its window.

import { HUB_SEARCH_LETTERS, type HubMeetingShort } from "@hq/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { H1 } from "../ui/bits.js";
import { Button } from "../ui/parts/Button.js";
import { Field } from "../ui/parts/Field.js";
import { meetingQuery, meetingsQuery, searchQuery } from "./api.js";
import { MonthCalendar } from "./Calendar.js";
import { dayName, fullDay, howFar, placeInTime, yearOf } from "./dates.js";
import { usePageTitle } from "./Frame.js";
import { useNarrow } from "./narrow.js";
import { useHubNav } from "./nav.js";
import { Named } from "./People.js";
import { ProductName } from "./ProductName.js";
import { isOurs } from "./place.js";
import { inText, WinLink } from "./WinLink.js";
import { Leaf, Quiet, Reading, useFrame } from "./windows/bits.js";
import { W } from "./words.js";

/** How many past meetings stand before the rest is asked for. */
const PAST_FIRST = 12;

export function Meetings() {
  usePageTitle(W.tabs.meetings);
  const nav = useHubNav();
  const query = useQuery(meetingsQuery);
  return (
    <div className="grid gap-6 px-4.5 py-6 max-rail:gap-5 max-rail:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <H1 className="text-title outline-none">{W.tabs.meetings}</H1>
        <span className="flex flex-wrap gap-2">
          {!isOurs() && (
            <Button label={W.calendarAddress} onPress={() => nav.open({ kind: "calendar" })} />
          )}
          <Button
            kind="main"
            label={W.askMeeting}
            closed={isOurs()}
            onPress={() => nav.open({ kind: "ask" })}
          />
        </span>
      </div>
      {query.data ? (
        <Page meetings={query.data.meetings} />
      ) : (
        <Reading query={query} blocks={["h-60 w-full", "h-60 w-full"]} />
      )}
    </div>
  );
}

function Page({ meetings }: { meetings: HubMeetingShort[] }) {
  const { today } = useFrame();
  const narrow = useNarrow();
  const [picked, pick] = useState<string | null>(null);
  // The next one first; the past from the newest.
  const coming = meetings.filter((one) => one.state === "planned").reverse();
  const past = meetings.filter((one) => one.state !== "planned");
  // The calendar opens on the month of the next one, so that the two beside each other say the same.
  const next = coming[0];
  const month = picked ?? (next ? placeInTime(next.starts_at).day : today).slice(0, 7);
  const calendar = <MonthCalendar month={month} onMonth={pick} meetings={meetings} today={today} />;
  const ahead = <Ahead coming={coming} />;
  if (narrow)
    return (
      <>
        {ahead}
        <Past past={past} />
        {calendar}
      </>
    );
  return (
    <>
      <div className="grid items-start gap-x-10 gap-y-8 side:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        {calendar}
        {ahead}
      </div>
      <Past past={past} />
    </>
  );
}

/** The next meeting with its agenda and people, and the ones after it in short. */
function Ahead({ coming }: { coming: HubMeetingShort[] }) {
  const [next, ...later] = coming;
  return (
    <section aria-label={W.nextMeeting} className="grid content-start gap-3">
      {/* As tall as the calendar's row beside it, so the two names stand on one line. */}
      <h2 className="flex h-9 items-center text-lead font-medium">{W.nextMeeting}</h2>
      {!next && <Quiet>{W.noPlanned}</Quiet>}
      {next && <Next meeting={next} />}
      {later.length > 0 && (
        <ul className="border-t border-grey-3">
          {later.map((one) => (
            <li key={one.id} className="border-b border-grey-2">
              <Line meeting={one} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Next({ meeting: m }: { meeting: HubMeetingShort }) {
  const { today } = useFrame();
  const { day, time } = placeInTime(m.starts_at);
  // The agenda stands in the meeting itself. Until it is read, the card says how many points it has.
  const whole = useQuery(meetingQuery(m.no)).data;
  return (
    <div className="grid border border-grey-3 bg-grey-1">
      <div className="grid border-b border-grey-2">
        <WinLink
          to={{ kind: "meeting", no: m.no, step: null }}
          className="flex items-start gap-4 p-4 pb-2 hov:bg-grey-2 prs:bg-grey-2"
        >
          <Leaf day={day} look="meet" />
          <span className="grid min-w-0 flex-1 gap-1">
            <span className="text-lead font-medium">{m.title}</span>
            <span className="text-grey-6">
              {dayName(day)} {time}
            </span>
            <span className="text-grey-5">{howFar(day, today)}</span>
          </span>
        </WinLink>
        <span className="flex flex-wrap gap-x-4 px-4 pb-4 text-grey-5">
          {m.link ? (
            <a href={m.link} target="_blank" rel="noreferrer" className={inText}>
              {W.place[m.place]}
            </a>
          ) : (
            <span>{W.place[m.place]}</span>
          )}
          {m.product && <ProductName product={m.product.product} />}
        </span>
      </div>
      <div className="grid gap-2 border-b border-grey-2 p-4">
        <h3 className="text-grey-5">{W.agenda}</h3>
        {m.points === 0 ? (
          <Quiet>{W.noPoints}</Quiet>
        ) : whole ? (
          <ol className="grid gap-1.5">
            {whole.points.map((point, i) => (
              <li key={point.id} className="flex gap-3">
                <span aria-hidden="true" className="num w-4 flex-none text-grey-5">
                  {i + 1}
                </span>
                <span className="min-w-0">{point.text}</span>
              </li>
            ))}
          </ol>
        ) : (
          <Quiet>{W.count.points(m.points)}</Quiet>
        )}
      </div>
      <ul aria-label={W.invited} className="flex flex-wrap gap-x-5 gap-y-2 p-4">
        {m.people.map(({ person }) => (
          <li key={person.id} className="min-w-0">
            <Named person={person} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A meeting to come after the next one, in one line. */
function Line({ meeting: m }: { meeting: HubMeetingShort }) {
  const { day, time } = placeInTime(m.starts_at);
  return (
    <WinLink
      to={{ kind: "meeting", no: m.no, step: null }}
      className="flex items-center gap-4 py-3 pr-3 hov:bg-grey-1 prs:bg-grey-2"
    >
      <Leaf day={day} />
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="font-medium">{m.title}</span>
        <span className="text-grey-6">
          {dayName(day)} {time}
        </span>
      </span>
    </WinLink>
  );
}

function Past({ past }: { past: HubMeetingShort[] }) {
  const [all, setAll] = useState(false);
  const [typed, setTyped] = useState("");
  const words = useSettled(typed.trim());
  const searching = typed.trim().length >= HUB_SEARCH_LETTERS.min;
  const shown = all ? past : past.slice(0, PAST_FIRST);
  return (
    <section aria-label={W.past} className="grid content-start gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lead font-medium">{W.past}</h2>
        {past.length > 0 && (
          <Field
            label={W.search}
            hideLabel
            icon="search"
            example={W.search}
            value={typed}
            onChange={setTyped}
            max={HUB_SEARCH_LETTERS.max}
            className="w-80 max-rail:w-full"
          />
        )}
      </div>
      {searching ? (
        <Found words={words} />
      ) : past.length === 0 ? (
        <Quiet>{W.noPast}</Quiet>
      ) : (
        <>
          <ul className="border-t border-grey-3">
            {shown.map((one) => (
              <li key={one.id} className="border-b border-grey-2">
                <PastLine meeting={one} />
              </li>
            ))}
          </ul>
          {shown.length < past.length && (
            <Button
              label={W.olderMeetings(past.length - shown.length)}
              onPress={() => setAll(true)}
              className="justify-self-start"
            />
          )}
        </>
      )}
    </section>
  );
}

/** What was typed, once the hand has stood still for a moment: not every letter is asked for. */
function useSettled(value: string): string {
  const [settled, settle] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => settle(value), 250);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

function Found({ words }: { words: string }) {
  const { today } = useFrame();
  const long = words.length >= HUB_SEARCH_LETTERS.min;
  const query = useQuery({ ...searchQuery(words), enabled: long });
  if (!query.data) return long ? <Reading query={query} blocks={["h-32 w-full"]} /> : null;
  const { found } = query.data;
  if (found.length === 0) return <Quiet>{W.nothingFound}</Quiet>;
  return (
    <ul className="border-t border-grey-3">
      {found.map((one, i) => {
        const { day } = placeInTime(one.meeting.starts_at);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: the lines of one answer have no other name.
          <li key={`${one.meeting.no}.${i}`} className="border-b border-grey-2">
            <WinLink
              to={{ kind: "meeting", no: one.meeting.no, step: null }}
              className="flex items-start gap-4 py-3 pr-3 hov:bg-grey-1 prs:bg-grey-2"
            >
              <Leaf day={day} />
              <span className="grid min-w-0 flex-1 gap-1">
                <span className="break-words">{one.text}</span>
                {one.reason && <span className="break-words text-grey-6">{one.reason}</span>}
                <span className="flex flex-wrap gap-x-4 text-grey-5">
                  <span>{W.foundKind[one.kind]}</span>
                  {one.topic && <span>{one.topic}</span>}
                  {yearOf(day) !== yearOf(today) && <span>{fullDay(day)}</span>}
                </span>
              </span>
            </WinLink>
          </li>
        );
      })}
    </ul>
  );
}

/** A past meeting: what it was about. The title stands only where nothing else can be said yet. */
function PastLine({ meeting: m }: { meeting: HubMeetingShort }) {
  const { today } = useFrame();
  const { day } = placeInTime(m.starts_at);
  return (
    <WinLink
      to={{ kind: "meeting", no: m.no, step: null }}
      className="flex items-center gap-4 py-3 pr-3 hov:bg-grey-1 prs:bg-grey-2"
    >
      <Leaf day={day} />
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="truncate font-medium">{m.about ?? m.title}</span>
        <span className="flex flex-wrap gap-x-4 text-grey-5">
          {m.product && <ProductName product={m.product.product} />}
          {yearOf(day) !== yearOf(today) && <span>{yearOf(day)}</span>}
        </span>
      </span>
      <span className="flex-none text-right text-grey-6">
        {m.state === "cancelled" ? (
          W.cancelled
        ) : m.notes === "draft" ? (
          <span className="bg-(--nw-wait-soft) px-2 py-0.5 text-(--nw-wait-word)">
            {W.noteComing}
          </span>
        ) : m.decisions > 0 ? (
          W.count.decisions(m.decisions)
        ) : null}
      </span>
    </WinLink>
  );
}
