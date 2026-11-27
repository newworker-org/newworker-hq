// A call that changes something must come from the HQ page itself. The refusal comes before
// sign-in and before the database: the platform here has no database at all.

import { apiError } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { isSameOrigin } from "../src/auth/same-origin.js";
import { devSettings, ORIGIN, testPlatform } from "./support/platform.js";

const post = (headers: Record<string, string>) =>
  new Request(`${ORIGIN}/api/brains`, { method: "POST", headers });

describe("same origin", () => {
  it.each([
    ["Sec-Fetch-Site same-origin", { "sec-fetch-site": "same-origin" }],
    [
      "Sec-Fetch-Site same-origin, whatever Origin says",
      { "sec-fetch-site": "same-origin", origin: "https://evil.example.com" },
    ],
    ["no Sec-Fetch-Site, our own Origin", { origin: ORIGIN }],
  ])("lets through: %s", (_, headers) => {
    expect(isSameOrigin(post(headers))).toBe(true);
  });

  it.each([
    ["Sec-Fetch-Site cross-site", { "sec-fetch-site": "cross-site", origin: ORIGIN }],
    ["Sec-Fetch-Site same-site (another host of the same site)", { "sec-fetch-site": "same-site" }],
    ["Sec-Fetch-Site none", { "sec-fetch-site": "none" }],
    ["another site's Origin", { origin: "https://evil.example.com" }],
    ["our host on another scheme", { origin: "https://hq.example.com" }],
    ["our host on another port", { origin: "http://hq.example.com:8080" }],
    ['Origin "null" (a sandboxed page)', { origin: "null" }],
    ["neither header", {}],
  ])("refuses: %s", (_, headers) => {
    expect(isSameOrigin(post(headers))).toBe(false);
  });

  it("GET and HEAD are never refused", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      const request = new Request(`${ORIGIN}/api/me`, {
        method,
        headers: { "sec-fetch-site": "cross-site" },
      });
      expect(isSameOrigin(request)).toBe(true);
    }
  });

  it.each(["/api/brains", "/api/sign-out", "/api/no-such-call"])(
    "POST %s from another site is refused before sign-in and before the database",
    async (path) => {
      const app = buildApp(testPlatform({ settings: devSettings("ornek@example.com") }));
      const response = await app.request(`${ORIGIN}${path}`, {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site", "content-type": "application/json" },
        body: JSON.stringify({ name: "Örnek A.Ş.", kind: "company" }),
      });
      expect(response.status).toBe(403);
      expect(apiError.parse(await response.json()).error).toBe("bad_request");
      expect(response.headers.get("set-cookie")).toBeNull();
    },
  );
});
