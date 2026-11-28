// The folders the load never takes (config/exam-folders.yaml). Node code: never part of src/app.ts.

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { CORE_SCHEMA, load } from "js-yaml";
import { z } from "zod";

const REPO_ROOT = join(import.meta.dirname, "..", "..", "..", "..");
const shape = z.object({ never_load: z.array(z.string().min(1)).min(1) });

/** The listed folders, each as its names. Throws when the file is missing or empty: no list would mean no guard. */
export function readNeverLoad(file = join(REPO_ROOT, "config", "exam-folders.yaml")): string[][] {
  const parsed = shape.parse(load(readFileSync(file, "utf8"), { schema: CORE_SCHEMA }));
  return parsed.never_load.map((entry) =>
    entry
      .split(/[\\/]+/)
      .filter((part) => part !== "" && part !== ".")
      .map((part) => part.toLocaleLowerCase("tr")),
  );
}

/**
 * The path with links followed. A part of the path that does not exist yet is joined to the real
 * path of the nearest folder that does, so a link higher up is followed too.
 */
export function realPath(path: string): string {
  let here = resolve(path);
  const rest: string[] = [];
  for (;;) {
    try {
      return join(realpathSync(here), ...rest);
    } catch {
      const up = dirname(here);
      if (up === here) return resolve(path);
      rest.unshift(basename(here));
      here = up;
    }
  }
}

/** The listed folder that this path is in or is, as its names, or null. */
export function underNeverLoad(path: string, list: readonly string[][]): string | null {
  const names = realPath(path)
    .split(sep)
    .filter((n) => n !== "")
    .map((n) => n.toLocaleLowerCase("tr"));
  for (const folder of list) {
    if (folder.length === 0) continue;
    for (let i = 0; i + folder.length <= names.length; i++) {
      if (folder.every((part, j) => names[i + j] === part)) return folder.join("/");
    }
  }
  return null;
}

/** Whether a path exists. Used so a command can say "nothing there" before it says "refused". */
export const exists = (path: string) => existsSync(path);
