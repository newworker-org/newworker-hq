// GET /api/c/calendar/<secret>.ics: a customer's meetings as a calendar file (RFC 5545), for a calendar program that
// reads the address by itself. No sign-in and no cookie: the long secret in the path is the key, so no log line holds it
// (share/path.ts). A wrong, ended or closed address gets the same answer as one that never was.

import { Hono } from "hono";
import { type CalendarMeeting, calendarMeetings } from "../data/hub/calendar.js";
import type { Platform } from "../platform/types.js";
import { sha256 } from "../sha256.js";

const FILE = /^([A-Za-z0-9_-]{43})\.ics$/;

export function calendarRoutes(platform: Platform) {
  const api = new Hono();
  api.get("/:file", async (c) => {
    const token = FILE.exec(c.req.param("file"))?.[1];
    if (!platform.hubDb) throw new Error("no hub pool");
    const meetings = token ? await calendarMeetings(platform.hubDb, await sha256(token)) : null;
    if (meetings === null) return c.text("Not found", 404);
    return c.body(calendarText(meetings), 200, {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'inline; filename="newworker.ics"',
    });
  });
  api.all("*", (c) => c.text("Not found", 404));
  return api;
}

/** A line break becomes the letters \n, and no other control sign gets through: a title cannot begin a line of its own. */
const clean = (text: string) =>
  [...text.replace(/\r\n|\r|\n|\u2028|\u2029/g, "\n")]
    .filter((sign) => sign === "\n" || (sign >= " " && sign !== "\u007f"))
    .join("");
const plain = (text: string) =>
  clean(text)
    .replace(/[\\;,]/g, "\\$&")
    .replaceAll("\n", "\\n");
const stamp = (at: number) => new Date(at).toISOString().replace(/[-:]|\.\d{3}/g, "");
const bytes = new TextEncoder();

/** A line of at most 75 bytes goes on in the next one, which starts with a space. Never cut inside a letter. */
function fold(line: string): string {
  let out = "";
  let size = 0;
  for (const letter of line) {
    const more = bytes.encode(letter).length;
    if (size + more > 75) {
      out += "\r\n ";
      size = 1;
    }
    out += letter;
    size += more;
  }
  return out;
}

export function calendarText(meetings: CalendarMeeting[], now = Date.now()): string {
  return `${[
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//newworker//hub//TR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:newworker",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
    ...meetings.flatMap((m) => {
      const start = Date.parse(m.starts_at);
      const link = m.link === null ? "" : clean(m.link).replaceAll("\n", "");
      return [
        "BEGIN:VEVENT",
        // The same as the single file's (apps/hq/src/hub/ics.ts), so a meeting added by hand is not there twice.
        `UID:meeting-${m.id}@newworker`,
        `DTSTAMP:${stamp(now)}`,
        `DTSTART:${stamp(start)}`,
        `DTEND:${stamp(start + m.minutes * 60_000)}`,
        `SUMMARY:${plain(m.title)}`,
        ...(link ? [`URL:${link}`] : []),
        ...(m.cancelled ? ["STATUS:CANCELLED"] : []),
        "END:VEVENT",
      ];
    }),
    "END:VCALENDAR",
  ]
    .map(fold)
    .join("\r\n")}\r\n`;
}
