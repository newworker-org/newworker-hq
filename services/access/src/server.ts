// The access service on Node: a laptop, or a container later. The Worker entry is
// src/worker.ts. Settings come from the environment, and from the repository's .env when
// there is one (a value already in the environment wins).

import { existsSync } from "node:fs";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { buildApp } from "./app.js";
import { createData } from "./data/index.js";
import { realProvider } from "./model/real.js";
import { nodePlatform, storageDir } from "./platform/node.js";
import { readModelSettings, readSettings, SettingsError } from "./settings.js";
import { readAskConfig } from "./work/ask-config.js";
import { askRunner } from "./work/ask-runner.js";
import { meaningFromEnv, readSearchConfig } from "./work/search-config.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..");

function stop(why: string): never {
  console.error(`The access service will not start. ${why}`);
  process.exit(1);
}

const envFile = join(REPO_ROOT, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

let settings: ReturnType<typeof readSettings>;
try {
  settings = readSettings(process.env);
} catch (cause) {
  if (cause instanceof SettingsError) stop(cause.message);
  throw cause;
}

const databaseUrl = process.env.ACCESS_DATABASE_URL?.trim();
if (!databaseUrl) {
  stop("ACCESS_DATABASE_URL is not set. It is the hq_access login: see .env.example.");
}

const platform = nodePlatform({
  settings,
  databaseUrl,
  pageFolder: join(REPO_ROOT, "apps", "hq", "dist"),
  storageFolder: storageDir(process.env),
});

// Who runs an Ask's Answerer: here, in this process, only when the model key is set. Without it POST ask answers
// 503 model_down and queues nothing.
const model = readModelSettings(process.env);
if (model.anthropicApiKey !== null) {
  platform.asks = askRunner({
    data: createData(platform.db),
    provider: realProvider(model.anthropicApiKey),
    clock: platform.clock,
    log: platform.log,
    meaning: meaningFromEnv(process.env),
    search: readSearchConfig(),
    tapNextTurn: readAskConfig().tapNextTurn,
  });
}

try {
  const login = await createData(platform.db).checkLogin();
  platform.log(`database login: ${login}`);
} catch (cause) {
  await platform.db.end();
  stop(cause instanceof Error ? cause.message : String(cause));
}

const port = Number(process.env.PORT ?? 8787);
const sign = settings.devSignInEmail
  ? `every request is signed in as ${settings.devSignInEmail} (DEV_SIGN_IN_EMAIL)`
  : settings.access
    ? `sign-in by Cloudflare Access, team ${settings.access.teamDomain}`
    : "no sign-in is configured: every call but /api/health answers 401";
const asking = platform.asks
  ? "Ask runs the Answerer here"
  : `Ask is off (503 model_down): ${model.missing ?? "no model key"}`;

const server = serve({ fetch: buildApp(platform).fetch, port }, (info) => {
  platform.log(
    `access service on http://localhost:${info.port} (${settings.env}); ${sign}; ${asking}`,
  );
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    void platform.db.end().finally(() => process.exit(0));
  });
}
