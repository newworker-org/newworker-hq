// What the hub reads, held against the screens' own samples: two invented customers in one database, each through its own
// sign-in. Then the walls: who may not come in, numbers that are another customer's, and what an answer costs.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type HubHome,
  type HubPlan,
  hubFrame,
  hubHome,
  hubMeeting,
  hubMeetings,
  hubPeople,
  hubPlan,
  hubStage,
} from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REPO_ROOT } from "../../../../scripts/lib/config.js";
import { loadHubSamples } from "../../../../scripts/lib/hub-samples.js";
import { hubPool } from "../../src/platform/node.js";
import type { DbPool } from "../../src/platform/types.js";
import { hubHarness } from "./hub-support.js";
import { asOwner, cookieFrom, OWNER_URL } from "./support.js";

const SAMPLES = { ajans: "ornek-ajans", uretim: "ornek-uretim" } as const;
type Sample = keyof typeof SAMPLES;
const EMAIL = { ajans: "derya@ornek-ajans.example", uretim: "orhan@ornek-uretim.example" };

/** The screens' sample with its days moved by the same whole weeks as the loader moves the tables'. */
function screens(name: Sample) {
  const file = JSON.parse(
    readFileSync(
      join(REPO_ROOT, `packages/contracts/samples/hub/screens/${SAMPLES[name]}.json`),
      "utf8",
    ),
  );
  const week = 7 * 86_400_000;
  const by = Math.floor((Date.now() - Date.parse(`${file.frame.today}T00:00:00+03:00`)) / week);
  const walk = (value: unknown): unknown => {
    if (typeof value === "string") {
      if (!/^\d{4}-\d{2}-\d{2}(T|$)/.test(value)) return value;
      const day = new Date(Date.parse(`${value.slice(0, 10)}T00:00:00Z`) + by * week);
      return day.toISOString().slice(0, 10) + value.slice(10);
    }
    if (Array.isArray(value)) return value.map(walk);
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
  };
  return walk(file) as {
    frame: unknown;
    home: HubHome;
    plan: HubPlan;
    people: unknown;
    stage: Record<string, unknown>;
    meetings: unknown;
    meeting: Record<string, unknown>;
  };
}

/** The hub's pool, counting what is asked of the database. */
let asked = 0;
let real: ReturnType<typeof hubPool>;
const counting: DbPool = {
  connect: async () => {
    const client = await real.connect();
    return {
      query: (sql: string, values?: unknown[]) => {
        asked++;
        return client.query(sql, values as unknown[]);
      },
      release: (broken?: boolean) => client.release(broken),
    } as Awaited<ReturnType<DbPool["connect"]>>;
  },
};

let h: Awaited<ReturnType<typeof hubHarness>>;
const cookies = {} as Record<Sample, string>;
/** The first answer of the home page, the one that opens the visit. */
const homes = {} as Record<Sample, HubHome>;

const get = (cookie: string | undefined, path: string) =>
  h.call(`/api/c/hub/${path}`, cookie ? { cookie } : {});
const READS = ["frame", "home", "plan", "stages/1", "people", "meetings", "meetings/1"];

beforeAll(async () => {
  await loadHubSamples(OWNER_URL);
  real = hubPool(process.env.HUB_DATABASE_URL as string, () => {});
  h = await hubHarness({ hubDb: counting });
  for (const name of ["ajans", "uretim"] as const) {
    const reply = await h.signIn(EMAIL[name], await h.codeFor(EMAIL[name]));
    expect(reply.status, reply.text).toBe(200);
    cookies[name] = cookieFrom(reply.setCookie) as string;
    const home = await get(cookies[name], "home");
    expect(home.status, home.text).toBe(200);
    homes[name] = hubHome.parse(home.json);
  }
}, 60_000);
afterAll(async () => {
  await h.end();
  await real.end();
});

describe.each(["ajans", "uretim"] as const)(
  "what %s reads is what the screens' sample says",
  (name) => {
    it("the frame. The panel stays shut while nothing stands in it", async () => {
      const frame = hubFrame.parse((await get(cookies[name], "frame")).json);
      const sample = hubFrame.parse(screens(name).frame);
      const [now] = await asOwner<{ today: string }>(
        "select (now() at time zone 'Europe/Istanbul')::date::text as today",
      );
      expect(frame).toEqual({
        ...sample,
        today: now?.today,
        sides: { hub: sample.sides.hub, panel: null },
      });
    });

    it("the home page, whole", () => {
      const sample = hubHome.parse(screens(name).home);
      const { news, ...rest } = homes[name];
      const { news: expected, ...others } = sample;
      expect(rest).toEqual(others);
      expect(news.since).toBe(expected.since);
      if (name === "ajans") {
        // The sample also shows the reader what they did themself. The brief leaves that out, so the sample is behind.
        const others = expected.lines.filter((l) => l.by?.name !== "Örnek Derya");
        expect(others.length).toBe(expected.lines.length - 1);
        expect(news.lines).toEqual(others);
      } else {
        // The database knows one thing more than the sample: the first meeting was planned.
        expect(news.lines.filter((l) => l.kind !== "meeting_planned")).toEqual(expected.lines);
        expect(news.lines).toHaveLength(expected.lines.length + 1);
      }
    });

    it("the plan with every stage in short, what it hands over, and the tasks", async () => {
      expect(hubPlan.parse((await get(cookies[name], "plan")).json)).toEqual(
        hubPlan.parse(screens(name).plan),
      );
    });

    it("every stage whole", async () => {
      const stages = Object.entries(screens(name).stage);
      expect(stages.length).toBeGreaterThan(5);
      for (const [no, sample] of stages) {
        const reply = await get(cookies[name], `stages/${no}`);
        expect(reply.status, `stage ${no}: ${reply.text}`).toBe(200);
        expect(hubStage.parse(reply.json), `stage ${no}`).toEqual(hubStage.parse(sample));
      }
    });

    it("the list of meetings, and every meeting whole", async () => {
      expect(hubMeetings.parse((await get(cookies[name], "meetings")).json)).toEqual(
        hubMeetings.parse(screens(name).meetings),
      );
      for (const [no, sample] of Object.entries(screens(name).meeting)) {
        const reply = await get(cookies[name], `meetings/${no}`);
        expect(reply.status, `meeting ${no}: ${reply.text}`).toBe(200);
        const expected = hubMeeting.parse(sample);
        // The sample still offers a file to a meeting that is over. The database refuses it, so the server says no.
        if (expected.state !== "planned") expected.can.add_file = false;
        expect(hubMeeting.parse(reply.json), `meeting ${no}`).toEqual(expected);
      }
    });

    it("the people of both sides, and who opens which system", async () => {
      expect(hubPeople.parse((await get(cookies[name], "people")).json)).toEqual(
        hubPeople.parse(screens(name).people),
      );
    });
  },
);

describe("who may not read", () => {
  /** Every read with this cookie, and what it says. */
  const all = async (cookie: string | undefined, status: number, error: string) => {
    for (const path of READS) {
      const reply = await get(cookie, path);
      expect([path, reply.status, reply.json]).toEqual([path, status, { error }]);
    }
  };

  it("without a sign-in, after signing out, switched off, and after the access ended: 401", async () => {
    await all(undefined, 401, "not_signed_in");
    const c = await h.customer("Örnek Kapı", 4);
    const [a, b, d, e] = await Promise.all(c.people.map((p) => h.walkIn(c.short, p)));
    await h.call("/api/c/sign-out", { method: "POST", cookie: a });
    await all(a, 401, "not_signed_in");
    await asOwner("update person set disabled_at = now() where email = $1", [c.people[1]?.email]);
    await all(b, 401, "not_signed_in");
    await h.press(c.short, "end-access", { person_id: c.people[2]?.id });
    await all(d, 401, "not_signed_in");
    // No longer active with the customer: the session is open, the hub is not.
    await h.gone(c.id, c.people[3]?.id as string);
    await all(e, 403, "not_open");
  });

  it("a stage that is not there answers as one of the other customer, word for word", async () => {
    // Örnek Ajans has fourteen stages, Örnek Üretim eight: 12 is a stage of the first only.
    expect((await get(cookies.ajans, "stages/12")).status).toBe(200);
    const theirs = await get(cookies.uretim, "stages/12");
    const nowhere = await get(cookies.uretim, "stages/999");
    expect([theirs.status, theirs.text]).toEqual([404, '{"error":"not_found"}']);
    expect(nowhere.text).toBe(theirs.text);
    for (const no of ["0", "-1", "1.5", "01", "asama-1", "99999999999", "1%27"]) {
      const reply = await get(cookies.uretim, `stages/${no}`);
      expect([no, reply.status, reply.text]).toEqual([no, 404, '{"error":"not_found"}']);
    }
  });
});

describe("two customers at the same moment", () => {
  it("with the same numbers never mix: forty reads of both on six connections", async () => {
    const reads = await Promise.all(
      Array.from({ length: 40 }, async (_, i) => {
        const name = i % 2 === 0 ? "ajans" : "uretim";
        const path = ["stages/1", "plan"][Math.floor(i / 2) % 2] as string;
        const reply = await get(cookies[name], path);
        return { name, path, text: reply.text };
      }),
    );
    for (const name of ["ajans", "uretim"] as const) {
      const other = name === "ajans" ? "uretim" : "ajans";
      const { plan, stage } = screens(name);
      const foreign = screens(other).plan.products.flatMap((p) => [
        p.id,
        ...p.stages.map((s) => s.id),
      ]);
      for (const read of reads.filter((r) => r.name === name)) {
        const got = JSON.parse(read.text);
        if (read.path === "plan") expect(hubPlan.parse(got)).toEqual(hubPlan.parse(plan));
        else expect(hubStage.parse(got)).toEqual(hubStage.parse(stage["1"]));
        for (const id of foreign) expect(read.text).not.toContain(id);
      }
    }
  });
});

describe("what an answer costs", () => {
  it("ten products cost as many queries as one, on every page", async () => {
    const costs = async (cookie: string) => {
      const out: Record<string, number> = {};
      for (const path of READS) {
        asked = 0;
        await get(cookie, path);
        out[path] = asked;
      }
      return out;
    };
    const one = await h.customer("Örnek Tek");
    const ten = await h.customer("Örnek On", 1, 10);
    const small = await costs(await h.walkIn(one.short, one.first));
    const large = await costs(await h.walkIn(ten.short, ten.first));
    expect(large).toEqual(small);
    // begin, role, session and door, then the parts, then commit.
    expect(Math.max(...Object.values(large))).toBeLessThanOrEqual(15);
    const full = await costs(cookies.ajans);
    expect(Math.max(...Object.values(full))).toBeLessThanOrEqual(15);
  });
});

describe("the visit", () => {
  it("a second look within the half hour shows the same news, and a later one only what is new", async () => {
    const again = hubHome.parse((await get(cookies.ajans, "home")).json);
    expect(again.news).toEqual(homes.ajans.news);
    await asOwner(
      `update hub_visit v set seen_at = now() - interval '31 minutes'
         from customer c where c.id = v.customer_id and c.name = 'Örnek Ajans'`,
      [],
      true,
    );
    const later = hubHome.parse((await get(cookies.ajans, "home")).json);
    expect(later.news.since).not.toBe(homes.ajans.news.since);
    expect(later.news.lines).toEqual([]);
  });
});
