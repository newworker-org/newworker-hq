// What a result row names as its code and config: the commit, and one hash of every file under
// config/. Two runs on the same code and config name the same two strings.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");

/** The commit checked out, with "+changed" when files differ from it. "unknown" outside git. */
export function codeVersion(root = REPO_ROOT): string {
  try {
    const head = execFileSync("git", ["rev-parse", "--short=12", "HEAD"], { cwd: root })
      .toString()
      .trim();
    const dirty = execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], {
      cwd: root,
    })
      .toString()
      .trim();
    return dirty === "" ? head : `${head}+changed`;
  } catch {
    return "unknown";
  }
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return filesUnder(p);
    return e.isFile() ? [p] : [];
  });
}

/** The first 12 signs of a sha256 over every file of the folder: its path and its bytes, in path order. */
export function configVersion(dir = join(REPO_ROOT, "config")): string {
  const h = createHash("sha256");
  for (const f of filesUnder(dir).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    h.update(relative(dir, f));
    h.update("\0");
    h.update(readFileSync(f));
    h.update("\0");
  }
  return h.digest("hex").slice(0, 12);
}
