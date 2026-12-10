// The robot's way in (a Cloudflare Access service token), against a real database: it reads as
// one person, it never writes, and it is off unless both settings are there.

import { apiError } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readSettings } from "../../src/settings.js";
import { AUD, accessKeyPair, TEAM } from "../support/platform.js";
import { addPerson, asOwner, harness } from "./support.js";

const CLIENT = "ornek-robot-client.access";
const settingsWith = (extra: Record<string, string>) =>
  readSettings({
    HQ_ENV: "production",
    CF_ACCESS_TEAM_DOMAIN: TEAM,
    CF_ACCESS_AUD: AUD,
    ...extra,
  });

let pair: Awaited<ReturnType<typeof accessKeyPair>>;
let on: ReturnType<typeof harness>;
let off: ReturnType<typeof harness>;
let robotEmail: string;

beforeAll(async () => {
  pair = await accessKeyPair();
  // One person row, shared by every harness: the harnesses use the same database.
  on = harness(
    settingsWith({ HQ_ROBOT_ACCESS_CLIENT_ID: CLIENT, HQ_ROBOT_PERSON_EMAIL: "x@example.com" }),
    {
      accessKeys: pair.keys,
    },
  );
  const person = await addPerson(on.data, { name: "Robot", role: "engineer" });
  robotEmail = person.email;
  await on.end();
  on = harness(
    settingsWith({ HQ_ROBOT_ACCESS_CLIENT_ID: CLIENT, HQ_ROBOT_PERSON_EMAIL: robotEmail }),
    { accessKeys: pair.keys },
  );
  off = harness(settingsWith({ HQ_ROBOT_ACCESS_CLIENT_ID: CLIENT }), { accessKeys: pair.keys });
});
afterAll(async () => {
  await Promise.all([on.end(), off.end()]);
});

const robotToken = (commonName = CLIENT) => pair.token({ email: null, commonName }, on.clock.now());
const errorOf = (json: unknown) => apiError.parse(json).error;

describe("the robot", () => {
  it("a good service token reads as the robot's person, with no session cookie", async () => {
    const reply = await on.call("/api/me", { token: await robotToken() });
    expect(reply.status).toBe(200);
    expect((reply.json as { person: { email: string } }).person.email).toBe(robotEmail);
    expect(reply.setCookie).toBeNull();
    expect((await on.call("/api/brains", { token: await robotToken() })).status).toBe(200);
  });

  it("a POST from the robot is 403 not_allowed, and nothing is written", async () => {
    const reply = await on.call("/api/brains", {
      method: "POST",
      body: { name: "Örnek Robot Beyni", kind: "company" },
      token: await robotToken(),
    });
    expect(reply.status).toBe(403);
    expect(errorOf(reply.json)).toBe("not_allowed");
    const rows = await asOwner("select 1 from brain where name = $1", ["Örnek Robot Beyni"]);
    expect(rows).toHaveLength(0);
  });

  it("a HEAD from the robot reads", async () => {
    const reply = await on.call("/api/me", { method: "HEAD", token: await robotToken() });
    expect(reply.status).toBe(200);
  });

  it.each(["PUT", "DELETE"] as const)("a %s from the robot is 403 not_allowed", async (method) => {
    const reply = await on.call("/api/brains/newworker", { method, token: await robotToken() });
    expect(reply.status).toBe(403);
    expect(errorOf(reply.json)).toBe("not_allowed");
  });

  it("another common name, with no e-mail, is 401 not_signed_in", async () => {
    const reply = await on.call("/api/me", { token: await robotToken("ornek-other.access") });
    expect(reply.status).toBe(401);
    expect(errorOf(reply.json)).toBe("not_signed_in");
  });

  it("a token with an e-mail and the client id is the person of the e-mail, as always", async () => {
    const person = await addPerson(on.data);
    const token = await pair.token({ email: person.email, commonName: CLIENT }, on.clock.now());
    const reply = await on.call("/api/me", { token });
    expect((reply.json as { person: { email: string } }).person.email).toBe(person.email);
    expect(reply.setCookie).not.toBeNull();
  });

  it("a token that does not verify is 401, name or not", async () => {
    const bad = await pair.token(
      { email: null, commonName: CLIENT, key: pair.stranger },
      on.clock.now(),
    );
    expect((await on.call("/api/me", { token: bad })).status).toBe(401);
    const wrongAudience = await pair.token(
      { email: null, commonName: CLIENT, audience: ["ornek-other"] },
      on.clock.now(),
    );
    expect((await on.call("/api/me", { token: wrongAudience })).status).toBe(401);
  });

  it("with a setting missing, the robot's way in is off: 401", async () => {
    const reply = await off.call("/api/me", { token: await robotToken() });
    expect(reply.status).toBe(401);
    expect(errorOf(reply.json)).toBe("not_signed_in");
  });

  it("a robot person who is switched off is refused: 403 not_on_the_list", async () => {
    await on.data.switchOffPerson(robotEmail, on.clock.now());
    const reply = await on.call("/api/me", { token: await robotToken() });
    expect(reply.status).toBe(403);
    expect(errorOf(reply.json)).toBe("not_on_the_list");
  });
});
