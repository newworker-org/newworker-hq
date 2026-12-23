// The outside watcher (watch.ts): what the health address says, when a message goes, what it may carry, and what the
// log says when no sender is set. No Cloudflare: the HQ and the mail are made in the test.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  askHealth,
  check,
  type Kept,
  LINES,
  message,
  plan,
  REPEAT_HOURS,
  readSettings,
} from "./watch.js";

const hqSaying = (status: number, body: unknown) => ({
  fetch: async (request: Request) => {
    expect(new URL(request.url).pathname).toBe("/api/health");
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  },
});
const HOUR = 3_600_000;

describe("asking the HQ", () => {
  it("all well, an alarm, the database, the HQ down, a wrong answer", async () => {
    expect(await askHealth(hqSaying(200, { ok: true, alarms: [] }))).toEqual([]);
    expect(await askHealth(hqSaying(503, { ok: false, alarms: ["work_untaken"] }))).toEqual([
      "work_untaken",
    ]);
    expect(await askHealth(hqSaying(503, { ok: false, alarms: ["database"] }))).toEqual([
      "database",
    ]);
    expect(await askHealth({ fetch: async () => Promise.reject(new Error("down")) })).toEqual([
      "hq_down",
    ]);
    expect(await askHealth(hqSaying(500, "Internal error"))).toEqual(["hq_down"]);
    expect(await askHealth(hqSaying(503, "not started"))).toEqual(["hq_down"]);
    expect(await askHealth(hqSaying(200, { ok: false }))).toEqual(["hq_down"]);
  });

  it("an HQ that does not answer in time is down", async () => {
    const slow = {
      fetch: (request: Request) =>
        new Promise<Response>((_, reject) =>
          request.signal.addEventListener("abort", () => reject(new Error("t"))),
        ),
    };
    expect(await askHealth(slow, 10)).toEqual(["hq_down"]);
  });

  it("only known codes are passed on: the HQ's own words never reach a message", async () => {
    expect(
      await askHealth(hqSaying(503, { ok: false, alarms: ["Örnek Şirket", "loop_silent"] })),
    ).toEqual(["loop_silent"]);
    expect(await askHealth(hqSaying(503, { ok: false, alarms: ["Örnek Şirket"] }))).toEqual([
      "hq_down",
    ]);
  });
});

describe("when to send", () => {
  it("once when an alarm opens, again after REPEAT_HOURS, and one line when all is well again", () => {
    const a = plan(0, ["loop_silent"], {});
    expect(a.send).toEqual(["loop_silent"]);
    const sent: Kept = { loop_silent: { since: 0, sentAt: 0 } };
    expect(plan(5 * 60_000, ["loop_silent"], sent).send).toEqual([]);
    expect(plan(REPEAT_HOURS * HOUR, ["loop_silent"], sent).send).toEqual(["loop_silent"]);
    const two = plan(10 * 60_000, ["loop_silent", "work_untaken"], sent);
    expect(two.send).toEqual(["work_untaken"]);
    expect(two.next.loop_silent).toEqual({ since: 0, sentAt: 0 });
    const over = plan(20 * 60_000, [], sent);
    expect(over).toEqual({ send: [], over: true, next: {} });
    expect(plan(25 * 60_000, [], {}).over).toBe(false);
    // An alarm nobody was told of ends without an "over" line.
    expect(plan(25 * 60_000, [], { loop_silent: { since: 0, sentAt: null } }).over).toBe(false);
  });

  it("the HQ down is sent only when an earlier check saw it too: one slow answer or a redeploy sends nothing", () => {
    const first = plan(0, ["hq_down"], {});
    expect(first.send).toEqual([]);
    expect(plan(5 * 60_000, ["hq_down"], first.next).send).toEqual(["hq_down"]);
    expect(plan(5 * 60_000, [], first.next).over).toBe(false);
  });
});

describe("one check", () => {
  const settings = readSettings({
    WATCH_ALARM_TO: "ornek1@example.com, ornek2@example.com",
    WATCH_ALARM_FROM: "alarm@example.com",
    WATCH_HQ_URL: "https://hq.example.com",
  });

  it("sends to each founder, with fixed lines and the link, and marks it sent", async () => {
    const mails: { to: string; subject: string; text: string }[] = [];
    const logs: string[] = [];
    const kept = await check({
      now: 1000,
      hq: hqSaying(503, { ok: false, alarms: ["work_untaken"] }),
      kept: {},
      settings,
      email: { send: async (m) => mails.push(m) },
      log: (l) => logs.push(l),
    });
    expect(mails.map((m) => m.to)).toEqual(["ornek1@example.com", "ornek2@example.com"]);
    expect(mails[0]?.text).toBe(`- ${LINES.work_untaken}\n\nhttps://hq.example.com`);
    expect(kept.work_untaken).toEqual({ since: 1000, sentAt: 1000 });
    expect(logs).toContain("watch: sent work_untaken to 2 of 2 address(es)");
  });

  it("no sender set: it says so in the log on every check, and keeps the alarm unsent", async () => {
    const logs: string[] = [];
    const deps = {
      now: 1000,
      hq: hqSaying(503, { ok: false, alarms: ["loop_silent"] }),
      settings: readSettings({}),
      email: null,
      log: (l: string) => logs.push(l),
    };
    const kept = await check({ ...deps, kept: {} });
    expect(kept.loop_silent?.sentAt).toBeNull();
    await check({ ...deps, now: 2000, kept });
    const notSent = logs.filter((l) => l.startsWith("watch: NOT SENT, no sender is set"));
    expect(notSent).toHaveLength(2);
    expect(notSent[0]).toContain("the EMAIL binding, WATCH_ALARM_TO, WATCH_ALARM_FROM");
  });

  it("one founder's address failing does not repeat the mail to the other every 5 minutes", async () => {
    const mails: string[] = [];
    const deps = {
      hq: hqSaying(503, { ok: false, alarms: ["loop_silent"] }),
      settings,
      email: {
        send: async (m: { to: string }) => {
          if (m.to === "ornek2@example.com") throw new Error("E_RECIPIENT_NOT_ALLOWED");
          mails.push(m.to);
        },
      },
      log: () => {},
    };
    const kept = await check({ ...deps, now: 1000, kept: {} });
    await check({ ...deps, now: 1000 + 5 * 60_000, kept });
    expect(mails).toEqual(["ornek1@example.com"]);
  });

  it("an over line that could not be sent is tried again", async () => {
    const kept: Kept = { loop_silent: { since: 0, sentAt: 0 } };
    const after = await check({
      now: 1000,
      hq: hqSaying(200, { ok: true, alarms: [] }),
      kept,
      settings,
      email: { send: async () => Promise.reject(new Error("x")) },
      log: () => {},
    });
    expect(after).toEqual(kept);
  });

  it("a send that fails is tried again on the next check", async () => {
    const kept = await check({
      now: 1000,
      hq: hqSaying(503, { ok: false, alarms: ["reader_silent"] }),
      kept: {},
      settings,
      email: { send: async () => Promise.reject(new Error("E_RECIPIENT_NOT_ALLOWED")) },
      log: () => {},
    });
    expect(kept.reader_silent?.sentAt).toBeNull();
  });

  it("the over message and the subject carry no content", () => {
    expect(message([], true, null)).toEqual({
      subject: "HQ: alarm geçti",
      text: "Bütün alarmlar kapandı.",
    });
    expect(message(["hq_down"], false, null).subject).toBe(`HQ: ${LINES.hq_down}`);
  });
});

it("the watcher's clock is off in production while the HQ is paused, and it binds the HQ of its own environment", () => {
  const text = readFileSync(join(import.meta.dirname, "wrangler.jsonc"), "utf8");
  expect([...text.matchAll(/"crons": \[([^\]]*)\]/g)].map((m) => m[1])).toEqual([
    "",
    '"*/5 * * * *"',
  ]);
  expect(text).toContain('{ "binding": "HQ", "service": "hq-access" }');
  expect(text).toContain('{ "binding": "HQ", "service": "hq-access-staging" }');
  expect(text).not.toMatch(/WATCH_ALARM_(TO|FROM)"\s*:/);
});
