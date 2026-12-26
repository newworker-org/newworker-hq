// The access service's settings, read from the environment once, at start.
// It takes a plain map of names to values, so a Worker can hand in its own bindings.
// Nothing here may import a Node module: src/app.ts imports it.
//
// What "production" means: HQ_ENV=production. Nothing else turns it on, and nothing turns it
// off. The service refuses to start when:
//   - HQ_ENV is set to anything but "development" or "production"
//   - DEV_SIGN_IN_EMAIL is set and HQ_ENV is "production"
//   - DEV_SIGN_IN_EMAIL is set together with CF_ACCESS_TEAM_DOMAIN (Cloudflare is in front, so
//     this is not a laptop, whatever HQ_ENV says)
//   - CF_ACCESS_TEAM_DOMAIN or CF_ACCESS_AUD is set and HQ_ENV is not "production": Cloudflare
//     Access is only ever in front of production, and production must be said out loud
//   - only one of CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD is set
//   - HQ_ENV is "production" and Cloudflare Access is not configured, unless HQ_OUR_SIDE says "closed"
//   - HQ_OUR_SIDE is set to anything but "closed", or together with Cloudflare Access
//   - HQ_ADDRESS is not a plain https address
//   - DEV_SIGN_IN_EMAIL is not an address in its one form (see src/email.ts)
//   - HQ_ROBOT_PERSON_EMAIL is set with HQ_ROBOT_ACCESS_CLIENT_ID and is not an address
//   - HQ_SETUP_ROBOT is set to anything but "on", or together with HQ_ROBOT_ACCESS_CLIENT_ID: an HQ has one robot
// The robot's two settings are both optional: with one missing, the robot's way in is off. The test copy has
// HQ_SETUP_ROBOT in the place of the client id.
// So Cloudflare Access is configured exactly when HQ_ENV is "production". The one exception is the test copy, which starts
// without it when HQ_OUR_SIDE is "closed": every call of our own side then answers 401, and only the customer's door,
// which has its own sign-in, lets anybody in.

import { normalEmail } from "./email.js";

export type Env = Readonly<Record<string, string | undefined>>;

export type AccessSettings = {
  /** The team's address without "https://", like ornek.cloudflareaccess.com. */
  teamDomain: string;
  /** What the token's "iss" must say. */
  issuer: string;
  /** Where the team's public keys are. */
  certsUrl: string;
  /** The Access application's audience tag. The token's "aud" must hold it. */
  audience: string;
};

/** The robot: a Cloudflare Access service token that comes in as one person. */
export type RobotSettings = {
  /**
   * The live HQ's robot (scripts/live-look.ts): its service token's client id, the "common_name" its Access token
   * carries. Not a secret. It only reads. Null for the set-up robot of the test copy (HQ_SETUP_ROBOT): any service token
   * its own Cloudflare account let through, which may also hand in files and start work (auth/sign-in.ts).
   */
  clientId: string | null;
  /** The person the robot acts as, in its one form (src/email.ts). */
  personEmail: string;
};

export type Settings = {
  env: "development" | "production";
  /** Null when Cloudflare Access is not configured (on a laptop). */
  access: AccessSettings | null;
  /** Signs every request in as this person. Only on a laptop. In its one form (src/email.ts). */
  devSignInEmail: string | null;
  /** Null (the robot's way in is off) unless both HQ_ROBOT_ACCESS_CLIENT_ID and HQ_ROBOT_PERSON_EMAIL are set. */
  robot: RobotSettings | null;
  /**
   * The address people open, like https://app.ornek.example, where the service cannot see it itself: the Worker in front
   * of a container asks it over http. Links in mails begin with it. Not set: the address the request came to.
   */
  address?: string;
};

/** The service must not start with these settings. The message says why, in plain words. */
export class SettingsError extends Error {
  override name = "SettingsError";
}

const HOSTNAME =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** An empty value counts as not set: .env.example lists names with nothing after "=". */
function value(env: Env, name: string): string | null {
  const v = env[name]?.trim();
  return v ? v : null;
}

export function readSettings(env: Env): Settings {
  const hqEnv = value(env, "HQ_ENV") ?? "development";
  if (hqEnv !== "development" && hqEnv !== "production") {
    throw new SettingsError(
      `HQ_ENV is "${hqEnv}". It must be "development" or "production", or not set (development).`,
    );
  }

  const teamDomainGiven = value(env, "CF_ACCESS_TEAM_DOMAIN");
  const audience = value(env, "CF_ACCESS_AUD");
  const devEmail = value(env, "DEV_SIGN_IN_EMAIL");

  if (devEmail && hqEnv === "production") {
    throw new SettingsError(
      "DEV_SIGN_IN_EMAIL is set and HQ_ENV is production. In production every request must be " +
        "signed in by Cloudflare Access. Remove DEV_SIGN_IN_EMAIL.",
    );
  }
  if (devEmail && teamDomainGiven) {
    throw new SettingsError(
      "DEV_SIGN_IN_EMAIL is set together with CF_ACCESS_TEAM_DOMAIN. With Cloudflare Access in " +
        "front this is not a laptop. Remove DEV_SIGN_IN_EMAIL.",
    );
  }
  if ((teamDomainGiven || audience) && hqEnv !== "production") {
    throw new SettingsError(
      `CF_ACCESS_TEAM_DOMAIN or CF_ACCESS_AUD is set and HQ_ENV is "${hqEnv}". Cloudflare Access ` +
        "stands only in front of production: set HQ_ENV=production, or remove both.",
    );
  }
  if (Boolean(teamDomainGiven) !== Boolean(audience)) {
    throw new SettingsError(
      "Set both CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD, or neither. One without the other " +
        "cannot check a Cloudflare Access token.",
    );
  }
  const ourSide = value(env, "HQ_OUR_SIDE");
  if (ourSide !== null && (ourSide !== "closed" || teamDomainGiven)) {
    throw new SettingsError(
      'HQ_OUR_SIDE is "closed" or not set, and never beside CF_ACCESS_TEAM_DOMAIN. It is only for the test copy.',
    );
  }
  if (hqEnv === "production" && !teamDomainGiven && ourSide === null) {
    throw new SettingsError(
      "HQ_ENV is production and Cloudflare Access is not configured. Set CF_ACCESS_TEAM_DOMAIN " +
        "and CF_ACCESS_AUD.",
    );
  }
  const address = value(env, "HQ_ADDRESS");
  if (address !== null && !(address.startsWith("https://") && HOSTNAME.test(address.slice(8)))) {
    throw new SettingsError("HQ_ADDRESS must be a plain address like https://app.ornek.example.");
  }

  let access: AccessSettings | null = null;
  if (teamDomainGiven && audience) {
    const teamDomain = teamDomainGiven
      .toLowerCase()
      .replace(/^https:\/\//, "")
      .replace(/\/+$/, "");
    if (!HOSTNAME.test(teamDomain)) {
      throw new SettingsError(
        `CF_ACCESS_TEAM_DOMAIN must be a plain address like ornek.cloudflareaccess.com.`,
      );
    }
    access = {
      teamDomain,
      issuer: `https://${teamDomain}`,
      certsUrl: `https://${teamDomain}/cdn-cgi/access/certs`,
      audience,
    };
  }

  let devSignInEmail: string | null = null;
  if (devEmail) {
    devSignInEmail = normalEmail(devEmail);
    if (devSignInEmail === null || !EMAIL.test(devSignInEmail)) {
      throw new SettingsError(
        "DEV_SIGN_IN_EMAIL does not look like an e-mail address, or holds a space, a tab or a line break.",
      );
    }
  }

  // The robot's way in: both values, or it is off. It needs Cloudflare Access, which is where
  // the service token comes from, so on a laptop it is off whatever is set.
  let robot: RobotSettings | null = null;
  const robotId = value(env, "HQ_ROBOT_ACCESS_CLIENT_ID");
  const robotEmail = value(env, "HQ_ROBOT_PERSON_EMAIL");
  const setUp = value(env, "HQ_SETUP_ROBOT");
  if (setUp !== null && (setUp !== "on" || robotId)) {
    throw new SettingsError(
      'HQ_SETUP_ROBOT is "on" or not set, and never beside HQ_ROBOT_ACCESS_CLIENT_ID. It is only for the test copy.',
    );
  }
  if ((robotId || setUp) && robotEmail && access) {
    const personEmail = normalEmail(robotEmail);
    if (personEmail === null || !EMAIL.test(personEmail)) {
      throw new SettingsError(
        "HQ_ROBOT_PERSON_EMAIL does not look like an e-mail address, or holds a space, a tab or a line break.",
      );
    }
    robot = { clientId: robotId, personEmail };
  }

  return { env: hqEnv, access, devSignInEmail, robot, ...(address === null ? {} : { address }) };
}

/** The fake key that .env.example holds. It is taken as no key, so a copied file calls nothing. */
export const EXAMPLE_ANTHROPIC_KEY = "sk-ant-ornek-not-a-real-key";

export type ModelSettings = {
  /** The Claude API key. Null when it is not set, or is still the example's fake one. */
  anthropicApiKey: string | null;
  /** Why there is no key, in plain words, when there is none. */
  missing: string | null;
};

/** The names the key may be under, in the order they are read. */
export const MODEL_KEY_NAMES = ["ANTHROPIC_API_KEY", "HQ_MODEL_KEY"] as const;

/**
 * The settings of the model wrapper (src/model/). Kept apart from Settings, so the key is
 * never part of what the rest of the service is handed.
 *
 * The key is read from ANTHROPIC_API_KEY first, else from HQ_MODEL_KEY (the name the cloud
 * environment keeps it under). A name that is not set, or holds the fake value from
 * .env.example, counts as no key there, and the next name is read (call: a .env copied from
 * .env.example holds the fake value under the first name). A value with a space or a sign that is
 * not printable ASCII is refused, and the next name is not read: a key there was meant. No message
 * ever holds the key, nor any part of it.
 */
export function readModelSettings(env: Env): ModelSettings {
  const [first, second] = MODEL_KEY_NAMES;
  const fakes: string[] = [];
  for (const name of MODEL_KEY_NAMES) {
    const key = value(env, name);
    if (key === null) continue;
    // Printable ASCII and no space, as every real key is. Anything else could break a header,
    // and an error about a broken header may carry the key into a log or a step.
    if (!/^[!-~]+$/.test(key)) {
      return {
        anthropicApiKey: null,
        missing: `${name} holds a space, a line break or a sign that is not printable ASCII.`,
      };
    }
    if (key === EXAMPLE_ANTHROPIC_KEY) {
      fakes.push(name);
      continue;
    }
    return { anthropicApiKey: key, missing: null };
  }
  if (fakes.length === 0) {
    return { anthropicApiKey: null, missing: `Neither ${first} nor ${second} is set.` };
  }
  const which = fakes.join(" and ");
  const rest = fakes.length === 1 ? ` and ${fakes[0] === first ? second : first} is not set` : "";
  return {
    anthropicApiKey: null,
    missing: `${which} ${fakes.length === 1 ? "is" : "are"} still the fake value from .env.example${rest}.`,
  };
}

/** The fake sending key that .env.example holds. It is taken as no key, so a copied file sends nothing. */
export const EXAMPLE_MAIL_KEY = "re_ornek_not_a_real_key";

export type MailSettings = {
  /** The mail provider's key. Null when it is not set, is the example's fake one, or is not plain. */
  apiKey: string | null;
  /** The sending address, like "newworker <davet@ornek.example>". Null when not set. */
  from: string | null;
  /** Why mail is held, in plain words, when it is. Never the key. */
  missing: string | null;
  /** MAIL_URL: the Worker in front sends instead (src/mail/worker.ts), and knows the sending address itself. */
  url?: string;
};

/**
 * The settings of the mail sender (src/mail/): MAIL_API_KEY and MAIL_FROM. Kept apart from Settings, so
 * the key is never part of what the rest of the service is handed. The service starts without them:
 * with no key or no address, mail is held (src/mail/index.ts). No message holds the key.
 */
export function readMailSettings(env: Env): MailSettings {
  const url = value(env, "MAIL_URL");
  if (url !== null) return { apiKey: null, from: null, missing: null, url };
  const key = value(env, "MAIL_API_KEY");
  const from = value(env, "MAIL_FROM");
  if (key === null) return { apiKey: null, from, missing: "no key" };
  if (key === EXAMPLE_MAIL_KEY) {
    return { apiKey: null, from, missing: "no key (still the fake value)" };
  }
  if (!/^[!-~]+$/.test(key)) {
    return { apiKey: null, from, missing: "no key (MAIL_API_KEY is not plain ASCII)" };
  }
  if (from === null || /[\r\n]/.test(from)) {
    return { apiKey: key, from: null, missing: "no sending address (MAIL_FROM)" };
  }
  return { apiKey: key, from, missing: null };
}

/**
 * HQ_TOTAL_NEEDED=on: this copy of HQ makes no paid call while the budget table has no total (events.md, "Money"). The
 * test copy sets it, so a copy that lost its limit spends nothing instead of everything. Only "on" or nothing: a word
 * that is not known must not read as off.
 */
export function readTotalNeeded(env: Env): boolean {
  const given = value(env, "HQ_TOTAL_NEEDED");
  if (given === null) return false;
  if (given !== "on") {
    throw new SettingsError('HQ_TOTAL_NEEDED must be "on", or not set.');
  }
  return true;
}
