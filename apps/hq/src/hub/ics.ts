// "Takvime ekle": a calendar file of one event, as RFC 5545 asks for it (CRLF, lines of at most 75 bytes, a comma and a
// semicolon with a backslash). A day without an hour is a whole-day event; its end is the next day, as the rule says.

import { addDays } from "./dates.js";

export type CalendarEvent = {
  /** The same for the same thing: a second file with a new date moves the event instead of adding one. */
  uid: string;
  title: string;
  /** Counts up with each change of the date. */
  version?: number;
  place?: string;
  link?: string;
} & ({ day: string } | { start: string; minutes: number });

const plain = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
const stamp = (at: Date) => at.toISOString().replace(/[-:]|\.\d{3}/g, "");
const bytes = new TextEncoder();

/** A long line goes on in the next one, which starts with a space. Never cut inside a letter. */
function fold(line: string): string {
  const out: string[] = [];
  let now = "";
  let size = 0;
  for (const letter of line) {
    const more = bytes.encode(letter).length;
    if (size + more > (out.length === 0 ? 75 : 74)) {
      out.push(now);
      now = "";
      size = 0;
    }
    now += letter;
    size += more;
  }
  out.push(now);
  return out.join("\r\n ");
}

export function calendarFile(event: CalendarEvent, now = new Date()): string {
  const when =
    "day" in event
      ? [
          `DTSTART;VALUE=DATE:${event.day.replaceAll("-", "")}`,
          `DTEND;VALUE=DATE:${addDays(event.day, 1).replaceAll("-", "")}`,
        ]
      : [
          `DTSTART:${stamp(new Date(event.start))}`,
          `DTEND:${stamp(new Date(Date.parse(event.start) + event.minutes * 60_000))}`,
        ];
  return `${[
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//newworker//hub//TR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.uid}@newworker`,
    `DTSTAMP:${stamp(now)}`,
    `SEQUENCE:${event.version ?? 0}`,
    ...when,
    `SUMMARY:${plain(event.title)}`,
    ...(event.place ? [`LOCATION:${plain(event.place)}`] : []),
    ...(event.link ? [`URL:${event.link}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .map(fold)
    .join("\r\n")}\r\n`;
}

/** Gives the file to the browser, which hands it to the calendar or keeps it. */
export function giveCalendarFile(event: CalendarEvent, name: string) {
  const url = URL.createObjectURL(
    new Blob([calendarFile(event)], { type: "text/calendar;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}.ics`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
