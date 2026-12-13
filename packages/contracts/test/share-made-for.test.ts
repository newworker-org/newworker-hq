// Contract line F5.5 (migration 0080): "Kimin için", who a share link was made for, as the body and the row take it.

import { describe, expect, it } from "vitest";
import { linkBody, linkView, shareLink, shareLinkMadeFor } from "../src/index.js";

const report_id = "00000000-0000-4000-8000-000000000001";

describe("linkBody.made_for", () => {
  it("is optional, and trimmed when given", () => {
    expect(linkBody.parse({ report_id }).made_for).toBeUndefined();
    expect(linkBody.parse({ report_id, made_for: "  Örnek Alıcı  " }).made_for).toBe("Örnek Alıcı");
  });

  it("takes 80 characters and refuses empty, blank, 81, a control character, null and a number", () => {
    const longest = "x".repeat(80);
    expect(linkBody.parse({ report_id, made_for: longest }).made_for).toBe(longest);
    for (const made_for of ["", "   ", "x".repeat(81), "Örnek\nAlıcı", "Örnek\u007f", null, 7]) {
      expect(linkBody.safeParse({ report_id, made_for }).success, JSON.stringify(made_for)).toBe(
        false,
      );
    }
  });
});

describe("the row and the line", () => {
  it("the row's made_for is held as the check holds it: no space at either end", () => {
    expect(shareLinkMadeFor.safeParse("Örnek").success).toBe(true);
    expect(shareLinkMadeFor.safeParse(" Örnek").success).toBe(false);
    expect(shareLinkMadeFor.safeParse("Örnek ").success).toBe(false);
    expect(shareLink.shape.made_for.safeParse(null).success).toBe(true);
  });

  it("a LinkView may leave it out, carry null or carry the text", () => {
    const base = {
      id: report_id,
      report_id,
      sections: ["B"],
      expires_at: "2026-12-13T10:00:00.000Z",
      revoked_at: null,
      locked: false,
      tries: 0,
    };
    expect(linkView.safeParse(base).success).toBe(true);
    expect(linkView.safeParse({ ...base, made_for: null }).success).toBe(true);
    expect(linkView.parse({ ...base, made_for: "Örnek Alıcı" }).made_for).toBe("Örnek Alıcı");
  });
});
