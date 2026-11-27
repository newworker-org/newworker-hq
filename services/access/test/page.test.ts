// The built HQ page, served from a folder made here.

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { folderAssets } from "../src/platform/node.js";
import { testPlatform } from "./support/platform.js";

let outer: string;
let dist: string;
let app: ReturnType<typeof buildApp>;

beforeAll(() => {
  outer = mkdtempSync(join(tmpdir(), "hq-access-page-"));
  dist = join(outer, "dist");
  mkdirSync(join(dist, "assets"), { recursive: true });
  writeFileSync(join(dist, "index.html"), "<!doctype html><title>Örnek HQ</title>");
  writeFileSync(join(dist, "assets", "app-1a2b.js"), "console.log('örnek')");
  writeFileSync(join(dist, "assets", "app-1a2b.css"), "body{}");
  writeFileSync(join(dist, "assets", "secret.env"), "NOT=SERVED");
  writeFileSync(join(outer, "outside.txt"), "outside the folder");
  mkdirSync(join(outer, "elsewhere"));
  writeFileSync(join(outer, "elsewhere", "far.js"), "outside the folder");
  // Links inside the folder: one to a file outside, one to a folder outside, one that stays in.
  symlinkSync(join(outer, "outside.txt"), join(dist, "assets", "link.txt"));
  symlinkSync(join(outer, "elsewhere"), join(dist, "assets", "away"));
  symlinkSync(join(dist, "assets", "app-1a2b.js"), join(dist, "assets", "inside.js"));
  app = buildApp(testPlatform({ assets: folderAssets(dist) }));
});

afterAll(() => rmSync(outer, { recursive: true, force: true }));

describe("the built page", () => {
  it.each(["/", "/index.html", "/brains", "/brains/ornek-a-s", "/live?x=1"])(
    "%s gets index.html, never kept",
    async (path) => {
      const response = await app.request(path);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(response.headers.get("cache-control")).toBe("no-cache");
      expect(await response.text()).toContain("Örnek HQ");
    },
  );

  it("a file under /assets/ is sent as it is, with its type, kept for a year", async () => {
    const js = await app.request("/assets/app-1a2b.js");
    expect(js.status).toBe(200);
    expect(js.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(js.headers.get("cache-control")).toContain("immutable");
    expect(js.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await js.text()).toBe("console.log('örnek')");
    expect((await app.request("/assets/app-1a2b.css")).headers.get("content-type")).toBe(
      "text/css; charset=utf-8",
    );
  });

  it("HEAD works like GET", async () => {
    expect((await app.request("/assets/app-1a2b.js", { method: "HEAD" })).status).toBe(200);
  });

  it("a missing file answers 404, not the page", async () => {
    const response = await app.request("/assets/gone-9z9z.js");
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("Örnek HQ");
  });

  it("a file of a kind not served answers 404", async () => {
    expect((await app.request("/assets/secret.env")).status).toBe(404);
  });

  it("/api never falls back to the page", async () => {
    for (const path of ["/api", "/api/", "/api/nothing-here", "/api/brains/x/y"]) {
      const response = await app.request(path);
      expect(response.headers.get("content-type") ?? "").not.toContain("text/html");
    }
  });

  it("a POST to a page address is not the page", async () => {
    const response = await app.request("/brains", {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin" },
    });
    expect(response.status).toBe(404);
  });
});

describe("the folder never gives a file outside itself", () => {
  it.each([
    "/../outside.txt",
    "/assets/../../outside.txt",
    "/%2e%2e/outside.txt",
    "/assets/%2e%2e/%2e%2e/outside.txt",
    "/..%2foutside.txt",
    "/..%5coutside.txt",
    "/assets/app-1a2b.js%00.html",
    "/%",
    "/assets",
    "/assets/",
    `/${"x".repeat(5000)}.js`,
  ])("%s finds nothing", async (path) => {
    expect(await folderAssets(dist).get(path)).toBeNull();
  });

  it("a link out of the folder answers 404; a link that stays inside is served", async () => {
    for (const path of ["/assets/link.txt", "/assets/away/far.js"]) {
      expect(await folderAssets(dist).get(path)).toBeNull();
      const response = await app.request(path);
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain("outside the folder");
    }
    expect((await app.request("/assets/inside.js")).status).toBe(200);
  });

  it("through the app, a climbing address gets the page or 404, never the file", async () => {
    for (const path of ["/%2e%2e/outside.txt", "/assets/%2e%2e/%2e%2e/outside.txt"]) {
      const response = await app.request(path);
      expect(await response.text()).not.toContain("outside the folder");
    }
  });

  it("without a built page, the answer says how to build it", async () => {
    const bare = buildApp(testPlatform({ assets: folderAssets(join(outer, "none")) }));
    const response = await bare.request("/");
    expect(response.status).toBe(404);
    expect(await response.text()).toContain("pnpm --filter @hq/app build");
  });
});
