// One person per e-mail address, kept in small letters without spaces around it (migration 0003).
// Needs a migrated database in DATABASE_URL. Everything is rolled back.

import pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("This test needs DATABASE_URL. Run it through: pnpm check");
}

const client = new pg.Client({ connectionString: url });

beforeAll(async () => {
  await client.connect();
});

afterAll(async () => {
  await client.end();
});

it.each([
  ["capitals", "Ornek.Bir@Example.com"],
  ["a space after", "ornek.bir@example.com "],
  ["a space before", " ornek.bir@example.com"],
  ["nothing", ""],
  ["a tab after", "ornek.bir@example.com\t"],
  ["a space inside", "ornek bir@example.com"],
])("refuses an address written with %s", async (_, email) => {
  await client.query("begin");
  try {
    await expect(
      client.query("insert into person (name, email, role) values ('Örnek Bir', $1, 'founder')", [
        email,
      ]),
    ).rejects.toThrow(/person_email_normal/);
  } finally {
    await client.query("rollback");
  }
});

it("takes an address in small letters, once", async () => {
  await client.query("begin");
  try {
    const add =
      "insert into person (name, email, role) values ('Örnek Bir', 'ornek.bir@example.com', 'founder')";
    await client.query(add);
    await expect(client.query(add)).rejects.toThrow(/person_email_key/);
  } finally {
    await client.query("rollback");
  }
});
