// Reads the files of a customer from disk: its own file, and a team's folder. A folder is one version: team.yaml,
// profile.yaml and one text for each agent, and nothing else, so nobody believes a file was loaded that was not.

import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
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

const FOLDER = /^\d{4}-\d{2}-\d{2}-\d{1,3}$/;

/** A file's content in its form. Its name stands before each fault. A fault never shows the file's words. */
export function readFile<S extends z.ZodType>(path: string, form: S): Read<z.output<S>> {
  const name = basename(path);
  let content: unknown;
  try {
    const text = readFileSync(path, "utf8");
    content = name.endsWith(".json") ? JSON.parse(text) : load(text, { schema: CORE_SCHEMA });
  } catch (cause) {
    const why =
      cause instanceof YAMLException
        ? `${name}, line ${(cause.mark?.line ?? 0) + 1}: ${cause.reason}`
        : (cause as { code?: string }).code === "ENOENT"
          ? `${name} is missing`
          : `${name} cannot be read as ${name.endsWith(".json") ? "JSON" : "a file"}`;
    return { ok: false, faults: [why] };
  }
  const read = readForm(form, content);
  return read.ok ? read : { ok: false, faults: read.faults.map((f) => `${name}: ${f}`) };
}

export function readCustomer(folder: string): Read<CustomerFile> {
  const read = readFile(join(folder, "customer.yaml"), customerFile);
  if (!read.ok) return read;
  const faults = customerFaults(read.value).map((f) => `customer.yaml: ${f}`);
  return faults.length > 0 ? { ok: false, faults } : read;
}

export function readTeam(path: string): Read<{ folder: string; version: VersionFile }> {
  const folder = basename(path);
  const faults: string[] = [];
  if (!FOLDER.test(folder))
    faults.push("the folder is named by its day and a number, such as 2026-12-25-1");
  const team = readFile(join(path, "team.yaml"), teamFile);
  const profile = readFile(join(path, "profile.yaml"), profileFile);
  for (const read of [team, profile]) if (!read.ok) faults.push(...read.faults);
  if (!team.ok || !profile.ok) return { ok: false, faults };

  const named = team.value.agents.map((a) => a.instructions);
  const there = readdirSync(path);
  for (const file of there)
    if (!["team.yaml", "profile.yaml", ...named].includes(file))
      faults.push(`${file}: no agent in team.yaml names this file, so it would not be loaded`);
  const instructions = Object.fromEntries(
    named
      .filter((file) => there.includes(file))
      .map((file) => [file, readFileSync(join(path, file), "utf8")]),
  );
  const version = { team: team.value, profile: profile.value, instructions };
  faults.push(...versionFaults(version));
  return faults.length > 0 ? { ok: false, faults } : { ok: true, value: { folder, version } };
}
