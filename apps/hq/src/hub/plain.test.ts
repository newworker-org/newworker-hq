// The parts of the hub without a screen: the address of a window, days in words, the calendar file, what was typed, the week.

import type { HubNews, HubStageShort, HubWait } from "@hq/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type HubWindow, readWindow, searchOf, writeWindow } from "./address.js";
import {
  addDays,
  addWorking,
  daysBetween,
  fullDay,
  howFar,
  isWorkday,
  mondayOf,
  placeInTime,
} from "./dates.js";
import { headline, hoursByProduct, newsLines } from "./glance.js";
import { calendarFile } from "./ics.js";
import { forgetTyped, keep } from "./kept.js";
import { isSoon, lookOf, monthsIn, nextOf, spanOf, spread } from "./stages.js";
import { canAsk, choose, firstWeek, momentOf, step, weekFrom } from "./windows/week.js";

describe("the address of a window", () => {
  it("reads what it writes", () => {
    const all: HubWindow[] = [
      { kind: "meeting", no: 12, step: null },
      { kind: "meeting", no: 12, step: "next" },
      { kind: "ask" },
      { kind: "newRequest" },
      { kind: "request", no: 5 },
      { kind: "file" },
      { kind: "stage", no: 4, step: null },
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
      "asama-4.baska",
      "gorusme-1<script>",
    ]) {
      expect(readWindow(word), word).toBeNull();
      expect(searchOf({ ac: word, other: 1 })).toEqual({});
    }
    expect(searchOf({ ac: "gorusme-3" })).toEqual({ ac: "gorusme-3" });
    expect(searchOf({ ac: 3 })).toEqual({});
  });
  it("keeps the product picked in the plan, and nothing that is not a key", () => {
    expect(searchOf({ urun: "newshift", ac: "asama-4" })).toEqual({
      urun: "newshift",
      ac: "asama-4",
    });
    expect(searchOf({ urun: "<b>" })).toEqual({});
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

describe("working hours", () => {
  const hours = { from: "09:00", until: "18:00" };
  it("counts as the service does: a working day later is the same hour", () => {
    expect(addWorking("2026-10-28", "14.40", 540, hours)).toEqual({
      ...{ day: "2026-10-29", time: "14.40" },
    });
    expect(addWorking("2026-12-22", "14.40", 540, hours)).toEqual({
      ...{ day: "2026-12-23", time: "14.40" },
    });
  });
  it("stands still at night and on a weekend", () => {
    expect(addWorking("2026-12-24", "17.30", 60, hours)).toEqual({
      ...{ day: "2026-12-25", time: "09.30" },
    });
    expect(addWorking("2026-12-26", "11.00", 60, hours)).toEqual({
      ...{ day: "2026-12-28", time: "10.00" },
    });
    expect(addWorking("2026-12-31", "17.00", 120, hours)).toEqual({
      ...{ day: "2027-01-01", time: "10.00" },
    });
    expect(addWorking("2026-12-24", "07.00", 60, hours)).toEqual({
      ...{ day: "2026-12-24", time: "10.00" },
    });
    expect(addWorking("2026-12-24", "23.00", 60, hours)).toEqual({
      ...{ day: "2026-12-25", time: "10.00" },
    });
  });
});

describe("the plan", () => {
  const today = "2026-12-24";
  const stage = (over: Partial<HubStageShort>): HubStageShort => ({
    ...{ id: "", no: 1, order: 1, name: "Kabul", state: "planned", ready: 0, approver: null },
    ...{ date: "2027-01-08", first_date: "2027-01-08", asked_date: null, closed_on: null },
    ...over,
  });
  it("tells done, waiting, late, working and planned apart", () => {
    const look = (over: Partial<HubStageShort>) => lookOf(stage(over), today);
    expect(look({ state: "done", date: "2026-12-01" })).toBe("done");
    expect(look({ state: "asked" })).toBe("wait");
    expect(look({ state: "working", asked_date: "2027-01-14" })).toBe("wait");
    expect(look({ state: "working", date: "2026-12-23" })).toBe("late");
    expect(look({ state: "working", date: today })).toBe("working");
    expect(look({})).toBe("planned");
  });
  it("looks first at what waits, then at the nearest open day", () => {
    const near = stage({ no: 1, date: "2027-01-02" });
    const asked = stage({ no: 2, date: "2027-02-02", state: "asked" });
    const done = stage({ no: 3, date: "2026-12-02", state: "done" });
    expect(nextOf([done, near, asked], today)?.no).toBe(2);
    expect(nextOf([done, near], today)?.no).toBe(1);
    expect(nextOf([done], today)).toBeUndefined();
  });
  it("counts two weeks from today on, without what is closed", () => {
    expect(isSoon(stage({ date: "2027-01-07" }), today)).toBe(true);
    expect(isSoon(stage({ date: "2027-01-08" }), today)).toBe(false);
    expect(isSoon(stage({ date: "2026-12-23" }), today)).toBe(false);
    expect(isSoon(stage({ date: "2026-12-30", state: "done" }), today)).toBe(false);
  });
  it("spans every day, one that was asked for and today too", () => {
    const lane = { start: "2026-11-01", end: "2027-01-08" };
    expect(spanOf([{ ...lane, stages: [stage({ asked_date: "2027-01-14" })] }], today)).toEqual({
      from: "2026-11-01",
      to: "2027-01-14",
    });
    expect(spanOf([], today)).toEqual({ from: today, to: today });
  });
  it("names the months, fewer where there is no room", () => {
    expect(monthsIn("2026-11-15", "2027-02-10", 900)).toEqual([
      "2026-12-01",
      "2027-01-01",
      "2027-02-01",
    ]);
    expect(monthsIn("2026-01-15", "2027-12-10", 700)).toEqual(
      expect.arrayContaining(["2026-07-01", "2027-01-01"]),
    );
    expect(monthsIn("2026-01-15", "2027-12-10", 700).length).toBeLessThan(13);
  });
  it("keeps marks apart, in their order and inside the line", () => {
    expect(spread([10, 12, 300], 29, 0, 310)).toEqual([10, 39, 300]);
    expect(spread([280, 300, 305], 29, 0, 310)).toEqual([252, 281, 310]);
    expect(spread([], 29, 0, 310)).toEqual([]);
  });
});

describe("the main page", () => {
  const by = { id: "p1", name: "Örnek Can", title: null, side: "ours" as const };
  const wait = (kind: HubWait["kind"], no: number): HubWait => ({
    ...{ kind, on: { kind: "stage", no, name: "Kabul" }, product: null },
    ...{ since: "2026-12-23T11:00:00+03:00", due: null, date: null },
  });
  const line = (kind: HubNews["kind"], on: HubNews["on"], who = by): HubNews => ({
    ...{ at: "2026-12-23T11:00:00+03:00", kind, by: who, on },
  });
  const stage = (no: number) => ({ kind: "stage" as const, no, name: `Aşama ${no}` });
  const since = "2026-12-21T09:00:00+03:00";
  it("says in one sentence what waits", () => {
    expect(headline([])).toBe("Sizi bekleyen konu yok");
    expect(headline([wait("date", 1)])).toBe("Bir konu onayınızı bekliyor");
    expect(headline([wait("date", 1), wait("approval", 2)])).toBe("İki konu onayınızı bekliyor");
    expect(headline([wait("date", 1), wait("answer", 2)])).toBe("İki konu sizi bekliyor");
    expect(headline(Array.from({ length: 12 }, (_, i) => wait("task", i + 1)))).toBe(
      "12 konu sizi bekliyor",
    );
  });
  it("tells each thing once, five at most, and not what waits or what I did", () => {
    const lines = [
      line("stage_done", stage(1)),
      line("stage_asked", stage(1)),
      line("stage_asked", stage(2)),
      line("request_sent", { kind: "request", no: 1, name: "Talep" }, { ...by, id: "me" }),
      line("task_done", { kind: "task", no: 3, name: "Sonuç sayfası" }),
      line("document_added", { kind: "document", no: 1, name: "Sonuç sayfası" }),
      ...[4, 5, 6, 7, 8].map((no) => line("stage_done", stage(no))),
    ];
    const told = newsLines({ news: { since, lines }, waits: [wait("approval", 2)] }, "me");
    expect(told.map((one) => `${one.kind} ${one.on.no}`)).toEqual([
      "stage_done 1",
      "document_added 1",
      "stage_done 4",
      "stage_done 5",
      "stage_done 6",
    ]);
  });
  it("has no news on a first visit", () => {
    const lines = [line("stage_done", stage(1))];
    expect(newsLines({ news: { since: null, lines }, waits: [] }, "me")).toEqual([]);
  });
  it("adds the measures of one product up, and keeps one of no product by its name", () => {
    const made = hoursByProduct([
      { measure: 1, name: "Arama", product: "newmill", hours: [1, 2] },
      { measure: 2, name: "Okuma", product: "newmill", hours: [3, 4] },
      { measure: 3, name: "Toplantı", product: null, hours: [5, 6] },
    ]);
    expect(made.map((one) => [one.product ?? one.name, one.hours])).toEqual([
      ["newmill", [4, 6]],
      ["Toplantı", [5, 6]],
    ]);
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
