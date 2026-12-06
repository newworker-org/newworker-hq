import { describe, expect, it } from "vitest";
import host, { RecordRunner } from "./host.js";
import { awakeMs, type ContainerLike, keepRunning, RUNNER_SETTINGS, runnerEnv } from "./keep.js";

const SECRETS = {
  RECORD_DATABASE_URL: "postgresql://hq_record:ornek@ornek.example.com/neondb",
  R2_ENDPOINT: "https://00000000000000000000000000000000.eu.r2.cloudflarestorage.com",
  R2_ACCESS_KEY_ID: "0".repeat(32),
  R2_SECRET_ACCESS_KEY: "0".repeat(64),
};
const VARS = {
  HQ_ENV: "production",
  R2_BUCKET: "hq-files",
  HQ_WORKERS_DIR: "/app/workers",
  HQ_READ_MEMORY_MB: "3072",
  RECORD_AWAKE_MINUTES: "15",
};
const ENV = { ...SECRETS, ...VARS };

function fakeContainer(running: boolean) {
  const calls: { start: Record<string, string>[]; internet: boolean[]; timeout: number[] } = {
    start: [],
    internet: [],
    timeout: [],
  };
  const container: ContainerLike = {
    running,
    start(options) {
      calls.start.push(options.env);
      calls.internet.push(options.enableInternet);
    },
    async setInactivityTimeout(ms) {
      calls.timeout.push(ms);
    },
  };
  return { container, calls };
}

describe("the runner's environment", () => {
  it("is only the runner's own settings, never the rest of the Worker's", () => {
    const env = runnerEnv({ ...ENV, CLOUDFLARE_API_TOKEN: "ornek", RECORD_RUNNER: {} });
    expect(Object.keys(env).sort()).toEqual(
      Object.keys({ ...SECRETS, ...VARS })
        .filter((name) => name !== "RECORD_AWAKE_MINUTES")
        .sort(),
    );
    expect(env.R2_SECRET_ACCESS_KEY).toBe(SECRETS.R2_SECRET_ACCESS_KEY);
    for (const name of Object.keys(env)) expect(RUNNER_SETTINGS).toContain(name);
  });

  it("stops, and names what is missing, when a secret is not set", () => {
    const { R2_SECRET_ACCESS_KEY: _left, ...rest } = ENV;
    expect(() => runnerEnv({ ...rest, RECORD_DATABASE_URL: " " })).toThrow(
      "RECORD_DATABASE_URL, R2_SECRET_ACCESS_KEY not set on the Worker hq-record",
    );
  });

  it("passes the runner's optional limits when wrangler.jsonc sets them", () => {
    expect(runnerEnv({ ...ENV, HQ_RECORD_POLL_SECONDS: "5" }).HQ_RECORD_POLL_SECONDS).toBe("5");
  });
});

describe("how long the runner stays up without a call", () => {
  it("is RECORD_AWAKE_MINUTES, from 1 minute to Cloudflare's most, 6 hours", () => {
    expect(awakeMs({ RECORD_AWAKE_MINUTES: "15" })).toBe(15 * 60_000);
    expect(awakeMs({ RECORD_AWAKE_MINUTES: "360" })).toBe(6 * 3_600_000);
    for (const wrong of [undefined, "", "0", "361", "1.5", "abc"]) {
      expect(() => awakeMs({ RECORD_AWAKE_MINUTES: wrong })).toThrow("RECORD_AWAKE_MINUTES");
    }
  });
});

describe("each call of the Cron Trigger", () => {
  it("starts a runner that is not running, with the Internet, and keeps it up", async () => {
    const { container, calls } = fakeContainer(false);
    expect(await keepRunning({ container }, ENV)).toBe("started");
    expect(calls.start).toHaveLength(1);
    expect(calls.start[0]?.RECORD_DATABASE_URL).toBe(SECRETS.RECORD_DATABASE_URL);
    expect(calls.internet).toEqual([true]);
    expect(calls.timeout).toEqual([15 * 60_000]);
  });

  it("leaves a running runner as it is, and sets the time again", async () => {
    const { container, calls } = fakeContainer(true);
    expect(await keepRunning({ container }, ENV)).toBe("running");
    expect(calls.start).toHaveLength(0);
    expect(calls.timeout).toEqual([15 * 60_000]);
  });

  it("starts nothing when a setting is wrong", async () => {
    const { container, calls } = fakeContainer(false);
    await expect(keepRunning({ container }, { ...ENV, RECORD_AWAKE_MINUTES: "0" })).rejects.toThrow(
      "RECORD_AWAKE_MINUTES",
    );
    const { RECORD_DATABASE_URL: _left, ...rest } = ENV;
    await expect(keepRunning({ container }, rest)).rejects.toThrow("RECORD_DATABASE_URL");
    expect(calls.start).toHaveLength(0);
  });

  it("starts a runner with the workers it is given, and no other", async () => {
    const { container, calls } = fakeContainer(false);
    await keepRunning({ container }, { ...ENV, HQ_RECORD_WORKERS: "fetcher" }, "parser");
    expect(calls.start[0]?.HQ_RECORD_WORKERS).toBe("parser");
  });

  it("goes to the three Durable Objects, each by its name, each with its workers", async () => {
    const asked: string[] = [];
    const urls: string[] = [];
    const { container } = fakeContainer(false);
    const env = {
      ...ENV,
      RECORD_RUNNER: {
        idFromName: (name: string) => {
          asked.push(name);
          return name;
        },
        get: () => ({
          fetch: (url: string) => {
            urls.push(url);
            return new RecordRunner({ container }, env).fetch(new Request(url));
          },
        }),
      },
    };
    await host.scheduled(undefined, env);
    expect(asked).toEqual(["runner", "runner-2", "runner-3"]);
    expect(urls.map((u) => new URL(u).searchParams.get("workers"))).toEqual([
      "parser,fetcher",
      "parser",
      "parser",
    ]);
  });

  it("asks all three even when one fails, then raises", async () => {
    const asked: string[] = [];
    const env = {
      ...ENV,
      RECORD_RUNNER: {
        idFromName: (name: string) => name,
        get: (id: unknown) => ({
          fetch: async () => {
            asked.push(String(id));
            return new Response("no", { status: id === "runner" ? 500 : 200 });
          },
        }),
      },
    };
    await expect(host.scheduled(undefined, env)).rejects.toThrow("runner could not be kept");
    expect(asked).toEqual(["runner", "runner-2", "runner-3"]);
  });
});
