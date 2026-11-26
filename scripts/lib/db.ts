// Small helpers shared by the database scripts.

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { REPO_ROOT } from "./config.js";

/** DATABASE_URL from the environment, or from .env when that file exists. */
export function databaseUrl(): string {
  const envFile = join(REPO_ROOT, ".env");
  if (!process.env.DATABASE_URL && existsSync(envFile)) process.loadEnvFile(envFile);
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env, or set it in the shell.");
  }
  return url;
}

/** The same server and login, another database. */
export function withDatabaseName(url: string, name: string): string {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
}

/** The address without the password, for printing. */
export function printable(url: string): string {
  const u = new URL(url);
  if (u.password) u.password = "***";
  return u.toString();
}

export async function withClient<T>(url: string, work: (client: pg.Client) => Promise<T>) {
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
  } catch (cause) {
    throw new Error(
      `Cannot reach the database at ${printable(url)}. Start it with: scripts/db-local.sh start`,
      { cause },
    );
  }
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/**
 * Makes an empty database with a random name on the same server, for tests and checks.
 * Many can exist at once, so workers do not step on each other. Call drop() when done.
 */
export async function createScratchDatabase(baseUrl: string) {
  const name = `hq_scratch_${randomBytes(6).toString("hex")}`;
  const admin = withDatabaseName(baseUrl, "postgres");
  await withClient(admin, (c) => c.query(`create database ${name}`));
  return {
    name,
    url: withDatabaseName(baseUrl, name),
    drop: () => withClient(admin, (c) => c.query(`drop database if exists ${name} with (force)`)),
  };
}
