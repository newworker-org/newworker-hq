// Alt gruplar in Ayarlar, Alanlar (build plan 6, task S6.1; page 8 part 3). Every path starts /brains/:slug/subgroups.
//   GET    /brains/:slug/subgroups                          the line in force and each section's counts at it
//   GET    /brains/:slug/subgroups/:code                    one section: its subgroups and its candidates
//   PUT    /brains/:slug/subgroups/line        {value}      the Brain's own line (the house's value takes it back)
//   DELETE /brains/:slug/subgroups/line                     back to the house's line
//   POST   /brains/:slug/subgroups/merge       {a, b}       "Aynı mı?" answered yes by a person
//   POST   /brains/:slug/subgroups/merges/:match_id/undo    Geri al on that merge
//   POST   /brains/:slug/subgroups/things/:id/name {name}   rename
//   POST   /brains/:slug/subgroups/things/:id/make          "Alt grup yap" on a candidate
// Ours only: a customer never reaches it (auth/face.ts lists no such path), and only our side reads it. Founders and
// engineers act, on a Brain that works. Each act writes one Geçmiş line (data/subgroups.ts).
// Removing a subgroup (its facts back to the general pile) is not here: it needs "a removed mark on thing", queued for
// the next contract list (the lead's ruling).

import {
  isClosedLife,
  mergeUndoReply,
  sectionSubgroupsReply,
  slug as slugShape,
  subgroupCountsReply,
  subgroupLineBody,
  subgroupMakeReply,
  subgroupMergeBody,
  subgroupMergeReply,
  subgroupNameBody,
  subgroupNameReply,
} from "@hq/contracts";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import { LINE_KEY } from "../data/subgroups.js";
import type { Platform } from "../platform/types.js";

const ID = z.guid();
const CODE = z.string().regex(/^[A-Z]$/);
const MAY: readonly string[] = ["founder", "engineer"];
const lineBody = subgroupLineBody;
const mergeBody = subgroupMergeBody;
const nameBody = subgroupNameBody;

export function subgroupRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const small = bodyLimit({ maxSize: 1024, onError: (c) => c.json({ error: "bad_request" }, 400) });
  // The house's line as the Map reads it (routes/api.ts, GET map): config/things.yaml, or 0 when no file is loaded
  // (every thing is a subgroup).
  const houseOf = (slug: string) => platform.things?.subgroupAt(slug) ?? 0;

  /** The Brain, for our side only; null answers itself. */
  const brainOf = async (c: Context<SignedIn>) => {
    const slug = c.req.param("slug") ?? "";
    if (!slugShape.safeParse(slug).success) return { refused: c.json({ error: "not_found" }, 404) };
    if (c.get("viewer").side !== "us") return { refused: c.json({ error: "not_allowed" }, 403) };
    const brain = await data.brainBySlug(slug);
    if (brain === null) return { refused: c.json({ error: "not_found" }, 404) };
    return { brain };
  };
  /** The same, for an act: a founder or an engineer, on a Brain that works. */
  const actOf = async (c: Context<SignedIn>) => {
    const got = await brainOf(c);
    if ("refused" in got) return got;
    if (!MAY.includes(c.get("person").role))
      return { refused: c.json({ error: "not_allowed" }, 403) };
    if (isClosedLife(got.brain.life)) return { refused: c.json({ error: "brain_archived" }, 409) };
    return got;
  };
  const counts = async (brain: { id: string; slug: string }) => {
    const house = houseOf(brain.slug);
    const read = await data.subgroups.counts(brain.id, house);
    return subgroupCountsReply.parse({
      line: { value: read.line, house, own: read.own !== null },
      sections: read.sections,
    });
  };
  const refusedStatus = (r: string) => (r === "not_found" ? 404 : 409);
  const json = async (c: Context, schema: z.ZodType) =>
    schema.safeParse(await c.req.json().catch(() => undefined));

  api.get("/brains/:slug/subgroups", async (c) => {
    const got = await brainOf(c);
    if ("refused" in got) return got.refused;
    return c.json(await counts(got.brain));
  });

  api.put("/brains/:slug/subgroups/line", small, async (c) => {
    const got = await actOf(c);
    if ("refused" in got) return got.refused;
    const body = await json(c, lineBody);
    if (!body.success) return c.json({ error: "bad_request" }, 400);
    const value = (body.data as z.infer<typeof lineBody>).value;
    await data.subgroups.setLine(got.brain.id, c.get("person").id, value, houseOf(got.brain.slug));
    return c.json(await counts(got.brain));
  });

  api.delete("/brains/:slug/subgroups/line", async (c) => {
    const got = await actOf(c);
    if ("refused" in got) return got.refused;
    await data.resetOwnRule(got.brain.id, c.get("person").id, LINE_KEY);
    return c.json(await counts(got.brain));
  });

  api.post("/brains/:slug/subgroups/merge", small, async (c) => {
    const got = await actOf(c);
    if ("refused" in got) return got.refused;
    const body = await json(c, mergeBody);
    if (!body.success) return c.json({ error: "bad_request" }, 400);
    const { a, b } = body.data as z.infer<typeof mergeBody>;
    const done = await data.subgroups.merge(
      got.brain.id,
      c.get("person").id,
      a,
      b,
      houseOf(got.brain.slug),
    );
    if ("refused" in done) return c.json({ error: done.refused }, refusedStatus(done.refused));
    return c.json(subgroupMergeReply.parse(done.ok));
  });

  api.post("/brains/:slug/subgroups/merges/:match_id/undo", async (c) => {
    const got = await actOf(c);
    if ("refused" in got) return got.refused;
    const id = c.req.param("match_id") ?? "";
    if (!ID.safeParse(id).success) return c.json({ error: "not_found" }, 404);
    const done = await data.subgroups.undoMerge(got.brain.id, c.get("person").id, id);
    if ("refused" in done) return c.json({ error: done.refused }, refusedStatus(done.refused));
    return c.json(mergeUndoReply.parse({ undone: true, match_id: done.ok.match_id }));
  });

  api.post("/brains/:slug/subgroups/things/:id/name", small, async (c) => {
    const got = await actOf(c);
    if ("refused" in got) return got.refused;
    const id = c.req.param("id") ?? "";
    if (!ID.safeParse(id).success) return c.json({ error: "not_found" }, 404);
    const body = await json(c, nameBody);
    if (!body.success) return c.json({ error: "bad_request" }, 400);
    const name = (body.data as z.infer<typeof nameBody>).name;
    const done = await data.subgroups.rename(got.brain.id, c.get("person").id, id, name);
    if ("refused" in done) return c.json({ error: done.refused }, refusedStatus(done.refused));
    return c.json(subgroupNameReply.parse(done.ok));
  });

  api.post("/brains/:slug/subgroups/things/:id/make", async (c) => {
    const got = await actOf(c);
    if ("refused" in got) return got.refused;
    const id = c.req.param("id") ?? "";
    if (!ID.safeParse(id).success) return c.json({ error: "not_found" }, 404);
    const done = await data.subgroups.make(got.brain.id, c.get("person").id, id);
    if ("refused" in done) return c.json({ error: done.refused }, refusedStatus(done.refused));
    return c.json(subgroupMakeReply.parse(done.ok));
  });

  // Last: a section's letter. "line" and anything else that is not one letter is no section.
  api.get("/brains/:slug/subgroups/:code", async (c) => {
    const got = await brainOf(c);
    if ("refused" in got) return got.refused;
    const code = c.req.param("code") ?? "";
    if (!CODE.safeParse(code).success) return c.json({ error: "not_found" }, 404);
    return c.json(
      sectionSubgroupsReply.parse(
        await data.subgroups.section(got.brain.id, code, houseOf(got.brain.slug)),
      ),
    );
  });

  return api;
}
