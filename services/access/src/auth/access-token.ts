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
 * The errors that say something is wrong with the token itself. Only these are a refusal.
 * Anything else (the keys could not be fetched, came back broken, or a key we hold cannot be
 * used) is a fault of the service: it goes up, is logged and answers 500 server_error.
 * JOSENotSupported is not on the list: jose also uses it for a key it cannot use.
 */
const TOKEN_ERRORS = [
  errors.JWTInvalid,
  errors.JWSInvalid,
  errors.JWTClaimValidationFailed,
  errors.JWTExpired,
  errors.JWSSignatureVerificationFailed,
  errors.JWKSNoMatchingKey,
  errors.JWKSMultipleMatchingKeys,
  errors.JOSEAlgNotAllowed,
] as const;

export function isTokenError(cause: unknown): boolean {
  return TOKEN_ERRORS.some((kind) => cause instanceof kind);
}

/**
 * The e-mail address in a good token, as the token gives it (src/email.ts puts it in its one
 * form for the lookup). Null for a token that is missing, badly signed, for another application
 * or team, out of its time, or without an e-mail. Why a token was refused is not told to the
 * caller. A fault in fetching the keys is thrown.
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
    return typeof email === "string" && email.includes("@") ? email : null;
  } catch (cause) {
    if (isTokenError(cause)) return null;
    throw cause;
  }
}
