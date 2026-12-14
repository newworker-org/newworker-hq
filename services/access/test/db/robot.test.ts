// The robot's way in (a Cloudflare Access service token), against a real database: it reads as
// one person, it never writes, and it is off unless both settings are there.

import { apiError } from "@hq/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { people, ROBOT_EMAIL } from "../../src/cli/people.js";
import { readSettings } from "../../src/settings.js";
import { AUD, accessKeyPair, TEAM } from "../support/platform.js";
import { ACCESS_URL, addPerson, asOwner, harness } from "./support.js";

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

  it("HEAD reads; PUT, PATCH, DELETE and OPTIONS are 403 not_allowed", async () => {
    expect((await on.call("/api/me", { method: "HEAD", token: await robotToken() })).status).toBe(
      200,
    );
    for (const method of ["PUT", "PATCH", "DELETE", "OPTIONS"] as const) {
      const reply = await on.call("/api/brains", { method, token: await robotToken() });
      expect([method, reply.status]).toEqual([method, 403]);
    }
  });

  it("an empty common name, with no e-mail, is 401 not_signed_in", async () => {
    const reply = await on.call("/api/me", { token: await robotToken("") });
    expect(reply.status).toBe(401);
  });

  it("a robot setting that names a founder is refused: 403 not_on_the_list", async () => {
    const founder = await addPerson(on.data, { name: "Örnek Kurucu", role: "founder" });
    const named = harness(
      settingsWith({ HQ_ROBOT_ACCESS_CLIENT_ID: CLIENT, HQ_ROBOT_PERSON_EMAIL: founder.email }),
      { accessKeys: pair.keys },
    );
    try {
      const token = await pair.token({ email: null, commonName: CLIENT }, named.clock.now());
      const reply = await named.call("/api/me", { token });
      expect(reply.status).toBe(403);
      expect(errorOf(reply.json)).toBe("not_on_the_list");
    } finally {
      await named.end();
    }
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

  it("the deploy's robot step adds the person once and never changes one that is there", async () => {
    const lines: string[] = [];
    const env = { ACCESS_DATABASE_URL: ACCESS_URL };
    const email = `ornek-robot-${Date.now()}@invalid.example`;
    expect(await people(["robot", email], env, (l) => lines.push(l))).toBe(0);
    await on.data.switchOffPerson(email, on.clock.now());
    expect(await people(["robot", email], env, (l) => lines.push(l))).toBe(0);
    const rows = await asOwner<{ name: string; role: string; off: boolean }>(
      "select name, role, disabled_at is not null as off from person where email = $1",
      [email],
    );
    expect(rows).toEqual([{ name: "Robot", role: "engineer", off: true }]);
    // An address that is a founder's is left as it is. The deploy goes on (a robot that is not an
    // engineer is refused at sign-in), and the step says so.
    const founder = await addPerson(on.data, { name: "Örnek Kurucu", role: "founder" });
    expect(await people(["robot", founder.email], env, (l) => lines.push(l))).toBe(0);
    expect(lines.at(-1)).toContain("the robot cannot sign in");
    const kept = await asOwner<{ name: string; role: string }>(
      "select name, role from person where email = $1",
      [founder.email],
    );
    expect(kept).toEqual([{ name: "Örnek Kurucu", role: "founder" }]);
  });

  it("the robot step lowers a founder at the robot's own address to an engineer, and keeps the rest", async () => {
    const lines: string[] = [];
    const env = { ACCESS_DATABASE_URL: ACCESS_URL };
    await addPerson(on.data, { name: "Örnek Robot", role: "founder", email: ROBOT_EMAIL });
    await on.data.switchOffPerson(ROBOT_EMAIL, on.clock.now());
    expect(await people(["robot", ROBOT_EMAIL], env, (l) => lines.push(l))).toBe(0);
    expect(lines.at(-1)).toContain("was a founder; now an engineer");
    const rows = await asOwner<{ name: string; role: string; off: boolean }>(
      "select name, role, disabled_at is not null as off from person where email = $1",
      [ROBOT_EMAIL],
    );
    expect(rows).toEqual([{ name: "Örnek Robot", role: "engineer", off: true }]);
  });

  it("the robot step leaves a founder at proof@invalid.example as it is", async () => {
    const lines: string[] = [];
    const env = { ACCESS_DATABASE_URL: ACCESS_URL };
    const email = "proof@invalid.example";
    await addPerson(on.data, { name: "Örnek Ölçüm", role: "founder", email });
    expect(await people(["robot", email], env, (l) => lines.push(l))).toBe(0);
    expect(lines.at(-1)).toContain("the robot cannot sign in");
    const rows = await asOwner<{ role: string }>("select role from person where email = $1", [
      email,
    ]);
    expect(rows).toEqual([{ role: "founder" }]);
  });

  // Last: it switches the shared robot row off.
  it("a robot person who is switched off is refused: 403 not_on_the_list", async () => {
    await on.data.switchOffPerson(robotEmail, on.clock.now());
    const reply = await on.call("/api/me", { token: await robotToken() });
    expect(reply.status).toBe(403);
    expect(errorOf(reply.json)).toBe("not_on_the_list");
  });
});
