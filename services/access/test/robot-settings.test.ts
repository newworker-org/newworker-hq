// The robot's two settings: both set (with Cloudflare Access) turns its way in on, anything else
// leaves it off.

import { describe, expect, it } from "vitest";
import { readSettings, SettingsError } from "../src/settings.js";

const PROD = {
  HQ_ENV: "production",
  CF_ACCESS_TEAM_DOMAIN: "ornek.cloudflareaccess.com",
  CF_ACCESS_AUD: "ornek-aud",
};
const ROBOT = {
  HQ_ROBOT_ACCESS_CLIENT_ID: "ornek-robot.access",
  HQ_ROBOT_PERSON_EMAIL: " Robot@Example.com ",
};

describe("the robot's settings", () => {
  it("both set: on, with the e-mail in its one form", () => {
    expect(readSettings({ ...PROD, ...ROBOT }).robot).toEqual({
      clientId: "ornek-robot.access",
      personEmail: "robot@example.com",
    });
  });

  it("one missing, or empty: off", () => {
    expect(readSettings({ ...PROD, HQ_ROBOT_ACCESS_CLIENT_ID: "x" }).robot).toBeNull();
    expect(readSettings({ ...PROD, HQ_ROBOT_PERSON_EMAIL: "robot@example.com" }).robot).toBeNull();
    expect(readSettings({ ...PROD, ...ROBOT, HQ_ROBOT_ACCESS_CLIENT_ID: "" }).robot).toBeNull();
    expect(readSettings(PROD).robot).toBeNull();
  });

  it("on a laptop, without Cloudflare Access: off", () => {
    expect(readSettings(ROBOT).robot).toBeNull();
  });

  it("the test copy's set-up robot has no client id: any service token let through is it", () => {
    const on = { ...PROD, HQ_SETUP_ROBOT: "on", HQ_ROBOT_PERSON_EMAIL: "kurulum@example.com" };
    expect(readSettings(on).robot).toEqual({ clientId: null, personEmail: "kurulum@example.com" });
    expect(readSettings({ ...on, HQ_ROBOT_PERSON_EMAIL: "" }).robot).toBeNull();
    // Beside the live HQ's robot, or with a word that is not "on", the service does not start.
    expect(() => readSettings({ ...PROD, ...ROBOT, HQ_SETUP_ROBOT: "on" })).toThrow(SettingsError);
    expect(() => readSettings({ ...on, HQ_SETUP_ROBOT: "yes" })).toThrow(SettingsError);
  });

  it("an e-mail that is not one stops the start", () => {
    expect(() =>
      readSettings({ ...PROD, ...ROBOT, HQ_ROBOT_PERSON_EMAIL: "not an address" }),
    ).toThrow(SettingsError);
  });
});
