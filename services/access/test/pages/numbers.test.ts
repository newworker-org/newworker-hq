// Numbers of people never get out of a file (src/pages/numbers.ts). Every number here is invented.

import { describe, expect, it } from "vitest";
import { hasIdentity, withoutNumbers } from "../../src/pages/numbers.js";

describe("what a file says of a person", () => {
  it.each<[string, string]>([
    // An identity number whose two check digits are right, a telephone number, an address.
    ["Yönetim kurulu: Örnek Kişi (10000000146)", "Yönetim kurulu: Örnek Kişi (•••)"],
    ["Bilgi: 0532 123 45 67, ornek@ornek.example", "Bilgi: •••, •••"],
    // A part of one, as registers print them.
    ["12*******46 Kimlik No'lu Örnek Kişi", "••• Kimlik No'lu Örnek Kişi"],
    ["Örnek Kişi, 123XXXXXX46, İstanbul", "Örnek Kişi, •••, İstanbul"],
    ["KİMLİK NO: 1234, Örnek Kişi", "KİMLİK NO: •••, Örnek Kişi"],
    ["T.C. Kimlik Numarası ...146 olan kişi", "T.C. Kimlik Numarası ...••• olan kişi"],
    ["TCKN 123 *** *** 46", "TCKN •••"],
    ["Cep: 0532 *** ** 67", "Cep: •••"],
    ["Pasaport No: U1234567", "Pasaport No: •••"],
  ])("goes: %s", (said, stays) => {
    expect(withoutNumbers(said)).toBe(stays);
    expect(withoutNumbers(stays)).toBe(stays);
  });

  it.each([
    "2026 yılında 1.250.000** adet satıldı, 2025 yılında 980.000*.",
    "T.C. İstanbul 5. Asliye Ticaret Mahkemesi, 3 Temmuz 2026",
    "Sicil No: 123456-5, 444 0 123, www.ornek.example",
    "2024 2025 2026\n120 340 560\n12,5 13,1 14,9",
    "• Yeni film\n• Yeni mağaza",
  ])("stays: %s", (said) => {
    expect(withoutNumbers(said)).toBe(said);
  });

  it("is known for an identity number in a claim, also a part of one, and a telephone number is none", () => {
    expect(hasIdentity("Yönetici Örnek Kişi, 12*******46")).toBe(true);
    expect(hasIdentity("Kimlik no 10000000146")).toBe(true);
    expect(hasIdentity("Telefon 0212 123 45 67. Ciro 1.250.000 lira.")).toBe(false);
    // What code left out already.
    expect(hasIdentity("••• Kimlik No'lu Örnek Kişi 2026 yılında")).toBe(false);
  });
});
