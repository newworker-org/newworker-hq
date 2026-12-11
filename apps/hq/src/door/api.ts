// The customer's door asks only its own calls under /api/c. The session is a cookie of its own; the page never holds
// a token. An invitation's token is read from the address and sent back once, with the code request.

import {
  codeAskReply,
  customerSignInReply,
  customerSignOutReply,
  invitationReply,
} from "@hq/contracts";
import type { z } from "zod";

export type Place = z.infer<typeof customerSignInReply>;
export type Invitation = z.infer<typeof invitationReply>;

export type Refusal =
  | "wrong_code"
  | "locked"
  | "invitation_closed"
  | "no_access"
  | "not_signed_in"
  | "bad_request"
  | "offline"
  | "failed";

export class DoorError extends Error {
  readonly refusal: Refusal;
  /** With "locked": when the lock ends, as the service said it (the same for any address). */
  readonly until: Date | null;
  constructor(refusal: Refusal, until: Date | null = null) {
    super(refusal);
    this.refusal = refusal;
    this.until = until;
  }
}

const KNOWN: readonly Refusal[] = [
  "wrong_code",
  "locked",
  "invitation_closed",
  "no_access",
  "not_signed_in",
  "bad_request",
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
  const { error: code, until } = (body ?? {}) as { error?: unknown; until?: unknown };
  const end =
    typeof until === "string" && !Number.isNaN(Date.parse(until)) ? new Date(until) : null;
  throw new DoorError(KNOWN.includes(code as Refusal) ? (code as Refusal) : "failed", end);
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
  shaped(customerSignInReply, await post("/sign-in", { email, code }));

export const where = async (): Promise<Place> => shaped(customerSignInReply, await ask("/session"));

export const signOut = async (): Promise<void> => {
  shaped(customerSignOutReply, await post("/sign-out", {}));
};
