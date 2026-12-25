// Calls about no customer yet: templates and a new customer (hub-ours.ts). Each asks oursOnly first. An act in a customer's
// hub needs no route of its own: it stands in data/hub/ours/setup.ts and contracts/hub-ours-setup.ts.

import { Hono } from "hono";
import type { SignedIn } from "../auth/sign-in.js";
import type { Platform } from "../platform/types.js";

export function setupRoutes(_platform: Platform) {
  return new Hono<SignedIn>();
}
