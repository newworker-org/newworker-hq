// Task C2.2: the customer's door, the parts that need no database. Örnek data only.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { customerCookieName } from "../src/auth/customer.js";
import { DOOR, doorPath } from "../src/auth/face.js";
import { sessionCookieName } from "../src/auth/sign-in.js";
import { createData } from "../src/data/index.js";
import { codeMail } from "../src/mail/index.js";
import { folderAssets } from "../src/platform/node.js";
import { wakeFor } from "../src/platform/wake.js";
import { customerRoutes } from "../src/routes/customer.js";
import { readSettings } from "../src/settings.js";
import { redactPath } from "../src/share/path.js";
import { noDatabase, testPlatform } from "./support/platform.js";

describe("the code mail", () => {
  it("holds the code, its 10 minutes and its one use, and nothing else", () => {
    const { subject, text } = codeMail("042913");
    expect(subject).toBe("newworker giriş kodunuz");
    expect(text).toContain("Giriş kodunuz: 042913");
    expect(text).toContain("10 dakika");
    expect(text).not.toMatch(/http|Beyin|davet/i);
  });
});

describe("the two cookies", () => {
  it("have names of their own, __Host- in production", () => {
    const prod = readSettings({
      HQ_ENV: "production",
      CF_ACCESS_TEAM_DOMAIN: "ornek.cloudflareaccess.com",
      CF_ACCESS_AUD: "a",
    });
    const dev = readSettings({});
    expect(customerCookieName(prod)).toBe("__Host-hq_customer");
    expect(customerCookieName(dev)).toBe("hq_customer");
    expect(customerCookieName(prod)).not.toBe(sessionCookieName(prod));
    expect(customerCookieName(dev)).not.toBe(sessionCookieName(dev));
  });
});

describe("an invitation's token", () => {
  it("is left out of every path that is written down", () => {
    const token = "A".repeat(43);
    expect(redactPath(`/c/davet/${token}`)).toBe("/c/davet/…");
    expect(redactPath(`/api/c/invitations/${token}`)).toBe("/api/c/invitations/…");
    expect(redactPath("/api/c/invitations")).toBe("/api/c/invitations");
    expect(redactPath("/c/giris")).toBe("/c/giris");
  });

  it("and so is the secret of a calendar address", () => {
    expect(redactPath(`/api/c/calendar/${"A".repeat(43)}.ics`)).toBe("/api/c/calendar/…");
  });
});

describe("the wake", () => {
  it("is not sent for the customer's door or an invitation: they make no work", () => {
    for (const path of [
      "/api/c/code",
      "/api/c/sign-in",
      "/api/c/invitations",
      "/api/brains/ornek/invitations",
    ]) {
      expect(wakeFor("POST", path, 200)).toEqual({ loop: false, reader: false });
    }
  });
});

describe("the customer's page", () => {
  let outer: string;
  let app: ReturnType<typeof buildApp>;
  beforeAll(() => {
    outer = mkdtempSync(join(tmpdir(), "hq-access-door-"));
    mkdirSync(join(outer, "assets"));
    writeFileSync(join(outer, "index.html"), "<!doctype html><title>Örnek HQ</title>");
    writeFileSync(join(outer, "door.html"), "<!doctype html><title>Örnek giriş</title>");
    app = buildApp(testPlatform({ assets: folderAssets(outer), db: noDatabase }));
  });
  afterAll(() => rmSync(outer, { recursive: true, force: true }));

  it.each(["/c", "/c/", "/c/giris", `/c/davet/${"b".repeat(43)}`, "/c/bugun"])(
    "%s is its own page, with the guest's headers, never the HQ's",
    async (path) => {
      const response = await app.request(path);
      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).toContain("Örnek giriş");
      expect(text).not.toContain("Örnek HQ");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("x-frame-options")).toBe("DENY");
      expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    },
  );

  it("/cx and /customers are not its page", async () => {
    for (const path of ["/cx", "/customers"]) {
      expect(await (await app.request(path)).text()).toContain("Örnek HQ");
    }
  });

  it("its calls carry the guest's headers too, and a call without a session is 401", async () => {
    const response = await app.request("/api/c/me");
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
  });

  it("a change from another site is refused before anything is read", async () => {
    const response = await app.request("/api/c/code", {
      method: "POST",
      headers: { "sec-fetch-site": "cross-site", "content-type": "application/json" },
      body: JSON.stringify({ email: "ornek@ornek.example" }),
    });
    expect(response.status).toBe(403);
  });
});

describe("the customer's door is an allow list too (auth/face.ts DOOR)", () => {
  it("registers exactly the calls DOOR names, and beside them only the catch-all of reads behind the face", () => {
    const routes = customerRoutes(testPlatform(), createData(noDatabase)).routes;
    const named = new Set(
      routes.filter((r) => r.method !== "ALL").map((r) => `${r.method} ${r.path}`),
    );
    expect([...named].sort()).toEqual(DOOR.map((r) => `${r.method} ${r.path}`).sort());
    expect(routes.filter((r) => r.method === "ALL").map((r) => r.path)).toEqual(["/*"]);
  });

  it("the only writes are sign-in's own and the Sahip's invitation", () => {
    expect(DOOR.filter((r) => r.method !== "GET").map((r) => `${r.who} ${r.path}`)).toEqual([
      "anyone /code",
      "anyone /sign-in",
      "anyone /sign-out",
      "owner /invitations",
    ]);
  });

  it("a route DOOR does not name cannot be built", () => {
    // @ts-expect-error: not a door route
    expect(() => doorPath("POST", "/brains")).toThrow(/not a route of the customer's door/);
    // @ts-expect-error: named, but for another method
    expect(() => doorPath("DELETE", "/session")).toThrow(/not a route of the customer's door/);
  });
});
