// Which database counts as "on this machine", and what follows from it. No database needed.

import pg from "pg";
import { describe, expect, it } from "vitest";
import {
  databaseHost,
  isLocalDatabase,
  LOGINS,
  loginPassword,
  loginUrl,
  loginUrls,
  passwordToSend,
} from "./logins.js";

const guest = LOGINS[1];

describe("isLocalDatabase", () => {
  it.each([
    "postgres://hq:hq@localhost:54329/hq",
    "postgres://hq:hq@LOCALHOST:54329/hq",
    "postgres://hq:hq@127.0.0.1:54329/hq",
    "postgres://hq:hq@[::1]:54329/hq",
    "postgres://hq:hq@db.example.com:5432/hq?host=localhost",
    "postgres:///hq?host=/var/run/postgresql",
  ])("this machine: %s", (url) => {
    expect(isLocalDatabase(url)).toBe(true);
  });

  it.each([
    "postgres://hq:hq@db.example.com:5432/hq",
    "postgres://hq:hq@localhost.example.com:54329/hq",
    "postgres://hq:hq@localhost:54329/hq?host=db.example.com",
    "postgres://hq:hq@127.0.0.1:54329/hq?host=db.example.com&port=5432",
    "postgres://hq:hq@localhost@db.example.com:5432/hq",
    "postgres://hq:hq@db.example.com:5432/hq#@localhost",
    "postgres://hq:hq@0.0.0.0:54329/hq",
  ])("not this machine: %s", (url) => {
    expect(isLocalDatabase(url)).toBe(false);
  });

  it("asks the driver, so the host in the question mark part wins", () => {
    expect(databaseHost("postgres://hq:hq@localhost:54329/hq?host=db.example.com")).toBe(
      "db.example.com",
    );
  });
});

describe("loginPassword", () => {
  const fooling = "postgres://hq:hq@localhost:54329/hq?host=db.example.com";

  it("gives the stand-in password only on this machine", () => {
    expect(loginPassword("postgres://hq:hq@localhost:54329/hq", guest, {})).toEqual({
      password: "hq_guest",
      isDefault: true,
    });
  });

  it("stops for an address that only looks local", () => {
    expect(() => loginPassword(fooling, guest, {})).toThrow("HQ_GUEST_DB_PASSWORD is not set");
  });

  it("takes a given password anywhere", () => {
    expect(loginPassword(fooling, guest, { HQ_GUEST_DB_PASSWORD: "ornek-parola" })).toEqual({
      password: "ornek-parola",
      isDefault: false,
    });
  });

  it("a login's address goes to the same host as the owner's", () => {
    expect(databaseHost(loginUrl(fooling, "hq_guest", "ornek-parola"))).toBe("db.example.com");
  });
});

describe("the hub's account", () => {
  const away = "postgres://hq:hq@db.example.com:5432/hq";
  const three = {
    HQ_ACCESS_DB_PASSWORD: "ornek-bir",
    HQ_GUEST_DB_PASSWORD: "ornek-iki",
    HQ_RECORD_DB_PASSWORD: "ornek-uc",
  };

  it("may be missing away from this machine: the copy runs on with the other three", () => {
    expect(Object.keys(loginUrls(away, three)).sort()).toEqual([
      "ACCESS_DATABASE_URL",
      "GUEST_DATABASE_URL",
      "RECORD_DATABASE_URL",
    ]);
    const four = loginUrls(away, { ...three, HQ_HUB_DB_PASSWORD: "ornek-dort" });
    expect(four.HUB_DATABASE_URL).toBe("postgres://hq_customer:ornek-dort@db.example.com:5432/hq");
  });

  it("no other account may", () => {
    expect(() => loginUrls(away, { ...three, HQ_GUEST_DB_PASSWORD: "" })).toThrow(
      "HQ_GUEST_DB_PASSWORD is not set",
    );
  });

  it("is always there on this machine", () => {
    expect(loginUrls("postgres://hq:hq@localhost:54329/hq", {}).HUB_DATABASE_URL).toContain(
      "hq_customer:hq_customer@",
    );
  });
});

describe("passwordToSend", () => {
  const NEON = "postgres://neondb_owner:x@ep-ornek-123456.eu-central-1.aws.neon.tech/neondb";

  it("on this machine: the SCRAM verifier, never the password", () => {
    const sent = passwordToSend("postgres://hq:hq@localhost:54329/hq", "ornek-pass");
    expect(sent).toMatch(/^SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
    expect(sent).not.toContain("ornek-pass");
  });

  it("on Neon or any other host: the password itself, which Neon hashes when it keeps it", () => {
    expect(passwordToSend(NEON, "ornek-pass")).toBe("ornek-pass");
    expect(passwordToSend("postgres://hq:hq@localhost:54329/hq?host=db.example.com", "p")).toBe(
      "p",
    );
  });

  it("goes through the driver's own quoting, so a quote cannot end the statement", () => {
    const quoted = new pg.Client().escapeLiteral(passwordToSend(NEON, "a'b\\c"));
    // A backslash makes it an E'' string, with a space before it; the quote is doubled.
    expect(quoted.trim()).toBe("E'a''b\\\\c'");
  });
});
