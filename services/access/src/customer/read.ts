// Reads the files of a customer from their text: its own file, a team's folder, and what the agents of a case hand in.
// Where the text comes from is the caller's: a folder on disk (folder.ts) or a form in a browser (routes/cases.ts).
// A fault names the file and never shows its words.

import { CORE_SCHEMA, load, YAMLException } from "js-yaml";
import type { z } from "zod";
import {
  type CustomerFile,
  customerFaults,
  customerFile,
  profileFile,
  type Read,
  readForm,
  teamFile,
  type VersionFile,
  versionFaults,
} from "./forms.js";

/** The files of a folder: each one's name and its text. */
export type Files = ReadonlyMap<string, string>;

const FOLDER = /^\d{4}-\d{2}-\d{2}-\d{1,3}$/;

/** A text in its form. Its name stands before each fault. */
export function readText<S extends z.ZodType>(
  name: string,
  text: string | undefined,
  form: S,
): Read<z.output<S>> {
  if (text === undefined) return { ok: false, faults: [`${name} is missing`] };
  const isJson = name.endsWith(".json");
  let content: unknown;
  try {
    content = isJson ? JSON.parse(text) : load(text, { schema: CORE_SCHEMA });
  } catch (cause) {
    const why =
      cause instanceof YAMLException
        ? `${name}, line ${(cause.mark?.line ?? 0) + 1}: ${cause.reason}`
        : `${name} cannot be read as ${isJson ? "JSON" : "a file"}`;
    return { ok: false, faults: [why] };
  }
  const read = readForm(form, content);
  return read.ok ? read : { ok: false, faults: read.faults.map((f) => `${name}: ${f}`) };
}

export function customerFrom(files: Files): Read<CustomerFile> {
  const read = readText("customer.yaml", files.get("customer.yaml"), customerFile);
  if (!read.ok) return read;
  const faults = customerFaults(read.value).map((f) => `customer.yaml: ${f}`);
  return faults.length > 0 ? { ok: false, faults } : read;
}

/**
 * A folder is one version: team.yaml, profile.yaml and one text for each agent, and nothing else, so nobody believes a
 * file was loaded that was not.
 */
export function teamFrom(folder: string, files: Files): Read<VersionFile> {
  const faults: string[] = [];
  if (!FOLDER.test(folder))
    faults.push("the folder is named by its day and a number, such as 2026-12-25-1");
  const team = readText("team.yaml", files.get("team.yaml"), teamFile);
  const profile = readText("profile.yaml", files.get("profile.yaml"), profileFile);
  for (const read of [team, profile]) if (!read.ok) faults.push(...read.faults);
  if (!team.ok || !profile.ok) return { ok: false, faults };

  const named = team.value.agents.map((a) => a.instructions);
  for (const file of files.keys())
    if (!["team.yaml", "profile.yaml", ...named].includes(file))
      faults.push(`${file}: no agent in team.yaml names this file, so it would not be loaded`);
  const instructions = Object.fromEntries([...files].filter(([file]) => named.includes(file)));
  const version = { team: team.value, profile: profile.value, instructions };
  faults.push(...versionFaults(version));
  return faults.length > 0 ? { ok: false, faults } : { ok: true, value: version };
}
