// For the tests that need a database. They run through "pnpm with-db", which gives a fresh,
// migrated and seeded database: DATABASE_URL is its owner (set-up only), ACCESS_DATABASE_URL
// the service's own login hq_access, which is what the app under test signs in with.

import { randomBytes } from "node:crypto";
import pg from "pg";
import { withClient } from "../../../../scripts/lib/db.js";
import { buildApp } from "../../src/app.js";
import { createData } from "../../src/data/index.js";
import { NEVER_LOAD_LIST } from "../../src/never-load-list.js";
import { guestPool, hubPool, nodeCrypto, nodePool } from "../../src/platform/node.js";
import type { Platform } from "../../src/platform/types.js";
import type { Settings } from "../../src/settings.js";
import { noAssets, noFiles, ORIGIN, TestClock } from "../support/platform.js";

export const OWNER_URL = process.env.DATABASE_URL ?? "";
export const ACCESS_URL = process.env.ACCESS_DATABASE_URL ?? "";
if (!OWNER_URL || !ACCESS_URL) {
  throw new Error(
    "These tests need a database. Run them through: pnpm with-db pnpm --filter @hq/access test:db",
  );
}

/** A name no other test uses, also when test files run at the same moment. */
export const unique = (prefix = "ornek") => `${prefix}-${randomBytes(4).toString("hex")}`;

/**
 * The owner's connections, kept between calls (S2.8). A login costs a new server process and a password exchange:
 * about 5 ms on a quiet machine and many times that on a loaded one, and a test that plants a file calls asOwner a
 * hundred times or more. With a new login each call, such a test came near its 5 s limit beside the other files on CI.
 * An idle connection closes after a second, so a scratch database can be dropped; closeOwner() ends them at once.
 */
let ownerPool: pg.Pool | undefined;
const ownerConnections = () =>
  (ownerPool ??= new pg.Pool({
    connectionString: OWNER_URL,
    max: 10,
    idleTimeoutMillis: 1_000,
    allowExitOnIdle: true,
  }));

/** Ends the owner's kept connections (before a scratch database is dropped). */
export async function closeOwner(): Promise<void> {
  const p = ownerPool;
  ownerPool = undefined;
  await p?.end();
}

/** One statement as the owner, in a transaction of its own. With allBrains, the owner may pass the seal for it. */
export async function asOwner<R extends pg.QueryResultRow = Record<string, unknown>>(
  sql: string,
  values: unknown[] = [],
  allBrains = false,
): Promise<R[]> {
  const client = await ownerConnections().connect();
  let broken: Error | undefined;
  try {
    await client.query("begin");
    if (allBrains) await client.query("set local hq.all_brains = 'on'");
    const result = await client.query<R>(sql, values);
    await client.query("commit");
    return result.rows;
  } catch (e) {
    // The connection goes back clean or not at all: roll back, and drop it if even that fails.
    await client.query("rollback").catch((r: unknown) => {
      broken = r instanceof Error ? r : new Error(String(r));
    });
    throw e;
  } finally {
    client.release(broken);
  }
}

/** The app as it runs, signed in to the database as hq_access, with a clock the test moves. */
export function harness(settings: Settings, parts: Partial<Platform> = {}) {
  const clock = new TestClock();
  const pool = nodePool(ACCESS_URL, () => {});
  const logs: string[] = [];
  const guests = process.env.GUEST_DATABASE_URL
    ? guestPool(process.env.GUEST_DATABASE_URL, () => {})
    : undefined;
  const hub = process.env.HUB_DATABASE_URL
    ? hubPool(process.env.HUB_DATABASE_URL, () => {})
    : undefined;
  const platform: Platform = {
    settings,
    db: pool,
    ...(hub ? { hubDb: hub } : {}),
    ...(guests ? { guestDb: guests } : {}),
    clock,
    crypto: nodeCrypto,
    accessKeys: null,
    assets: noAssets,
    files: noFiles,
    neverLoad: NEVER_LOAD_LIST,
    log: (line) => logs.push(line),
    ...parts,
  };
  const app = buildApp(platform);
  const data = createData(pool);

  /** A call as the HQ page makes it: same origin, JSON. */
  async function call(
    path: string,
    options: {
      method?: "GET" | "HEAD" | "POST" | "PATCH" | "PUT" | "DELETE" | "OPTIONS";
      body?: unknown;
      rawBody?: string;
      cookie?: string | null;
      token?: string;
      headers?: Record<string, string>;
    } = {},
  ) {
    const method = options.method ?? "GET";
    const headers: Record<string, string> = { accept: "application/json" };
    if (method !== "GET" && method !== "HEAD") headers["sec-fetch-site"] = "same-origin";
    if (options.body !== undefined || options.rawBody !== undefined) {
      headers["content-type"] = "application/json";
    }
    if (options.cookie) headers.cookie = options.cookie;
    if (options.token) headers["cf-access-jwt-assertion"] = options.token;
    Object.assign(headers, options.headers);
    const response = await app.request(`${ORIGIN}${path}`, {
      method,
      headers,
      body:
        options.rawBody ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
    });
    const text = await response.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    return {
      status: response.status,
      json,
      text,
      headers: response.headers,
      setCookie: setCookieOf(response),
    };
  }

  return {
    app,
    platform,
    clock,
    pool,
    data,
    logs,
    call,
    end: async () => {
      await Promise.all([pool.end(), guests?.end(), hub?.end()]);
    },
  };
}

/** The Set-Cookie line of an answer, or null. */
export function setCookieOf(response: Response): string | null {
  return response.headers.get("set-cookie");
}

/** "name=value" from a Set-Cookie line, ready for a Cookie header. Null when it clears one. */
export function cookieFrom(setCookie: string | null): string | null {
  if (!setCookie) return null;
  const first = setCookie.split(";")[0] ?? "";
  const value = first.slice(first.indexOf("=") + 1);
  return value ? first : null;
}

/** Puts these people of ours into HQ with their ids. A customer's file names them, and lets nobody in. */
export function inHq(
  ours: readonly { id: string; email: string; name: string }[],
  url = OWNER_URL,
) {
  return withClient(url, async (client) => {
    for (const p of ours)
      await client.query(
        "insert into person (id, email, name, role) values ($1, $2, $3, 'engineer') on conflict do nothing",
        [p.id, p.email, p.name],
      );
  });
}

/** A person, written as the service's own login would (pnpm people:add does the same). */
export async function addPerson(
  data: ReturnType<typeof createData>,
  options: { name?: string; role?: "founder" | "engineer" | "guest"; email?: string } = {},
) {
  const email = options.email ?? `${unique()}@example.com`;
  const { person } = await data.addPerson({
    email,
    name: options.name ?? "Örnek Kişi",
    role: options.role ?? null,
  });
  return person;
}

/** A Brain as the owner sees it, past the seal. Only for checking what the app wrote. */
export async function brainRow(slug: string) {
  const rows = await asOwner<{ id: string; kind: string; state: string; sector: string | null }>(
    "select id, kind, state, sector from brain where slug = $1",
    [slug],
  );
  return rows[0] ?? null;
}

/** Claims written as the owner, past the seal. "hand" claims need no source. */
export async function writeClaims(
  brainId: string,
  claims: { kind?: string; section?: string; state?: string; at?: string }[],
) {
  for (const c of claims) {
    await asOwner(
      `insert into claim (brain_id, kind, section_code, short, body, origin, state, created_at)
       values ($1, $2, $3, 'Örnek kısa', 'Örnek cümle.', 'hand', $4, coalesce($5::timestamptz, now()))`,
      [brainId, c.kind ?? "fact", c.section ?? "B", c.state ?? "live", c.at ?? null],
      true,
    );
  }
}
