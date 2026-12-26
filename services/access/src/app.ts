// The access service as one Hono app, built from the platform seam (src/platform/types.ts).
// This file and everything it imports must run on Node and on a Cloudflare Worker alike, so
// nothing here imports "node:*", "pg" or another Node-only package. test/import-graph.test.ts
// reads the imports and fails when one appears. The Node entry is src/server.ts.

import { Hono } from "hono";
import { isSameOrigin } from "./auth/same-origin.js";
import { signIn } from "./auth/sign-in.js";
import { createData } from "./data/index.js";
import type { Platform } from "./platform/types.js";
import { wakeStep } from "./platform/wake.js";
import { apiRoutes } from "./routes/api.js";
import { calendarRoutes } from "./routes/calendar.js";
import { casePages } from "./routes/cases.js";
import { customerRoutes } from "./routes/customer.js";
import { hubRoutes } from "./routes/hub.js";
import { pageRoute } from "./routes/page.js";
import { workRoutes } from "./routes/work.js";
import { guestHeaders } from "./share/headers.js";
import { redactPath } from "./share/path.js";

export function buildApp(platform: Platform) {
  const data = createData(platform.db);
  const app = new Hono();

  // Every reply under /api/p/ (the guest door) and /api/c/ (the customer's door) is not indexed, not cached and sends
  // no Referer.
  app.use("/api/p/*", guestHeaders);
  app.use("/api/c/*", guestHeaders);

  // The press wake (task G7E): a change the HQ took wakes the worker loop, and the file reader when it made a file task.
  // After the answer is made, and never in its way: on the Worker the wake runs on after the reply (waitUntil).
  // First of the /api/ steps, so a change refused by any later step wakes nobody.
  app.use("/api/*", wakeStep(platform));

  // A call that changes something must come from the HQ page itself (see auth/same-origin.ts).
  // The refusal comes before the sign-in check (docs/contracts/api.md).
  app.use("/api/*", async (c, next) => {
    if (!isSameOrigin(c.req.raw)) return c.json({ error: "cross_site" }, 403);
    return next();
  });

  // C2.2: the customer's door, on its own path and with its own cookie. Before ours, so /api/c/* never reaches our
  // sign-in (routes/customer.ts).
  // The customer's hub first: it has a door of its own to the database, and no call of the panel answers under it.
  app.route("/api/c/hub", hubRoutes(platform, data));
  app.route("/api/c/work", workRoutes(platform, data));
  // Read by a calendar program with no sign-in: before the panel's calls, which ask for one.
  app.route("/api/c/calendar", calendarRoutes(platform));
  app.route("/api/c", customerRoutes(platform, data));
  app.route("/api", apiRoutes(platform, data));
  app.route("/cases", casePages(platform, signIn(platform, data)));
  app.get("*", pageRoute(platform));
  app.all("*", (c) => c.text("Not found", 404));

  // Anything that breaks is logged here and answered without its details.
  app.onError((cause, c) => {
    // A guest address holds its token: write the path without it and the error's name only, not its text.
    const path = new URL(c.req.url).pathname;
    const guest = redactPath(path) !== path;
    platform.log(
      `${c.req.method} ${redactPath(path)} failed: ${guest && cause instanceof Error ? cause.name : String(cause)}`,
    );
    return c.json({ error: "server_error" }, 500);
  });

  return app;
}

export type App = ReturnType<typeof buildApp>;
