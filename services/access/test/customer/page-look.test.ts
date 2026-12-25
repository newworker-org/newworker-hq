// The style of a page that is written as a file and goes to a customer.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CSS, FORMS, tokensOf } from "../../src/customer/page-look.js";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const HQ = readFileSync(join(REPO_ROOT, "apps", "hq", "src", "index.css"), "utf8");

describe("the tokens in the file of a page", () => {
  it("are HQ's own, without a word of what we noted beside them", () => {
    const tokens = tokensOf(HQ);
    expect(tokens).toMatch(/^:root \{[^{}]*\}$/);
    expect(tokens).toContain("--nw-ground: var(--nw-night);");
    // What a page uses is there.
    for (const [, name] of `${CSS}${FORMS}`.matchAll(/var\((--nw-[\w-]+)\)/g))
      expect(tokens).toContain(`${name}:`);
    expect(tokens + CSS + FORMS).not.toContain("/*");
  });

  it("a comment that holds a bracket ends nothing, and a style without tokens is an error", () => {
    expect(tokensOf("a{}\n:root {\n  /* not } here */\n  --a: 1;\n}\nb{}")).toBe(
      ":root {\n  --a: 1;\n}",
    );
    expect(() => tokensOf("a{}")).toThrow("no :root");
  });
});
