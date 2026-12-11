// The guest door without a database: the token's shape, the redacted path, the scrub, the limiter, the
// headers, and what the route does with a wrong shape, a missing pool and a fault. The database half is
// test/db/share.test.ts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { typedCode } from "../src/data/guest.js";
import { findIdentifiers } from "../src/model/finders.js";
import { nodeCrypto } from "../src/platform/node.js";
import type { DbClient, DbPool } from "../src/platform/types.js";
import { GUEST_HEADERS, guestHeaders } from "../src/share/headers.js";
import { createOpenLimiter } from "../src/share/limit.js";
import { redactPath, TOKEN } from "../src/share/path.js";
import { MASK, MAX_PASSES, scrub } from "../src/share/scrub.js";
import { ORIGIN, testPlatform } from "./support/platform.js";

const SRC = join(import.meta.dirname, "..", "src");
const TOKEN_43 = "Abcdefghijklmnopqrstuvwxyz0123456789-_ABCDE";

describe("the token's shape", () => {
  it("is exactly 43 characters of base64url", () => {
    expect(TOKEN_43).toHaveLength(43);
    expect(TOKEN.test(TOKEN_43)).toBe(true);
    expect(TOKEN.test(TOKEN_43.slice(1))).toBe(false); // 42
    expect(TOKEN.test(`${TOKEN_43}a`)).toBe(false); // 44
    expect(TOKEN.test(`${TOKEN_43.slice(1)}=`)).toBe(false); // padding
    expect(TOKEN.test(`${TOKEN_43.slice(1)}+`)).toBe(false);
    expect(TOKEN.test(`${TOKEN_43.slice(1)}\n`)).toBe(false);
    expect(TOKEN.test("")).toBe(false);
  });

  it("a token made by the platform fits it", () => {
    for (let i = 0; i < 50; i++) expect(TOKEN.test(nodeCrypto.randomToken())).toBe(true);
  });
});

describe("redactPath", () => {
  it("leaves the token out of both addresses", () => {
    expect(redactPath(`/api/p/${TOKEN_43}/page`)).toBe("/api/p/…/page");
    expect(redactPath(`/api/p/${TOKEN_43}/unlock`)).toBe("/api/p/…/unlock");
    expect(redactPath(`/p/${TOKEN_43}`)).toBe("/p/…");
    expect(redactPath(`/p/${TOKEN_43}/`)).toBe("/p/…/");
  });
  it("leaves out whatever stands where a token would, also a wrong one", () => {
    expect(redactPath("/api/p/kisa/page")).toBe("/api/p/…/page");
    expect(redactPath("/p/kisa")).toBe("/p/…");
  });
  it("leaves other paths as they are", () => {
    for (const path of [
      "/",
      "/api/health",
      "/api/brains/ornek/map",
      "/brains/p/ornek",
      "/assets/p/x.js",
    ]) {
      expect(redactPath(path)).toBe(path);
    }
  });
});

describe("scrub", () => {
  type Sample = {
    note: string;
    text: string;
    spans: { kind: string; start: number; end: number }[];
  };
  // The "Örnek id:" samples are about the model's mask leaving UUIDs alone. The guest-page scrub
  // does not make that exception: it masks whatever any finder marks, so it fails closed.
  const samples = (
    JSON.parse(
      readFileSync(
        join(import.meta.dirname, "..", "..", "..", "eval", "pii", "samples.ornek.json"),
        "utf8",
      ),
    ) as Sample[]
  ).filter((s) => !s.note.startsWith("Örnek id:"));

  it("masks every kind the checked list holds", () => {
    const kinds = new Set(samples.flatMap((s) => s.spans.map((p) => p.kind)));
    expect([...kinds].sort()).toEqual(
      ["card", "iban", "phone", "plate", "tc_kimlik", "email"].sort(),
    );
  });

  it.each(samples.filter((s) => s.spans.length > 0).map((s) => [s.note, s] as const))(
    "masks %s",
    (_note, s) => {
      const out = scrub(s.text);
      expect(out.split(MASK)).toHaveLength(s.spans.length + 1);
      expect(findIdentifiers(out)).toEqual([]);
      for (const p of s.spans) expect(out).not.toContain(s.text.slice(p.start, p.end));
    },
  );

  it.each(samples.filter((s) => s.spans.length === 0).map((s) => [s.note, s] as const))(
    "leaves %s as it is",
    (_note, s) => {
      expect(scrub(s.text)).toBe(s.text);
    },
  );

  it("leaves plain words alone", () => {
    expect(scrub("Örnek Mobilya, 40 çalışan.")).toBe("Örnek Mobilya, 40 çalışan.");
  });

  // Values that touch with no space between them: the finders want a boundary, so one hides the other.
  const PHONE = "0528 123 45 67";
  const IBAN = "TR14 0000 0001 2345 6789 0123 45";
  const MAIL = "ornek@example.com";

  it("a phone glued to an e-mail: nothing of either is left", () => {
    expect(scrub(`Ali ${PHONE}${MAIL}`)).toBe(`Ali ${MASK}`);
    expect(scrub(`Ali ${MAIL}${PHONE} son`)).toBe(`Ali ${MASK} son`);
  });

  it("an IBAN glued to an e-mail: nothing of either is left", () => {
    expect(scrub(`${IBAN}${MAIL}`)).toBe(MASK);
    expect(scrub(`Hesap ${MAIL}${IBAN} son`)).toBe(`Hesap ${MASK} son`);
    expect(scrub("TR140000000123456789012345ornek@example.com")).toBe(MASK);
  });

  it("three glued in a row: nothing of any is left", () => {
    expect(scrub(`Örnek: ${PHONE}${MAIL}${IBAN} son.`)).toBe(`Örnek: ${MASK} son.`);
    expect(scrub(`Örnek: ${MAIL}${IBAN}${PHONE} son.`)).toBe(`Örnek: ${MASK} son.`);
    expect(scrub(`Örnek: 10000000146${PHONE}4111111111111111 son.`)).toBe(`Örnek: ${MASK} son.`);
  });

  // Every value of the checked list, by kind (the spans of the samples that hold exactly one).
  const byKind = new Map<string, string[]>();
  for (const s of samples) {
    if (s.spans.length !== 1) continue;
    const p = s.spans[0] as Sample["spans"][number];
    const value = s.text.slice(p.start, p.end);
    byKind.set(p.kind, [...(byKind.get(p.kind) ?? []), value]);
  }

  // 36 ordered pairs of kinds, one test each, so a miss names its pair and no single test carries
  // all 6,241 scrubs against the 5 s timeout (a correctness test must not be decided by time).
  const KINDS = ["card", "email", "iban", "phone", "plate", "tc_kimlik"];
  const PAIRS = KINDS.flatMap((a) => KINDS.map((b) => [a, b] as const));

  it("the checked list holds the six kinds, and their pairs make 6,241 texts", () => {
    expect([...byKind.keys()].sort()).toEqual(KINDS);
    let total = 0;
    for (const [a, b] of PAIRS)
      total += (byKind.get(a)?.length ?? 0) * (byKind.get(b)?.length ?? 0);
    expect(total).toBe(6241);
  });

  it.each(PAIRS)("every %s glued before every %s: nothing of either is left", (a, b) => {
    const xs = byKind.get(a) ?? [];
    const ys = byKind.get(b) ?? [];
    expect(xs.length).toBeGreaterThan(0);
    expect(ys.length).toBeGreaterThan(0);
    const misses: string[] = [];
    let texts = 0;
    for (const x of xs) {
      for (const y of ys) {
        texts++;
        const text = `Örnek: ${x}${y} son.`;
        const out = scrub(text);
        if (out !== `Örnek: ${MASK} son.`)
          misses.push(`${JSON.stringify(text)} -> ${JSON.stringify(out)}`);
      }
    }
    expect(texts).toBe(xs.length * ys.length);
    expect(misses).toEqual([]);
  });

  it("stops after a fixed number of passes, and then masks the whole text", () => {
    // Each pass masks at least one value, so the bound is reached only by a text it cannot finish.
    expect(MAX_PASSES).toBeGreaterThanOrEqual(4);
    const many = Array.from({ length: 30 }, () => PHONE.replaceAll(" ", "")).join("");
    const out = scrub(`Örnek ${many}`);
    expect(findIdentifiers(out)).toEqual([]);
    expect(out).not.toMatch(/[0-9]{4}/);
    // Too many to finish in MAX_PASSES passes: the whole text is masked.
    const more = Array.from({ length: 120 }, () => PHONE.replaceAll(" ", "")).join("");
    expect(scrub(`Örnek ${more}`)).toBe(MASK);
  });
});

describe("the open limiter", () => {
  it("lets one line a minute through for each link", () => {
    let t = 0;
    const lim = createOpenLimiter(() => t);
    expect(lim.allow("a")).toBe(true);
    for (t = 1; t < 60_000; t += 7_000) expect(lim.allow("a")).toBe(false);
    expect(lim.allow("b")).toBe(true);
    t = 60_000;
    expect(lim.allow("a")).toBe(true);
    expect(lim.allow("a")).toBe(false);
  });

  it("keeps 10,000 links and drops the oldest", () => {
    let t = 0;
    const lim = createOpenLimiter(() => t);
    for (let i = 0; i <= 10_000; i++) {
      t += 1;
      expect(lim.allow(`t${i}`)).toBe(true);
    }
    expect(lim.size).toBe(10_000);
    // The first was dropped, so it may write again at once; the last still waits.
    expect(lim.allow("t0")).toBe(true);
    expect(lim.allow("t10000")).toBe(false);
  });
});

describe("what the guest typed", () => {
  it("takes out spaces and dashes only", () => {
    expect(typedCode("123 456")).toBe("123456");
    expect(typedCode(" 123-456 ")).toBe("123456");
    expect(typedCode("123–456")).toBe("123456");
    expect(typedCode("12a-456")).toBe("12a456");
  });
});

describe("the headers", () => {
  it("are set on every reply, also a refusal and a fault", async () => {
    const app = new Hono();
    app.use("*", guestHeaders);
    app.get("/ok", (c) => c.json({ ok: true }));
    app.get("/refuse", (c) => c.json({ error: "locked" }, 423));
    app.get("/boom", () => {
      throw new Error("boom");
    });
    app.onError((_e, c) => c.json({ error: "server_error" }, 500));
    for (const path of ["/ok", "/refuse", "/boom"]) {
      const r = await app.request(path);
      for (const [name, value] of Object.entries(GUEST_HEADERS)) {
        expect(r.headers.get(name), `${path} ${name}`).toBe(value);
      }
    }
    expect(GUEST_HEADERS["x-robots-tag"]).toBe("noindex, nofollow, noarchive");
    expect(GUEST_HEADERS["referrer-policy"]).toBe("no-referrer");
    expect(GUEST_HEADERS["cache-control"]).toBe("no-store");
    expect(GUEST_HEADERS["x-content-type-options"]).toBe("nosniff");
    expect(GUEST_HEADERS["x-frame-options"]).toBe("DENY");
  });
});

/** A pool that records every statement and answers the few the guest door sends. */
function recordingPool(onQuery?: (sql: string) => void): DbPool & { seen: string[] } {
  const seen: string[] = [];
  const client: DbClient = {
    async query(sql: string) {
      seen.push(sql);
      onQuery?.(sql);
      if (sql === "commit") return { rows: [], rowCount: 0, command: "COMMIT" };
      if (sql.includes("share_unlock"))
        return {
          rows: [{ answer: "wrong" }] as never[],
          rowCount: 1,
          command: "SELECT",
        };
      return { rows: [], rowCount: 0, command: "SELECT" };
    },
    release() {},
  };
  return { seen, connect: async () => client };
}

const unlock = (app: ReturnType<typeof buildApp>, token: string, code: unknown = "123456") =>
  app.request(`${ORIGIN}/api/p/${token}/unlock`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "sec-fetch-site": "same-origin",
    },
    body: JSON.stringify({ code }),
  });

describe("the route, without a database", () => {
  it("answers 404 for a token of the wrong shape before any statement (T1)", async () => {
    const pool = recordingPool();
    const app = buildApp(testPlatform({ guestDb: pool }));
    const short = TOKEN_43.slice(1);
    const r1 = await unlock(app, short);
    expect(r1.status).toBe(404);
    const r2 = await app.request(`${ORIGIN}/api/p/${short}/page`, {
      headers: { "x-share-code": "123456" },
    });
    expect(r2.status).toBe(404);
    const r3 = await unlock(app, `${TOKEN_43}x`);
    expect(r3.status).toBe(404);
    const r4 = await unlock(app, "a.b");
    expect(r4.status).toBe(404);
    expect(pool.seen).toEqual([]);
  });

  it("answers 400 for a body that is not a code, and counts nothing", async () => {
    const pool = recordingPool();
    const app = buildApp(testPlatform({ guestDb: pool }));
    expect((await unlock(app, TOKEN_43, "12")).status).toBe(400);
    expect((await unlock(app, TOKEN_43, 123456)).status).toBe(400);
    const big = await app.request(`${ORIGIN}/api/p/${TOKEN_43}/unlock`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "sec-fetch-site": "same-origin",
      },
      body: JSON.stringify({ code: "1".repeat(2000) }),
    });
    expect(big.status).toBe(400);
    expect(pool.seen).toEqual([]);
  });

  it("a cross-site unlock is refused and counts no try (T11)", async () => {
    const pool = recordingPool();
    const app = buildApp(testPlatform({ guestDb: pool }));
    const r = await app.request(`${ORIGIN}/api/p/${TOKEN_43}/unlock`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "sec-fetch-site": "cross-site",
      },
      body: JSON.stringify({ code: "123456" }),
    });
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: "cross_site" });
    expect(r.headers.get("referrer-policy")).toBe("no-referrer");
    expect(pool.seen).toEqual([]);
  });

  it("every guest request runs share_unlock() first, in a transaction that commits (T3)", async () => {
    const pool = recordingPool();
    const app = buildApp(testPlatform({ guestDb: pool }));
    const r = await unlock(app, TOKEN_43, "000000");
    expect(r.status).toBe(403);
    expect(pool.seen[0]).toMatch(/^begin isolation level read committed$/);
    expect(pool.seen[1]).toBe("set local role hq_share");
    expect(pool.seen[2]).toMatch(/set_config\('hq\.share_token_sha256', \$1, true\)/);
    expect(pool.seen[3]).toMatch(/share_unlock/);
    expect(pool.seen[4]).toBe("commit");
    pool.seen.length = 0;
    const p = await app.request(`${ORIGIN}/api/p/${TOKEN_43}/page`);
    expect(p.status).toBe(403); // no header: counted as a wrong code
    expect(pool.seen.some((s) => s.includes("share_unlock"))).toBe(true);
    expect(pool.seen.some((s) => s.includes("share_room_report"))).toBe(false);
  });

  it("without a guest pool both calls answer 500 and say why in the log (once)", async () => {
    const logs: string[] = [];
    const app = buildApp(testPlatform({ log: (l) => logs.push(l) }));
    const a = await unlock(app, TOKEN_43);
    const b = await app.request(`${ORIGIN}/api/p/${TOKEN_43}/page`, {
      headers: { "x-share-code": "123456" },
    });
    expect(a.status).toBe(500);
    expect(b.status).toBe(500);
    expect(await a.json()).toEqual({ error: "server_error" });
    expect(logs.some((l) => l.includes("no guest pool"))).toBe(true);
    expect(logs.join("\n")).not.toContain(TOKEN_43);
  });

  it("a thrown error answers the bare code, and the log holds neither the token nor the error's words (T6, T24)", async () => {
    const logs: string[] = [];
    const pool = recordingPool((sql) => {
      if (sql.includes("share_unlock")) {
        throw Object.assign(new Error(`password for ${TOKEN_43} and code 123456 and hash`), {
          code: "XX000",
        });
      }
    });
    const app = buildApp(testPlatform({ guestDb: pool, log: (l) => logs.push(l) }));
    for (const r of [
      await unlock(app, TOKEN_43),
      await app.request(`${ORIGIN}/api/p/${TOKEN_43}/page`, {
        headers: { "x-share-code": "123456" },
      }),
    ]) {
      expect(r.status).toBe(500);
      expect(await r.text()).toBe('{"error":"server_error"}');
      expect(r.headers.get("cache-control")).toBe("no-store");
    }
    expect(pool.seen.at(-1)).toBe("rollback");
    const all = logs.join("\n");
    expect(all).toContain("/api/p/…/unlock");
    expect(all).toContain("/api/p/…/page");
    expect(all).not.toContain(TOKEN_43);
    expect(all).not.toContain("123456");
    expect(all).not.toContain("password");
  });

  it("a fault outside the route (onError) writes the redacted path and not the error's words", async () => {
    const logs: string[] = [];
    const platform = testPlatform({
      log: (l) => logs.push(l),
      assets: {
        get: async () => {
          throw new Error(`secret ${TOKEN_43}`);
        },
      },
    });
    const app = buildApp(platform);
    const r = await app.request(`${ORIGIN}/p/${TOKEN_43}`);
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ error: "server_error" });
    const all = logs.join("\n");
    expect(all).toContain("/p/…");
    expect(all).not.toContain(TOKEN_43);
    expect(all).not.toContain("secret");
    // An address that is not a guest's is logged as before, with the error's words.
    logs.length = 0;
    await app.request(`${ORIGIN}/brains/ornek`);
    expect(logs.join("\n")).toContain("/brains/ornek failed: Error: secret");
  });
});

describe("the guest module stands apart (T14)", () => {
  const imports = (file: string) =>
    [
      ...readFileSync(join(SRC, file), "utf8").matchAll(
        /^import\s+(type\s+)?[^;]*?from\s+["']([^"']+)["']/gms,
      ),
    ].map((m) => ({ typeOnly: Boolean(m[1]), from: m[2] as string }));

  it("routes/share.ts imports data/guest.js and nothing from data/index.js but types", () => {
    const list = imports("routes/share.ts");
    expect(list.some((i) => i.from === "../data/guest.js")).toBe(true);
    for (const i of list.filter((i) => /data\/(index|tx)\.js$/.test(i.from)))
      expect(i.typeOnly).toBe(true);
    expect(list.map((i) => i.from).filter((f) => /data\/(?!guest)/.test(f))).toEqual([]);
    expect(list.some((i) => /auth\/sign-in/.test(i.from))).toBe(false);
  });

  /** The code of a file with its comments left out. */
  const codeOf = (file: string) =>
    readFileSync(join(SRC, file), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .filter((l) => !l.trim().startsWith("//"))
      .join("\n");

  it("data/guest.ts imports no other data module and never calls work()", () => {
    expect(imports("data/guest.ts").filter((i) => i.from.startsWith("./"))).toEqual([]);
    expect(codeOf("data/guest.ts")).not.toMatch(
      /\bwork\(|createData|nameBrain|inBrain|'hq\.brain'/,
    );
  });

  it("the secret is never compared in code: the database compares the two digests", () => {
    for (const file of ["data/guest.ts", "routes/share.ts"]) {
      expect(codeOf(file), file).not.toMatch(/\b(codeHash|tokenHash|digest|typed)\b\s*[!=]==?/);
    }
  });
});
