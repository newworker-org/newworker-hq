// Dosyalar, the tree read (contract line D-F1; api.md "Dosyalar"): GET /api/brains/:slug/files/tree.
// Ours only: the path is not in FACE (auth/face.ts), so a customer's face answers 403 not_allowed.

import { filesTreeQuery, filesTreeReply, slug as slugShape } from "@hq/contracts";
import { Hono } from "hono";
import { viewOf } from "../auth/face.js";
import type { SignedIn } from "../auth/sign-in.js";
import { fileLineOf, folderLineOf } from "../data/file-lines.js";
import type { Data } from "../data/index.js";

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function fileRoutes(data: Data) {
  const api = new Hono<SignedIn>();

  api.get("/brains/:slug/files/tree", async (c) => {
    const slug = c.req.param("slug");
    if (!slugShape.safeParse(slug).success) return c.json({ error: "not_found" }, 404);
    const query: Record<string, string> = {};
    for (const [name, values] of Object.entries(c.req.queries())) {
      if (values.length !== 1) return c.json({ error: "bad_request" }, 400);
      query[name] = values[0] ?? "";
    }
    const asked = filesTreeQuery.safeParse(query);
    if (!asked.success) return c.json({ error: "bad_request" }, 400);
    if (asked.data.after !== undefined && !GUID.test(asked.data.after)) {
      return c.json({ error: "bad_request" }, 400);
    }
    const brain = await data.brainBySlug(slug);
    if (brain === null) return c.json({ error: "not_found" }, 404);
    const q = asked.data;
    // The asker's level: ours is the whole Brain (4); a narrower view reads at its own level.
    const view = viewOf(c);
    const read = await data.fileTree(brain.id, {
      path: q.path,
      sort: q.sort,
      filter: q.filter,
      readLevel: q.read_level ?? null,
      by: q.by ?? null,
      after: q.after ?? null,
      limit: q.limit,
      level: view === null ? 4 : view.level,
    });
    if (read === null) return c.json({ error: "bad_request" }, 400);
    return c.json(
      filesTreeReply.parse({
        folder: read.folder === null ? null : folderLineOf(read.folder),
        folders: read.folders.map(folderLineOf),
        folders_more: read.foldersMore,
        files: read.files.map(fileLineOf),
        next: read.next,
      }),
    );
  });

  return api;
}
