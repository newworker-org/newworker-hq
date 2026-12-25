import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readPagesConfig } from "../../services/access/src/pages/config.js";
import { insideOf } from "../../services/access/src/pages/pdf.js";
import { wordsFile } from "../../services/access/test/pages/sample-pdf.js";
import { bundle, faultOf, PDF, RUNNER, SERVER } from "./bundle.mjs";

const ROOT = resolve(import.meta.dirname, "..", "..");
const SRC = join(ROOT, "services", "access", "src");

// The bundle in a folder of its own, four folders below a copy of config/, as in the image.
let app: string;
let file: string;
beforeAll(async () => {
  app = mkdtempSync(join(tmpdir(), "hq-work-"));
  cpSync(join(ROOT, "config"), join(app, "config"), { recursive: true });
  file = join(app, "services", "access", "dist", "cli", "work-run.mjs");
  await bundle(file);
}, 60_000);
afterAll(() => rmSync(app, { recursive: true, force: true }));

/** Runs the bundle with only these settings: no key and no address of this machine reach it. */
function run(env: Record<string, string>, ...args: string[]) {
  return spawnSync(process.execPath, [file, ...args], {
    cwd: tmpdir(),
    env: { PATH: process.env.PATH ?? "", ...env },
    encoding: "utf8",
    timeout: 20_000,
  });
}

describe("the loop's bundle", () => {
  it("starts with node alone and asks for ACCESS_DATABASE_URL (status 2)", () => {
    const out = run({}, "--once");
    expect(out.status).toBe(2);
    expect(out.stdout).toContain("ACCESS_DATABASE_URL is not set.");
  });

  it("finds the root four folders above itself: it reads the .env that stands there", () => {
    // A .env at the copy's root is read by the bundle (work-run.ts, REPO_ROOT). It sets a slot
    // count out of range, so the loop stops before it asks the database.
    writeFileSync(join(app, ".env"), "HQ_WORK_SLOTS=99\n");
    try {
      const out = run(
        { ACCESS_DATABASE_URL: "postgres://ornek:ornek@127.0.0.1:1/ornek" },
        "--once",
      );
      expect(out.stdout).toContain(
        'HQ_WORK_SLOTS must be a whole number from 1 to 32; it is "99".',
      );
      expect(out.status).toBe(2);
    } finally {
      rmSync(join(app, ".env"));
    }
  });
});

// The page and its API as one file, for the test copy's image (infra/test/Dockerfile).
describe("the server's bundle", () => {
  it("starts with node alone, reads config/ and workers/ from its own root, and asks for its settings", async () => {
    const server = join(app, "services", "access", "dist", "cli", "server.mjs");
    await bundle(server, SERVER);
    cpSync(join(ROOT, "workers"), join(app, "workers"), { recursive: true });
    const start = (env: Record<string, string>) =>
      spawnSync(process.execPath, [server], {
        ...{ cwd: tmpdir(), env: { PATH: process.env.PATH ?? "", ...env }, encoding: "utf8" },
        timeout: 20_000,
      });
    expect(start({}).stderr).toContain("ACCESS_DATABASE_URL is not set.");
    // Every file of config/ is read before the database is asked, and nobody answers on port 1.
    const out = start({ ACCESS_DATABASE_URL: "postgres://ornek:ornek@127.0.0.1:1/ornek" });
    expect(out.stderr).toMatch(/will not start.*ECONNREFUSED/s);
    expect(out.status).toBe(1);
  }, 60_000);
});

describe("the bundle of the program that works on customers' runs", () => {
  it("starts with node alone, reads config/ from its own root, and says which key is missing", async () => {
    const runner = join(app, "services", "access", "dist", "cli", "case-runner.mjs");
    await bundle(runner, RUNNER);
    const start = (env: Record<string, string>) =>
      spawnSync(process.execPath, [runner, "--until-idle"], {
        ...{ cwd: tmpdir(), env: { PATH: process.env.PATH ?? "", ...env }, encoding: "utf8" },
        timeout: 20_000,
      });
    expect(start({})).toMatchObject({
      status: 2,
      stdout: expect.stringContaining("ACCESS_DATABASE_URL is not set."),
    });
    const out = start({ ACCESS_DATABASE_URL: "postgres://ornek:ornek@127.0.0.1:1/ornek" });
    expect(out.stdout).toMatch(/ANTHROPIC_API_KEY.*No run is taken/);
    expect(out.stderr).toMatch(/ECONNREFUSED/);
    expect(out.status).toBe(1);
  }, 60_000);
});

describe("the bundle of the program that opens a PDF", () => {
  it("is one file, and needs to read no other", async () => {
    const inside = join(app, "services", "access", "dist", "cli", "pdf-inside.mjs");
    await bundle(inside, PDF);
    const { command, args, env } = insideOf(readPagesConfig().pdf);
    // Started as the reader does it, but with this file and without the package beside it.
    const own = args
      .filter((a) => !/^--allow-fs-read=.*pdfjs-dist/.test(a))
      .map((a) => a.replace(PDF, inside));
    const out = spawnSync(command, own, {
      ...{ cwd: "/", env, encoding: "utf8", timeout: 20_000 },
      input: wordsFile([["Örnek bülten"], ["İkinci sayfa"]]),
    });
    expect(
      out.stdout
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l)),
    ).toEqual([
      { of: 2, title: null, changed: null },
      ...[{ text: "Örnek bülten" }, { text: "İkinci sayfa" }],
      { end: true },
    ]);
  }, 60_000);
});

describe("what the bundle refuses", () => {
  it("passes a reader four folders below the root", () => {
    expect(faultOf(join(SRC, "search", "config.ts"), "join(import.meta.dirname, '..')")).toBeNull();
  });

  it("refuses a reader at another depth", () => {
    expect(faultOf(join(SRC, "teams-file.ts"), "join(import.meta.dirname, '..')")).toMatch(
      /teams-file\.ts asks for its own folder/,
    );
    expect(faultOf(join(SRC, "a", "b", "c.ts"), "import.meta.url")).toMatch(/a\/b\/c\.ts/);
  });

  it("refuses a second script that would start itself", () => {
    const guard = "if (process.argv[1] && import.meta.filename === process.argv[1]) main();";
    expect(faultOf(join(SRC, "cli", "work-run.ts"), guard)).toBeNull();
    expect(faultOf(join(SRC, "cli", "engine-run.ts"), guard)).toMatch(/would start itself/);
  });

  it("does not look at packages", () => {
    expect(faultOf(join(ROOT, "node_modules", "x", "index.js"), "import.meta.url")).toBeNull();
  });
});
