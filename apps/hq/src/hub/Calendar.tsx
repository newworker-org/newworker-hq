// A month with its meetings, Monday first. Each meeting is a link to its window: the hour in its colour, and the whole of
// it said to whoever hears the page.

import type { HubMeetingShort } from "@hq/contracts";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "../ui/parts/Button.js";
import { addDays, dayMonth, dayNumber, mondayOf, monthOf, placeInTime, yearOf } from "./dates.js";
import { WinLink } from "./WinLink.js";
import { W } from "./words.js";

/** "2027-01" and the month `by` months from it. */
export function monthFrom(month: string, by: number): string {
  const [y = 0, m = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/** The weeks of a month, whole: the days of the months beside it are empty places. */
export function weeksOf(month: string): (string | null)[][] {
  const first = `${month}-01`;
  const weeks: (string | null)[][] = [];
  for (let monday = mondayOf(first); monday.slice(0, 7) <= month; monday = addDays(monday, 7)) {
    weeks.push(
      Array.from({ length: 7 }, (_, i) => {
        const day = addDays(monday, i);
        return day.startsWith(month) ? day : null;
      }),
    );
  }
  return weeks;
}

const CHIP = {
  planned: "bg-(--nw-meet-soft) text-(--nw-meet-word)",
  held: "bg-grey-2 text-grey-6",
  cancelled: "text-grey-5 line-through",
};

export function MonthCalendar({
  month,
  onMonth,
  meetings,
  today,
}: {
  month: string;
  onMonth: (month: string) => void;
  meetings: HubMeetingShort[];
  today: string;
}) {
  const name = `${monthOf(`${month}-01`)} ${yearOf(`${month}-01`)}`;
  const on = new Map<string, { meeting: HubMeetingShort; time: string }[]>();
  for (const meeting of [...meetings].reverse()) {
    const { day, time } = placeInTime(meeting.starts_at);
    on.set(day, [...(on.get(day) ?? []), { meeting, time }]);
  }
  return (
    <section aria-label={W.calendar} className="grid content-start gap-3">
      <div className="flex h-9 items-center justify-between gap-2">
        <h2 aria-live="polite" className="text-lead font-medium">
          {name}
        </h2>
        <span className="flex gap-1">
          <Button
            kind="icon"
            glyph={ChevronLeft}
            label={W.prevMonth}
            onPress={() => onMonth(monthFrom(month, -1))}
          />
          <Button
            kind="icon"
            glyph={ChevronRight}
            label={W.nextMonth}
            onPress={() => onMonth(monthFrom(month, 1))}
          />
        </span>
      </div>
      <table className="w-full table-fixed border-collapse bg-grey-1">
        <caption className="sr-only">{name}</caption>
        <thead>
          <tr>
            {W.weekdays.map((one) => (
              <th
                key={one.long}
                scope="col"
                className="border border-grey-2 py-1.5 font-normal text-grey-5"
              >
                <abbr title={one.long} className="no-underline">
                  {one.short}
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeksOf(month).map((week, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the place of a week in its month is what it is.
            <tr key={i}>
              {week.map((day, j) => (
                <td
                  // biome-ignore lint/suspicious/noArrayIndexKey: an empty place has nothing but its place.
                  key={day ?? j}
                  className={`h-18 border border-grey-2 p-1 align-top max-rail:p-0.5 ${day ? "" : "bg-night"}`}
                >
                  {day && (
                    <span className="grid content-start gap-1">
                      <span
                        aria-current={day === today ? "date" : undefined}
                        className={`num justify-self-start px-1 ${day === today ? "bg-paper font-medium text-night" : "text-grey-6"}`}
                      >
                        {dayNumber(day)}
                      </span>
                      {on.get(day)?.map(({ meeting: m, time }) => (
                        <WinLink
                          key={m.id}
                          to={{ kind: "meeting", no: m.no, step: null }}
                          className={`num block truncate px-1 text-center hov:underline ${CHIP[m.state]}`}
                        >
                          <span aria-hidden="true">{time}</span>
                          <span className="sr-only">
                            {dayMonth(day)} {time}, {m.title}
                            {m.state === "cancelled" ? `, ${W.cancelled}` : ""}
                          </span>
                        </WinLink>
                      ))}
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
