// Our side of a customer's sign-in to the hub, a founder's three calls (docs/contracts/api.md, "The customer's hub"):
//
//   POST /api/customers/:short/hub/invite       an invitation to one of its people, by mail
//   POST /api/customers/:short/hub/take-back    their open invitation works no more
//   POST /api/customers/:short/hub/end-access   their access and every session of it end
//
// As for a Brain (routes/invitations.ts): no agent and no key, the database takes an invitation only with the open sign-in
// session it came through.

import {
  HUB_INVITE_REFUSALS,
  hubInviteBody,
  hubInviteReply,
  hubPersonBody,
  hubPersonReply,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { z } from "zod";
import { mayMake } from "../auth/roles.js";
import type { SignedIn } from "../auth/sign-in.js";
import { idOfShort } from "../data/customer/tx.js";
import {
  endAccess,
  type HubInviteRefusal,
  inviteToHub,
  takeBackInvitation,
} from "../data/hub/access.js";
import type { Platform } from "../platform/types.js";
import { invitationLink, sendInvitation } from "./invitations.js";

const STATUS: Readonly<Record<HubInviteRefusal, 403 | 404 | 409>> = {
  ...(Object.fromEntries(HUB_INVITE_REFUSALS.map((word) => [word, 409])) as Record<
    HubInviteRefusal,
    409
  >),
  not_allowed: 403,
  not_found: 404,
};

export function accessRoutes(platform: Platform) {
  const api = new Hono<SignedIn>();
  const small = bodyLimit({
    maxSize: 2 * 1024,
    onError: (c) => c.json({ error: "bad_request" }, 400),
  });

  /** One of the three calls: a founder, a body in shape, a customer that is there. */
  const call = <T>(
    path: string,
    shape: z.ZodType<T>,
    run: (c: Context<SignedIn>, customerId: string, body: T) => Promise<Response>,
  ) =>
    api.post(`/customers/:short/hub/${path}`, small, async (c) => {
      if (!mayMake(c.get("person").role, "invite")) return c.json({ error: "not_allowed" }, 403);
      const body = shape.safeParse(await c.req.json().catch(() => undefined));
      if (!body.success) return c.json({ error: "bad_request" }, 400);
      const customerId = await idOfShort(platform.db, c.req.param("short") ?? "");
      if (customerId === null) return c.json({ error: "not_found" }, 404);
      return run(c, customerId, body.data);
    });

  call("invite", hubInviteBody, async (c, customerId, body) => {
    const person = c.get("person");
    const token = platform.crypto.randomToken();
    const made = await inviteToHub(platform.db, customerId, {
      theirPerson: body.person_id,
      hub: body.hub,
      panel: body.panel,
      tokenSha256: await platform.crypto.sha256Hex(token),
      by: person.id,
      sessionId: c.get("session"),
    });
    if ("refused" in made) return c.json({ error: made.refused }, STATUS[made.refused]);
    const mail = await sendInvitation(platform, {
      to: made.email,
      company: made.company,
      inviter: person.name || person.email,
      link: invitationLink(c, platform, token),
    });
    const invitation = { id: made.id, expires_at: made.expires_at.toISOString() };
    return c.json(hubInviteReply.parse({ invitation, mail }), 201);
  });

  const done = (c: Context<SignedIn>, worked: boolean) =>
    worked ? c.json(hubPersonReply.parse({ ok: true })) : c.json({ error: "not_found" }, 404);
  call("take-back", hubPersonBody, async (c, customerId, body) =>
    done(c, await takeBackInvitation(platform.db, customerId, body.person_id, c.get("person").id)),
  );
  call("end-access", hubPersonBody, async (c, customerId, body) =>
    done(c, await endAccess(platform.db, customerId, body.person_id, c.get("person").id)),
  );

  return api;
}
