// One person per e-mail address, whatever the capitals (migration 0003).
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

it("refuses a second person whose address differs only in capitals", async () => {
  await client.query("begin");
  try {
    await client.query(
      "insert into person (name, email, role) values ('Örnek Bir', 'ornek.bir@example.com', 'founder')",
    );
    await expect(
      client.query(
        "insert into person (name, email, role) values ('Örnek Bir', 'Ornek.Bir@Example.com', 'founder')",
      ),
    ).rejects.toThrow(/person_email_lower/);
  } finally {
    await client.query("rollback");
  }
});
