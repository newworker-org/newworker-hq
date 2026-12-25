// Puts the test copy online (docs/test-copy.md). Run by .github/workflows/test-copy.yml, after the look at the five keys:
//   pnpm exec tsx scripts/test-copy.ts
//
// In this order: the sign-in, the database, the Worker with its container, and last a visit without a sign-in. So the
// address is never open, not even for a minute.
//
// THE LOG IS PUBLIC. It gets one plain line for each step. What wrangler and docker say goes into a file, and only when
// they fail its end is shown, through scrub().
//
// Exit status: 0 online, 1 not.

import { spawn } from "node:child_process";
import { createWriteStream, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO_ROOT } from "./lib/config.js";
import { loginUrls } from "./lib/logins.js";
import {
  behindTheDoor,
  type Door,
  fillDatabase,
  moneyLimit,
  passwords,
  Stop,
  scrub,
  setUpDoor,
  workerSecrets,
} from "./lib/test-copy.js";
import type { KEYS } from "./lib/test-copy-keys.js";

const say = (line: string) => console.log(line);
/** Everything that must not be read in the log, whatever prints it. GitHub hides each from here on. */
const hidden: string[] = [];
function hide(...values: string[]): void {
  for (const v of values) {
    hidden.push(v);
    if (process.env.GITHUB_ACTIONS) say(`::add-mask::${v}`);
  }
}
function need(name: (typeof KEYS)[number]): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Stop(`${name} is not there`);
  return value;
}

/** Builds the image and puts the Worker online. Neither tool sees a key it does not need. */
async function online(
  door: Door,
  token: string,
  urls: { access: string; hub: string },
  log: string,
): Promise<void> {
  const secrets = join(folder, "secrets.json");
  writeFileSync(secrets, JSON.stringify(workerSecrets(door, urls.access, urls.hub)), {
    mode: 0o600,
  });
  const own = Object.entries(process.env).filter(([k]) => !k.startsWith("TEST_"));
  // One name for each run, so a container that is awake is replaced after it, when no job runs (infra/test/keep.ts).
  const { GITHUB_SHA = "local", GITHUB_RUN_ID = "0", GITHUB_RUN_ATTEMPT = "0" } = process.env;
  const deploy = `${GITHUB_SHA.slice(0, 12)}.${GITHUB_RUN_ID}.${GITHUB_RUN_ATTEMPT}`;
  const child = spawn(
    "pnpm",
    [
      ...["--filter", "@hq/access", "exec", "wrangler", "deploy"],
      ...["--config", join(REPO_ROOT, "infra", "test", "wrangler.jsonc")],
      ...["--secrets-file", secrets, "--var", `DEPLOY:${deploy}`],
    ],
    {
      cwd: REPO_ROOT,
      env: {
        ...Object.fromEntries(own),
        CLOUDFLARE_API_TOKEN: token,
        CLOUDFLARE_ACCOUNT_ID: door.account,
        WRANGLER_SEND_METRICS: "false",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const file = createWriteStream(log);
  child.stdout.pipe(file, { end: false });
  child.stderr.pipe(file, { end: false });
  const status = await new Promise((done, failed) => {
    child.once("close", done);
    child.once("error", failed);
  });
  await new Promise<void>((done) => file.end(done));
  if (status === 0) return;
  say("What the tool said last, without names and addresses:");
  say(scrub(readFileSync(log, "utf8"), hidden));
  throw new Stop("The Worker was not put online. What stood there before still stands");
}

const folder = mkdtempSync(join(tmpdir(), "hq-test-copy-"));
async function main(): Promise<void> {
  const token = need("TEST_CLOUDFLARE_API_TOKEN");
  const owner = need("TEST_DATABASE_URL");
  const person = need("TEST_PERSON_EMAIL");
  const four = passwords(owner);
  const url = new URL(owner);
  hide(owner, url.hostname, url.password, decodeURIComponent(url.password), person);
  hide(...Object.values(four));

  const door = await setUpDoor({ token, fetch }, person);
  hide(...Object.values(door));
  say("ok    The sign-in stands in front: one person, and the robots of this account");

  const added = await fillDatabase(owner, person);
  say(`ok    The database is ready: ${added} new changes to its tables, 4 logins, 2 people`);
  say(`ok    The money limit is in it: ${moneyLimit()} dollars in all, over every month`);

  const { ACCESS_DATABASE_URL: access, HUB_DATABASE_URL: hub } = loginUrls(owner, four);
  if (!hub) throw new Stop("The customer's hub has no login");
  hide(access, hub);
  await online(door, token, { access, hub }, join(folder, "wrangler.log"));
  say("ok    The image is built and the Worker hq-test is online");

  await behindTheDoor(door.host, door.team);
  say("ok    A visitor without a sign-in is sent to the sign-in");
}

main()
  .then(
    () => 0,
    (cause: unknown) => {
      // Only our own words. Another error's may hold an address.
      say(
        `wrong ${cause instanceof Stop ? cause.message : "A step broke in a way nobody planned"}`,
      );
      if (!(cause instanceof Stop) && cause instanceof Error)
        say(scrub(cause.stack ?? cause.message, hidden));
      return 1;
    },
  )
  .then((status) => {
    rmSync(folder, { recursive: true, force: true });
    process.exit(status);
  });
