// The calendar file of a private address: no title or link begins a line of its own, and no line is longer than a
// calendar program has to take.

import { describe, expect, it } from "vitest";
import { calendarText } from "../src/routes/calendar.js";

const meeting = {
  ...{ id: "0", starts_at: "2027-01-05T14:00:00+03:00", minutes: 30, cancelled: false },
  title: "Örnek; bir, iki \\ üç\r\nEND:VEVENT\rATTENDEE:x\u0007",
  link: "https://meet.example/a\nATTENDEE:y",
};

describe("the calendar file", () => {
  it("keeps a title and a link inside their own lines", () => {
    const lines = calendarText([meeting], 0).replaceAll("\r\n ", "").split("\r\n");
    expect(lines).toContain("SUMMARY:Örnek\\; bir\\, iki \\\\ üç\\nEND:VEVENT\\nATTENDEE:x");
    expect(lines).toContain("URL:https://meet.example/aATTENDEE:y");
    expect(lines.filter((line) => line.startsWith("END:VEVENT"))).toHaveLength(1);
    expect(lines.some((line) => line.startsWith("ATTENDEE"))).toBe(false);
  });

  it("cuts long lines at 75 bytes and never inside a letter", () => {
    const title = "Ğ".repeat(200);
    const text = calendarText([{ ...meeting, title }], 0);
    const bytes = text.split("\r\n").map((line) => new TextEncoder().encode(line).length);
    expect(Math.max(...bytes)).toBeLessThanOrEqual(75);
    expect(text.replaceAll("\r\n ", "")).toContain(`SUMMARY:${title}\r\n`);
  });

  it("is a calendar with nothing in it where there is no meeting", () => {
    expect(calendarText([], 0)).toMatch(/^BEGIN:VCALENDAR\r\n[\s\S]*END:VCALENDAR\r\n$/);
  });
});
