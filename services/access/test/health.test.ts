import { apiError } from "@hq/contracts";
import { expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { devSettings, testPlatform } from "./support/platform.js";

it("GET /api/health needs no sign-in, asks the database, and says so when the database does not answer", async () => {
  const response = await buildApp(testPlatform()).request("/api/health");
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ ok: false, alarms: ["database"] });
});

it("a fault answers 500 server_error, without its details, and is logged", async () => {
  const logs: string[] = [];
  const app = buildApp(
    testPlatform({ settings: devSettings("ornek@example.com"), log: (line) => logs.push(line) }),
  );
  const response = await app.request("/api/me");
  expect(response.status).toBe(500);
  expect(apiError.parse(await response.json())).toEqual({ error: "server_error" });
  expect(logs).toEqual(["GET /api/me failed: Error: this test has no database"]);
});
