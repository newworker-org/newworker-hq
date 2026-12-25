// Ask for a meeting: what about, up to three hours that suit, who comes. As the next step of a meeting it starts from
// that one: its title and the people who were there.

import { useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/parts/Button.js";
import { Field } from "../../ui/parts/Field.js";
import { Pick } from "../../ui/parts/Pick.js";
import { meetingQuery, peopleQuery, sayFailure, useAct } from "../api.js";
import { addDays, dayMonth, dayNumber, fullDay, monthOf, placeInTime, shortDay } from "../dates.js";
import { useTyped, useTypedList } from "../kept.js";
import { Face, nameOf } from "../People.js";
import { W } from "../words.js";
import { Leaf, useFrame } from "./bits.js";
import { Foot } from "./MeetingWindow.js";
import { canAsk, choose, firstWeek, HOURS, MOST, momentOf, step, weekFrom } from "./week.js";

/** `sent`: the hours that were sent, once it is sent. */
export type Asking = {
  after: number | null;
  sent: string[] | null;
  onSent: (times: string[]) => void;
};

function useForm(after: number | null) {
  const { me } = useFrame();
  const from = useQuery({ ...meetingQuery(after ?? 0), enabled: after !== null });
  const key = `${me.id}.ask.${after ?? "new"}`;
  const [topic, setTopic] = useTyped(`${key}.topic`);
  const [times, setTimes] = useTypedList(`${key}.times`);
  const [people, setPeople] = useTypedList(`${key}.people`);
  const there = from.data?.people.filter((one) => one.joined !== false).map((one) => one.person.id);
  return {
    from: from.data,
    topic,
    setTopic,
    times: times ?? [],
    setTimes,
    people: people ?? there ?? [me.id],
    setPeople,
    clear: () => {
      setTopic("");
      setTimes(null);
      setPeople(null);
    },
  };
}

export function AskBody({ after, sent }: Asking) {
  const form = useForm(after);
  const { today } = useFrame();
  // The title of the meeting it follows, once: what the person takes out stays out.
  const title = form.from?.title;
  const given = useRef(false);
  const { topic, setTopic } = form;
  useEffect(() => {
    if (title === undefined || given.current) return;
    given.current = true;
    if (topic === "") setTopic(title);
  }, [title, topic, setTopic]);

  if (sent) return <Sent times={sent} />;
  return (
    <div className="grid gap-6 p-6 max-rail:p-4">
      <Field
        label={W.topic}
        example={W.topicExample}
        value={topic}
        onChange={setTopic}
        keepOnEsc
        max={200}
      />
      <Week today={today} chosen={form.times} onChange={form.setTimes} />
      <Who chosen={form.people} onChange={form.setPeople} />
    </div>
  );
}

/** "4 - 8 Ocak", "28 Aralık - 1 Ocak" */
const span = (from: string, to: string) =>
  `${monthOf(from) === monthOf(to) ? dayNumber(from) : dayMonth(from)} - ${dayMonth(to)}`;

function Week({
  today,
  chosen,
  onChange,
}: {
  today: string;
  chosen: string[];
  onChange: (times: string[]) => void;
}) {
  const first = firstWeek(today);
  const [monday, setMonday] = useState(first);
  const days = weekFrom(monday);
  const open = (day: number) => canAsk(days[day] ?? today, today);
  const [at, setAt] = useState({ day: days.findIndex((_, i) => open(i)), hour: 0 });
  const grid = useRef<HTMLDivElement>(null);
  const full = chosen.length >= MOST;

  const turn = (by: number) => {
    const next = addDays(monday, by * 7);
    setMonday(next);
    setAt({
      day: Math.max(
        0,
        weekFrom(next).findIndex((day) => canAsk(day, today)),
      ),
      hour: 0,
    });
  };
  const keys = (event: KeyboardEvent) => {
    if (!event.key.startsWith("Arrow")) return;
    event.preventDefault();
    const next = step(at, event.key, open);
    setAt(next);
    grid.current
      ?.querySelectorAll<HTMLElement>("[data-hour]")
      [next.hour]?.querySelectorAll<HTMLElement>("button")
      [next.day]?.focus();
  };
  return (
    <section aria-label={W.times} className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <h3 className="flex h-9 items-center gap-2 font-medium">
          {W.times}
          <span className="font-normal text-grey-5">{W.timesHelp}</span>
        </h3>
        <span className="flex items-center gap-1 rail:-mr-2">
          {monday > first && (
            <Button kind="icon" icon="back" label={W.prevWeek} onPress={() => turn(-1)} />
          )}
          <span aria-live="polite" className="px-1">
            {span(monday, addDays(monday, 4))}
          </span>
          <Button kind="icon" icon="go" label={W.nextWeek} onPress={() => turn(1)} />
        </span>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a group of on and off buttons moved with the arrow keys. */}
      <div ref={grid} role="group" aria-label={W.times} onKeyDown={keys} className="grid gap-1">
        <div aria-hidden="true" className="grid grid-cols-5 gap-1 text-center">
          {days.map((day, i) => (
            <span key={day} className={open(i) ? "" : "text-grey-4"}>
              {shortDay(day)}
            </span>
          ))}
        </div>
        {HOURS.map((hour, h) => (
          <div key={hour} data-hour={hour} className="grid grid-cols-5 gap-1">
            {days.map((day, d) => {
              const one = momentOf(day, hour);
              const on = chosen.includes(one);
              const time = hour.replace(":", ".");
              return (
                <Pick
                  key={day}
                  on={on}
                  closed={!open(d)}
                  tab={d === at.day && h === at.hour ? 0 : -1}
                  label={`${fullDay(day)}, ${time}`}
                  onPress={() => {
                    setAt({ day: d, hour: h });
                    onChange(choose(chosen, one));
                  }}
                  className={`num h-9 justify-center ${on ? "font-medium" : full ? "text-grey-5" : ""}`}
                >
                  {open(d) ? time : ""}
                </Pick>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

function Who({ chosen, onChange }: { chosen: string[]; onChange: (people: string[]) => void }) {
  const { data } = useQuery(peopleQuery);
  if (!data) return null;
  return (
    <section aria-label={W.who} className="grid gap-3">
      <h3 className="font-medium">{W.who}</h3>
      <div className="flex flex-wrap gap-2">
        {[...data.theirs, ...data.ours].map((person) => {
          const on = chosen.includes(person.id);
          return (
            <Pick
              key={person.id}
              on={on}
              label={person.title ? `${nameOf(person)}, ${person.title}` : nameOf(person)}
              onPress={() =>
                onChange(on ? chosen.filter((id) => id !== person.id) : [...chosen, person.id])
              }
              className="gap-2 p-1 pr-3"
            >
              <Face person={person} small quiet />
              {nameOf(person)}
            </Pick>
          );
        })}
      </div>
    </section>
  );
}

function Sent({ times }: { times: string[] }) {
  return (
    <div className="grid gap-5 p-6 max-rail:p-4">
      <p role="status" className="text-lead font-medium text-(--nw-good-word)">
        {W.asked}
      </p>
      <ul className="grid gap-3">
        {times.map((one) => {
          const { day, time } = placeInTime(one);
          return (
            <li key={one} className="flex items-center gap-4">
              <Leaf day={day} look="meet" />
              <span>
                {fullDay(day)}, {time}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function AskFoot({ after, sent, onSent }: Asking) {
  const form = useForm(after);
  const ask = useAct("ask_meeting");
  if (sent) return null;
  const topic = form.topic.trim();
  const ready = topic !== "" && form.times.length > 0;
  return (
    <Foot
      sum={
        ask.error ? (
          <span role="alert" className="text-(--nw-late-word)">
            {sayFailure(ask.error)}
          </span>
        ) : (
          W.chosen(form.times.length)
        )
      }
    >
      <Button
        kind="main"
        label={W.send}
        closed={!ready}
        loading={ask.isPending}
        onPress={() =>
          ask.mutate(
            {
              title: topic,
              times: form.times,
              people: form.people,
              ...(form.from ? { after: form.from.id } : {}),
              ...(form.from?.product ? { product_id: form.from.product.id } : {}),
            },
            {
              onSuccess: () => {
                onSent(form.times);
                form.clear();
              },
            },
          )
        }
      />
    </Foot>
  );
}
