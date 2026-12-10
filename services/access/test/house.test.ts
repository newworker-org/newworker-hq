// Alarm 1's judgement (src/data/house.ts), without a database: the facts in, the codes out. At any hour (task G7E):
// the loop and the file reader sleep when they have nothing to do, so only work that waits is an alarm.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type HouseFacts, houseAlarms, LOOP_WORKERS, SILENT_MINUTES } from "../src/data/house.js";
import type { Data } from "../src/data/index.js";
import { createHandlers } from "../src/work/handlers.js";

const ROOT = join(import.meta.dirname, "..", "..", "..");

// Wednesday 10 Dec 2026, 09:00 UTC (12:00 Istanbul). Sunday 13 Dec, 09:00 UTC. Thursday 11 Dec, 00:10 Istanbul.
const AWAKE_AT = new Date("2026-12-10T09:00:00Z");
const SUNDAY = new Date("2026-12-13T09:00:00Z");
const NIGHT = new Date("2026-12-10T21:10:00Z");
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

  it("a loop with work due for 15 minutes that wrote no beat for that long, or never, is silent", () => {
    const due = { ...NO_DUE, loop: 1 };
    expect(houseAlarms(facts({ due, loopBeatSeconds: QUIET, loopTookSeconds: 60 }))).toEqual([
      "loop_silent",
    ]);
    expect(houseAlarms(facts({ due, loopBeatSeconds: null, loopTookSeconds: 60 }))).toEqual([
      "loop_silent",
    ]);
    expect(houseAlarms(facts({ due, loopBeatSeconds: QUIET - 1, loopTookSeconds: 60 }))).toEqual(
      [],
    );
  });

  it("a sleeping loop or reader with nothing due is no alarm, at any hour", () => {
    const asleep = {
      loopBeatSeconds: null,
      readerBeatSeconds: null,
      loopTookSeconds: null,
      readerTookSeconds: null,
    };
    for (const now of [AWAKE_AT, SUNDAY, NIGHT]) {
      expect(houseAlarms(facts({ ...asleep, now }))).toEqual([]);
    }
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

  it("the file reader: a file due, and no beat or nothing taken while not busy", () => {
    const due = { ...NO_DUE, reader: 1 };
    expect(houseAlarms(facts({ due, readerBeatSeconds: null }))).toEqual(["reader_silent"]);
    expect(houseAlarms(facts({ due, readerTookSeconds: QUIET }))).toEqual(["reader_silent"]);
    expect(houseAlarms(facts({ due, readerTookSeconds: QUIET, readerBusy: true }))).toEqual([]);
  });

  it("work untaken for 15 minutes is an alarm at night and at the weekend too (the press wake did not work)", () => {
    const dead = {
      loopBeatSeconds: null,
      readerBeatSeconds: null,
      loopTookSeconds: null,
      readerTookSeconds: null,
    };
    for (const now of [SUNDAY, NIGHT]) {
      expect(
        houseAlarms(facts({ ...dead, now, due: { loop: 5, loopNoCard: 0, reader: 2 } })),
      ).toEqual(["loop_silent", "work_untaken", "reader_silent"]);
    }
  });

  it("the loop's workers are the workers it has a handler for", () => {
    const names = Object.keys(createHandlers({} as Data)).sort();
    expect([...LOOP_WORKERS]).toEqual(names);
  });

  it("the timers of hq-work and hq-record: production all hours while testing, staging weekdays by name", () => {
    for (const file of ["infra/work/wrangler.jsonc", "infra/record/wrangler.jsonc"]) {
      const text = readFileSync(join(ROOT, file), "utf8");
      const crons = [...text.matchAll(/"crons":\s*\[([^\]]*)\]/g)].map((m) => m[1]?.trim());
      expect(crons, file).toEqual(['"*/5 * * * *"', '"*/5 5-16 * * MON-FRI"']);
      // Cloudflare counts 1 as Sunday: no days by number.
      expect(text, file).not.toMatch(/"crons":[^\n]*\* \d-\d"/);
    }
  });
});
