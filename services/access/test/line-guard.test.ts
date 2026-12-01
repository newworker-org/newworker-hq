// S3: --line is a test-copy tool, and an import checks the text build named in the share. Made-up data only.
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { lineRefusal, textBuildRefusal } from "../src/load/line-guard.js";
import { textHash, writeShares } from "../src/load/shares.js";

const pool = (db: string) => ({ query: async () => ({ rows: [{ db }] }) });

describe("--line needs --test-copy naming the database", () => {
  it("refuses with no --test-copy", async () => {
    expect(await lineRefusal(null, pool("hq_s3_70"))).toMatch(/--test-copy/);
  });
  it("refuses a name that is not the database the login is signed in to", async () => {
    expect(await lineRefusal("hq_s3_70", pool("hq"))).toMatch(/signed in to "hq"/);
  });
  it("goes on when the name is the current database", async () => {
    expect(await lineRefusal("hq_s3_70", pool("hq_s3_70"))).toBeNull();
  });
});

describe("the import checks the share's text build", () => {
  const dirWith = (textBuild?: string) => {
    const dir = mkdtempSync(join(tmpdir(), "hq-guard-"));
    mkdirSync(join(dir, "shares"), { recursive: true });
    const text = "Örnek satır\nÖrnek gövde";
    writeShares(
      dir,
      [{ id: "00000000-0000-4000-8000-000000000001", text, hash: textHash(text) }],
      1,
      {
        model: "m",
        build: "b",
        ...(textBuild ? { textBuild } : {}),
      },
    );
    return dir;
  };
  it("refuses a line share for a plain import, and a plain share for a line import", () => {
    expect(textBuildRefusal(dirWith("line-1"), undefined, [])).toMatch(/line-1/);
    expect(textBuildRefusal(dirWith(), "line-1", [])).toMatch(/none/);
    expect(textBuildRefusal(dirWith("line-1-nocompany"), "line-1", [])).toMatch(/nocompany/);
  });
  it("goes on when the builds agree, or the share is not one asked for", () => {
    expect(textBuildRefusal(dirWith("line-1"), "line-1", [])).toBeNull();
    expect(textBuildRefusal(dirWith(), undefined, [])).toBeNull();
    expect(textBuildRefusal(dirWith("line-1"), undefined, ["share-009"])).toBeNull();
  });
});
