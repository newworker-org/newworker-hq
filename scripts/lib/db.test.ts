import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REPO_ROOT } from "./config.js";
import { databaseUrl, dropWhenFree, LOCAL_DATABASE_URL, staleScratchNames } from "./db.js";

describe("databaseUrl", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("takes DATABASE_URL from the environment", () => {
    vi.stubEnv("DATABASE_URL", "postgres://ornek:ornek@localhost:1/ornek");
    expect(databaseUrl()).toBe("postgres://ornek:ornek@localhost:1/ornek");
  });

  // With a .env in the checkout the address comes from that file instead.
  it.skipIf(existsSync(join(REPO_ROOT, ".env")))(
    "falls back to the local server when nothing is set",
    () => {
      vi.stubEnv("DATABASE_URL", undefined);
      expect(databaseUrl()).toBe(LOCAL_DATABASE_URL);
    },
  );

  it.each([
    ".env.example",
    "scripts/check.sh",
    ".github/workflows/ci.yml",
    "infra/docker-compose.yml",
    "README.md",
  ])("is the same local address as in %s", (file) => {
    expect(readFileSync(join(REPO_ROOT, file), "utf8")).toContain(LOCAL_DATABASE_URL);
  });
});

describe("staleScratchNames", () => {
  const now = 1_800_000_000;
  const made = (secondsAgo: number, tail: string) => `hq_scratch_${now - secondsAgo}_${tail}`;

  it("picks scratch databases that are an hour old or more", () => {
    const old = made(3600, "aaaaaaaaaaaa");
    const older = made(86_400, "bbbbbbbbbbbb");
    const young = made(3599, "cccccccccccc");
    expect(staleScratchNames([old, older, young], now)).toEqual([old, older]);
  });

  it("leaves every other name alone", () => {
    const others = [
      "hq",
      "postgres",
      "hq_scratch_dddddddddddd", // the old form has no time in it: its age is not known
      `hq_scratch_${now - 9000}_short`,
      `my_hq_scratch_${now - 9000}_aaaaaaaaaaaa`,
      `hq_scratch_${now - 9000}_aaaaaaaaaaaa; drop database hq`,
    ];
    expect(staleScratchNames(others, now)).toEqual([]);
  });
});

describe("dropWhenFree", () => {
  const name = "hq_scratch_1800000000_aaaaaaaaaaaa";
  const busy = Object.assign(new Error("permission denied to terminate process"), {
    code: "42501",
  });
  const noPause = async () => {};

  /** A fake client: `sessions` answers the session count in turn, `drops` each drop. */
  function fake(sessions: number[], drops: (Error | null)[]) {
    const seen: string[] = [];
    const query = async (text: string) => {
      if (text.startsWith("select")) {
        seen.push("count");
        return { rows: [{ n: sessions.shift() ?? 0 }] };
      }
      seen.push("drop");
      const answer = drops.shift() ?? null;
      if (answer) throw answer;
      return { rows: [] };
    };
    return { query, seen };
  }

  it("waits for the last session to end before it drops", async () => {
    const { query, seen } = fake([2, 1, 0], [null]);
    await dropWhenFree(query, name, 15_000, noPause);
    expect(seen).toEqual(["count", "count", "count", "drop"]);
  });

  it("tries again when a session it may not end is still closing", async () => {
    const { query, seen } = fake([0, 0, 0], [busy, busy, null]);
    await dropWhenFree(query, name, 15_000, noPause);
    expect(seen).toEqual(["count", "drop", "count", "drop", "count", "drop"]);
  });

  it("gives up on any other error at once", async () => {
    const other = Object.assign(new Error("syntax"), { code: "42601" });
    const { query, seen } = fake([0], [other]);
    await expect(dropWhenFree(query, name, 15_000, noPause)).rejects.toBe(other);
    expect(seen).toEqual(["count", "drop"]);
  });

  it("gives up when the time is over", async () => {
    const { query } = fake([], [busy, busy, busy, busy]);
    await expect(dropWhenFree(query, name, 0, noPause)).rejects.toBe(busy);
  });
});
