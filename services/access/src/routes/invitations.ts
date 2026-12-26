// C2.2: a founder invites a customer's person to one company Brain (POST /api/brains/:slug/invitations). The Brain's
// Sahip invites an Üye through their own door (routes/customer.ts). No agent and no key: the database takes an
// invitation only with the open sign-in session it came through (0063), and this route hands it the request's own.
//
// The mail holds the company, who invited, the link and its 7 days: nothing of the Brain (mail/invitation.ts).

import {
  brainPeopleReply,
  INVITATION_DAYS,
  inviteBody,
  inviteReply,
  slug as slugShape,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { mayMake } from "../auth/roles.js";
import type { SignedIn } from "../auth/sign-in.js";
import { type BrainPerson, InviteAgainRefused, type InviteRefusal } from "../data/door.js";
import type { Data } from "../data/index.js";
import { normalEmail } from "../email.js";
import { invitationMail } from "../mail/index.js";
import type { Platform } from "../platform/types.js";

const BODY_LIMIT_BYTES = 2 * 1024;
const idShape = z.guid();

/** The address an invitation's link opens: /c/davet/<token> on this service's own address. */
export function invitationLink(c: Context, platform: Platform, token: string): string {
  return `${platform.settings.address ?? new URL(c.req.url).origin}/c/davet/${token}`;
}

/**
 * Sends the invitation mail. "not_sent" when the sender holds it (no key) or fails: the inviter is told so. The log
 * says only that it did not go and why in one word, never the address.
 */
export async function sendInvitation(
  platform: Platform,
  input: { to: string; company: string; inviter: string; link: string },
): Promise<"sent" | "not_sent"> {
  if (!platform.mail) {
    platform.log("invitation mail not sent: no mail sender");
    return "not_sent";
  }
  const { subject, text } = invitationMail({
    company: input.company,
    inviter: input.inviter,
    link: input.link,
  });
  try {
    await platform.mail.send(input.to, subject, text);
    return "sent";
  } catch (cause) {
    platform.log(`invitation mail not sent: ${cause instanceof Error ? cause.name : "error"}`);
    return "not_sent";
  }
}

/**
 * The database's refusals that depend on who the address belongs to (invitation_shape, 0063): one of us or a guest,
 * or one who already belongs to a Brain. A founder is told which; a customer's door answers them as a success.
 */
export function addressRefusal(cause: unknown): InviteRefusal | null {
  const { code, constraint } = (cause ?? {}) as { code?: unknown; constraint?: unknown };
  if (code !== "23514") return null;
  if (constraint === "invitation_not_customer") return "not_a_customer";
  if (constraint === "invitation_one_brain") return "already_member";
  return null;
}

/** A refusal of the database's own rules (0063), as an answer. Anything else passes on. */
export function invitationRefusal(c: Context, cause: unknown): Response | null {
  const code = (cause as { code?: unknown } | null)?.code;
  const address = addressRefusal(cause);
  if (address !== null) return c.json({ error: address }, REFUSAL_STATUS[address]);
  if (code === "23514") return c.json({ error: "brain_closed" }, 409);
  if (code === "42501") return c.json({ error: "not_allowed" }, 403);
  if (code === "23505") return c.json({ error: "already_invited" }, 409);
  return null;
}

/**
 * C2.3: every seat of the package is taken (data/door.ts, seatsLeft). Told to a founder and to the Sahip alike: it does
 * not depend on the address. `seats` is the package's number, which the Sahip sees on their own package.
 */
export const noSeat = (c: Context, seats: number) => c.json({ error: "no_seat", seats }, 409);

/** A Brain's people, as the reply writes them. */
export function peopleOut(found: { seats: number | null; people: BrainPerson[] }) {
  return {
    seats: found.seats,
    people: found.people.map((p) => ({ ...p, expires_at: p.expires_at?.toISOString() ?? null })),
  };
}

export const REFUSAL_STATUS: Record<InviteRefusal, 409> = {
  already_member: 409,
  not_a_customer: 409,
};

export function invitationRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();

  api.post(
    "/brains/:slug/invitations",
    bodyLimit({
      maxSize: BODY_LIMIT_BYTES,
      onError: (c) => c.json({ error: "bad_request" }, 400),
    }),
    async (c) => {
      const person = c.get("person");
      // Who may invite from our door: auth/roles.ts (design page 5, section 6: "Who may invite: Sahip, and us"). A
      // Brain's Sahip invites from their own door (routes/customer.ts), checked there by their membership's role.
      if (!mayMake(person.role, "invite")) return c.json({ error: "not_allowed" }, 403);
      const slug = c.req.param("slug");
      if (!slugShape.safeParse(slug).success) return c.json({ error: "not_found" }, 404);
      const body = inviteBody.safeParse(await c.req.json().catch(() => undefined));
      const email = body.success ? normalEmail(body.data.email) : null;
      if (!body.success || email === null) return c.json({ error: "bad_request" }, 400);

      const token = platform.crypto.randomToken();
      let made: Awaited<ReturnType<Data["invite"]>>;
      try {
        made = await data.invite(slug, {
          email,
          role: body.data.role,
          tokenSha256: await platform.crypto.sha256Hex(token),
          invitedBy: person.id,
          sessionId: c.get("session"),
          now: platform.clock.now(),
          days: INVITATION_DAYS,
        });
      } catch (cause) {
        const refusal = invitationRefusal(c, cause);
        if (refusal) return refusal;
        throw cause;
      }
      if (made === null) return c.json({ error: "not_found" }, 404);
      if ("full" in made) return noSeat(c, made.seats);
      if ("refused" in made) return c.json({ error: made.refused }, REFUSAL_STATUS[made.refused]);

      return sent(
        c,
        slug,
        { id: made.id, email, role: body.data.role, expires_at: made.expires_at },
        token,
      );
    },
  );

  /** Sends the mail of a founder's invitation and answers with it: 201 inviteReply. */
  async function sent(
    c: Context<SignedIn>,
    slug: string,
    made: { id: string; email: string; role: string; expires_at: Date },
    token: string,
  ) {
    const person = c.get("person");
    const company = (await data.brainName(slug)) ?? slug;
    const mail = await sendInvitation(platform, {
      to: made.email,
      company,
      inviter: person.name || person.email,
      link: invitationLink(c, platform, token),
    });
    return c.json(
      inviteReply.parse({
        invitation: { ...made, expires_at: made.expires_at.toISOString() },
        mail,
      }),
      201,
    );
  }

  // C2.3: the mail of an open invitation did not go: "Yeniden gönder" revokes it and sends a new one (a new token), with
  // the same address and role. Seats as for any invitation (the old one's seat is free first).
  api.post("/brains/:slug/invitations/:id/again", async (c) => {
    const person = c.get("person");
    if (!mayMake(person.role, "invite")) return c.json({ error: "not_allowed" }, 403);
    const slug = c.req.param("slug");
    const invitationId = c.req.param("id");
    if (!slugShape.safeParse(slug).success || !idShape.safeParse(invitationId).success)
      return c.json({ error: "not_found" }, 404);
    const token = platform.crypto.randomToken();
    let made: Awaited<ReturnType<Data["inviteAgain"]>>;
    try {
      made = await data.inviteAgain(slug, invitationId, {
        tokenSha256: await platform.crypto.sha256Hex(token),
        invitedBy: person.id,
        sessionId: c.get("session"),
        now: platform.clock.now(),
        days: INVITATION_DAYS,
      });
    } catch (cause) {
      if (cause instanceof InviteAgainRefused) {
        const r = cause.refusal;
        return "full" in r
          ? noSeat(c, r.seats)
          : c.json({ error: r.refused }, REFUSAL_STATUS[r.refused]);
      }
      const refusal = invitationRefusal(c, cause);
      if (refusal) return refusal;
      throw cause;
    }
    if (made === null) return c.json({ error: "not_found" }, 404);
    return sent(c, slug, made, token);
  });

  // C2.3: a Brain's people and open invitations, and its seats, for a founder (Ayarlar, Kişiler).
  api.get("/brains/:slug/people", async (c) => {
    if (!mayMake(c.get("person").role, "invite")) return c.json({ error: "not_allowed" }, 403);
    const slug = c.req.param("slug");
    if (!slugShape.safeParse(slug).success) return c.json({ error: "not_found" }, 404);
    const found = await data.people(slug, platform.clock.now());
    if (found === null) return c.json({ error: "not_found" }, 404);
    return c.json(brainPeopleReply.parse(peopleOut(found)));
  });

  return api;
}
