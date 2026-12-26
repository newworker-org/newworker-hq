// The access service on Node: a laptop, or a container later. The Worker entry is
// src/worker.ts. Settings come from the environment, and from the repository's .env when
// there is one (a value already in the environment wins).

import { existsSync } from "node:fs";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { buildApp } from "./app.js";
import { readParallelKey, readRunOffer } from "./case-run/config.js";
import { createData } from "./data/index.js";
import { readIdentityConfig } from "./identity/config-file.js";
import { guardedFetch } from "./identity/guard-node.js";
import { mailFromSettings } from "./mail/index.js";
import { readMonthZone } from "./model/month-zone.js";
import { realProvider } from "./model/real.js";
import { busyServer } from "./platform/busy.js";
import { copiesDir, nodePlatform, storageDir } from "./platform/node.js";
import { REPO_ROOT } from "./platform/root.js";
import { readHouseRules } from "./rules/house-file.js";
import { readSerperKey, readWebSearchConfig } from "./search/config.js";
import {
  readMailSettings,
  readModelSettings,
  readSettings,
  readTotalNeeded,
  SettingsError,
} from "./settings.js";
import { readStuckMinutes, readTeams } from "./teams-file.js";
import { askRunnerFromEnv } from "./work/ask-runner.js";
import { readResearchConfig } from "./work/research-config.js";
import { readThingsConfig } from "./work/things-config.js";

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

const guestDatabaseUrl = process.env.GUEST_DATABASE_URL?.trim();
if (!guestDatabaseUrl) {
  console.log(
    "GUEST_DATABASE_URL is not set: share links will answer 500 (the hq_guest login is missing).",
  );
}

const hubDatabaseUrl = process.env.HUB_DATABASE_URL?.trim();
if (!hubDatabaseUrl) {
  console.log(
    "HUB_DATABASE_URL is not set: the customer's hub will answer 500 (the hq_customer login is missing).",
  );
}

const platform = nodePlatform({
  settings,
  databaseUrl,
  ...(guestDatabaseUrl ? { guestDatabaseUrl } : {}),
  ...(hubDatabaseUrl ? { hubDatabaseUrl } : {}),
  pageFolder: join(REPO_ROOT, "apps", "hq", "dist"),
  storageFolder: storageDir(process.env),
  copiesFolder: copiesDir(process.env),
  teams: readTeams(),
  monthZone: readMonthZone(),
  stuckMinutes: readStuckMinutes(),
});

// The plan line (task R3.2): how many questions each depth asks, from config/research.yaml.
platform.research = readResearchConfig();

// Which things get a ball on the Map (page 8 part 3, T8-4), from config/things.yaml.
platform.things = readThingsConfig();

// Kurallar (plan 4, K.1): the house values of config/, given as plain rules.
platform.houseRules = readHouseRules();

// The mail sender (task C2.1): the real one with MAIL_API_KEY and MAIL_FROM, else one that holds every mail.
{
  const mail = readMailSettings(process.env);
  platform.mail = mailFromSettings(mail, platform.log);
  const by = mail.url === undefined ? "Resend" : "the Worker in front";
  platform.log(mail.missing === null ? `mail: ${by}` : `mail: held (${mail.missing})`);
}

// "Bu mu?" (task R3.1): config/identity.yaml, and its one search when HQ_SERPER_KEY is set here.
{
  const serperKey = readSerperKey(process.env);
  platform.identity = {
    config: readIdentityConfig(),
    search:
      serperKey === null
        ? null
        : { web: readWebSearchConfig(), serperKey, totalNeeded: readTotalNeeded(process.env) },
    // A host name may point at a private address: each read's host is looked up and refused unless public.
    fetch: guardedFetch(),
  };
}

const model = readModelSettings(process.env);

// The runs of customers' teams: ordered from their pages here, worked on by "pnpm run:work", which reads the same settings.
platform.caseRuns = {
  ...readRunOffer(),
  missing: model.missing ?? readParallelKey(process.env).missing,
};

// Who runs an Ask's Answerer: here, in this process, only when the model key is set. Without it POST ask answers
// 503 model_down and queues nothing.
if (model.anthropicApiKey !== null) {
  platform.asks = askRunnerFromEnv(process.env, {
    data: createData(platform.db),
    provider: realProvider(model.anthropicApiKey),
    clock: platform.clock,
    log: platform.log,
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

// Only in the test copy's container (infra/test): the port on which its Worker asks whether a job runs.
const busyPort = Number(process.env.HQ_BUSY_PORT || 0);
const busy =
  busyPort > 0 ? busyServer(busyPort, createData(platform.db).dueWork, platform.log) : undefined;

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    busy?.close();
    void Promise.all([platform.db.end(), platform.guestDb?.end(), platform.hubDb?.end()]).finally(
      () => process.exit(0),
    );
  });
}
