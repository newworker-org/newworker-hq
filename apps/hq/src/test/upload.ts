// The upload review list ("Seni bekleyen" of a drop) as a live surface for the waiting line, its form and its hold.
// A test keeps its replies for the one queue read of the old list; this adds the batch and the two kind reads.

import { batchRead } from "@hq/contracts";
import type { Replies, Reply } from "./open.js";

export const SLUG = "ornek-lojistik";
export const BATCH = "00000000-0000-4000-8000-000000007000";
export const ADDRESS = `/brains/${SLUG}/uploads/${BATCH}`;
const MADE = "2026-12-06T09:00:00Z";
const FIRST = "GET /api/queue?state=open&limit=50";

const ofKind = (reply: Reply, kind: "clash" | "approve"): Reply => {
  return async (init) => {
    const res: Response =
      typeof reply === "function"
        ? ((await reply(init)) as Response)
        : new Response(JSON.stringify(reply[1]), { status: reply[0] });
    if (!res.ok) return res;
    const body = (await res.json()) as { items: { kind: string }[] };
    const items = body.items.filter((i) => (kind === "clash") === (i.kind === "clash"));
    return new Response(JSON.stringify({ ...body, items }), { status: 200 });
  };
};

/** Replies for the old one-list read, turned into the replies the upload review asks for. */
export function onUpload(replies: Replies, brain = SLUG): Replies {
  const first = replies[FIRST];
  if (!first) throw new Error("onUpload: no queue reply");
  const counts = { files: 3, "facts:proposed": 2, "change:clash": 1 };
  // A test's own reply for one of these calls wins over the one made from the single list.
  return {
    [`GET /api/brains/${brain}/batches/${BATCH}`]: [
      200,
      batchRead.parse({
        batch: { id: BATCH, hint: null, files: 3, bytes: null, pages: null, made_at: MADE },
        settled: true,
        counts,
        summary: null,
      }),
    ],
    [`GET /api/queue?state=open&brain=${brain}&kind=clash&limit=50`]: ofKind(first, "clash"),
    [`GET /api/queue?state=open&brain=${brain}&kind=approve&limit=50`]: ofKind(first, "approve"),
    ...replies,
  };
}
