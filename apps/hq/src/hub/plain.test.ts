// The parts of the hub without a screen: the address of a window, days in words, the calendar file, what was typed, the week.

import { afterEach, describe, expect, it, vi } from "vitest";
import { type HubWindow, readWindow, searchOf, writeWindow } from "./address.js";
import {
  addDays,
  daysBetween,
  fullDay,
  howFar,
  isWorkday,
  mondayOf,
  placeInTime,
} from "./dates.js";
import { calendarFile } from "./ics.js";
import { forgetTyped, keep } from "./kept.js";
import { canAsk, choose, firstWeek, momentOf, step, weekFrom } from "./windows/week.js";

describe("the address of a window", () => {
  it("reads what it writes", () => {
    const all: HubWindow[] = [
      { kind: "meeting", no: 12, step: null },
      { kind: "meeting", no: 12, step: "next" },
      { kind: "ask" },
      { kind: "stage", no: 4, step: "date" },
    ];
    for (const win of all) expect(readWindow(writeWindow(win))).toEqual(win);
  });
  it("opens nothing for a word it does not know, and takes it off the address", () => {
    for (const word of [
      "",
      "gorusme",
      "gorusme-0",
      "gorusme-1.baska",
      "asama-4",
      "gorusme-1<script>",
    ]) {
      expect(readWindow(word), word).toBeNull();
      expect(searchOf({ ac: word, other: 1 })).toEqual({});
    }
    expect(searchOf({ ac: "gorusme-3" })).toEqual({ ac: "gorusme-3" });
    expect(searchOf({ ac: 3 })).toEqual({});
  });
});

describe("days", () => {
  it("are said in Istanbul's time, whatever zone the moment came in", () => {
    expect(placeInTime("2027-01-05T10:00:00+03:00")).toEqual({ day: "2027-01-05", time: "10.00" });
    expect(placeInTime("2026-12-31T22:30:00Z")).toEqual({ day: "2027-01-01", time: "01.30" });
  });
  it("count over the end of a month and of a year", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(daysBetween("2026-12-24", "2027-01-05")).toBe(12);
    expect(mondayOf("2026-12-27")).toBe("2026-12-21");
    expect(fullDay("2027-01-14")).toBe("14 Ocak 2027, Perşembe");
  });
  it("say how far they are", () => {
    const say = (day: string) => howFar(day, "2026-12-24");
    expect(["2026-12-24", "2026-12-25", "2027-01-05", "2026-12-21"].map(say)).toEqual([
      "Bugün",
      "Yarın",
      "12 gün kaldı",
      "3 gün geçti",
    ]);
  });
  it("know a weekend and a holiday", () => {
    expect(["2026-12-25", "2026-12-26", "2027-01-01"].map(isWorkday)).toEqual([true, false, false]);
  });
});

describe("the calendar file", () => {
  const now = new Date("2026-12-24T09:00:00Z");
  it("holds a whole day, which ends on the next one", () => {
    const file = calendarFile({ uid: "stage-1", title: "Yeni sektörler", day: "2027-01-14" }, now);
    expect(file).toContain("DTSTART;VALUE=DATE:20270114\r\nDTEND;VALUE=DATE:20270115\r\n");
    expect(file.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(file.endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n")).toBe(true);
  });
  it("holds an hour, in world time", () => {
    const file = calendarFile(
      { uid: "meeting-1", title: "Görüşme", start: "2027-01-05T10:00:00+03:00", minutes: 45 },
      now,
    );
    expect(file).toContain("DTSTART:20270105T070000Z\r\nDTEND:20270105T074500Z\r\n");
  });
  it("marks a comma, a semicolon and a new line, so a title cannot add a line of its own", () => {
    const file = calendarFile(
      { uid: "x", title: "Bir; iki, üç\nURL:kötü", day: "2027-01-14" },
      now,
    );
    expect(file).toContain("SUMMARY:Bir\\; iki\\, üç\\nURL:kötü\r\n");
  });
  it("breaks a line at 75 bytes, never inside a letter", () => {
    const title = "ğüşiöç".repeat(30);
    const file = calendarFile({ uid: "x", title, day: "2027-01-14" }, now);
    for (const line of file.split("\r\n"))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(file.replaceAll("\r\n ", "")).toContain(title);
  });
});

describe("what was typed", () => {
  afterEach(forgetTyped);
  it("is written to this tab, and is gone when it is emptied or forgotten", () => {
    keep("one.point", "Yeni konu");
    expect(sessionStorage.getItem("hub.typed.one.point")).toBe("Yeni konu");
    keep("one.point", "");
    expect(sessionStorage.getItem("hub.typed.one.point")).toBeNull();
    keep("two.point", "Başka");
    sessionStorage.setItem("other", "stays");
    forgetTyped();
    expect(sessionStorage.getItem("hub.typed.two.point")).toBeNull();
    expect(sessionStorage.getItem("other")).toBe("stays");
    sessionStorage.removeItem("other");
  });
  it("does not fail where the page may keep nothing", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("no storage");
    });
    expect(() => keep("one.point", "Yeni konu")).not.toThrow();
  });
});

describe("the week one asks from", () => {
  const today = "2026-12-24"; // a Thursday
  it("starts at the first week with three open days, and never on today", () => {
    expect(firstWeek(today)).toBe("2026-12-28");
    expect(firstWeek("2026-12-21")).toBe("2026-12-21");
    expect(canAsk(today, today)).toBe(false);
    expect(canAsk("2026-12-25", today)).toBe(true);
  });
  it("takes three hours at most, and gives one back when it is pressed again", () => {
    const at = (day: number) => momentOf(weekFrom("2026-12-28")[day] ?? "", "10:00");
    const three = [at(2), at(0), at(1)].reduce(choose, [] as string[]);
    expect(three).toEqual([at(0), at(1), at(2)]);
    expect(choose(three, at(3))).toEqual(three);
    expect(choose(three, at(1))).toEqual([at(0), at(2)]);
  });
  it("moves with the arrow keys over a closed day, and stops at the edge", () => {
    const open = (day: number) => day !== 1;
    expect(step({ day: 0, hour: 0 }, "ArrowRight", open)).toEqual({ day: 2, hour: 0 });
    expect(step({ day: 0, hour: 0 }, "ArrowLeft", open)).toEqual({ day: 0, hour: 0 });
    expect(step({ day: 0, hour: 5 }, "ArrowDown", open)).toEqual({ day: 0, hour: 5 });
  });
});
