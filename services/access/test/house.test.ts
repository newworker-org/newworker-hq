// Alarm 1's judgement (src/data/house.ts), without a database: the facts in, the codes out. And the awake hours it
// assumes are the hours the two Cron Triggers keep the loop and the file reader awake.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AWAKE,
  type HouseFacts,
  houseAlarms,
  SILENT_MINUTES,
  shouldBeAwake,
} from "../src/data/house.js";

const ROOT = join(import.meta.dirname, "..", "..", "..");

// Wednesday 10 Dec 2026, 09:00 UTC (12:00 Istanbul): awake. Sunday 13 Dec, 09:00 UTC: asleep.
const AWAKE_AT = new Date("2026-12-10T09:00:00Z");
const SUNDAY = new Date("2026-12-13T09:00:00Z");
const NO_DUE = { all: 0, noCard: 0, byPerson: 0, byPersonNoCard: 0 };

function facts(over: Partial<HouseFacts>): HouseFacts {
  return {
    now: AWAKE_AT,
    loopBeatSeconds: 5,
    loopTookSeconds: 30,
    readerBeatSeconds: 60,
    due: NO_DUE,
    ...over,
  };
}

describe("alarm 1", () => {
  it("all well: both parts beat, nothing due waits", () => {
    expect(houseAlarms(facts({}))).toEqual([]);
  });

  it("a loop that wrote no beat for 15 minutes, or never, is silent while it should be awake", () => {
    expect(houseAlarms(facts({ loopBeatSeconds: SILENT_MINUTES * 60 }))).toEqual(["loop_silent"]);
    expect(houseAlarms(facts({ loopBeatSeconds: null }))).toEqual(["loop_silent"]);
    expect(houseAlarms(facts({ loopBeatSeconds: SILENT_MINUTES * 60 - 1 }))).toEqual([]);
  });

  it("the file reader the same", () => {
    expect(houseAlarms(facts({ readerBeatSeconds: null }))).toEqual(["reader_silent"]);
  });

  it("10 Dec: the loop beats, but due work has no current card: work_untaken, even if it took other work", () => {
    expect(houseAlarms(facts({ due: { ...NO_DUE, all: 3, noCard: 3 } }))).toEqual(["work_untaken"]);
    expect(
      houseAlarms(facts({ loopTookSeconds: 1, due: { ...NO_DUE, all: 3, noCard: 1 } })),
    ).toEqual(["work_untaken"]);
  });

  it("the loop beats, work is due with cards, and it took nothing for 15 minutes (or never): work_untaken", () => {
    const due = { ...NO_DUE, all: 2 };
    expect(houseAlarms(facts({ due, loopTookSeconds: SILENT_MINUTES * 60 }))).toEqual([
      "work_untaken",
    ]);
    expect(houseAlarms(facts({ due, loopTookSeconds: null }))).toEqual(["work_untaken"]);
    expect(houseAlarms(facts({ due, loopTookSeconds: 60 }))).toEqual([]);
  });

  it("asleep (weekend or night): no silence alarm, and only work a person started counts", () => {
    const asleep = {
      now: SUNDAY,
      loopBeatSeconds: null,
      readerBeatSeconds: null,
      loopTookSeconds: null,
    };
    expect(houseAlarms(facts({ ...asleep, due: { ...NO_DUE, all: 5, noCard: 5 } }))).toEqual([]);
    expect(houseAlarms(facts({ ...asleep, due: { ...NO_DUE, all: 5, byPerson: 1 } }))).toEqual([
      "work_untaken",
    ]);
    expect(
      houseAlarms(
        facts({
          ...asleep,
          loopTookSeconds: 5,
          due: { ...NO_DUE, all: 1, byPerson: 1, byPersonNoCard: 1 },
        }),
      ),
    ).toEqual(["work_untaken"]);
  });

  it("awake from 15 minutes after the first hour to the end of the last, weekdays, by UTC", () => {
    expect(shouldBeAwake(new Date("2026-12-10T05:14:00Z"))).toBe(false);
    expect(shouldBeAwake(new Date("2026-12-10T05:15:00Z"))).toBe(true);
    expect(shouldBeAwake(new Date("2026-12-10T16:59:00Z"))).toBe(true);
    expect(shouldBeAwake(new Date("2026-12-10T17:00:00Z"))).toBe(false);
    expect(shouldBeAwake(new Date("2026-12-12T09:00:00Z"))).toBe(false); // Saturday
    expect(shouldBeAwake(SUNDAY)).toBe(false);
  });

  it("the awake hours are the Cron Triggers of hq-work and hq-record, production and staging", () => {
    const cron = `*/5 ${AWAKE.fromHour}-${AWAKE.toHour} * * ${AWAKE.days[0]}-${AWAKE.days[AWAKE.days.length - 1]}`;
    for (const file of ["infra/work/wrangler.jsonc", "infra/record/wrangler.jsonc"]) {
      const text = readFileSync(join(ROOT, file), "utf8");
      const crons = [...text.matchAll(/"crons":\s*\[([^\]]*)\]/g)].map((m) => m[1]?.trim());
      expect(crons.length, file).toBeGreaterThanOrEqual(2);
      for (const c of crons) expect(c, file).toBe(`"${cron}"`);
    }
  });
});
