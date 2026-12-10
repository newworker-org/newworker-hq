// The signed token Cloudflare Access sends with every request it let through, in the header
// "Cf-Access-Jwt-Assertion". It is checked here: the signature against the team's public keys,
// the issuer (the team's address), the audience (our Access application's tag) and the time.
// Only RS256 is taken: Cloudflare signs with it, and "none" or any other kind is refused.
// The header is read first, before jose checks anything. A token whose header says another
// kind, or names "crit" extensions, is refused there. jose answers a "crit" it does not know
// with JOSENotSupported, which is not one of the token errors below, so it would be a 500.

import { decodeProtectedHeader, errors, jwtVerify } from "jose";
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
 * True when the token's header says RS256 and names no "crit" extensions. The header is only
 * read here, not trusted: jose still checks the signature. A header that cannot be read at all
 * is refused too.
 */
export function plainHeader(token: string): boolean {
  let header: ReturnType<typeof decodeProtectedHeader>;
  try {
    header = decodeProtectedHeader(token);
  } catch {
    return false;
  }
  return header.alg === "RS256" && !("crit" in header);
}

/** What a good Access token says about who is there: an e-mail (a person) or a common name (a service token). */
export type AccessIdentity = { email: string | null; commonName: string | null };

/**
 * A good token's identity. The checks are the same for a person and for a service token: the
 * signature, the issuer, the audience and the time. A service token has no e-mail; its
 * "common_name" is its client id. Null for a token that is missing, badly signed, for another
 * application or team, or out of its time. A fault in fetching the keys is thrown.
 */
export async function verifiedAccess(
  token: string | undefined,
  keys: AccessKeys,
  access: AccessSettings,
  now: Date,
): Promise<AccessIdentity | null> {
  if (!token || !plainHeader(token)) return null;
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
    const name = payload.common_name;
    return {
      email: typeof email === "string" && email.includes("@") ? email : null,
      commonName: typeof name === "string" && name !== "" ? name : null,
    };
  } catch (cause) {
    if (isTokenError(cause)) return null;
    throw cause;
  }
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
  return (await verifiedAccess(token, keys, access, now))?.email ?? null;
}
