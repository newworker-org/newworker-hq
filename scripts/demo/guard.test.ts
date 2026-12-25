// The demo's made-up model and web can't be switched on where real work is: the program refuses, and nothing that is
// deployed takes their files in.

import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REPO_ROOT } from "../lib/config.js";
import { LOCAL_DATABASE_URL } from "../lib/db.js";
import { whyNot } from "./guard.js";

const AWAY = "postgres://hq:hq@ep-ornek-prod.eu-central-1.aws.neon.tech/neondb";

describe("pnpm demo", () => {
  it("starts on a database of this machine only, and never as production", () => {
    expect(whyNot(LOCAL_DATABASE_URL, {})).toBeNull();
    for (const url of [AWAY, `${LOCAL_DATABASE_URL}?host=db.ornek.example`, "not an address"])
      expect(whyNot(url, {})).not.toBeNull();
    expect(whyNot(LOCAL_DATABASE_URL, { HQ_ENV: "production" })).toContain("production");
  });

  it("asks before it does anything: with another database it says why and ends", () => {
    const run = spawnSync(process.execPath, ["--import", "tsx", "scripts/demo/main.ts"], {
      cwd: REPO_ROOT,
      env: { ...process.env, DATABASE_URL: AWAY },
      encoding: "utf8",
      timeout: 30_000,
    });
    expect([run.status, run.stdout]).toEqual([1, ""]);
    expect(run.stderr).toContain("not a database on this machine");
  }, 40_000);

  it("is in nothing that is deployed: no source imports it, and no image copies it", () => {
    const files = (dir: string): string[] =>
      readdirSync(join(REPO_ROOT, dir), { withFileTypes: true }).flatMap((e) => {
        const path = `${dir}/${e.name}`;
        if (e.name === "node_modules" || e.name === "dist") return [];
        return e.isDirectory() ? files(path) : [path];
      });
    const text = (path: string) => readFileSync(join(REPO_ROOT, path), "utf8");
    const sources = ["services/access/src", "apps/hq/src", "packages/contracts/src", "infra"]
      .flatMap(files)
      .filter((f) => /\.(ts|tsx|mjs|js)$/.test(f) && !/\.test\.tsx?$/.test(f));
    expect(sources.length).toBeGreaterThan(100);
    const borrows =
      /from\s+["'][^"']*(scripts\/demo|test\/support)|import\(["'][^"']*(scripts\/demo|test\/support)/;
    expect(sources.filter((f) => borrows.test(text(f)))).toEqual([]);
    for (const image of files("infra").filter((f) => f.endsWith("Dockerfile")))
      expect(text(image), image).not.toMatch(
        /^COPY .*(scripts|test\/support|services\/access\/test)/m,
      );
  });
});
