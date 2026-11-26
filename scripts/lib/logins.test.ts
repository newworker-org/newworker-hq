// Which database counts as "on this machine", and what follows from it. No database needed.

import { describe, expect, it } from "vitest";
import { databaseHost, isLocalDatabase, LOGINS, loginPassword, loginUrl } from "./logins.js";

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
