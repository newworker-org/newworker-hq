// Alarm 1's judgement (src/data/house.ts), without a database: the facts in, the codes out. And the awake hours it
// assumes are the hours the two Cron Triggers keep the loop and the file reader awake.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALL_HOURS_CRON,
  AWAKE,
  AWAKE_CRON,
  type HouseFacts,
  houseAlarms,
  LOOP_WORKERS,
  SILENT_MINUTES,
  shouldBeAwake,
} from "../src/data/house.js";
import type { Data } from "../src/data/index.js";
import { createHandlers } from "../src/work/handlers.js";

const ROOT = join(import.meta.dirname, "..", "..", "..");

// Thursday 10 Dec 2026, 09:00 UTC (12:00 Istanbul): awake. Sunday 13 Dec, 09:00 UTC: asleep.
const AWAKE_AT = new Date("2026-12-10T09:00:00Z");
const SUNDAY = new Date("2026-12-13T09:00:00Z");
const NO_DUE = { loop: 0, loopNoCard: 0, reader: 0 };
const QUIET = SILENT_MINUTES * 60;

function facts(over: Partial<HouseFacts>): HouseFacts {
  return {
    now: AWAKE_AT,
    loopBeatSeconds: 5,
    loopTookSeconds: 30,
    loopBusy: false,
    readerBeatSeconds: 60,
    readerTookSeconds: 30,
    readerBusy: false,
    due: NO_DUE,
    ...over,
  };
}

describe("alarm 1", () => {
  it("all well: both parts beat, nothing due waits", () => {
    expect(houseAlarms(facts({}))).toEqual([]);
  });

  it("a loop that wrote no beat for 15 minutes, or never, is silent", () => {
    expect(houseAlarms(facts({ loopBeatSeconds: QUIET }))).toEqual(["loop_silent"]);
    expect(houseAlarms(facts({ loopBeatSeconds: null }))).toEqual(["loop_silent"]);
    expect(houseAlarms(facts({ loopBeatSeconds: QUIET - 1 }))).toEqual([]);
  });

  it("10 Dec: the loop beats, but due work has no current card: work_untaken, even while it takes other work", () => {
    expect(houseAlarms(facts({ due: { ...NO_DUE, loop: 3, loopNoCard: 3 } }))).toEqual([
      "work_untaken",
    ]);
    expect(
      houseAlarms(
        facts({ loopTookSeconds: 1, loopBusy: true, due: { ...NO_DUE, loop: 3, loopNoCard: 1 } }),
      ),
    ).toEqual(["work_untaken"]);
  });

  it("the loop beats, work is due with cards, and it took nothing for 15 minutes (or never): work_untaken", () => {
    const due = { ...NO_DUE, loop: 2 };
    expect(houseAlarms(facts({ due, loopTookSeconds: QUIET }))).toEqual(["work_untaken"]);
    expect(houseAlarms(facts({ due, loopTookSeconds: null }))).toEqual(["work_untaken"]);
    expect(houseAlarms(facts({ due, loopTookSeconds: 60 }))).toEqual([]);
  });

  it("a loop busy with long tasks (all slots full) is not stuck: due work waits for a slot", () => {
    expect(
      houseAlarms(facts({ due: { ...NO_DUE, loop: 2 }, loopTookSeconds: 3600, loopBusy: true })),
    ).toEqual([]);
  });

  it("the file reader: no beat, or a file due and nothing taken while not busy", () => {
    expect(houseAlarms(facts({ readerBeatSeconds: null }))).toEqual(["reader_silent"]);
    const due = { ...NO_DUE, reader: 1 };
    expect(houseAlarms(facts({ due, readerTookSeconds: QUIET }))).toEqual(["reader_silent"]);
    expect(houseAlarms(facts({ due, readerTookSeconds: QUIET, readerBusy: true }))).toEqual([]);
  });

  it("asleep (weekend or night): nothing is judged, the work waits for the morning", () => {
    const dead = {
      loopBeatSeconds: null,
      readerBeatSeconds: null,
      loopTookSeconds: null,
      readerTookSeconds: null,
    };
    expect(
      houseAlarms(facts({ ...dead, now: SUNDAY, due: { loop: 5, loopNoCard: 5, reader: 2 } })),
    ).toEqual([]);
    expect(houseAlarms(facts({ ...dead, now: new Date("2026-12-10T20:00:00Z") }))).toEqual([]);
  });

  it("awake from 15 minutes after the first hour to the end of the last, weekdays, by UTC", () => {
    expect(shouldBeAwake(new Date("2026-12-10T05:14:00Z"))).toBe(false);
    expect(shouldBeAwake(new Date("2026-12-10T05:15:00Z"))).toBe(true);
    expect(shouldBeAwake(new Date("2026-12-10T16:59:00Z"))).toBe(true);
    expect(shouldBeAwake(new Date("2026-12-10T17:00:00Z"))).toBe(false);
    expect(shouldBeAwake(new Date("2026-12-12T09:00:00Z"))).toBe(false); // Saturday
    expect(shouldBeAwake(SUNDAY)).toBe(false);
  });

  it("the judged hours are staging's Cron Triggers, and production's run all hours while testing", () => {
    expect(AWAKE.days).toEqual([1, 2, 3, 4, 5]);
    expect(AWAKE_CRON).toBe("*/5 5-16 * * MON-FRI");
    for (const file of ["infra/work/wrangler.jsonc", "infra/record/wrangler.jsonc"]) {
      const text = readFileSync(join(ROOT, file), "utf8");
      const crons = [...text.matchAll(/"crons":\s*\[([^\]]*)\]/g)].map((m) => m[1]?.trim());
      // Production first, then staging. The judged hours must lie inside both.
      expect(crons, file).toEqual([`"${ALL_HOURS_CRON}"`, `"${AWAKE_CRON}"`]);
      // Cloudflare counts 1 as Sunday: no days by number.
      expect(text, file).not.toMatch(/"crons":[^\n]*\* \d-\d"/);
    }
  });

  it("the loop's workers are the workers it has a handler for", () => {
    const names = Object.keys(createHandlers({} as Data)).sort();
    expect([...LOOP_WORKERS]).toEqual(names);
  });
});
