import { expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { testPlatform } from "./support/platform.js";

it("GET /api/health says ok, without a sign-in and without asking the database", async () => {
  const response = await buildApp(testPlatform()).request("/api/health");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
});
