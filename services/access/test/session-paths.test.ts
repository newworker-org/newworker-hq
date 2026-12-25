// 0047: a person confirms a fact they wrote only by their own press on the screen. The database asks for an open
// session of that person on the act; it cannot see a session that code running as the access service writes, reopens
// or borrows. So this test holds the service to its own rule: only the sign-in writes a session (data/people.ts),
// and only the act route hands one to an act (routes/sheets.ts, from the sign-in step's context).

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(import.meta.dirname, "..", "src");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

const files = sourceFiles(SRC).map((path) => ({
  name: relative(SRC, path).split("\\").join("/"),
  text: readFileSync(path, "utf8"),
}));

const where = (pattern: RegExp) => files.filter((f) => pattern.test(f.text)).map((f) => f.name);

describe("the sign-in session reaches an act only through a person's press", () => {
  it("only data/people.ts writes the session table", () => {
    expect(where(/\b(insert\s+into|update|delete\s+from)\s+session\b/i)).toEqual([
      "data/people.ts",
    ]);
  });

  it("only the sign-in step sets the session, and only the act route reads it", () => {
    // C2.2: the customer's door has its own sign-in step (auth/customer.ts).
    expect(where(/\.set\(\s*"session"/)).toEqual(["auth/customer.ts", "auth/sign-in.ts"]);
    // C2.2: an invitation is a person's own press too, and names its session to the database (0063). So is one to the
    // customer's hub (0108).
    expect(where(/\.get\(\s*"session"\s*\)/)).toEqual([
      "routes/hub-ours-access.ts",
      "routes/invitations.ts",
      "routes/sheets.ts",
    ]);
  });

  it("only the act route calls an act, and only claim_act's one writer and the hub's invitation name session_id", () => {
    expect(where(/\bsheets\.act\(/)).toEqual(["routes/sheets.ts"]);
    expect(where(/\bactOnClaim\(/).sort()).toEqual(["data/claim-acts.ts", "data/index.ts"]);
    expect(where(/\bsession_id\)/)).toEqual(["data/claim-acts.ts", "data/hub/access.ts"]);
  });
});
