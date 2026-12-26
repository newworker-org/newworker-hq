// The customer's door (task C2.2): everything under /api/c, beside Cloudflare's wall (app.ts mounts it before ours).
//
//   GET  /api/c/invitations/:token   what an invitation's link opens (no sign-in)
//   POST /api/c/code                 a six-digit code to an address (no sign-in; the same answer for every address)
//   POST /api/c/sign-in              the address and its code: a session and its cookie
//   POST /api/c/sign-out             ends this browser's customer session
//   GET  /api/c/session              where this browser is signed in: the Brain and the role, and whether the hub is theirs
//   POST /api/c/invitations          the Brain's Sahip invites an Üye (signed in)
//   GET  /api/c/people               the Brain's Sahip: its people and open invitations, and the seats (C2.3)
//   anything else                    a signed-in customer's reads: the service's own routes, built on their session
//                                    (memberPool), behind our face (auth/face.ts): an allow list of reads, scrubbed
//
// Our session cookie is never read here, and the customer's cookie never by our door. Each route above is named in
// auth/face.ts DOOR (doorPath refuses any other); the catch-all is our own routes behind the face: reads only.

import {
  brainPeopleReply,
  codeAskBody,
  codeAskReply,
  customerInviteBody,
  customerInviteReply,
  customerPlaceReply,
  customerSignInBody,
  customerSignOutReply,
  INVITATION_DAYS,
  invitationReply,
  invitationToken,
} from "@hq/contracts";
import { type Context, type ExecutionContext, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  CUSTOMER_SESSION_MS,
  customerOf,
  customerStep,
  customerTokenHash,
  dropCustomerCookie,
  type Found,
  setCustomerCookie,
} from "../auth/customer.js";
import { doorPath } from "../auth/face.js";
import type { CustomerPlace } from "../data/door.js";
import { createData, type Data } from "../data/index.js";
import { memberPool, NoMembership } from "../data/tx.js";
import { normalEmail } from "../email.js";
import { codeMail } from "../mail/index.js";
import type { Platform } from "../platform/types.js";
import { sixDigits } from "../share/code.js";
import { apiRoutes } from "./api.js";
import {
  addressRefusal,
  invitationLink,
  invitationRefusal,
  noSeat,
  peopleOut,
  sendInvitation,
} from "./invitations.js";

const BODY_LIMIT_BYTES = 2 * 1024;

/** How many signed-in customers' route sets are kept built at once (each is bound to one session). */
const KEPT_APPS = 64;

/** Runs "work" after the reply on a Worker (waitUntil); on Node it simply runs on. Never throws. */
function later(c: Context, work: Promise<unknown>): void {
  try {
    c.executionCtx.waitUntil(work);
  } catch {
    // No execution context (Node, a test): the promise runs on by itself.
  }
}

/** Where a customer is, as the sign-in and the session answer it. `hub` and `work` are there only when they are open. */
const placeOut = ({ panel, hub, work }: CustomerPlace) =>
  customerPlaceReply.parse({
    brain: panel && { slug: panel.slug, name: panel.name },
    role: panel?.role ?? null,
    ...(hub ? { hub } : {}),
    ...(work ? { work } : {}),
  });

export function customerRoutes(platform: Platform, data: Data) {
  const api = new Hono();
  const small = bodyLimit({
    maxSize: BODY_LIMIT_BYTES,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });
  const readJson = async (c: Context) => c.req.json().catch(() => undefined);

  api.get(doorPath("GET", "/invitations/:token"), async (c) => {
    const token = invitationToken.safeParse(c.req.param("token"));
    if (!token.success) return c.json(invitationReply.parse({ state: "closed", brain: null }));
    const found = await data.invitationState(await platform.crypto.sha256Hex(token.data));
    return c.json(
      invitationReply.parse({
        state: found.state,
        brain: found.brainName === null ? null : { name: found.brainName },
      }),
    );
  });

  // The same answer, the same work, for every address: a code is drawn and hashed, the database is asked once, and the
  // mail (when there is one) goes after the reply. Only the database knows whether a code was made.
  api.post(doorPath("POST", "/code"), small, async (c) => {
    const body = codeAskBody.safeParse(await readJson(c));
    const email = body.success ? normalEmail(body.data.email) : null;
    if (!body.success || email === null) return c.json({ error: "bad_request" }, 400);
    const code = sixDigits();
    const made = await data.askCode(
      email,
      await platform.crypto.sha256Hex(code),
      body.data.invitation === undefined
        ? null
        : await platform.crypto.sha256Hex(body.data.invitation),
    );
    if (made !== null) {
      const { subject, text } = codeMail(code);
      const mail = platform.mail;
      if (!mail) platform.log("code mail not sent: no mail sender");
      else
        later(
          c,
          mail.send(email, subject, text).catch((cause: unknown) => {
            platform.log(`code mail not sent: ${cause instanceof Error ? cause.name : "error"}`);
          }),
        );
    }
    return c.json(codeAskReply.parse({ ok: true }));
  });

  api.post(doorPath("POST", "/sign-in"), small, async (c) => {
    const body = customerSignInBody.safeParse(await readJson(c));
    const email = body.success ? normalEmail(body.data.email) : null;
    if (!body.success || email === null) return c.json({ error: "bad_request" }, 400);
    const now = platform.clock.now();
    const token = platform.crypto.randomToken();
    const tried = await data.tryCode({
      email,
      codeSha256: await platform.crypto.sha256Hex(body.data.code),
      tokenSha256: await platform.crypto.sha256Hex(token),
      now,
      expiresAt: new Date(now.getTime() + CUSTOMER_SESSION_MS),
      ip: c.req.header("cf-connecting-ip") ?? null,
      agent: c.req.header("user-agent")?.slice(0, 300) ?? null,
    });
    switch (tried.answer) {
      case "ok":
        setCustomerCookie(c, platform.settings, token);
        return c.json(placeOut(tried.place));
      case "wrong":
        return c.json({ error: "wrong_code" }, 403);
      case "locked":
        return c.json({ error: "locked", until: tried.until.toISOString() }, 423);
      case "invitation_closed":
        return c.json({ error: "invitation_closed" }, 410);
      case "no_access":
        return c.json({ error: "no_access" }, 403);
    }
  });

  // No sign-in needed: a browser can always sign out.
  api.post(doorPath("POST", "/sign-out"), async (c) => {
    const hash = await customerTokenHash(c, platform);
    if (hash !== null) await data.endCustomerSession(hash, platform.clock.now());
    dropCustomerCookie(c, platform.settings);
    return c.json(customerSignOutReply.parse({ ok: true }));
  });

  // Where this browser is signed in: its Brain (from the membership, never the address) and role, and the hub (from the
  // access). 401 when nowhere.
  api.get(doorPath("GET", "/session"), async (c) => {
    const who = await customerOf(c, platform, data);
    if (who === null) return c.json({ error: "not_signed_in" }, 401);
    const place = await data.customerPlace(who.sessionId, who.person.id);
    if (place === null) return c.json({ error: "no_access" }, 403);
    return c.json(placeOut(place));
  });

  // The Brain's Sahip invites an Üye. The Brain is their session's; the database takes it only from their Sahip. The
  // answer is the same bytes whoever the address belongs to (one of us, a guest, a member of a Brain, nobody yet), and
  // the mail goes after the reply: a Sahip learns nothing of an address that is not theirs to see. Only a refusal that
  // does not depend on the address is told (not signed in, not the Sahip, a body out of shape, every seat taken).
  api.post(doorPath("POST", "/invitations"), small, async (c) => {
    const who = await customerOf(c, platform, data);
    if (who === null) return c.json({ error: "not_signed_in" }, 401);
    const body = customerInviteBody.safeParse(await readJson(c));
    const email = body.success ? normalEmail(body.data.email) : null;
    if (!body.success || email === null) return c.json({ error: "bad_request" }, 400);
    const theirs = createData(memberPool(platform.db, who.sessionId));
    const token = platform.crypto.randomToken();
    const same = () => c.json(customerInviteReply.parse({ ok: true }), 201);
    // One word, no address and no count: why no invitation was made.
    const quiet = (why: string) => {
      platform.log(`sahip invitation not made: ${why}`);
      return same();
    };
    let made: Awaited<ReturnType<Data["inviteAsOwner"]>>;
    try {
      made = await theirs.inviteAsOwner({
        email,
        tokenSha256: await platform.crypto.sha256Hex(token),
        invitedBy: who.person.id,
        sessionId: who.sessionId,
        now: platform.clock.now(),
        days: INVITATION_DAYS,
      });
    } catch (cause) {
      if (cause instanceof NoMembership) return c.json({ error: "no_access" }, 403);
      const hidden = addressRefusal(cause);
      if (hidden !== null) return quiet(hidden);
      // An open invitation of this address is there already (0066, invitation_one_open): nothing more, the same reply.
      if ((cause as { code?: unknown } | null)?.code === "23505") return quiet("already_invited");
      const refusal = invitationRefusal(c, cause);
      if (refusal) return refusal;
      throw cause;
    }
    if (made === null) return c.json({ error: "not_allowed" }, 403);
    // The seats come before the address is looked at, so this refusal says nothing of who was typed.
    if ("full" in made.made) return noSeat(c, made.made.seats);
    if ("refused" in made.made) return quiet(made.made.refused);
    // Held (0066): one of us, a guest or another Brain's member. It takes its seat like any other; no mail goes.
    if (made.made.held) {
      platform.log("sahip invitation held: no mail");
      return same();
    }
    later(
      c,
      sendInvitation(platform, {
        to: email,
        company: made.company,
        inviter: who.person.name || who.person.email,
        link: invitationLink(c, platform, token),
      }),
    );
    return same();
  });

  // C2.3: the Sahip's list of their Brain's people. A held invitation is a line like any other (data/door.ts).
  api.get(doorPath("GET", "/people"), async (c) => {
    const who = await customerOf(c, platform, data);
    if (who === null) return c.json({ error: "not_signed_in" }, 401);
    const theirs = createData(memberPool(platform.db, who.sessionId));
    let found: Awaited<ReturnType<Data["peopleAsOwner"]>>;
    try {
      found = await theirs.peopleAsOwner(who.person.id, platform.clock.now());
    } catch (cause) {
      if (cause instanceof NoMembership) return c.json({ error: "no_access" }, 403);
      throw cause;
    }
    if (found === null) return c.json({ error: "not_allowed" }, 403);
    return c.json(brainPeopleReply.parse(peopleOut(found)));
  });

  // A signed-in customer's reads. Each session gets the service's routes built on its own data (memberPool), kept
  // for the next request of the same session; the person is looked up again on every request.
  const people = new WeakMap<Request, Found>();
  const door = customerStep(people);
  const built = new Map<string, Hono>();
  const appOf = (sessionId: string): Hono => {
    const kept = built.get(sessionId);
    if (kept) {
      built.delete(sessionId);
      built.set(sessionId, kept);
      return kept;
    }
    const inner = new Hono();
    inner.route(
      "/api/c",
      apiRoutes(platform, createData(memberPool(platform.db, sessionId)), door, {
        customer: true,
        // C2.4: POST ask weighs money on our side only (routes/api.ts, askRefusal).
        house: data,
      }),
    );
    // A session that lost its Brain since the door looked (removed, archived): no work is done for it.
    inner.onError((cause, c) => {
      if (cause instanceof NoMembership) return c.json({ error: "no_access" }, 403);
      throw cause;
    });
    built.set(sessionId, inner);
    while (built.size > KEPT_APPS) {
      const oldest = built.keys().next();
      if (oldest.done) break;
      built.delete(oldest.value);
    }
    return inner;
  };

  api.all("*", async (c) => {
    const who = await customerOf(c, platform, data);
    if (who === null) return c.json({ error: "not_signed_in" }, 401);
    people.set(c.req.raw, who);
    let ctx: ExecutionContext | undefined;
    try {
      ctx = c.executionCtx;
    } catch {
      ctx = undefined;
    }
    return appOf(who.sessionId).fetch(c.req.raw, c.env, ctx);
  });

  return api;
}
