// The settings, and every reason the service refuses to start.

import { describe, expect, it } from "vitest";
import { readSettings, SettingsError } from "../src/settings.js";

const ACCESS = { CF_ACCESS_TEAM_DOMAIN: "ornek.cloudflareaccess.com", CF_ACCESS_AUD: "ornek-aud" };

describe("settings", () => {
  it("no settings at all: development, no Cloudflare, no dev sign-in", () => {
    expect(readSettings({})).toEqual({ env: "development", access: null, devSignInEmail: null });
  });

  it("empty values count as not set, as in .env.example", () => {
    expect(
      readSettings({
        HQ_ENV: "",
        CF_ACCESS_TEAM_DOMAIN: "",
        CF_ACCESS_AUD: " ",
        DEV_SIGN_IN_EMAIL: "",
      }),
    ).toEqual({ env: "development", access: null, devSignInEmail: null });
  });

  it("a laptop: the dev e-mail in its one form, A to Z in small letters only", () => {
    expect(readSettings({ DEV_SIGN_IN_EMAIL: " Ornek@Example.com " }).devSignInEmail).toBe(
      "ornek@example.com",
    );
    expect(readSettings({ DEV_SIGN_IN_EMAIL: "ÖRNEK@EXAMPLE.COM" }).devSignInEmail).toBe(
      "Örnek@example.com",
    );
  });

  it("production with Cloudflare Access: issuer and key address from the team domain", () => {
    expect(readSettings({ HQ_ENV: "production", ...ACCESS })).toEqual({
      env: "production",
      devSignInEmail: null,
      access: {
        teamDomain: "ornek.cloudflareaccess.com",
        issuer: "https://ornek.cloudflareaccess.com",
        certsUrl: "https://ornek.cloudflareaccess.com/cdn-cgi/access/certs",
        audience: "ornek-aud",
      },
    });
  });

  it("a team domain written as an address is taken as its host", () => {
    const s = readSettings({
      HQ_ENV: "production",
      ...ACCESS,
      CF_ACCESS_TEAM_DOMAIN: "https://Ornek.cloudflareaccess.com/",
    });
    expect(s.access?.issuer).toBe("https://ornek.cloudflareaccess.com");
  });

  it.each([
    [
      { HQ_ENV: "production", DEV_SIGN_IN_EMAIL: "ornek@example.com", ...ACCESS },
      /DEV_SIGN_IN_EMAIL is set and HQ_ENV is production/,
    ],
    [
      { HQ_ENV: "production", DEV_SIGN_IN_EMAIL: "ornek@example.com" },
      /DEV_SIGN_IN_EMAIL is set and HQ_ENV is production/,
    ],
    [{ DEV_SIGN_IN_EMAIL: "ornek@example.com", ...ACCESS }, /together with CF_ACCESS_TEAM_DOMAIN/],
    [
      {
        DEV_SIGN_IN_EMAIL: "ornek@example.com",
        CF_ACCESS_TEAM_DOMAIN: ACCESS.CF_ACCESS_TEAM_DOMAIN,
      },
      /together with CF_ACCESS_TEAM_DOMAIN/,
    ],
    [{ HQ_ENV: "staging" }, /HQ_ENV is "staging"/],
    [{ HQ_ENV: "Production", ...ACCESS }, /HQ_ENV is "Production"/],
    [ACCESS, /CF_ACCESS_TEAM_DOMAIN or CF_ACCESS_AUD is set and HQ_ENV is "development"/],
    [
      { HQ_ENV: "development", ...ACCESS },
      /CF_ACCESS_TEAM_DOMAIN or CF_ACCESS_AUD is set and HQ_ENV is "development"/,
    ],
    [{ CF_ACCESS_AUD: "ornek-aud" }, /CF_ACCESS_TEAM_DOMAIN or CF_ACCESS_AUD is set/],
    [
      { CF_ACCESS_TEAM_DOMAIN: ACCESS.CF_ACCESS_TEAM_DOMAIN },
      /CF_ACCESS_TEAM_DOMAIN or CF_ACCESS_AUD/,
    ],
    [
      { HQ_ENV: "production", CF_ACCESS_TEAM_DOMAIN: ACCESS.CF_ACCESS_TEAM_DOMAIN },
      /both CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD/,
    ],
    [
      { HQ_ENV: "production", CF_ACCESS_AUD: "ornek-aud" },
      /both CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD/,
    ],
    [{ HQ_ENV: "production" }, /Cloudflare Access is not configured/],
    [
      { HQ_ENV: "production", ...ACCESS, CF_ACCESS_TEAM_DOMAIN: "ornek.example.com/evil?x=" },
      /plain address/,
    ],
    [{ DEV_SIGN_IN_EMAIL: "not an address" }, /does not look like an e-mail/],
    [{ DEV_SIGN_IN_EMAIL: "ornek\tx@example.com" }, /does not look like an e-mail/],
    [{ DEV_SIGN_IN_EMAIL: "ornek@exa mple.com" }, /does not look like an e-mail/],
  ])("refuses %o", (env, words) => {
    expect(() => readSettings(env)).toThrow(SettingsError);
    expect(() => readSettings(env)).toThrow(words);
  });
});
