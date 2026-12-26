// Puts the test copy online (docs/test-copy.md). Run by .github/workflows/test-copy.yml, after the look at the five keys:
//   pnpm exec tsx scripts/test-copy.ts
//
// In this order: the address, the database, the Worker with its container, and last a visit of a stranger. The app's
// address asks for a sign-in from its first minute: the Worker lets nobody else through.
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
  asStranger,
  behindTheDoor,
  type Door,
  fillDatabase,
  moneyLimit,
  passwords,
  Stop,
  scrub,
  setUpDoor,
  takeAddress,
  workerSecrets,
  workerVars,
} from "./lib/test-copy.js";
import { fillBeside } from "./lib/test-copy-first.js";
import { type KEYS, lookAt } from "./lib/test-copy-keys.js";
import { type Place, readPlace } from "./lib/test-copy-place.js";
import { fillSamples, plus } from "./lib/test-copy-samples.js";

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

/** Builds the image, unless it is the small version, and puts the Worker online. Neither tool sees a key it does not need. */
async function online(
  to: { place: Place; account: string; door: Door | null },
  token: string,
  urls: { access: string; hub: string },
  person: string,
  log: string,
): Promise<void> {
  const secrets = join(folder, "secrets.json");
  const onlyTo = to.place.container ? undefined : person;
  writeFileSync(secrets, JSON.stringify(workerSecrets(to.door, urls.access, urls.hub, onlyTo)), {
    mode: 0o600,
  });
  const settings = to.place.container ? "wrangler.jsonc" : "wrangler.small.jsonc";
  const own = Object.entries(process.env).filter(([k]) => !k.startsWith("TEST_"));
  // One name for each run, so a container that is awake is replaced after it, when no job runs (infra/test/keep.ts).
  const { GITHUB_SHA = "local", GITHUB_RUN_ID = "0", GITHUB_RUN_ATTEMPT = "0" } = process.env;
  const deploy = `${GITHUB_SHA.slice(0, 12)}.${GITHUB_RUN_ID}.${GITHUB_RUN_ATTEMPT}`;
  const child = spawn(
    "pnpm",
    [
      ...["--filter", "@hq/access", "exec", "wrangler", "deploy"],
      ...["--config", join(REPO_ROOT, "infra", "test", settings)],
      ...["--secrets-file", secrets, "--domain", to.place.host],
      ...Object.entries({ ...workerVars(to.place), DEPLOY: deploy }).flatMap(([k, v]) => [
        "--var",
        `${k}:${v}`,
      ]),
    ],
    {
      cwd: REPO_ROOT,
      env: {
        ...Object.fromEntries(own),
        CLOUDFLARE_API_TOKEN: token,
        CLOUDFLARE_ACCOUNT_ID: to.account,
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

  const place = readPlace();
  const cf = { token, fetch };
  const { account, mailIsNew } = await takeAddress(cf, place);
  hide(account);
  say(`ok    ${place.host} is free or ours, and may send mails${mailIsNew ? " from now on" : ""}`);
  const door = place.ourSide === "open" ? await setUpDoor(cf, plus(person, "newworker")) : null;
  if (door) hide(...Object.values(door));
  say(
    door
      ? "ok    Our own side has its sign-in: one person, and the robots of this account"
      : "ok    Our own side of HQ stays closed",
  );

  if ((await lookAt(owner)).tables === 0) {
    await fillBeside(owner, async (beside) => {
      await fillDatabase(beside, person);
      const { ACCESS_DATABASE_URL } = loginUrls(beside, passwords(beside));
      await fillSamples(beside, ACCESS_DATABASE_URL, person);
    });
    say("ok    The empty database got everything in one piece");
  }
  const added = await fillDatabase(owner, person);
  say(`ok    The database is ready: ${added} new changes to its tables, 4 logins, 2 people`);
  say(`ok    The money limit is in it: ${moneyLimit()} dollars in all, over every month`);

  const { ACCESS_DATABASE_URL: access, HUB_DATABASE_URL: hub } = loginUrls(owner, four);
  if (!hub) throw new Stop("The customer's hub has no login");
  hide(access, hub);
  const samples = await fillSamples(owner, access, person);
  say(
    `ok    The invented customers are in it${samples === "there" ? ", since an earlier deploy" : ""}`,
  );
  await online(
    { place, account, door },
    token,
    { access, hub },
    person,
    join(folder, "wrangler.log"),
  );
  say(
    place.container
      ? "ok    The image is built and the Worker hq-test is online"
      : "ok    The small version is online: no container, no runs, mails to one mailbox",
  );

  await asStranger(place.host);
  say(`ok    A stranger gets the sign-in page at https://${place.host} and nothing else`);
  if (door) {
    await behindTheDoor(door.host, door.team);
    say("ok    On our own side a visitor without a sign-in is sent to the sign-in");
  }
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
