import { expect, it } from "vitest";
import { app } from "../src/app.js";

it("GET /api/health says ok", async () => {
  const response = await app.request("/api/health");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });
});
