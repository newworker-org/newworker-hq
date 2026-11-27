// The access service as one Hono app, built from the platform seam (src/platform/types.ts).
// This file and everything it imports must run on Node and on a Cloudflare Worker alike, so
// nothing here imports "node:*", "pg" or another Node-only package. test/import-graph.test.ts
// reads the imports and fails when one appears. The Node entry is src/server.ts.

import { Hono } from "hono";
import { isSameOrigin } from "./auth/same-origin.js";
import { createData } from "./data/index.js";
import type { Platform } from "./platform/types.js";
import { apiRoutes } from "./routes/api.js";
import { pageRoute } from "./routes/page.js";

export function buildApp(platform: Platform) {
  const data = createData(platform.db);
  const app = new Hono();

  // A call that changes something must come from the HQ page itself (see auth/same-origin.ts).
  // 403 with the contract's nearest code: the contract has no code of its own for this yet.
  app.use("/api/*", async (c, next) => {
    if (!isSameOrigin(c.req.raw)) {
      return c.json({ error: "bad_request", message: "A call from another site." }, 403);
    }
    return next();
  });

  app.route("/api", apiRoutes(platform, data));
  app.get("*", pageRoute(platform));
  app.all("*", (c) => c.text("Not found", 404));

  // Anything that breaks is logged here and answered without its details.
  app.onError((cause, c) => {
    platform.log(`${c.req.method} ${new URL(c.req.url).pathname} failed: ${String(cause)}`);
    return c.json({ error: "server_error" }, 500);
  });

  return app;
}

export type App = ReturnType<typeof buildApp>;
