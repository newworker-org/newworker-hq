// The parts of the deploy (.github/workflows/deploy.yml) that are code: which database address
// may be used, the Hyperdrive config, the Worker's settings file, and whether Cloudflare Access
// stands in front. docs/deploy.md is the same story for a person.
//
// Nothing here prints a secret. A database address is shown only by its host. Errors from
// Cloudflare are shown by their code and message, which never hold the password we sent.

import { readSettings, SettingsError } from "../../services/access/src/settings.js";
import { isLocalDatabase } from "./logins.js";

/** What the Hyperdrive config is called on Cloudflare. It signs in as hq_access. */
export const HYPERDRIVE_NAME = "hq-access";
/** The second Hyperdrive config: it signs in as hq_guest, for the share link's two calls only. */
export const GUEST_HYPERDRIVE_NAME = "hq-guest";
/** The id in services/access/wrangler.jsonc that the deploy replaces. Not a real id. */
export const PLACEHOLDER_ID = "00000000000000000000000000000000";
/** The HQ's own address, also in services/access/wrangler.jsonc. */
export const HQ_HOST = "hq.newworker.site";

/**
 * Which copy of the HQ a run puts online. Production is the default and what deploy.yml gets.
 * Staging (.github/workflows/deploy-staging.yml sets DEPLOY_TARGET=staging) has its own address,
 * its own Hyperdrive config and its own section "env.staging" in the two wrangler files.
 */
export type Target = {
  name: "production" | "staging";
  host: string;
  hyperdrive: string;
  /** The Hyperdrive config of the hq_guest login (binding HYPERDRIVE_GUEST). */
  guestHyperdrive: string;
  /** The wrangler environment: none for production. */
  wranglerEnv: string | null;
};
export const PRODUCTION: Target = {
  name: "production",
  host: HQ_HOST,
  hyperdrive: HYPERDRIVE_NAME,
  guestHyperdrive: GUEST_HYPERDRIVE_NAME,
  wranglerEnv: null,
};
export const STAGING: Target = {
  name: "staging",
  host: "hq-staging.newworker.site",
  hyperdrive: "hq-staging",
  guestHyperdrive: "hq-guest-staging",
  wranglerEnv: "staging",
};
/** DEPLOY_TARGET: "staging", or empty/"production". Anything else stops. */
export function targetOf(env: NodeJS.ProcessEnv): Target {
  const name = env.DEPLOY_TARGET?.trim() ?? "";
  if (name === "" || name === "production") return PRODUCTION;
  if (name === "staging") return STAGING;
  throw new DeployError(`DEPLOY_TARGET is "${name}". It can only be staging or production.`);
}

export class DeployError extends Error {
  override name = "DeployError";
}

export type Origin = { host: string; port: number; database: string };

/**
 * The database's direct address, as the owner (DATABASE_URL). Migrations, the seed, the logins
 * and Hyperdrive all start from it. Refused: an address that cannot be read, one on this
 * machine, Neon's pooled address (its host has "-pooler" in it: the migrations need one
 * session, and Hyperdrive asks for the direct one), and Hyperdrive's own address.
 */
export function directOrigin(databaseUrl: string): Origin {
  let u: URL;
  try {
    u = new URL(databaseUrl);
  } catch {
    throw new DeployError("DATABASE_URL is not an address like postgres://user:password@host/db.");
  }
  if (u.protocol !== "postgres:" && u.protocol !== "postgresql:") {
    throw new DeployError("DATABASE_URL must start with postgres:// or postgresql://.");
  }
  const host = u.hostname.toLowerCase();
  if (!host || isLocalDatabase(databaseUrl)) {
    throw new DeployError("DATABASE_URL points at this machine. It must be the Neon address.");
  }
  if (u.searchParams.has("host")) {
    throw new DeployError(
      "DATABASE_URL names its host twice (?host=). Use the plain Neon address.",
    );
  }
  if (host.split(".")[0]?.endsWith("-pooler")) {
    throw new DeployError(
      `DATABASE_URL is Neon's pooled address (${host}). Use the direct one: in Neon's Connect ` +
        `box, switch "Connection pooling" off and copy the address again.`,
    );
  }
  if (host.endsWith(".hyperdrive.local")) {
    throw new DeployError("DATABASE_URL is a Hyperdrive address. Use the database's own address.");
  }
  const database = decodeURIComponent(u.pathname.replace(/^\//, ""));
  if (!database || database.includes("/")) {
    throw new DeployError("DATABASE_URL names no database after the host (…/neondb).");
  }
  if (!u.username) throw new DeployError("DATABASE_URL names no user.");
  return { host, port: u.port ? Number(u.port) : 5432, database };
}

type CloudflareAnswer<T> = {
  success: boolean;
  errors?: { code?: number; message?: string }[];
  result?: T;
};

type HyperdriveConfig = {
  id: string;
  name: string;
  origin?: { host?: string; port?: number; database?: string; user?: string };
  caching?: { disabled?: boolean };
};

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

async function cloudflare<T>(
  fetcher: Fetch,
  token: string,
  method: string,
  url: string,
  body?: unknown,
): Promise<T> {
  const answer = await fetcher(url, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let parsed: CloudflareAnswer<T>;
  try {
    parsed = (await answer.json()) as CloudflareAnswer<T>;
  } catch {
    throw new DeployError(`Cloudflare answered ${method} ${url} with ${answer.status}, not JSON.`);
  }
  if (!answer.ok || !parsed.success || parsed.result === undefined) {
    const why = (parsed.errors ?? [])
      .map((e) => `${e.code ?? "?"} ${e.message ?? ""}`.trim())
      .join("; ");
    const hint =
      answer.status === 403 || answer.status === 401
        ? " The API token may lack Hyperdrive Edit, or CLOUDFLARE_ACCOUNT_ID may be wrong."
        : "";
    throw new DeployError(
      `Cloudflare refused ${method} ${url} (${answer.status}): ${why || "no reason given"}.${hint}`,
    );
  }
  return parsed.result;
}

/** The two logins a Hyperdrive config may sign in as. */
export type HyperdriveLogin = "hq_access" | "hq_guest";

type EnsureOptions = {
  fetcher: Fetch;
  token: string;
  accountId: string;
  origin: Origin;
  say: (line: string) => void;
  target?: Target;
};

/**
 * Makes the Hyperdrive config "hq-access", or puts it right: the direct database address,
 * signed in as hq_access, caching off. Caching is off because Live asks every second and must
 * see new steps, and because a cached answer is not a question the database's seal was asked.
 * Read back afterwards, so a change Cloudflare ignored stops the deploy. Answers the id.
 */
export async function ensureHyperdrive(
  options: EnsureOptions & { accessPassword: string },
): Promise<string> {
  return ensureConfig(options, "hq_access", options.accessPassword);
}

/**
 * Makes the Hyperdrive config "hq-guest" ("hq-guest-staging" on staging), or puts it right:
 * the same direct address, signed in as hq_guest, caching off. Only the share link's two
 * calls use it (binding HYPERDRIVE_GUEST). Caching is off for a further reason here: a cached
 * read could hand one link's answer to another request. Read back like the first. Answers the id.
 */
export async function ensureGuestHyperdrive(
  options: EnsureOptions & { guestPassword: string },
): Promise<string> {
  return ensureConfig(options, "hq_guest", options.guestPassword);
}

async function ensureConfig(
  options: EnsureOptions,
  login: HyperdriveLogin,
  password: string,
): Promise<string> {
  const { fetcher, token, accountId, origin, say } = options;
  const target = options.target ?? PRODUCTION;
  const hyperdriveName = login === "hq_guest" ? target.guestHyperdrive : target.hyperdrive;
  if (!/^[0-9a-f]{32}$/.test(accountId)) {
    throw new DeployError(
      "CLOUDFLARE_ACCOUNT_ID must be 32 small hex letters, as the dashboard shows it.",
    );
  }
  const base = `https://api.cloudflare.com/client/v4/accounts/${accountId}/hyperdrive/configs`;
  const body = {
    name: hyperdriveName,
    origin: {
      scheme: "postgres",
      host: origin.host,
      port: origin.port,
      database: origin.database,
      user: login,
      password,
    },
    caching: { disabled: true },
  };
  const all = await cloudflare<HyperdriveConfig[]>(fetcher, token, "GET", base);
  const found = all.filter((c) => c.name === hyperdriveName);
  if (found.length > 1) {
    throw new DeployError(
      `There are ${found.length} Hyperdrive configs named ${hyperdriveName}. Delete all but one.`,
    );
  }
  let id: string;
  if (found[0]) {
    id = found[0].id;
    await cloudflare(fetcher, token, "PUT", `${base}/${id}`, body);
    say(`hyperdrive: ${hyperdriveName} (${id}) put right`);
  } else {
    id = (await cloudflare<HyperdriveConfig>(fetcher, token, "POST", base, body)).id;
    say(`hyperdrive: ${hyperdriveName} (${id}) made`);
  }
  if (!/^[0-9a-f]{32}$/.test(id))
    throw new DeployError(`Cloudflare gave a Hyperdrive id that is not plain: ${id}`);
  const now = await cloudflare<HyperdriveConfig>(fetcher, token, "GET", `${base}/${id}`);
  const wrong: string[] = [];
  if (now.caching?.disabled !== true) wrong.push("caching is not off");
  if (now.origin?.user !== login) wrong.push(`it signs in as ${now.origin?.user ?? "nobody"}`);
  if (now.origin?.host !== origin.host) wrong.push("it points at another host");
  if (now.origin?.database !== origin.database) wrong.push("it names another database");
  if (wrong.length > 0) {
    throw new DeployError(
      `The Hyperdrive config ${id} is not as it was asked to be: ${wrong.join(", ")}.`,
    );
  }
  say(`hyperdrive: ${origin.host}/${origin.database} as ${login}, caching off`);
  return id;
}

/**
 * The Worker's settings as the deploy will hand them over, checked the way the Worker checks
 * them (services/access/src/settings.ts). So a setting the Worker would refuse stops the deploy
 * here, before anything is sent. Answers the two Access values in the form the Worker keeps.
 */
export function checkWorkerSettings(env: NodeJS.ProcessEnv): {
  teamDomain: string;
  audience: string;
  robotClientId: string;
  robotPersonEmail: string;
} {
  try {
    const settings = readSettings({
      HQ_ENV: "production",
      CF_ACCESS_TEAM_DOMAIN: env.CF_ACCESS_TEAM_DOMAIN,
      CF_ACCESS_AUD: env.CF_ACCESS_AUD,
      HQ_ROBOT_ACCESS_CLIENT_ID: env.HQ_ROBOT_ACCESS_CLIENT_ID,
      HQ_ROBOT_PERSON_EMAIL: env.HQ_ROBOT_PERSON_EMAIL,
    });
    if (!settings.access) throw new DeployError("Cloudflare Access is not configured.");
    return {
      teamDomain: settings.access.teamDomain,
      audience: settings.access.audience,
      // Empty when the robot's way in is off (one of the two is not set).
      robotClientId: settings.robot?.clientId ?? "",
      robotPersonEmail: settings.robot?.personEmail ?? "",
    };
  } catch (cause) {
    if (cause instanceof SettingsError)
      throw new DeployError(`The Worker would not start: ${cause.message}`);
    throw cause;
  }
}

/** Replaces `from` by `to` in `text`, and stops unless `from` is there exactly once. */
function once(text: string, from: string, to: string): string {
  const parts = text.split(from);
  if (parts.length !== 2) {
    throw new DeployError(
      `services/access/wrangler.jsonc should hold ${from} once, not ${parts.length - 1} times.`,
    );
  }
  return parts.join(to);
}

/** Where the section "env" starts in services/access/wrangler.jsonc: it is the last key. */
const ENV_SECTION = '\n  "env": {';

/** A Hyperdrive binding with the placeholder id, as services/access/wrangler.jsonc writes it. */
function placeholderBinding(binding: string): string {
  return `{ "binding": "${binding}", "id": "${PLACEHOLDER_ID}" }`;
}

/**
 * services/access/wrangler.jsonc with the two Hyperdrive ids (HYPERDRIVE, as hq_access, and
 * HYPERDRIVE_GUEST, as hq_guest) and the Access values (and the robot's two) filled in. The text is
 * changed in exact places, so the comments stay and nothing else moves.
 * The file has the production settings first and the section "env" (staging) last: a staging
 * deploy fills in the places inside "env", a production deploy the places before it, and the
 * other part keeps its placeholders.
 */
export function deployConfig(
  template: string,
  values: {
    hyperdriveId: string;
    guestHyperdriveId: string;
    teamDomain: string;
    audience: string;
    robotClientId?: string;
    robotPersonEmail?: string;
  },
  target: Target = PRODUCTION,
): string {
  const at = template.indexOf(ENV_SECTION);
  if (target.wranglerEnv !== null && at < 0) {
    throw new DeployError(
      `services/access/wrangler.jsonc has no section "env" for ${target.wranglerEnv}.`,
    );
  }
  const split = at < 0 ? template.length : at;
  const head = template.slice(0, split);
  const tail = template.slice(split);
  const fill = (part: string) => {
    let text = once(
      part,
      placeholderBinding("HYPERDRIVE"),
      `{ "binding": "HYPERDRIVE", "id": ${JSON.stringify(values.hyperdriveId)} }`,
    );
    text = once(
      text,
      placeholderBinding("HYPERDRIVE_GUEST"),
      `{ "binding": "HYPERDRIVE_GUEST", "id": ${JSON.stringify(values.guestHyperdriveId)} }`,
    );
    text = once(
      text,
      `"CF_ACCESS_TEAM_DOMAIN": ""`,
      `"CF_ACCESS_TEAM_DOMAIN": ${JSON.stringify(values.teamDomain)}`,
    );
    text = once(text, `"CF_ACCESS_AUD": ""`, `"CF_ACCESS_AUD": ${JSON.stringify(values.audience)}`);
    if (values.robotClientId !== undefined) {
      text = once(
        text,
        `"HQ_ROBOT_ACCESS_CLIENT_ID": ""`,
        `"HQ_ROBOT_ACCESS_CLIENT_ID": ${JSON.stringify(values.robotClientId)}`,
      );
    }
    if (values.robotPersonEmail !== undefined) {
      text = once(
        text,
        `"HQ_ROBOT_PERSON_EMAIL": ""`,
        `"HQ_ROBOT_PERSON_EMAIL": ${JSON.stringify(values.robotPersonEmail)}`,
      );
    }
    return text;
  };
  const text = target.wranglerEnv === null ? fill(head) + tail : head + fill(tail);
  if (text.includes('DEV_SIGN_IN_EMAIL":')) {
    throw new DeployError("services/access/wrangler.jsonc sets DEV_SIGN_IN_EMAIL. It must not.");
  }
  return text;
}

/**
 * After the deploy: a request without a sign-in must be sent to Cloudflare Access, not answered
 * by the HQ. A 200 means the HQ is open to anyone who knows the address, which stops the
 * workflow with a red mark. A new address can take a minute to answer, so it asks a few times.
 */
export async function checkAccessInFront(options: {
  fetcher: Fetch;
  teamDomain: string;
  say: (line: string) => void;
  tries?: number;
  waitMs?: number;
  target?: Target;
}): Promise<void> {
  const { fetcher, teamDomain, say } = options;
  const host = (options.target ?? PRODUCTION).host;
  const tries = options.tries ?? 10;
  let last = "no answer";
  for (let n = 1; n <= tries; n++) {
    try {
      const answer = await fetcher(`https://${host}/`, {
        redirect: "manual",
        headers: { accept: "text/html" },
      });
      const to = answer.headers.get("location") ?? "";
      if (answer.status === 200) {
        throw new DeployError(
          `https://${host} answered without a sign-in. Cloudflare Access is not in front of ` +
            `it. Set up the Access application now (docs/deploy.md, ${(options.target ?? PRODUCTION).name === "staging" ? "Staging, step S4" : "step 7"}).`,
        );
      }
      if (answer.status >= 300 && answer.status < 400) {
        let where: URL | null = null;
        try {
          where = new URL(to, `https://${host}`);
        } catch {}
        const toAccess =
          where !== null &&
          (where.hostname === teamDomain ||
            (where.hostname === host && where.pathname.startsWith("/cdn-cgi/access/")));
        if (toAccess) {
          say(`access: https://${host} sends people without a sign-in to Cloudflare Access`);
          return;
        }
      }
      last = `${answer.status}${to ? ` to ${to.split("?")[0]}` : ""}`;
    } catch (cause) {
      if (cause instanceof DeployError) throw cause;
      last = cause instanceof Error ? cause.message : String(cause);
    }
    if (n < tries) await new Promise((r) => setTimeout(r, options.waitMs ?? 15_000));
  }
  throw new DeployError(
    `https://${host} did not send a request without a sign-in to Cloudflare Access (last: ${last}).`,
  );
}

/** The R2 bucket of kept files, in the EU jurisdiction (docs/deploy.md, step 8). */
export const R2_BUCKET = "hq-files";
/** Where the container finds the system's CA certificates (Debian, infra/record/Dockerfile). */
export const CONTAINER_CA_FILE = "/etc/ssl/certs/ca-certificates.crt";

/**
 * The record service's database address: the direct address, signed in as hq_record. Only
 * the host, port and database are kept from DATABASE_URL. Its other settings are dropped:
 * Neon's "channel_binding" is one the runner's driver (asyncpg) does not know, and would send
 * to the database as a server setting, which refuses it. TLS is set here instead, with the
 * server's name and certificate checked against the container's CA certificates.
 */
export function recordDatabaseUrl(ownerUrl: string, password: string): string {
  const origin = directOrigin(ownerUrl);
  const u = new URL(`postgresql://${origin.host}`);
  u.port = origin.port === 5432 ? "" : String(origin.port);
  u.pathname = `/${encodeURIComponent(origin.database)}`;
  u.username = "hq_record";
  u.password = encodeURIComponent(password);
  u.searchParams.set("sslmode", "verify-full");
  u.searchParams.set("sslrootcert", CONTAINER_CA_FILE);
  return u.toString();
}

/**
 * The four secrets of the Worker hq-record, which it hands to the runner when it starts the
 * container (infra/record/keep.ts). Checked here the way the runner checks them
 * (services/record/src/record_service/settings.py), so a wrong paste stops the deploy instead
 * of a runner that never starts.
 */
export function recordSecrets(env: NodeJS.ProcessEnv): Record<string, string> {
  const need = (name: string) => {
    const value = env[name]?.trim();
    if (!value) throw new DeployError(`${name} is not set.`);
    return value;
  };
  const account = need("CLOUDFLARE_ACCOUNT_ID");
  if (!/^[0-9a-f]{32}$/.test(account)) {
    throw new DeployError("CLOUDFLARE_ACCOUNT_ID must be 32 small hex letters (step 2).");
  }
  const keyId = need("R2_ACCESS_KEY_ID");
  if (!/^[0-9a-f]{32}$/.test(keyId)) {
    throw new DeployError("R2_ACCESS_KEY_ID must be 32 small hex letters (step 9).");
  }
  const secret = need("R2_SECRET_ACCESS_KEY");
  if (!/^[0-9a-f]{64}$/.test(secret)) {
    throw new DeployError("R2_SECRET_ACCESS_KEY must be 64 small hex letters (step 9).");
  }
  return {
    RECORD_DATABASE_URL: recordDatabaseUrl(need("DATABASE_URL"), need("HQ_RECORD_DB_PASSWORD")),
    R2_ENDPOINT: `https://${account}.eu.r2.cloudflarestorage.com`,
    R2_ACCESS_KEY_ID: keyId,
    R2_SECRET_ACCESS_KEY: secret,
  };
}

/**
 * The worker loop's database address: the direct address, signed in as hq_access (the login the
 * HQ's own API uses, never the owner). Same shape as recordDatabaseUrl: only host, port and
 * database are kept, and TLS is checked against the container's CA certificates. The image of
 * infra/work/Dockerfile installs ca-certificates, so CONTAINER_CA_FILE is there.
 */
export function accessDatabaseUrl(ownerUrl: string, password: string): string {
  const origin = directOrigin(ownerUrl);
  const u = new URL(`postgresql://${origin.host}`);
  u.port = origin.port === 5432 ? "" : String(origin.port);
  u.pathname = `/${encodeURIComponent(origin.database)}`;
  u.username = "hq_access";
  u.password = encodeURIComponent(password);
  u.searchParams.set("sslmode", "verify-full");
  u.searchParams.set("sslrootcert", CONTAINER_CA_FILE);
  return u.toString();
}

/**
 * The secrets of the Worker hq-work, which it hands to the loop when it starts the container
 * (infra/work/keep.ts, LOOP_SETTINGS). ACCESS_DATABASE_URL and ANTHROPIC_API_KEY are needed.
 *
 * HQ_SERPER_KEY is different. The owner may have set it by hand on hq-work in Cloudflare, and
 * "wrangler deploy --secrets-file" keeps every secret that is not in the file. So it goes into
 * the file only when GitHub gives a real value. An empty or unset one is left out of the file
 * entirely, never written as "", so the value in Cloudflare stays.
 */
export function workSecrets(env: NodeJS.ProcessEnv): Record<string, string> {
  const need = (name: string) => {
    const value = env[name]?.trim();
    if (!value) throw new DeployError(`${name} is not set.`);
    return value;
  };
  const anthropic = need("ANTHROPIC_API_KEY");
  if (!anthropic.startsWith("sk-ant-")) {
    throw new DeployError("ANTHROPIC_API_KEY must start with sk-ant- (step 5).");
  }
  const secrets: Record<string, string> = {
    ACCESS_DATABASE_URL: accessDatabaseUrl(need("DATABASE_URL"), need("HQ_ACCESS_DB_PASSWORD")),
    ANTHROPIC_API_KEY: anthropic,
  };
  const serper = env.HQ_SERPER_KEY?.trim() ?? "";
  if (serper !== "") {
    if (!/^[\x21-\x7e]+$/.test(serper)) {
      throw new DeployError(
        "HQ_SERPER_KEY has a space or a character that is not plain ASCII. Paste the key again.",
      );
    }
    secrets.HQ_SERPER_KEY = serper;
  }
  // Thread J (10 Dec 2026): the loop's own way into R2, the key fallback of the file gate. The same key as the file
  // reader's (step 9). Only when GitHub gives both values; checked as recordSecrets checks them.
  const keyId = env.R2_ACCESS_KEY_ID?.trim() ?? "";
  const keySecret = env.R2_SECRET_ACCESS_KEY?.trim() ?? "";
  if (keyId !== "" || keySecret !== "") {
    const account = need("CLOUDFLARE_ACCOUNT_ID");
    if (!/^[0-9a-f]{32}$/.test(account)) {
      throw new DeployError("CLOUDFLARE_ACCOUNT_ID must be 32 small hex letters (step 2).");
    }
    if (!/^[0-9a-f]{32}$/.test(keyId)) {
      throw new DeployError("R2_ACCESS_KEY_ID must be 32 small hex letters (step 9).");
    }
    if (!/^[0-9a-f]{64}$/.test(keySecret)) {
      throw new DeployError("R2_SECRET_ACCESS_KEY must be 64 small hex letters (step 9).");
    }
    secrets.R2_ENDPOINT = `https://${account}.eu.r2.cloudflarestorage.com`;
    secrets.R2_ACCESS_KEY_ID = keyId;
    secrets.R2_SECRET_ACCESS_KEY = keySecret;
  }
  return secrets;
}

/**
 * The secrets of the Worker hq-access itself (the deploy's "Deploy the Worker" step), each only when GitHub
 * gives a real value: HQ_SERPER_KEY, and the mail sender's MAIL_API_KEY and MAIL_FROM (task C2.1). A name left
 * out stays as it is in Cloudflare (wrangler keeps secrets that are not in the file), never written as "".
 * The mail pair goes together: one without the other stops the deploy. A key with a space or a sign that is
 * not plain ASCII stops it too. Messages name the setting and never its value.
 */
export function workerSecrets(env: NodeJS.ProcessEnv): Record<string, string> {
  const secrets: Record<string, string> = {};
  const plain = (name: string) => {
    const value = env[name]?.trim() ?? "";
    if (value === "") return "";
    if (!/^[\x21-\x7e]+$/.test(value)) {
      throw new DeployError(
        `${name} has a space or a character that is not plain ASCII. Paste the key again.`,
      );
    }
    return value;
  };
  const serper = plain("HQ_SERPER_KEY");
  if (serper !== "") secrets.HQ_SERPER_KEY = serper;
  const key = plain("MAIL_API_KEY");
  // The sending address may hold spaces ("newworker <davet@ornek.example>"), but no line break.
  const from = env.MAIL_FROM?.trim() ?? "";
  if (/[\r\n]/.test(from)) {
    throw new DeployError("MAIL_FROM holds a line break. Paste the address again.");
  }
  if (key !== "" && from === "") {
    throw new DeployError("MAIL_API_KEY is set but MAIL_FROM is not. Set both, or neither.");
  }
  if (key === "" && from !== "") {
    throw new DeployError("MAIL_FROM is set but MAIL_API_KEY is not. Set both, or neither.");
  }
  if (key !== "") {
    secrets.MAIL_API_KEY = key;
    secrets.MAIL_FROM = from;
  }
  return secrets;
}
