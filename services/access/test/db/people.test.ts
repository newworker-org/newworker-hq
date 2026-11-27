// pnpm people:add and pnpm people:off, signed in as hq_access.

import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { people } from "../../src/cli/people.js";
import { ACCESS_URL, asOwner, OWNER_URL, unique } from "./support.js";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");

async function run(args: string[], url = ACCESS_URL) {
  const lines: string[] = [];
  const status = await people(args, { ACCESS_DATABASE_URL: url }, (line) => lines.push(line));
  return { status, out: lines.join("\n") };
}

const personRow = async (email: string) =>
  (
    await asOwner<{ name: string; role: string; disabled_at: Date | null }>(
      "select name, role, disabled_at from person where email = $1",
      [email],
    )
  )[0];

describe("pnpm people:add and people:off", () => {
  it("the outer ends of the typed address are trimmed; only A to Z goes to small letters", async () => {
    const tag = unique();
    const added = await run(["add", `  ÖRNEK-${tag.toUpperCase()}@EXAMPLE.COM \t`, "Örnek Kişi"]);
    const email = `Örnek-${tag}@example.com`;
    expect(added).toEqual({ status: 0, out: `added: ${email}, Örnek Kişi, founder` });
    expect(await personRow(email)).toMatchObject({ name: "Örnek Kişi" });
    // "ö" is another address than "Ö": it is not found.
    expect((await run(["off", `ö${email.slice(1)}`])).status).toBe(1);
    expect((await run(["off", ` ${email.toUpperCase()} `])).status).toBe(0);
  });

  it("adds a person, founder by default, the e-mail in small letters", async () => {
    const email = `${unique()}@example.com`;
    const added = await run(["add", email.toUpperCase(), "Örnek Kurucu"]);
    expect(added).toEqual({ status: 0, out: `added: ${email}, Örnek Kurucu, founder` });
    expect(await personRow(email)).toEqual({
      name: "Örnek Kurucu",
      role: "founder",
      disabled_at: null,
    });
  });

  it("switches a person off and on again, keeping the role unless one is given", async () => {
    const email = `${unique()}@example.com`;
    await run(["add", email, "Örnek Mühendis", "engineer"]);
    await asOwner(
      `insert into session (token_sha256, person_id, expires_at)
       select $2, id, now() + interval '1 hour' from person where email = $1`,
      [email, unique("hash")],
    );
    const off = await run(["off", email]);
    expect(off).toEqual({ status: 0, out: `switched off: ${email}. Sessions ended: 1` });
    expect((await personRow(email))?.disabled_at).not.toBeNull();
    const open = await asOwner(
      "select 1 from session s join person p on p.id = s.person_id where p.email = $1 and s.ended_at is null",
      [email],
    );
    expect(open).toHaveLength(0);

    const on = await run(["add", email, "Örnek Mühendis Yeni"]);
    expect(on).toEqual({ status: 0, out: `switched on: ${email}, Örnek Mühendis Yeni, engineer` });
    expect(await personRow(email)).toEqual({
      name: "Örnek Mühendis Yeni",
      role: "engineer",
      disabled_at: null,
    });

    const audit = await asOwner<{ action: string }>(
      `select a.action from audit a join person p on a.object = 'person:' || p.id
        where p.email = $1 order by a.id`,
      [email],
    );
    expect(audit.map((a) => a.action)).toEqual(["person.add", "person.off", "person.on"]);
  });

  it("off for an address that is not a person: status 1, nothing written", async () => {
    const email = `${unique()}@example.com`;
    expect(await run(["off", email])).toEqual({
      status: 1,
      out: `no person with the e-mail ${email}`,
    });
  });

  it.each([
    [[]],
    [["add"]],
    [["add", "ornek@example.com"]],
    [["add", "not-an-address", "Örnek"]],
    [["add", "ornek@example.com", "Örnek", "owner"]],
    [["add", "ornek@example.com", "Örnek", "founder", "extra"]],
    [["off"]],
    [["off", "ornek@example.com", "extra"]],
    [["add", "ornek @example.com", "Örnek"]],
    [["add", "ornek\t@example.com", "Örnek"]],
    [["add", "ornek@exam\nple.com", "Örnek"]],
    [["off", "ornek\v@example.com"]],
    [["drop", "ornek@example.com"]],
  ])("usage: %j", async (args) => {
    const result = await run(args);
    expect(result.status).toBe(2);
    expect(result.out).toMatch(/^usage: pnpm people:add/);
  });

  it("refuses the owner's login: it signs in as the service, never as the owner", async () => {
    const email = `${unique()}@example.com`;
    await expect(run(["add", email, "Örnek"], OWNER_URL)).rejects.toThrow(
      /can skip the Brain seal/,
    );
    expect(await personRow(email)).toBeUndefined();
  });

  it("runs from the repository root as pnpm people:add, with a name of two words", () => {
    const email = `${unique()}@example.com`;
    const done = spawnSync("pnpm", ["--silent", "people:add", email, "Örnek İki Ad", "engineer"], {
      cwd: REPO,
      env: { ...process.env, ACCESS_DATABASE_URL: ACCESS_URL },
      encoding: "utf8",
      timeout: 30_000,
    });
    expect(done.stderr).toBe("");
    expect(done.stdout.trim()).toBe(`added: ${email}, Örnek İki Ad, engineer`);
    expect(done.status).toBe(0);
  });
});
