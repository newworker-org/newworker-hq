// GET /api/month without a database: the month comes from the clock in UTC, in the money
// wrapper's own window, and the money is sent as numbers. The sums are tested in db/month.test.ts.
// This file runs in Istanbul's time zone, so a month taken from local time would fail here.
process.env.TZ = "Europe/Istanbul";

import { monthReply } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import type { Data, MonthWindow } from "../src/data/index.js";
import { monthWindow } from "../src/model/index.js";
import { apiRoutes } from "../src/routes/api.js";
import { devSettings, TestClock, testPlatform } from "./support/platform.js";

const EMAIL = "ornek.kisi@example.com";

function app(at: string, money: { spentUsd: string; capUsd: string | null }) {
  const asked: MonthWindow[] = [];
  const data = {
    personByEmail: async () => ({
      id: "00000000-0000-4000-8000-000000000001",
      email: EMAIL,
      name: "Örnek Kişi",
      role: "founder",
      created_at: new Date(),
      disabled_at: null,
    }),
    startSession: async () => {},
    monthMoney: async (month: MonthWindow) => {
      asked.push(month);
      return money;
    },
    // Contract list 7, line 3: today's spend, since 00:00 Istanbul.
    spentToday: async () => "1.250000",
  } as unknown as Data;
  const platform = testPlatform({
    settings: devSettings(EMAIL),
    clock: new TestClock(new Date(at).getTime()),
  });
  return { routes: apiRoutes(platform, data), asked };
}

async function month(at: string, money: { spentUsd: string; capUsd: string | null }) {
  const { routes, asked } = app(at, money);
  const reply = await routes.request("/month");
  expect(reply.status).toBe(200);
  return { json: monthReply.parse(await reply.json()), asked };
}

describe("GET /api/month, the parts without a database", () => {
  it("asks for the wrapper's own window, and names its month as YYYY-MM", async () => {
    const at = "2026-11-27T09:00:00.000Z";
    const { json, asked } = await month(at, { spentUsd: "37.590000", capUsd: "150" });
    expect(asked).toEqual([monthWindow(new Date(at))]);
    expect(json).toEqual({ month: "2026-11", spent_usd: 37.59, cap_usd: 150, today_usd: 1.25 });
  });

  it("the month is the UTC one: 1 December 01:30 in Istanbul still counts in November", async () => {
    // 1 December 01:30 in Istanbul is 30 November 22:30 in UTC: still November.
    expect(new Date("2026-11-30T22:30:00.000Z").getDate()).toBe(1); // the zone is in force
    expect(
      (await month("2026-11-30T22:30:00.000Z", { spentUsd: "0", capUsd: "150" })).json.month,
    ).toBe("2026-11");
    expect(
      (await month("2026-12-01T00:00:00.000Z", { spentUsd: "0", capUsd: "150" })).json.month,
    ).toBe("2026-12");
    expect(
      (await month("2027-01-01T00:00:00.000Z", { spentUsd: "0", capUsd: "150" })).json.month,
    ).toBe("2027-01");
  });

  it("no month cap: cap_usd is null, and the spend is still sent", async () => {
    const { json } = await month("2026-11-27T09:00:00.000Z", {
      spentUsd: "0.000007",
      capUsd: null,
    });
    expect(json).toEqual({
      month: "2026-11",
      spent_usd: 0.000007,
      cap_usd: null,
      today_usd: 1.25,
    });
  });
});
