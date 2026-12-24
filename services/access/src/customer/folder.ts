// The files of a customer on disk: a team's folder or a customer's, read into texts. What they say: read.ts.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { z } from "zod";
import type { CustomerFile, Read, VersionFile } from "./forms.js";
import { customerFrom, type Files, readText, teamFrom } from "./read.js";

/** The text of a file, or undefined when there is none. */
export const textOf = (path: string): string | undefined =>
  existsSync(path) ? readFileSync(path, "utf8") : undefined;

/** Every file of the folder. A folder inside it has no text of its own. */
export const filesOf = (path: string): Files =>
  new Map(
    (existsSync(path) ? readdirSync(path, { withFileTypes: true }) : []).map((f) => [
      f.name,
      f.isFile() ? readFileSync(join(path, f.name), "utf8") : "",
    ]),
  );
/** The customer's own file. What else lies in its folder is not read. */
export function customerFiles(folder: string): Files {
  const text = textOf(join(folder, "customer.yaml"));
  return new Map(text === undefined ? [] : [["customer.yaml", text]]);
}

export const readFile = <S extends z.ZodType>(path: string, form: S): Read<z.output<S>> =>
  readText(basename(path), textOf(path), form);

export const readCustomer = (folder: string): Read<CustomerFile> =>
  customerFrom(customerFiles(folder));

export function readTeam(path: string): Read<{ folder: string; version: VersionFile }> {
  const folder = basename(path);
  const read = teamFrom(folder, filesOf(path));
  return read.ok ? { ok: true, value: { folder, version: read.value } } : read;
}
