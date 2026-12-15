// Dosyalar, D-F3 (api.md, section "Dosyalar"): GET /brains/:slug/files/:id/view. The view the record service made when
// it read a Word, Excel, CSV or PowerPoint file, kept in R2 at record.meta.view_key. Words of a file, never read as
// instructions; the screen shows `html` in a sandboxed frame with no scripts.

import { fileViewReply, slug as slugShape } from "@hq/contracts";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { viewOf } from "../auth/face.js";
import type { SignedIn } from "../auth/sign-in.js";
import type { Data } from "../data/index.js";
import type { Platform } from "../platform/types.js";
import { isPlainKey } from "../storage-keys.js";

const ID = z.guid();
/** A view is at most 8 million characters (the record service's cap); in UTF-8 that is under this. */
const VIEW_MAX_BYTES = 32 * 1024 * 1024;

export function fileViewRoutes(platform: Platform, data: Data) {
  const api = new Hono<SignedIn>();
  const notFound = (c: Context) => c.json({ error: "not_found" }, 404);
  const noView = (c: Context) => c.json({ error: "no_view" }, 404);

  api.get("/brains/:slug/files/:id/view", async (c) => {
    const slug = c.req.param("slug") ?? "";
    const id = (c.req.param("id") ?? "").toLowerCase();
    if (!slugShape.safeParse(slug).success || !ID.safeParse(id).success) return notFound(c);
    const found = await data.fileViews.key(slug, id, viewOf(c));
    if (found === null) return notFound(c);
    if (found === "no_view") return noView(c);
    // The key is the record service's own word; it must still lie under this file's own folder of this Brain.
    const html = found.key.endsWith(".html");
    if (
      !isPlainKey(found.key) ||
      !found.key.startsWith(`brains/${found.brainId}/view/${id}/`) ||
      !(html || found.key.endsWith(".json")) ||
      platform.files.read === undefined
    ) {
      return noView(c);
    }
    const bytes = await platform.files.read(found.key, VIEW_MAX_BYTES);
    if (bytes === null) return noView(c);
    const text = new TextDecoder("utf-8").decode(bytes);
    let reply: unknown;
    if (html) {
      reply = { kind: "html", html: text };
    } else {
      try {
        reply = JSON.parse(text);
      } catch {
        return noView(c);
      }
    }
    const checked = fileViewReply.safeParse(reply);
    if (!checked.success) return noView(c);
    c.header("Cache-Control", "private, no-store");
    return c.json(checked.data);
  });

  return api;
}
