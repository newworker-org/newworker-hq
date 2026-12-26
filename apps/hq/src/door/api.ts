// The customer's door asks only its own calls under /api/c. The session is a cookie of its own; the page never holds
// a token. An invitation's token is read from the address and sent back once, with the code request.

import {
  type BrainPeopleReply,
  brainPeopleReply,
  type CustomerPlace,
  codeAskReply,
  customerInviteReply,
  customerPlaceReply,
  customerSignOutReply,
  invitationReply,
} from "@hq/contracts";
import type { z } from "zod";
import { FIRST } from "./paths.js";

export type Place = CustomerPlace;
export type Invitation = z.infer<typeof invitationReply>;

export type Refusal =
  | "wrong_code"
  | "locked"
  | "invitation_closed"
  | "no_access"
  | "not_signed_in"
  | "bad_request"
  | "no_seat"
  | "not_allowed"
  | "offline"
  | "failed";

export class DoorError extends Error {
  readonly refusal: Refusal;
  /** With "locked": when the lock ends, as the service said it (the same for any address). */
  readonly until: Date | null;
  /** With "no_seat": the package's seats, as the service said them. */
  readonly seats: number | null;
  constructor(refusal: Refusal, until: Date | null = null, seats: number | null = null) {
    super(refusal);
    this.refusal = refusal;
    this.until = until;
    this.seats = seats;
  }
}

const KNOWN: readonly Refusal[] = [
  "wrong_code",
  "locked",
  "invitation_closed",
  "no_access",
  "not_signed_in",
  "bad_request",
  "no_seat",
  "not_allowed",
];

async function ask(path: string, init: RequestInit = {}): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`/api/c${path}`, {
      ...init,
      credentials: "same-origin",
      headers: {
        accept: "application/json",
        ...(init.body ? { "content-type": "application/json" } : {}),
      },
    });
  } catch {
    throw new DoorError("offline");
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new DoorError("failed");
  }
  if (res.ok) return body;
  const {
    error: code,
    until,
    seats,
  } = (body ?? {}) as { error?: unknown; until?: unknown; seats?: unknown };
  const end =
    typeof until === "string" && !Number.isNaN(Date.parse(until)) ? new Date(until) : null;
  const room = typeof seats === "number" && Number.isInteger(seats) && seats >= 0 ? seats : null;
  throw new DoorError(KNOWN.includes(code as Refusal) ? (code as Refusal) : "failed", end, room);
}

const post = (path: string, body: unknown) =>
  ask(path, { method: "POST", body: JSON.stringify(body) });

function shaped<T>(
  schema: { safeParse(v: unknown): { success: boolean; data?: T } },
  v: unknown,
): T {
  const parsed = schema.safeParse(v);
  if (!parsed.success) throw new DoorError("failed");
  return parsed.data as T;
}

export const invitation = async (token: string): Promise<Invitation> =>
  shaped(invitationReply, await ask(`/invitations/${encodeURIComponent(token)}`));

export const askCode = async (email: string, invitation: string | null): Promise<void> => {
  shaped(codeAskReply, await post("/code", invitation ? { email, invitation } : { email }));
};

export const signIn = async (email: string, code: string): Promise<Place> =>
  shaped(customerPlaceReply, await post("/sign-in", { email, code }));

export const where = async (): Promise<Place> => shaped(customerPlaceReply, await ask("/session"));

/** The first screen: the workspace for who has it, else the hub, else their Brain's Bugün. */
export const firstScreen = (place: Place): string =>
  place.work ? FIRST.work : place.hub ? FIRST.hub : FIRST.panel;

export const signOut = async (): Promise<void> => {
  shaped(customerSignOutReply, await post("/sign-out", {}));
};

/**
 * C2.3: the Sahip invites an Üye of their own Brain. The answer is the same for every address (the service tells no
 * address apart); only a refusal that does not depend on the address comes back: every seat taken, not the Sahip.
 */
export const invite = async (email: string): Promise<void> => {
  shaped(customerInviteReply, await post("/invitations", { email }));
};

/** C2.3: who is in the Sahip's Brain or invited, and the package's seats. A held invitation is any invitation. */
export const people = async (): Promise<BrainPeopleReply> =>
  shaped(brainPeopleReply, await ask("/people"));
