// The guest door: the calls a prospect's page makes (api.md C11; the seen call, contract line F5.6). No sign-in, no cookie read or set.
// It is mounted before the sign-in check in routes/api.ts. Every request here counts one try
// through share_unlock() first (data/guest.ts); a closed or wrong link answers as the contract says.
// The headers of every reply under /api/p/ come from share/headers.ts (mounted in app.ts).

import {
  SHARE_CODE_HEADER,
  shareAnswerReply,
  shareAskBody,
  shareAskReply,
  shareCode,
  sharedClaimReply,
  shareSeenBody,
  unlockBody,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { type AskRoom, createGuestData, type GuestData } from "../data/guest.js";
import type { Platform } from "../platform/types.js";
import { createOpenLimiter } from "../share/limit.js";
import { redactPath, TOKEN } from "../share/path.js";
import { scrub } from "../share/scrub.js";

const BODY_LIMIT_BYTES = 1024;
/**
 * The Map of a guest page lists this many things in each area (the rest is summed, as in the Map at scale).
 * Not 100: every thing the guest reads costs a scan of the Brain's claims in its row rule (data/guest.ts, MAP_SQL).
 */
const PER_AREA = 40;
/** Task F5.7: a question is at most 500 characters; its body, as JSON with every character escaped, stays under this. */
const ASK_BODY_LIMIT_BYTES = 4 * 1024;
/** Task F5.7: one question per link in this window, in this instance's memory (Cloudflare's rule bounds the rest). */
const ASK_WINDOW_MS = 5_000;

/**
 * `askRoom` (task F5.7): the run's budget and the Brain's month, weighed on our own side (askRefusal in routes/api.ts).
 * Without it no question is taken (503 model_down).
 */
export function shareRoutes(
  platform: Platform,
  guest?: GuestData,
  askRoom: () => Promise<AskRoom> = async () => ({ refused: "model_down" }),
) {
  const api = new Hono();
  const limiter = createOpenLimiter(() => platform.clock.now().getTime());
  // Task F5.7: questions on their own limiter, so an open never eats a question nor the other way round.
  const askLimiter = createOpenLimiter(() => platform.clock.now().getTime(), ASK_WINDOW_MS);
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
  // F11.3 (gap 4): a link that has closed, named with its right code, is 410 link_closed, not 404.
  const refusal = (c: Context, answer: "wrong" | "locked" | "none" | "closed") =>
    answer === "wrong"
      ? c.json({ error: "wrong_code" }, 403)
      : answer === "locked"
        ? c.json({ error: "locked" }, 423)
        : answer === "closed"
          ? c.json({ error: "link_closed" }, 410)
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

  // Contract line F5.6: a part of the page stood in view. Like the page call, it counts one try through share_unlock()
  // first; the body is read before that, so a bad body counts nothing. Nothing of the body is logged.
  api.post(
    "/p/:token/seen",
    bodyLimit({ maxSize: BODY_LIMIT_BYTES, onError: (c) => c.json({ error: "bad_request" }, 400) }),
    async (c) => {
      const token = c.req.param("token") ?? "";
      if (!TOKEN.test(token)) return notFound(c);
      const body = shareSeenBody.safeParse(await c.req.json().catch(() => undefined));
      if (!body.success) return c.json({ error: "bad_request" }, 400);
      const header = c.req.header(SHARE_CODE_HEADER);
      const parsed = shareCode.safeParse(header);
      const code = parsed.success ? parsed.data : (header ?? "");
      const door_ = door();
      if (!door_) return fault(c, new Error("no guest pool"));
      try {
        const answer = await door_.seen(token, code, body.data.part, body.data.seconds ?? null);
        if (answer === "absent") return c.json({ error: "bad_request" }, 400);
        return answer === "ok" ? c.json({ ok: true as const }) : refusal(c, answer);
      } catch (cause) {
        return fault(c, cause);
      }
    },
  );

  // Task F5.7: a prospect's question. The body is read first, so a bad body counts no try; then share_unlock() in its
  // own transaction, the limit, our side's weighing, and share_ask() as the guest. Nothing of the body is logged.
  api.post(
    "/p/:token/ask",
    bodyLimit({
      maxSize: ASK_BODY_LIMIT_BYTES,
      onError: (c) => c.json({ error: "bad_request" }, 400),
    }),
    async (c) => {
      const token = c.req.param("token") ?? "";
      if (!TOKEN.test(token)) return notFound(c);
      const body = shareAskBody.safeParse(await c.req.json().catch(() => undefined));
      if (!body.success) return c.json({ error: "bad_request" }, 400);
      const code = codeOf(c);
      const door_ = door();
      if (!door_) return fault(c, new Error("no guest pool"));
      try {
        const asked = await door_.ask(token, code, body.data.question, askRoom, (key) =>
          askLimiter.allow(key),
        );
        switch (asked.answer) {
          case "ok":
            // Not awaited: the runner logs its own end, and a failure ends the task, never the reply.
            void platform.asks?.start(asked.task);
            return c.json(
              shareAskReply.parse({
                id: asked.id,
                ...(asked.left === null ? {} : { left: asked.left }),
              }),
              202,
            );
          case "limited":
            return c.json({ error: "too_many_requests" }, 429);
          case "link_cap":
            return c.json({ error: "link_cap" }, 429);
          case "answers_off":
            return c.json({ error: "answers_off" }, 403);
          case "brain_cap":
            return c.json({ error: "brain_cap" }, 409);
          case "model_down":
            return c.json({ error: "model_down" }, 503);
          default:
            return refusal(c, asked.answer);
        }
      } catch (cause) {
        // A lock not had within the guest's 2 s (lock_not_available, 55P03): the link's row or the Brain's Ask lock is
        // held by questions sent at the same moment. Nothing was written; the guest may try again.
        if ((cause as { code?: unknown } | null)?.code === "55P03")
          return c.json({ error: "too_many_requests" }, 429);
        return fault(c, cause);
      }
    },
  );

  // Task F5.7: the answer of one of this link's questions, or that it is still pending. Another link's id is 404.
  api.get("/p/:token/ask/:id", async (c) => {
    const token = c.req.param("token") ?? "";
    if (!TOKEN.test(token)) return notFound(c);
    const code = codeOf(c);
    const door_ = door();
    if (!door_) return fault(c, new Error("no guest pool"));
    try {
      const read = await door_.answer(token, code, c.req.param("id") ?? "");
      if (read.answer !== "ok") return refusal(c, read.answer);
      // A checked identifier never leaves in a guest's reply (S4 rule 7), as on the page.
      const reply = shareAnswerReply.parse({
        ...read.read,
        known: read.read.known.map((k) => ({ ...k, sentence: scrub(k.sentence ?? "") })),
      });
      c.header("Cache-Control", "no-store");
      return c.json(reply);
    } catch (cause) {
      return fault(c, cause);
    }
  });

  // Task F11.2 (gap 2 of the F10 card): one fact an answer names, for Beyne sor's sources (api.md, S4 need 6).
  api.get("/p/:token/claims/:id", async (c) => {
    const token = c.req.param("token") ?? "";
    if (!TOKEN.test(token)) return notFound(c);
    const code = codeOf(c);
    const door_ = door();
    if (!door_) return fault(c, new Error("no guest pool"));
    try {
      const read = await door_.claim(token, code, c.req.param("id") ?? "");
      if (read.answer !== "ok") return refusal(c, read.answer);
      // A checked identifier never leaves in a guest's reply (S4 rule 7), as on the page.
      const r = read.read;
      const reply = sharedClaimReply.parse({
        short: scrub(r.short),
        body: scrub(r.body),
        record: r.record && {
          ...r.record,
          title: r.record.title === null ? null : scrub(r.record.title),
        },
      });
      c.header("Cache-Control", "no-store");
      return c.json(reply);
    } catch (cause) {
      return fault(c, cause);
    }
  });

  return api;
}

/** The code from its header. A missing or unreadable header is a guess like any other: it is counted as an empty code. */
function codeOf(c: Context): string {
  const header = c.req.header(SHARE_CODE_HEADER);
  const parsed = shareCode.safeParse(header);
  return parsed.success ? parsed.data : (header ?? "");
}
