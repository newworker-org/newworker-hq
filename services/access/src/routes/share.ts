// The guest door: the two calls a prospect's page makes (api.md C11). No sign-in, no cookie read or set.
// It is mounted before the sign-in check in routes/api.ts. Every request here counts one try
// through share_unlock() first (data/guest.ts); a closed or wrong link answers as the contract says.
// The headers of every reply under /api/p/ come from share/headers.ts (mounted in app.ts).

import { SHARE_CODE_HEADER, shareCode, unlockBody } from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createGuestData, type GuestData } from "../data/guest.js";
import type { Platform } from "../platform/types.js";
import { createOpenLimiter } from "../share/limit.js";
import { redactPath, TOKEN } from "../share/path.js";

const BODY_LIMIT_BYTES = 1024;
/**
 * The Map of a guest page lists this many things in each area (the rest is summed, as in the Map at scale).
 * Not 100: every thing the guest reads costs a scan of the Brain's claims in its row rule (data/guest.ts, MAP_SQL).
 */
const PER_AREA = 40;

export function shareRoutes(platform: Platform, guest?: GuestData) {
  const api = new Hono();
  const limiter = createOpenLimiter(() => platform.clock.now().getTime());
  let data = guest;
  let warned = false;

  const door = (): GuestData | null => {
    if (data) return data;
    if (!platform.guestDb) {
      if (!warned) platform.log("guest door: no guest pool (see the guest setting named at start)");
      warned = true;
      return null;
    }
    data = createGuestData(platform.guestDb, platform.crypto, platform.log);
    return data;
  };

  const notFound = (c: Context) => c.json({ error: "not_found" }, 404);
  const refusal = (c: Context, answer: "wrong" | "locked" | "none") =>
    answer === "wrong"
      ? c.json({ error: "wrong_code" }, 403)
      : answer === "locked"
        ? c.json({ error: "locked" }, 423)
        : notFound(c);

  /** A fault answers the bare code. The log line holds the path without its token and the error's name only. */
  const fault = (c: Context, cause: unknown) => {
    const name = cause instanceof Error ? cause.name : "error";
    const code = (cause as { code?: unknown } | null)?.code;
    platform.log(
      `${c.req.method} ${redactPath(new URL(c.req.url).pathname)} failed: ${name}${typeof code === "string" ? ` ${code}` : ""}`,
    );
    return c.json({ error: "server_error" }, 500);
  };

  api.post(
    "/p/:token/unlock",
    bodyLimit({ maxSize: BODY_LIMIT_BYTES, onError: (c) => c.json({ error: "bad_request" }, 400) }),
    async (c) => {
      const token = c.req.param("token") ?? "";
      if (!TOKEN.test(token)) return notFound(c);
      const body = unlockBody.safeParse(await c.req.json().catch(() => undefined));
      if (!body.success) return c.json({ error: "bad_request" }, 400);
      const door_ = door();
      if (!door_) return fault(c, new Error("no guest pool"));
      try {
        const answer = await door_.unlock(token, body.data.code);
        return answer === "ok" ? c.json({ ok: true as const }) : refusal(c, answer);
      } catch (cause) {
        return fault(c, cause);
      }
    },
  );

  api.get("/p/:token/page", async (c) => {
    const token = c.req.param("token") ?? "";
    if (!TOKEN.test(token)) return notFound(c);
    // A missing or unreadable header is a guess like any other: it is counted as an empty code.
    const header = c.req.header(SHARE_CODE_HEADER);
    const parsed = shareCode.safeParse(header);
    const code = parsed.success ? parsed.data : (header ?? "");
    const door_ = door();
    if (!door_) return fault(c, new Error("no guest pool"));
    try {
      const reply = await door_.page(token, code, PER_AREA, (key) => limiter.allow(key));
      if (reply.answer !== "ok") return refusal(c, reply.answer);
      if (reply.masked > 0) platform.log(`guest page: ${reply.masked} string(s) masked`);
      return c.json(reply.page);
    } catch (cause) {
      return fault(c, cause);
    }
  });

  return api;
}
