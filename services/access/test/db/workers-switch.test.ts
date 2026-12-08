// T6 lane A: POST /api/workers/:worker/pause and /resume (api.md C6), against the real database.
// Own database (vitest.config.ts): a pause stops a worker in every Brain, so beside other files it
// would hold back their tasks. Örnek data only.

import { apiError, pausedReply } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { workersSync } from "../../src/cli/workers-sync.js";
import { nodePool } from "../../src/platform/node.js";
import type { DbClient, DbPool } from "../../src/platform/types.js";
import type { Team } from "../../src/teams.js";
import { devSettings } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness, unique } from "./support.js";

const TEAMS: Team[] = [
  {
    id: "ornek-okuma",
    name: "Örnek okuma",
    steps: [
      { id: "parser", worker: "parser", service: "record" },
      { id: "fetcher", worker: "fetcher", service: "record" },
      { id: "reader", worker: "reader" },
    ],
  } as unknown as Team,
];

const email = `${unique("founder")}@example.com`;
let statements = 0;
let h: ReturnType<typeof harness>;

/** Counts every statement the app sends. */
function counted(pool: DbPool): DbPool {
  return {
    connect: async () => {
      const client = await pool.connect();
      const q = client.query.bind(client);
      const wrapped: DbClient = {
        query: ((sql: string, values?: unknown[]) => {
          statements += 1;
          return q(sql, values);
        }) as DbClient["query"],
        release: (d) => client.release(d),
      };
      return wrapped;
    },
  };
}

const post = (worker: string, move: "pause" | "resume", headers: Record<string, string> = {}) =>
  h.call(`/api/workers/${worker}/${move}`, { method: "POST", headers });
const switchOf = async (worker: string) =>
  (
    await asOwner<{ paused: boolean }>("select paused from worker_switch where worker = $1", [
      worker,
    ])
  )[0]?.paused;
const auditOf = (worker: string) =>
  asOwner<{ action: string; detail: Record<string, unknown> }>(
    "select action, detail from audit where object = $1 order by id",
    [`worker:${worker}`],
  );

let counting: ReturnType<typeof nodePool>;

beforeAll(async () => {
  expect(await workersSync({ ACCESS_DATABASE_URL: ACCESS_URL }, () => {})).toBe(0);
  counting = nodePool(ACCESS_URL, () => {});
  h = harness(devSettings(email), { teams: TEAMS, db: counted(counting) });
  await addPerson(h.data, { email, name: "Örnek Kurucu" });
}, 60_000);
afterAll(async () => {
  await h.end();
  await counting.end();
});

describe("pause and resume", () => {
  it("pause answers 200 { paused: true }, sets the switch and writes one audit line; again keeps it; resume clears it", async () => {
    const r = await post("reader", "pause");
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(pausedReply.parse(r.json)).toEqual({ paused: true });
    expect(await switchOf("reader")).toBe(true);
    expect(await auditOf("reader")).toEqual([{ action: "worker.pause", detail: {} }]);

    const again = await post("reader", "pause");
    expect(again.status).toBe(200);
    expect(pausedReply.parse(again.json)).toEqual({ paused: true });
    expect(await switchOf("reader")).toBe(true);

    const back = await post("reader", "resume");
    expect(back.status).toBe(200);
    expect(pausedReply.parse(back.json)).toEqual({ paused: false });
    expect(await switchOf("reader")).toBe(false);
    expect((await auditOf("reader")).map((a) => a.action)).toEqual([
      "worker.pause",
      "worker.pause",
      "worker.resume",
    ]);
  });

  it("the record service's steps take a pause without a card", async () => {
    for (const w of ["parser", "fetcher"]) {
      const r = await post(w, "pause");
      expect(r.status, w).toBe(200);
      expect(await switchOf(w)).toBe(true);
      expect((await post(w, "resume")).status).toBe(200);
      expect(await switchOf(w)).toBe(false);
    }
  });

  it("an unknown worker is 404; a name that is not a name is 404 before any statement", async () => {
    const r = await post("nobody", "pause");
    expect(r.status).toBe(404);
    expect(apiError.parse(r.json).error).toBe("not_found");
    expect(await switchOf("nobody")).toBeUndefined();

    // The sign-in reads the session first; count only what the route itself sends after it.
    const before = statements;
    const signed = await h.call("/api/me");
    const signIn = statements - before;
    expect(signed.status).toBe(200);
    const start = statements;
    const bad = await post("Reader", "pause");
    expect(bad.status).toBe(404);
    expect(apiError.parse(bad.json).error).toBe("not_found");
    expect(statements - start).toBeLessThanOrEqual(signIn);
    expect(await switchOf("Reader")).toBeUndefined();
  });

  it("not signed in is 401; a write from another site is 403 cross_site and nothing changes", async () => {
    const none = harness({ env: "development", access: null, devSignInEmail: null } as never, {
      teams: TEAMS,
    });
    try {
      const r = await none.call("/api/workers/checker/pause", { method: "POST" });
      expect(r.status).toBe(401);
    } finally {
      await none.end();
    }
    const x = await post("checker", "pause", { "sec-fetch-site": "cross-site" });
    expect(x.status).toBe(403);
    expect(apiError.parse(x.json).error).toBe("cross_site");
    expect(await switchOf("checker")).toBeUndefined();
  });

  it("after a pause of reader the loop's take leaves reader alone and still takes checker", async () => {
    const slug = unique("ornek-durdur");
    const brainId = (
      await asOwner<{ id: string }>(
        "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Durdur A.Ş.', 'target') returning id::text",
        [slug],
        true,
      )
    )[0]?.id as string;
    for (const worker of ["reader", "checker"]) {
      await asOwner(
        "insert into task (brain_id, worker, kind, trigger, wake_at) values ($1, $2, 'research', 'hand', now() - interval '1 minute')",
        [brainId, worker],
      );
    }
    expect((await post("reader", "pause")).status).toBe(200);
    try {
      expect(await h.data.takeTask({ workers: ["reader"], leaseSeconds: 60 })).toBeNull();
      const taken = await h.data.takeTask({ workers: ["checker"], leaseSeconds: 60 });
      expect(taken?.worker).toBe("checker");
    } finally {
      expect((await post("reader", "resume")).status).toBe(200);
    }
  });

  it("a pause takes under 20 ms (the middle of five)", async () => {
    await post("checker", "pause"); // warm
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      const r = await post("checker", "pause");
      times.push(performance.now() - t0);
      expect(r.status).toBe(200);
    }
    const ms = times.sort((a, b) => a - b)[2] as number;
    console.log(`pause: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(20);
    await post("checker", "resume");
  });
});
