// The press wake on the real Worker path (task G7E): Cloudflare's execution context must reach the app, so the wake
// is handed to waitUntil and the person's reply never waits for it (review of 11 Dec: it was dropped, and every change
// waited for the containers). The app is replaced here; the rest of the start is the real one.

import { describe, expect, it, vi } from "vitest";

const seen: { ctx: unknown }[] = [];
vi.mock("../src/app.js", () => ({
  buildApp: () => ({
    fetch: (_request: Request, _env: unknown, ctx: unknown) => {
      seen.push({ ctx });
      return new Response("ok");
    },
  }),
}));

import type { DbPool } from "../src/platform/types.js";
import { accessWorker, type WorkerEnv } from "../src/worker-start.js";
import { AUD, TEAM } from "./support/platform.js";

const pool: DbPool = {
  async connect() {
    return {
      query: async <R>(sql: string) => {
        const rows = sql.includes("session_user")
          ? [{ login: "hq_access", superuser: false, owner: false, others: [], app: true }]
          : [];
        const command = sql.trim().split(/\s+/)[0]?.toUpperCase() ?? "";
        return { rows: rows as R[], rowCount: rows.length, command };
      },
      release: () => {},
    };
  },
};

const ENV: WorkerEnv = {
  HQ_ENV: "production",
  CF_ACCESS_TEAM_DOMAIN: TEAM,
  CF_ACCESS_AUD: AUD,
  HYPERDRIVE: { connectionString: "postgres://hq_access:x@hyperdrive.local:5432/hq" },
  ASSETS: { fetch: async () => new Response("") },
  FILES: { put: async () => ({}) } as never,
};

describe("the Worker hands its execution context to the app", () => {
  it("so the wake after a change goes to waitUntil", async () => {
    const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} };
    const logs: string[] = [];
    const w = accessWorker({ pool: () => pool, log: (l) => logs.push(l) });
    const answer = await w.fetch(new Request("https://hq.example.com/api/me"), ENV, ctx);
    expect(await answer.text(), logs.join(" / ")).toBe("ok");
    expect(seen.at(-1)?.ctx).toBe(ctx);
  });
});
