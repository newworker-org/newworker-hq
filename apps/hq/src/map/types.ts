// The answer of GET /api/brains/:slug/map, as the shared shape of page 5a names it.
// The shapes are the contract's own (@hq/contracts), so a change there reaches the screen code.

import { type MapReply, phase } from "@hq/contracts";
import type { z } from "zod";

export { type MapReply, phase };
export type Phase = z.infer<typeof phase>;

export type MapSection = MapReply["sections"][number];
export type MapThing = MapReply["things"][number];
export type MapTie = MapReply["ties"][number];
export type MapHole = MapReply["holes"][number];
/** Whose eyes: ours shows every area; theirs hides the areas only we see (us_only). */
export type MapView = "our" | "their";
