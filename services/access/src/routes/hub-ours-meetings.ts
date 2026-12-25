// The reads of meetings on our side, under /api/customers/:short/hub (hub-ours.ts). An act needs no route of its own: it
// stands in data/hub/ours/meetings.ts and contracts/hub-ours-meetings.ts.

import { Hono } from "hono";
import type { Platform } from "../platform/types.js";
import type { InOursHub } from "./hub-ours-door.js";

export function meetingRoutes(_platform: Platform) {
  return new Hono<InOursHub>();
}
