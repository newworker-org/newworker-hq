// The public keys of a Cloudflare Access team, fetched from its own address and kept.
// jose keeps the set for an hour, and fetches it again sooner only for a key it has not seen
// (Cloudflare adds a new key before it stops using the old one), at most every 30 seconds.
// It uses fetch only, so it runs on Node and on a Worker alike.

import { createRemoteJWKSet } from "jose";
import type { AccessSettings } from "../settings.js";
import type { AccessKeys } from "./types.js";

export function remoteAccessKeys(access: AccessSettings): AccessKeys {
  return createRemoteJWKSet(new URL(access.certsUrl), {
    cacheMaxAge: 60 * 60 * 1000,
    cooldownDuration: 30_000,
    timeoutDuration: 5_000,
  });
}
