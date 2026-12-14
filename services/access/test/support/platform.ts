// A platform for tests: a clock the test moves, keys made in the test, no network.

import {
  type CryptoKey,
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  type JWTPayload,
  type KeyObject,
  SignJWT,
} from "jose";
import { NEVER_LOAD_LIST } from "../../src/never-load-list.js";
import { nodeCrypto } from "../../src/platform/node.js";
import type { AccessKeys, Assets, DbPool, FileStore, Platform } from "../../src/platform/types.js";
import { readSettings, type Settings } from "../../src/settings.js";

export const TEAM = "ornek.cloudflareaccess.com";
export const AUD = "ornek-audience-tag";
export const ORIGIN = "http://hq.example.com";

export const accessSettings = (): Settings =>
  readSettings({ HQ_ENV: "production", CF_ACCESS_TEAM_DOMAIN: TEAM, CF_ACCESS_AUD: AUD });

export const devSettings = (email: string): Settings => readSettings({ DEV_SIGN_IN_EMAIL: email });

export class TestClock {
  constructor(private at = new Date("2026-11-27T09:00:00.000Z").getTime()) {}
  now = () => new Date(this.at);
  move(ms: number) {
    this.at += ms;
  }
}

/** A pool that fails the test's call if anything asks the database. */
export const noDatabase: DbPool = {
  connect: () => Promise.reject(new Error("this test has no database")),
};

export const noAssets: Assets = { get: async () => null };

/** A store that fails the test's call if anything keeps a file. */
export const noFiles: FileStore = {
  put: () => Promise.reject(new Error("this test keeps no files")),
  startParts: () => Promise.reject(new Error("this test keeps no files")),
  putPart: () => Promise.reject(new Error("this test keeps no files")),
  finishParts: () => Promise.reject(new Error("this test keeps no files")),
  abortParts: () => Promise.reject(new Error("this test keeps no files")),
  size: () => Promise.reject(new Error("this test keeps no files")),
  remove: () => Promise.reject(new Error("this test keeps no files")),
};

export function testPlatform(parts: Partial<Platform> = {}): Platform {
  return {
    settings: readSettings({}),
    db: noDatabase,
    clock: new TestClock(),
    crypto: nodeCrypto,
    accessKeys: null,
    assets: noAssets,
    files: noFiles,
    neverLoad: NEVER_LOAD_LIST,
    log: () => {},
    ...parts,
  };
}

type CryptoKeyLike = CryptoKey | KeyObject;

/** A key pair standing in for Cloudflare's, and a second one that Cloudflare never used. */
export async function accessKeyPair() {
  const ours = await generateKeyPair("RS256", { extractable: true });
  const stranger = await generateKeyPair("RS256", { extractable: true });
  const jwk = { ...(await exportJWK(ours.publicKey)), kid: "ornek-key-1", alg: "RS256" };
  const keys: AccessKeys = createLocalJWKSet({ keys: [jwk] });

  /** A token as Cloudflare Access makes one. Each part can be changed by the test. */
  async function token(
    options: {
      email?: string | null;
      issuer?: string;
      audience?: string | string[];
      issuedAt?: Date;
      /** null leaves "exp" out. */
      expiresAt?: Date | null;
      key?: CryptoKeyLike;
      kid?: string;
      /** A service token has this and no e-mail: its client id. */
      commonName?: string;
    } = {},
    now: Date = new Date(),
  ): Promise<string> {
    const payload: JWTPayload = { type: "app", country: "TR" };
    if (options.email !== null) payload.email = options.email ?? "ornek@example.com";
    if (options.commonName !== undefined) payload.common_name = options.commonName;
    const jwt = new SignJWT(payload)
      .setProtectedHeader({ alg: "RS256", kid: options.kid ?? "ornek-key-1" })
      .setIssuer(options.issuer ?? `https://${TEAM}`)
      .setAudience(options.audience ?? [AUD])
      .setSubject("00000000-0000-4000-8000-0000000000aa")
      .setIssuedAt(options.issuedAt ?? now);
    if (options.expiresAt !== null) {
      jwt.setExpirationTime(options.expiresAt ?? new Date(now.getTime() + 60 * 60 * 1000));
    }
    return jwt.sign(options.key ?? ours.privateKey);
  }

  return { keys, jwk, token, stranger: stranger.privateKey, privateKey: ours.privateKey };
}

/** The parts of a signed token, without checking it. */
export function tokenParts(token: string): [string, string, string] {
  const [header, payload, signature] = token.split(".");
  return [header ?? "", payload ?? "", signature ?? ""];
}

export const b64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
