// The Cloudflare Access token. Keys are made here; nothing goes to the network.

import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { verifiedEmail } from "../src/auth/access-token.js";
import type { AccessKeys } from "../src/platform/types.js";
import type { AccessSettings } from "../src/settings.js";
import {
  AUD,
  accessKeyPair,
  accessSettings,
  b64url,
  TEAM,
  tokenParts,
} from "./support/platform.js";

const NOW = new Date("2026-11-27T09:00:00.000Z");
const HOUR = 60 * 60 * 1000;

let pair: Awaited<ReturnType<typeof accessKeyPair>>;
let access: AccessSettings;
const check = (token: string | undefined, keys: AccessKeys = pair.keys) =>
  verifiedEmail(token, keys, access, NOW);

beforeAll(async () => {
  pair = await accessKeyPair();
  const settings = accessSettings();
  if (!settings.access) throw new Error("test settings have no Access");
  access = settings.access;
});

describe("a Cloudflare Access token", () => {
  it("a good one gives its e-mail, in small letters", async () => {
    expect(await check(await pair.token({ email: "Ornek@Example.com" }, NOW))).toBe(
      "ornek@example.com",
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

  it("when the keys cannot be fetched, that is a fault of the service, not a refusal", async () => {
    const down: AccessKeys = async () => {
      throw new TypeError("fetch failed");
    };
    await expect(check(await pair.token({}, NOW), down)).rejects.toThrow(/fetch failed/);
  });
});
