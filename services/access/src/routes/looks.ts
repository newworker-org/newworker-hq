// Task C1.3 (contract list 1, line 35; migration 0056): our looks into a customer's Brain, readable by their owner.
//
// lookStep: every read of ours (a person who is not a customer's, "Onlar" included) inside a Brain writes one line
// before it is sent: who, when, what. Nothing is written for a Brain that is not a customer's (data/looks.ts).
// The line is written once the read has its answer and before it goes out: a read that was refused or found nothing
// (an answer of 400 or more) was no look, and a read whose line could not be written is not sent (500 instead).
// Reads inside a Brain: everything under /api/brains/:slug, the Queue narrowed to one Brain (?brain=), and one job or
// one task, which name their Brain in the answer. The list itself is not a look.
//
// GET /brains/:slug/looks: the lines, newest first. For us, and for the Brain's Sahip (auth/face.ts).

import { looksReply, slug as slugShape } from "@hq/contracts";
import { Hono, type MiddlewareHandler } from "hono";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";

/** A read inside a Brain: its slug and the place in it, as the address names it ("" is the Brain's own page). */
const IN_BRAIN = /^\/api\/brains\/([^/]+)(?:\/(.*))?$/;

/** The place a read names, for the line: the address inside the Brain, without its question. */
export function placeOf(path: string): { slug: string; what: string } | null {
  const m = IN_BRAIN.exec(path);
  if (!m || !slugShape.safeParse(m[1]).success) return null;
  const what = (m[2] ?? "").replace(/\/+$/, "");
  return { slug: m[1] as string, what: (what === "" ? "brain" : what).slice(0, 300) };
}

const ONE_JOB = /^\/api\/(jobs|tasks)\/([^/]+)$/;

/** The Brain and place of a read, once it has its answer; null when it was no read inside one Brain. */
async function placeOfRead(path: string, brainAsked: string | undefined, res: Response) {
  const place = placeOf(path);
  if (place !== null) return place.what === "looks" ? null : place;
  if (
    path === "/api/queue" &&
    brainAsked !== undefined &&
    slugShape.safeParse(brainAsked).success
  ) {
    return { slug: brainAsked, what: "queue" };
  }
  const job = ONE_JOB.exec(path);
  if (job === null) return null;
  // A job or a task names its Brain in its answer (api.md); one that has none is not inside a Brain.
  const body = (await res
    .clone()
    .json()
    .catch(() => null)) as {
    job?: { brain?: { slug?: unknown } | null };
    task?: { brain?: { slug?: unknown } | null };
  } | null;
  const slug = (body?.job ?? body?.task)?.brain?.slug;
  return typeof slug === "string" ? { slug, what: `${job[1]}/${job[2]}`.slice(0, 300) } : null;
}

export function lookStep(platform: Platform, data: Data): MiddlewareHandler<SignedIn> {
  return async (c, next) => {
    const person = c.get("person");
    // Hono answers a HEAD with the GET route, so it is a read too.
    const read = c.req.method === "GET" || c.req.method === "HEAD";
    if (!read || person.role === "customer") return next();
    await next();
    if (c.res.status >= 400) return;
    const place = await placeOfRead(c.req.path, c.req.query("brain"), c.res);
    if (place === null) return;
    try {
      // False: not a customer's Brain, or no such Brain. Nothing to write.
      await data.noteLook(place.slug, {
        personId: person.id,
        name: (person.name || person.email).slice(0, 200),
        what: place.what,
        now: platform.clock.now(),
      });
    } catch (cause) {
      platform.log(
        `a look into Brain ${place.slug} could not be written, the read is not sent: ${String(cause)}`,
      );
      c.res = undefined;
      c.res = c.json({ error: "look_not_written" }, 500);
    }
  };
}

export function lookRoutes(data: Data) {
  const api = new Hono<SignedIn>();
  api.get("/brains/:slug/looks", async (c) => {
    const slug = c.req.param("slug");
    const looks = slugShape.safeParse(slug).success ? await data.looksOf(slug) : null;
    if (looks === null) return c.json({ error: "not_found" }, 404);
    return c.json(looksReply.parse({ looks }));
  });
  return api;
}
