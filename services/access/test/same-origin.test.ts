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

  const refusedHeaders: [string, Record<string, string>][] = [
    ["cross-site", { "sec-fetch-site": "cross-site" }],
    ["same-site", { "sec-fetch-site": "same-site" }],
    ["none", { "sec-fetch-site": "none" }],
    ["another site's Origin", { origin: "https://evil.example.com" }],
    ["neither header", {}],
  ];
  const cases = ["POST", "PUT", "PATCH", "DELETE"].flatMap((method) =>
    ["/api/brains", "/api/sign-out", "/api/no-such-call"].flatMap((path) =>
      refusedHeaders.map(([why, headers]) => [method, path, why, headers] as const),
    ),
  );

  it.each(cases)(
    "%s %s (%s) answers 403 cross_site, before sign-in and before the database",
    async (method, path, _, headers) => {
      const app = buildApp(testPlatform({ settings: devSettings("ornek@example.com") }));
      const response = await app.request(`${ORIGIN}${path}`, {
        method,
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ name: "Örnek A.Ş.", kind: "company" }),
      });
      expect(response.status).toBe(403);
      expect(apiError.parse(await response.json())).toEqual({ error: "cross_site" });
      expect(response.headers.get("set-cookie")).toBeNull();
    },
  );
});
