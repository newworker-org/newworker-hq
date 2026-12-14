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

  it("an e-mail that is not one stops the start", () => {
    expect(() =>
      readSettings({ ...PROD, ...ROBOT, HQ_ROBOT_PERSON_EMAIL: "not an address" }),
    ).toThrow(SettingsError);
  });
});
