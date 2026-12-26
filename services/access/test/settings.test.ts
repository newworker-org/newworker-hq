// The settings, and every reason the service refuses to start.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  EXAMPLE_ANTHROPIC_KEY,
  readModelSettings,
  readSettings,
  readTotalNeeded,
  SettingsError,
} from "../src/settings.js";

const ACCESS = { CF_ACCESS_TEAM_DOMAIN: "ornek.cloudflareaccess.com", CF_ACCESS_AUD: "ornek-aud" };

describe("settings", () => {
  it("no settings at all: development, no Cloudflare, no dev sign-in", () => {
    expect(readSettings({})).toEqual({
      env: "development",
      access: null,
      devSignInEmail: null,
      robot: null,
    });
  });

  it("empty values count as not set, as in .env.example", () => {
    expect(
      readSettings({
        HQ_ENV: "",
        CF_ACCESS_TEAM_DOMAIN: "",
        CF_ACCESS_AUD: " ",
        DEV_SIGN_IN_EMAIL: "",
      }),
    ).toEqual({ env: "development", access: null, devSignInEmail: null, robot: null });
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
      robot: null,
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

describe("the model wrapper's settings", () => {
  it("no key, an empty key, and the fake key from .env.example are all no key", () => {
    expect(readModelSettings({}).anthropicApiKey).toBeNull();
    expect(readModelSettings({ ANTHROPIC_API_KEY: "  " }).anthropicApiKey).toBeNull();
    const fake = readModelSettings({ ANTHROPIC_API_KEY: EXAMPLE_ANTHROPIC_KEY });
    expect(fake.anthropicApiKey).toBeNull();
    expect(fake.missing).toMatch(/fake value from \.env\.example/);
  });

  it(".env.example holds that fake key", () => {
    const example = readFileSync(join(import.meta.dirname, "..", "..", "..", ".env.example"));
    expect(example.toString("utf8")).toContain(`ANTHROPIC_API_KEY=${EXAMPLE_ANTHROPIC_KEY}\n`);
  });

  it("a key with a line break, a space or a sign that is not printable ASCII inside is no key", () => {
    for (const key of ["sk-ant-ORNEKSECRET\rabc", "sk-ant\nornek", "sk ant", "sk-ant-örnek"]) {
      const settings = readModelSettings({ ANTHROPIC_API_KEY: key });
      expect(settings.anthropicApiKey).toBeNull();
      expect(settings.missing).toMatch(/not printable ASCII/);
      // The reason never repeats the key.
      expect(settings.missing).not.toContain("ORNEKSECRET");
    }
  });

  describe("the key under either name (E7a)", () => {
    const SECRET = "sk-ant-ornek-ORNEKSECRET-1234";

    it("is read from HQ_MODEL_KEY when ANTHROPIC_API_KEY is missing or empty", () => {
      for (const env of [
        { HQ_MODEL_KEY: SECRET },
        { ANTHROPIC_API_KEY: " ", HQ_MODEL_KEY: SECRET },
      ]) {
        expect(readModelSettings(env)).toEqual({ anthropicApiKey: SECRET, missing: null });
      }
    });

    it("is read from HQ_MODEL_KEY when ANTHROPIC_API_KEY is the fake value a copied .env holds", () => {
      const settings = readModelSettings({
        ANTHROPIC_API_KEY: EXAMPLE_ANTHROPIC_KEY,
        HQ_MODEL_KEY: SECRET,
      });
      expect(settings).toEqual({ anthropicApiKey: SECRET, missing: null });
    });

    it("ANTHROPIC_API_KEY is read first", () => {
      const settings = readModelSettings({
        ANTHROPIC_API_KEY: "sk-ant-first",
        HQ_MODEL_KEY: SECRET,
      });
      expect(settings.anthropicApiKey).toBe("sk-ant-first");
    });

    it("HQ_MODEL_KEY with the fake value is refused, and the message names both", () => {
      const settings = readModelSettings({ HQ_MODEL_KEY: EXAMPLE_ANTHROPIC_KEY });
      expect(settings.anthropicApiKey).toBeNull();
      expect(settings.missing).toBe(
        "HQ_MODEL_KEY is still the fake value from .env.example and ANTHROPIC_API_KEY is not set.",
      );
      const both = readModelSettings({
        ANTHROPIC_API_KEY: EXAMPLE_ANTHROPIC_KEY,
        HQ_MODEL_KEY: EXAMPLE_ANTHROPIC_KEY,
      });
      expect(both.anthropicApiKey).toBeNull();
      expect(both.missing).toMatch(/ANTHROPIC_API_KEY and HQ_MODEL_KEY are still the fake value/);
    });

    it("with neither set, the message names both", () => {
      expect(readModelSettings({}).missing).toBe(
        "Neither ANTHROPIC_API_KEY nor HQ_MODEL_KEY is set.",
      );
    });

    it("HQ_MODEL_KEY gets the same checks, and no message holds any part of the key", () => {
      for (const key of ["sk-ant-ORNEKSECRET\rabc", "sk ant ORNEKSECRET", "sk-ant-ORNEKSECRET-ö"]) {
        const settings = readModelSettings({ HQ_MODEL_KEY: key });
        expect(settings.anthropicApiKey).toBeNull();
        expect(settings.missing).toMatch(/^HQ_MODEL_KEY holds .* not printable ASCII/);
        expect(settings.missing).not.toContain("ORNEKSECRET");
        expect(settings.missing).not.toContain("sk");
      }
    });

    it("a broken first key is refused, not passed over for the second", () => {
      const settings = readModelSettings({ ANTHROPIC_API_KEY: "sk ant", HQ_MODEL_KEY: SECRET });
      expect(settings.anthropicApiKey).toBeNull();
      expect(settings.missing).toMatch(/^ANTHROPIC_API_KEY holds/);
    });

    it(".env.example lists HQ_MODEL_KEY with the fake value", () => {
      const example = readFileSync(join(import.meta.dirname, "..", "..", "..", ".env.example"));
      expect(example.toString("utf8")).toContain(`\nHQ_MODEL_KEY=${EXAMPLE_ANTHROPIC_KEY}\n`);
    });
  });

  it("a key is taken as it is, without its outer spaces", () => {
    expect(readModelSettings({ ANTHROPIC_API_KEY: " ornek-key " })).toEqual({
      anthropicApiKey: "ornek-key",
      missing: null,
    });
  });
});

describe("HQ_TOTAL_NEEDED", () => {
  it("is off when it is not set, on when it says on, and nothing else", () => {
    expect(readTotalNeeded({})).toBe(false);
    expect(readTotalNeeded({ HQ_TOTAL_NEEDED: " " })).toBe(false);
    expect(readTotalNeeded({ HQ_TOTAL_NEEDED: "on" })).toBe(true);
    expect(() => readTotalNeeded({ HQ_TOTAL_NEEDED: "off" })).toThrow(/"on", or not set/);
    expect(() => readTotalNeeded({ HQ_TOTAL_NEEDED: "true" })).toThrow(SettingsError);
  });
});

describe("the test copy, whose own side of HQ is closed", () => {
  const closed = { HQ_ENV: "production", HQ_OUR_SIDE: "closed" };
  it("starts without Cloudflare Access, and only when it is said out loud", () => {
    expect(readSettings(closed)).toMatchObject({ env: "production", access: null, robot: null });
    expect(() => readSettings({ HQ_ENV: "production" })).toThrow(SettingsError);
    expect(() => readSettings({ ...closed, HQ_OUR_SIDE: "open" })).toThrow(SettingsError);
    expect(() =>
      readSettings({
        ...closed,
        CF_ACCESS_TEAM_DOMAIN: "ornek.cloudflareaccess.com",
        CF_ACCESS_AUD: "a",
      }),
    ).toThrow(SettingsError);
    expect(() => readSettings({ ...closed, DEV_SIGN_IN_EMAIL: "a@ornek.example" })).toThrow(
      SettingsError,
    );
  });
  it("knows the address people open, which must be a plain https one", () => {
    const address = "https://app.ornek.example";
    expect(readSettings({ ...closed, HQ_ADDRESS: address }).address).toBe(address);
    for (const wrong of ["http://app.ornek.example", `${address}/c`, "app.ornek.example"])
      expect(() => readSettings({ ...closed, HQ_ADDRESS: wrong })).toThrow(SettingsError);
  });
});
