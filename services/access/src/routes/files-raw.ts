// D-F2: GET /brains/:slug/files/:id/raw (api.md, "Dosyalar"). The kept file, streamed from the store; never read
// whole into memory, no Range. The type is the record's own, and only the types of RAW_MIMES are served.

import { RAW_INLINE_MIMES, RAW_MIMES, slug as slugShape } from "@hq/contracts";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { viewOf } from "../auth/face.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";

const ID = z.guid();
const RAW: readonly string[] = RAW_MIMES;
const INLINE: readonly string[] = RAW_INLINE_MIMES;

/** RFC 5987 value: every byte but the plain letters, digits and `!#$&+.^_`|~-` is percent-encoded. */
const encodeName = (name: string) =>
  encodeURIComponent(name).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );

export function fileRawRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const notFound = (c: Context) => c.json({ error: "not_found" }, 404);

  api.get("/brains/:slug/files/:id/raw", async (c) => {
    const slug = c.req.param("slug") ?? "";
    const id = (c.req.param("id") ?? "").toLowerCase();
    if (!slugShape.safeParse(slug).success || !ID.safeParse(id).success) return notFound(c);
    const file = await data.files.raw(slug, id, viewOf(c));
    if (file === null || platform.files.open === undefined) return notFound(c);
    if (file.mime === null || !RAW.includes(file.mime)) {
      return c.json({ error: "unsupported_type" }, 415);
    }
    const opened = await platform.files.open(file.storage_key);
    if (opened === null) return notFound(c);
    const disposition = INLINE.includes(file.mime) ? "inline" : "attachment";
    const headers: Record<string, string> = {
      "content-type": file.mime,
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox",
      "content-disposition": `${disposition}; filename*=UTF-8''${encodeName(file.title)}`,
      "cache-control": "private, no-store",
      "referrer-policy": "no-referrer",
    };
    if (file.bytes !== null) headers["content-length"] = String(file.bytes);
    return new Response(opened.body, { status: 200, headers });
  });

  return api;
}
