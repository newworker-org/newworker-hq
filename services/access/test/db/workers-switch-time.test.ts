// T6 lane A: the time of POST /api/workers/:worker/pause (api.md C6). Alone (vitest.config.ts): a
// wall-clock budget of 20 ms, which beside the whole suite on four cores measures the machine.
// Örnek data only.

import { pausedReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { workersSync } from "../../src/cli/workers-sync.js";
import { devSettings } from "../support/platform.js";
import { ACCESS_URL, addPerson, harness, unique } from "./support.js";

const email = `${unique("founder")}@example.com`;
let h: ReturnType<typeof harness>;

beforeAll(async () => {
  expect(await workersSync({ ACCESS_DATABASE_URL: ACCESS_URL }, () => {})).toBe(0);
  h = harness(devSettings(email));
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
}, 60_000);
afterAll(() => h.end());

const post = (move: "pause" | "resume") =>
  h.call(`/api/workers/checker/${move}`, { method: "POST" });

describe("pause time", () => {
  it("a pause takes under 20 ms (the middle of five)", async () => {
    await post("pause"); // warm
    const times: number[] = [];
    try {
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        const r = await post("pause");
        times.push(performance.now() - t0);
        expect(r.status).toBe(200);
        expect(pausedReply.parse(r.json)).toEqual({ paused: true });
      }
    } finally {
      await post("resume");
    }
    const ms = times.sort((a, b) => a - b)[2] as number;
    console.log(`pause: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(20);
  });
});
