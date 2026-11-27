// The Cloudflare Access token. Keys are made here. Nothing goes to the network: the one key
// server below listens on 127.0.0.1 only.

import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { apiError } from "@hq/contracts";
import {
  createLocalJWKSet,
  createRemoteJWKSet,
  errors,
  exportJWK,
  generateKeyPair,
  jwtVerify,
  SignJWT,
} from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { plainHeader, verifiedEmail } from "../src/auth/access-token.js";
import type { AccessKeys } from "../src/platform/types.js";
import type { AccessSettings } from "../src/settings.js";
import {
  AUD,
  accessKeyPair,
  accessSettings,
  b64url,
  TEAM,
  testPlatform,
  tokenParts,
} from "./support/platform.js";

const NOW = new Date("2026-11-27T09:00:00.000Z");
const HOUR = 60 * 60 * 1000;

let pair: Awaited<ReturnType<typeof accessKeyPair>>;
let access: AccessSettings;
const check = (token: string | undefined, keys: AccessKeys = pair.keys) =>
  verifiedEmail(token, keys, access, NOW);

/**
 * A token signed with the team's own key under any header the test writes. jose's own signer
 * refuses some of these headers, so it is signed here with Web Crypto (RS256 is RSASSA-PKCS1-v1_5
 * with SHA-256), whatever the header says.
 */
async function signedWithHeader(header: Record<string, unknown>): Promise<string> {
  const claims = {
    email: "ornek@example.com",
    iss: `https://${TEAM}`,
    aud: [AUD],
    iat: Math.floor(NOW.getTime() / 1000),
    exp: Math.floor(NOW.getTime() / 1000) + 3600,
  };
  const input = `${b64url(header)}.${b64url(claims)}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    pair.privateKey as Parameters<typeof crypto.subtle.sign>[1],
    new TextEncoder().encode(input),
  );
  return `${input}.${Buffer.from(signature).toString("base64url")}`;
}

beforeAll(async () => {
  pair = await accessKeyPair();
  const settings = accessSettings();
  if (!settings.access) throw new Error("test settings have no Access");
  access = settings.access;
});

describe("a Cloudflare Access token", () => {
  it("a good one gives its e-mail as the token says it (the lookup puts it in its one form)", async () => {
    expect(await check(await pair.token({ email: "Ornek@Example.com" }, NOW))).toBe(
      "Ornek@Example.com",
    );
  });

  it("an audience given as one text, not a list, is fine too", async () => {
    expect(await check(await pair.token({ audience: AUD }, NOW))).toBe("ornek@example.com");
  });

  it("no token", async () => {
    expect(await check(undefined)).toBeNull();
    expect(await check("")).toBeNull();
  });

  it("not a token at all", async () => {
    expect(await check("ornek")).toBeNull();
    expect(await check("a.b.c")).toBeNull();
  });

  it("the wrong audience: another Access application of the same team", async () => {
    expect(await check(await pair.token({ audience: ["ornek-other-app"] }, NOW))).toBeNull();
  });

  it("the wrong issuer: another team", async () => {
    expect(
      await check(await pair.token({ issuer: "https://other.cloudflareaccess.com" }, NOW)),
    ).toBeNull();
    expect(await check(await pair.token({ issuer: `http://${TEAM}` }, NOW))).toBeNull();
  });

  it("expired", async () => {
    const old = new Date(NOW.getTime() - 2 * HOUR);
    const token = await pair.token(
      { issuedAt: old, expiresAt: new Date(NOW.getTime() - 60_000) },
      old,
    );
    expect(await check(token)).toBeNull();
  });

  it("issued in the future, beyond the clock's tolerance", async () => {
    const later = new Date(NOW.getTime() + HOUR);
    expect(await check(await pair.token({}, later))).toBeNull();
  });

  it("signed with a key that is not the team's, under the team's key id", async () => {
    expect(await check(await pair.token({ key: pair.stranger }, NOW))).toBeNull();
  });

  it("a key id the team does not have", async () => {
    expect(await check(await pair.token({ kid: "ornek-key-9" }, NOW))).toBeNull();
  });

  it('"alg: none", with the signature taken off', async () => {
    const [, payload] = tokenParts(await pair.token({}, NOW));
    const unsigned = `${b64url({ alg: "none", typ: "JWT", kid: "ornek-key-1" })}.${payload}.`;
    expect(await check(unsigned)).toBeNull();
  });

  it("the good signature under a header that says another kind of key", async () => {
    const [, payload, signature] = tokenParts(await pair.token({}, NOW));
    const swapped = `${b64url({ alg: "HS256", kid: "ornek-key-1" })}.${payload}.${signature}`;
    expect(await check(swapped)).toBeNull();
  });

  it("a payload changed after signing", async () => {
    const [header, , signature] = tokenParts(await pair.token({}, NOW));
    const claims = {
      email: "other@example.com",
      iss: `https://${TEAM}`,
      aud: [AUD],
      iat: 0,
      exp: 9e9,
    };
    expect(await check(`${header}.${b64url(claims)}.${signature}`)).toBeNull();
  });

  it("a good token without an e-mail (a service token)", async () => {
    expect(await check(await pair.token({ email: null }, NOW))).toBeNull();
  });

  it("ES256 is refused even from a key the team lists: Cloudflare signs with RS256", async () => {
    const ec = await generateKeyPair("ES256", { extractable: true });
    const keys = createLocalJWKSet({
      keys: [{ ...(await exportJWK(ec.publicKey)), kid: "ornek-ec", alg: "ES256" }],
    });
    const token = await new SignJWT({ email: "ornek@example.com" })
      .setProtectedHeader({ alg: "ES256", kid: "ornek-ec" })
      .setIssuer(`https://${TEAM}`)
      .setAudience([AUD])
      .setIssuedAt(NOW)
      .setExpirationTime(new Date(NOW.getTime() + HOUR))
      .sign(ec.privateKey);
    expect(await check(token, keys)).toBeNull();
  });

  it('a good signature under a header with "crit": refused before jose runs, not a fault', async () => {
    const token = await signedWithHeader({ alg: "RS256", kid: "ornek-key-1", crit: ["ornek"] });
    // jose on its own answers this with JOSENotSupported, which would have been a 500.
    await expect(
      jwtVerify(token, pair.keys, { algorithms: ["RS256"], currentDate: NOW }),
    ).rejects.toThrow(errors.JOSENotSupported);
    expect(plainHeader(token)).toBe(false);
    expect(await check(token)).toBeNull();
    // And through the app: 401, not 500.
    const logs: string[] = [];
    const app = buildApp(
      testPlatform({
        settings: accessSettings(),
        accessKeys: pair.keys,
        clock: { now: () => NOW },
        log: (line) => logs.push(line),
      }),
    );
    const response = await app.request("/api/me", {
      headers: { "cf-access-jwt-assertion": token },
    });
    expect(response.status).toBe(401);
    expect(apiError.parse(await response.json())).toEqual({ error: "not_signed_in" });
    expect(logs).toEqual([]);
  });

  it.each([
    { alg: "RS384", kid: "ornek-key-1" },
    { alg: "PS256", kid: "ornek-key-1" },
    { kid: "ornek-key-1" },
    { alg: "rs256", kid: "ornek-key-1" },
    { alg: "RS256", kid: "ornek-key-1", crit: [] },
  ])("a header %j is refused before jose runs", async (header) => {
    const token = await signedWithHeader(header);
    expect(plainHeader(token)).toBe(false);
    expect(await check(token)).toBeNull();
  });

  it("a header that is not readable is refused, and a plain one is read", async () => {
    expect(plainHeader("not-a-token")).toBe(false);
    expect(plainHeader(`${Buffer.from("{ornek").toString("base64url")}.e30.`)).toBe(false);
    expect(plainHeader(await pair.token({}, NOW))).toBe(true);
  });

  it("a token without an expiry is refused", async () => {
    expect(await check(await pair.token({ expiresAt: null }, NOW))).toBeNull();
  });

  it("when the keys cannot be fetched, that is a fault of the service, not a refusal", async () => {
    const down: AccessKeys = async () => {
      throw new TypeError("fetch failed");
    };
    await expect(check(await pair.token({}, NOW), down)).rejects.toThrow(/fetch failed/);
    const broken: AccessKeys = async () => {
      throw new errors.JOSEError("Expected 200 OK from the JSON Web Key Set HTTP response");
    };
    await expect(check(await pair.token({}, NOW), broken)).rejects.toThrow(/200 OK/);
    const timeout: AccessKeys = async () => {
      throw new errors.JWKSTimeout();
    };
    await expect(check(await pair.token({}, NOW), timeout)).rejects.toThrow(errors.JWKSTimeout);
  });
});

/** A key server on this machine only (127.0.0.1), answering what the test says. */
async function keyServer(answer: (res: ServerResponse) => void) {
  const server = createServer((_req, res) => answer(res));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: new URL(`http://127.0.0.1:${port}/cdn-cgi/access/certs`),
    close: () => server.close(),
  };
}

const answers: [string, (res: ServerResponse) => void][] = [
  [
    "503",
    (res) => {
      res.writeHead(503);
      res.end("down");
    },
  ],
  [
    "not JSON",
    (res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{ornek");
    },
  ],
  [
    "JSON that is not a key set",
    (res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ornek: true }));
    },
  ],
];

describe("the team's keys, fetched for real from a local server", () => {
  it("a good key set: the token is checked against it", async () => {
    const ks = await keyServer((res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ keys: [pair.jwk] }));
    });
    try {
      const keys = createRemoteJWKSet(ks.url);
      expect(await check(await pair.token({}, NOW), keys)).toBe("ornek@example.com");
      expect(await check(await pair.token({ key: pair.stranger }, NOW), keys)).toBeNull();
    } finally {
      ks.close();
    }
  });

  it.each(answers)(
    "a key server answering %s: a fault, and through the app 500 server_error, logged",
    async (_, answer) => {
      const ks = await keyServer(answer);
      try {
        const keys = createRemoteJWKSet(ks.url);
        const token = await pair.token({}, NOW);
        await expect(check(token, keys)).rejects.toThrow();

        const logs: string[] = [];
        const app = buildApp(
          testPlatform({
            settings: accessSettings(),
            accessKeys: createRemoteJWKSet(ks.url),
            clock: { now: () => NOW },
            log: (line) => logs.push(line),
          }),
        );
        const response = await app.request("/api/me", {
          headers: { "cf-access-jwt-assertion": token },
        });
        expect(response.status).toBe(500);
        expect(apiError.parse(await response.json())).toEqual({ error: "server_error" });
        expect(logs).toHaveLength(1);
        expect(logs[0]).toMatch(/^GET \/api\/me failed: /);
      } finally {
        ks.close();
      }
    },
  );
});
