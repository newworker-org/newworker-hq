// What the deploy of the test copy does (docs/test-copy.md). scripts/test-copy.ts runs it, .github/workflows/test-copy.yml
// starts it.
//
// THE LOG OF THE JOB IS PUBLIC. A Stop says in our own words what was asked and at most the number of the answer. The words
// of a tool that failed go through scrub().

import { createHmac, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load } from "js-yaml";
import { z } from "zod";
import { readRunOffer } from "../../services/access/src/case-run/config.js";
import { normalEmail } from "../../services/access/src/email.js";
import { REPO_ROOT } from "./config.js";
import { withClient } from "./db.js";
import { ensureLogins, LOGINS } from "./logins.js";
import { migrate } from "./migrate.js";
import { seed } from "./seed.js";
import {
  ask,
  bearer,
  CLOUDFLARE,
  LIVE_WORKERS,
  lookAt,
  MARK,
  type Reply,
  zoneNamed,
} from "./test-copy-keys.js";
import type { Place } from "./test-copy-place.js";
import { plus } from "./test-copy-samples.js";

/** Ends the deploy. Its words may stand in the public log. */
export class Stop extends Error {
  override name = "Stop";
}

type Cloudflare = { token: string; fetch: typeof fetch };
type Said = Reply & { what: string };
/** One question to Cloudflare. `what` is all the log ever says of it. */
const asker =
  (cf: Cloudflare) =>
  async (what: string, path: string, method?: string, send?: unknown): Promise<Said> => {
    const headers = { ...bearer(cf.token), "content-type": "application/json" };
    const url = path.startsWith(CLOUDFLARE) ? path : `${CLOUDFLARE}${path}`;
    const reply = await ask(cf, url, headers, method, send);
    if (reply === null) throw new Stop(`${what}: Cloudflare did not answer`);
    return { what, ...reply };
  };
function good<T>(r: Said): T {
  if (r.status < 300 && r.result) return r.result as T;
  const number = r.code === null ? "" : `, number ${r.code}`;
  throw new Stop(`${r.what}: Cloudflare answered ${r.status}${number}`);
}
/** The one account of the token, which must not be the live HQ's. */
async function accountOf(to: ReturnType<typeof asker>): Promise<string> {
  const [one, ...more] = good<{ id: string }[]>(await to("the account", "/accounts"));
  if (!one || more.length > 0) throw new Stop("The token must open one account, the new one");
  const workers = good<{ id: string }[]>(
    await to("what is online", `/accounts/${one.id}/workers/scripts`),
  );
  if (workers.some((w) => LIVE_WORKERS.includes(w.id)))
    throw new Stop("This is the account of the live HQ. Nothing was changed");
  return one.id;
}

// ---------- the app's address ----------
/** The Worker with the container, and the small version without. A deploy of one takes the address from the other. */
const OURS = [MARK, `${MARK}-small`];
/**
 * Looks whether the app may stand at its address, and has Cloudflare send mails from it. wrangler takes over an address
 * without a question when nobody sits at it, so the question is asked here: a record or a Worker of somebody else ends the
 * deploy. Returns the account, and whether sending was switched on just now.
 */
export async function takeAddress(
  cf: Cloudflare,
  place: Place,
): Promise<{ account: string; mailIsNew: boolean }> {
  const to = asker(cf);
  const account = await accountOf(to);
  const zone = good<{ id: string; account?: { id: string } }[]>(
    await to("the domain", zoneNamed(place.zone)),
  ).find((z) => z.account?.id === account)?.id;
  if (!zone) throw new Stop(`The domain ${place.zone} is not in this account`);
  const at = `hostname=${encodeURIComponent(place.host)}`;
  const holders = good<{ hostname: string; service: string }[]>(
    await to("who has the address", `/accounts/${account}/workers/domains?${at}`),
  ).filter((d) => d.hostname === place.host);
  if (holders.some((d) => !OURS.includes(d.service)))
    throw new Stop(`Another Worker stands at ${place.host}. Nothing was changed`);
  if (holders.length === 0) {
    const name = `name=${encodeURIComponent(place.host)}`;
    const records = good<{ name: string }[]>(
      await to("the records of the address", `/zones/${zone}/dns_records?${name}`),
    ).filter((r) => r.name === place.host);
    if (records.length > 0)
      throw new Stop(`${place.host} has records already. Nothing was changed`);
  }
  const path = `/zones/${zone}/email/sending/subdomains`;
  const sending = good<{ name: string; enabled: boolean }[]>(await to("the mails", path));
  const ours = sending.find((s) => s.name === place.host);
  if (ours && !ours.enabled) throw new Stop(`Sending mails from ${place.host} is switched off`);
  if (!ours) {
    // The host alone. The zone, where the office mail runs, is never named here (test-copy-place.ts). And Cloudflare
    // says first what it would write: a record anywhere but below the host ends the deploy.
    const would = good<{ records?: { name?: string }[] }>(
      await to("what the mails need", `${path}/preview`, "POST", { name: place.host }),
    ).records;
    const below = ({ name = "@" }: { name?: string }) => {
      const whole =
        name === place.zone || name.endsWith(`.${place.zone}`) ? name : `${name}.${place.zone}`;
      return whole.endsWith(`.${place.host}`);
    };
    if (!would?.length || !would.every(below))
      throw new Stop(
        `Cloudflare would write mail records outside ${place.host}, where the office mail runs. Nothing was changed`,
      );
    good(await to("the mails", path, "POST", { name: place.host }));
  }
  return { account, mailIsNew: !ours };
}

// ---------- our side's sign-in ----------
export type Door = {
  account: string;
  /** The name of the account's Workers: <subdomain>.workers.dev. */
  subdomain: string;
  host: string;
  /** The sign-in team's address, and the number by which its tokens name this copy. */
  team: string;
  aud: string;
};
type Rule = { id?: string; decision?: string; include?: unknown[]; [more: string]: unknown };
type App = { id: string; aud: string; policies?: Rule[]; [more: string]: unknown };

/**
 * Has the sign-in stand in front of the address before anything is there: one person, and the robots of this account.
 * "Any valid service token" lets in a robot that is made later without another deploy. What it may do is the HQ's to say.
 * The sign-in is this file's: whoever is added by hand in Cloudflare is taken out at the next deploy.
 */
export async function setUpDoor(cf: Cloudflare, person: string): Promise<Door> {
  const to = asker(cf);
  const account = await accountOf(to);

  const nameOf = `/accounts/${account}/workers/subdomain`;
  const named = await to("the name for the Workers", nameOf);
  const subdomain =
    named.status === 404
      ? Array.from({ length: 12 }, () => String.fromCharCode(97 + randomInt(26))).join("")
      : good<{ subdomain: string }>(named).subdomain;
  if (named.status === 404)
    good(await to("the name for the Workers", nameOf, "PUT", { subdomain }));
  const host = `hq-test.${subdomain}.workers.dev`;
  const { auth_domain: team } = good<{ auth_domain: string }>(
    await to("the sign-in team", `/accounts/${account}/access/organizations`),
  );

  const wanted = {
    type: "self_hosted",
    name: MARK,
    domain: host,
    destinations: [{ type: "public", uri: host }],
    session_duration: "24h",
    http_only_cookie_attribute: true,
    app_launcher_visible: false,
    policies: [
      { name: "The person", decision: "allow", include: [{ email: { email: person } }] },
      { name: "Our robot", decision: "non_identity", include: [{ any_valid_service_token: {} }] },
    ],
  };
  const stands = (app: App) => {
    const rules = (app.policies ?? []).map(({ decision, include, exclude, require }) => [
      ...[decision, include],
      ...[exclude ?? [], require ?? []],
    ]);
    return (
      app.type === wanted.type &&
      app.domain === host &&
      same(app.destinations, wanted.destinations) &&
      same(
        rules,
        wanted.policies.map((p) => [p.decision, p.include, [], []]),
      )
    );
  };
  const apps = `/accounts/${account}/access/apps`;
  const found = good<App[]>(
    await to("the sign-in", `${apps}?domain=${encodeURIComponent(host)}&exact=true`),
  ).find((a) => a.domain === host);
  if (found && stands(found)) return { account, subdomain, host, team, aud: found.aud };

  // Its number stays when it is put right, so a container that is awake goes on letting people in.
  const { id } = found
    ? good<App>(await to("the sign-in", `${apps}/${found.id}`, "PUT", wanted))
    : good<App>(await to("the sign-in", apps, "POST", wanted));
  const now = good<App>(await to("the sign-in", `${apps}/${id}`));
  if (!stands(now) || !now.aud)
    throw new Stop("The sign-in does not stand as it should. Nothing was put online");
  return { account, subdomain, host, team, aud: now.aud };
}
/** The same values, whatever the order of an object's keys. */
function same(a: unknown, b: unknown): boolean {
  const sorted = (_: string, v: unknown) =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).toSorted(([x], [y]) => (x < y ? -1 : 1)))
      : v;
  return JSON.stringify(a, sorted) === JSON.stringify(b, sorted);
}

// ---------- the database ----------
/**
 * The two people of the test copy. Their ids are fixed, because the customer's file, which never comes here, names them
 * by the same ones: whoever signs in is then the person the file gives a duty to. No real name stands in code: these are
 * words for what they do here.
 */
export const PEOPLE = {
  founder: { id: "da0dace6-fd63-42df-ac24-86ec07ea6c01", name: "Kurucu", role: "founder" },
  robot: {
    ...{ id: "081112a3-7def-4820-8399-a4f36ed619a3", name: "newworker kurulum ekibi" },
    ...{ role: "engineer", email: "kurulum@hq-test.invalid" },
  },
} as const;

/**
 * The passwords of the four logins, worked out from the owner's. So they are the same at each deploy, and a container
 * that is in the middle of a job keeps its way in.
 */
export function passwords(ownerUrl: string): Record<string, string> {
  const owner = decodeURIComponent(new URL(ownerUrl).password);
  return Object.fromEntries(
    LOGINS.map(({ login, passwordEnv }) => [
      passwordEnv,
      createHmac("sha256", owner).update(`${MARK} ${login}`).digest("base64url"),
    ]),
  );
}

/** The most the copy may ever spend, in dollars (infra/test/limit.yaml). */
export function moneyLimit(file = join(REPO_ROOT, "infra", "test", "limit.yaml")): number {
  const read = z
    .strictObject({ total_usd: z.number().positive().max(100) })
    .safeParse(load(readFileSync(file, "utf8")));
  if (!read.success) throw new Stop("infra/test/limit.yaml does not hold one number up to 100");
  return read.data.total_usd;
}

/**
 * Our mark, the tables, the logins, the two people and the money limit. The founder's sign-in on our side is
 * name+newworker@…: the address itself belongs to a customer's sign-in (test-copy-samples.ts), and one address is one
 * sign-in. Safe to repeat. Returns how many migrations
 * were new.
 */
export async function fillDatabase(
  ownerUrl: string,
  person: string,
  logins: (url: string) => Promise<unknown> = (url) => ensureLogins(url, passwords(url)),
): Promise<number> {
  const email = normalEmail(person);
  if (email === null) throw new Stop("The person's e-mail address cannot be read");
  const { tables, mark } = await lookAt(ownerUrl);
  if (tables > 0 && mark !== MARK)
    throw new Stop("This database is not the test copy's. Nothing was changed");
  await withClient(ownerUrl, (c) =>
    c.query(
      `comment on database ${c.escapeIdentifier(c.database ?? "")} is ${c.escapeLiteral(MARK)}`,
    ),
  );
  const { applied } = await migrate(ownerUrl);
  await seed(ownerUrl);
  await logins(ownerUrl);
  await withClient(ownerUrl, async (c) => {
    await c.query(
      `insert into budget (scope, usd) values ('total', $1)
       on conflict (scope) do update set usd = excluded.usd`,
      [moneyLimit()],
    );
    for (const p of [{ ...PEOPLE.founder, email: plus(email, "newworker") }, PEOPLE.robot])
      await c.query(
        `insert into person (id, email, name, role) values ($1, $2, $3, $4)
         on conflict (id) do update set email = excluded.email`,
        [p.id, p.email, p.name, p.role],
      );
  });
  return applied.length;
}

// ---------- the Worker ----------
/** What the Worker is told beside its secrets: where the app stands and whether our own side is there. */
export const workerVars = (place: Place) => ({
  HQ_ADDRESS: `https://${place.host}`,
  MAIL_FROM: place.mailFrom,
  ...(place.ourSide === "closed" ? { HQ_OUR_SIDE: "closed" } : {}),
  // The small version reads no files, so it is told what config/ says about an order.
  ...(place.container ? {} : { RUN_OFFER: JSON.stringify(readRunOffer()) }),
});

/**
 * What the Worker is given. The owner's address stays here. The two research keys come with the counter that holds the
 * money limit: until then nothing in the test copy can spend.
 */
export const workerSecrets = (
  door: Door | null,
  accessUrl: string,
  hubUrl: string,
  onlyTo?: string,
) => ({
  ACCESS_DATABASE_URL: accessUrl,
  HUB_DATABASE_URL: hubUrl,
  // The one mailbox of the small version (infra/test/mail-out.ts).
  ...(onlyTo ? { MAIL_ONLY_TO: onlyTo } : {}),
  ...(door ? { CF_ACCESS_AUD: door.aud, CF_ACCESS_TEAM_DOMAIN: door.team } : {}),
});

const LINES = 60;
/** The end of what a tool said, without anything that names us: values, addresses, long numbers, e-mails. */
export function scrub(said: string, values: readonly string[]): string {
  let text = said
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the colours a tool writes for a terminal
    .replace(/\u001b\[[0-9;]*m/g, "")
    .split("\n")
    .slice(-LINES)
    .join("\n");
  for (const v of values.toSorted((a, b) => b.length - a.length))
    if (v !== "") text = text.replaceAll(v, "[…]");
  return text
    .replace(/\b[a-z]+:\/\/\S+/gi, "[address]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[e-mail]")
    .replace(/\b[0-9a-f]{32}\b/gi, "[number]")
    .replace(/\b[\w.-]+\.(workers\.dev|cloudflareaccess\.com|neon\.tech)\b/gi, "[address]");
}

const TRIES = 18;
type Fetch = typeof fetch;
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** What a stranger must get at the app's address: the sign-in page, and "no" to all the rest. */
const STRANGER: [path: string, headers: Record<string, string>, status: number][] = [
  ["/c/giris", {}, 200],
  ["/api/c/session", {}, 401],
  ["/api/c/work/home", { cookie: `__Host-hq_customer=${"x".repeat(43)}` }, 401],
  ["/api/me", { "cf-access-jwt-assertion": "x.y.z" }, 404],
  ["/cases", {}, 404],
];
/** Asks the app as a stranger would. A new address needs a moment until the whole world knows it. */
export async function asStranger(host: string, fetcher: Fetch = fetch, wait = pause) {
  let last = "";
  for (let i = 0; i < TRIES; i++) {
    if (i > 0) await wait(10_000);
    last = "";
    for (const [path, headers, status] of STRANGER)
      try {
        const r = await fetcher(`https://${host}${path}`, {
          ...{ headers, redirect: "manual", signal: AbortSignal.timeout(20_000) },
        });
        await r.body?.cancel();
        if (r.status !== status) last ||= `${path} answered ${r.status} and not ${status}`;
      } catch {
        last ||= `${path} gave no answer`;
      }
    if (last === "") return;
  }
  throw new Stop(`The app is online and not as it should be for a stranger: ${last}`);
}

/** Whether a visitor without a sign-in is sent to it. A new address needs a moment until the whole world knows it. */
export async function behindTheDoor(
  host: string,
  team: string,
  fetcher: Fetch = fetch,
  wait = pause,
): Promise<void> {
  let last = "no answer";
  for (let i = 0; i < TRIES; i++) {
    if (i > 0) await wait(10_000);
    try {
      const r = await fetcher(`https://${host}/`, {
        redirect: "manual",
        signal: AbortSignal.timeout(20_000),
      });
      const to = URL.parse(r.headers.get("location") ?? "");
      if (r.status >= 300 && r.status < 400 && to?.hostname === team) return;
      last = String(r.status);
    } catch {
      last = "no answer";
    }
  }
  throw new Stop(
    `A visitor without a sign-in is not sent to the sign-in (${last}). The Worker itself lets nobody in without one`,
  );
}
