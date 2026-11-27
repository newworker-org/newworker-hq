// The one written form of an e-mail address: exactly the database's check person_email_normal.

import { person } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { normalEmail } from "../src/email.js";

describe("an e-mail address in its one form", () => {
  it.each([
    ["ornek@example.com", "ornek@example.com"],
    ["ORNEK@EXAMPLE.COM", "ornek@example.com"],
    ["Ornek.Kisi+HQ@Example.com", "ornek.kisi+hq@example.com"],
    // Only A to Z: every other letter is kept as it is, as the database keeps it.
    ["ÖRNEK@EXAMPLE.COM", "Örnek@example.com"],
    ["İSTANBUL@EXAMPLE.COM", "İstanbul@example.com"],
    ["ŞIRKET@EXAMPLE.COM", "Şirket@example.com"],
    ["Kelvin@example.com", "Kelvin@example.com"],
    ["ǅ@example.com", "ǅ@example.com"],
  ])("%j → %j", (given, want) => {
    expect(normalEmail(given)).toBe(want);
    // What the database would take, as packages/contracts mirrors it.
    expect(person.shape.email.safeParse(want).success).toBe(true);
  });

  it.each([
    "",
    " ornek@example.com",
    "ornek@example.com ",
    "ornek @example.com",
    "ornek\t@example.com",
    "ornek@example.com\n",
    "ornek\r@example.com",
    "ornek\f@example.com",
    "ornek\v@example.com",
    // PostgreSQL cannot keep a zero byte in a text: looking it up would fail, not find nobody.
    "ornek\u0000@example.com",
    "ornek@example.com\u0000",
  ])("%j is refused, not cleaned", (given) => {
    expect(normalEmail(given)).toBeNull();
  });
});
