// The signed token Cloudflare Access sends with every request it let through, in the header
// "Cf-Access-Jwt-Assertion". It is checked here: the signature against the team's public keys,
// the issuer (the team's address), the audience (our Access application's tag) and the time.
// Only RS256 is taken: Cloudflare signs with it, and "none" or any other kind is refused.

import { errors, jwtVerify } from "jose";
import type { AccessKeys } from "../platform/types.js";
import type { AccessSettings } from "../settings.js";

export const ACCESS_HEADER = "cf-access-jwt-assertion";

/** How far apart our clock and Cloudflare's may be, in seconds. */
const CLOCK_TOLERANCE_S = 5;

/**
 * The e-mail address in a good token, in small letters. Null for a token that is missing,
 * badly signed, for another application or team, out of its time, or without an e-mail.
 * Why a token was refused is not told to the caller.
 */
export async function verifiedEmail(
  token: string | undefined,
  keys: AccessKeys,
  access: AccessSettings,
  now: Date,
): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, keys, {
      algorithms: ["RS256"],
      issuer: access.issuer,
      audience: access.audience,
      currentDate: now,
      clockTolerance: CLOCK_TOLERANCE_S,
      requiredClaims: ["exp", "iat"],
    });
    // jose checks "exp" and "nbf". A token issued later than now is refused here.
    if ((payload.iat ?? 0) > now.getTime() / 1000 + CLOCK_TOLERANCE_S) return null;
    const email = payload.email;
    return typeof email === "string" && email.includes("@") ? email.trim().toLowerCase() : null;
  } catch (cause) {
    // A token we refuse is a jose error. The keys not arriving is not the caller's fault: it
    // goes up and is answered as a fault of the service, so it shows in the log.
    if (cause instanceof errors.JOSEError && !(cause instanceof errors.JWKSTimeout)) return null;
    throw cause;
  }
}
