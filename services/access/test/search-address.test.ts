// Addresses to read (src/search/address.ts): one normal form, the never-list, credentials.
import { describe, expect, it } from "vitest";
import { checkAddress, keptKey, normalise, onNeverList } from "../src/search/address.js";

const NEVER = ["linkedin.com", "instagram.com"];

describe("the normal form of an address", () => {
  it("lowercases scheme and host, drops the fragment and a trailing slash", () => {
    const a = checkAddress("HTTPS://Örnek-Lojistik.example.com/Hakkimizda/#ekip", NEVER);
    const b = checkAddress("https://örnek-lojistik.example.com/Hakkimizda", NEVER);
    expect(a).toEqual(b);
    expect(a.ok).toBe(true);
  });
  it("keeps the path's own letters and the query", () => {
    const a = checkAddress("https://ornek.example.com/A?x=1", NEVER);
    expect(a).toEqual({ ok: true, url: "https://ornek.example.com/A?x=1" });
    expect(checkAddress("https://ornek.example.com/a?x=1", NEVER)).not.toEqual(a);
  });
  it("takes the bare host and the host with a slash as one", () => {
    expect(checkAddress("https://ornek.example.com", NEVER)).toEqual(
      checkAddress("https://ornek.example.com/", NEVER),
    );
    expect(keptKey("https://ORNEK.example.com/")).toBe("https://ornek.example.com");
  });
  it("does not take http for https, or a default port for another", () => {
    expect(checkAddress("http://ornek.example.com/a", NEVER)).not.toEqual(
      checkAddress("https://ornek.example.com/a", NEVER),
    );
    expect(checkAddress("https://ornek.example.com:443/a", NEVER)).toEqual(
      checkAddress("https://ornek.example.com/a", NEVER),
    );
  });
  it("refuses what is not an http address", () => {
    for (const raw of [
      "",
      "ornek.example.com/a",
      "ftp://ornek.example.com/a",
      "javascript:alert(1)",
    ]) {
      expect(checkAddress(raw, NEVER)).toEqual({ ok: false, reason: "invalid" });
    }
    expect(normalise("mailto:a@ornek.example.com")).toBeNull();
  });
});

describe("the never-list and credentials", () => {
  it("refuses the hosts and every subdomain of them, in any case", () => {
    for (const raw of [
      "https://linkedin.com/company/ornek",
      "https://www.LinkedIn.com/in/ornek",
      "https://tr.linkedin.com/in/ornek",
      "https://instagram.com/ornek",
      "https://help.instagram.com/x",
      "https://linkedin.com./in/ornek",
    ]) {
      expect(checkAddress(raw, NEVER)).toEqual({ ok: false, reason: "never_host" });
    }
  });
  it("does not refuse a host that only ends in the same letters", () => {
    expect(onNeverList("notlinkedin.com", NEVER)).toBe(false);
    expect(onNeverList("linkedin.com.ornek.example.com", NEVER)).toBe(false);
  });
  it("refuses an address with a user name or a password", () => {
    expect(checkAddress("https://kullanici:parola@ornek.example.com/a", NEVER)).toEqual({
      ok: false,
      reason: "credentials",
    });
    expect(checkAddress("https://kullanici@ornek.example.com/a", NEVER)).toEqual({
      ok: false,
      reason: "credentials",
    });
  });
});
