// checkLogin: the service takes requests only with a login that can step into hq_app and into
// nothing else. The other two service logins and the owner, made by pnpm with-db, are the cases.
// No role is made or changed here: roles belong to the whole server, shared with other work.

import { afterAll, describe, expect, it } from "vitest";
import { createData } from "../../src/data/index.js";
import { nodePool } from "../../src/platform/node.js";
import { ACCESS_URL, OWNER_URL } from "./support.js";

const RECORD_URL = process.env.RECORD_DATABASE_URL ?? "";
const GUEST_URL = process.env.GUEST_DATABASE_URL ?? "";
const pools: ReturnType<typeof nodePool>[] = [];
afterAll(() => Promise.all(pools.map((p) => p.end())));

function check(url: string) {
  const pool = nodePool(url, () => {});
  pools.push(pool);
  return createData(pool).checkLogin();
}

describe("checkLogin", () => {
  it("takes hq_access", async () => {
    expect(await check(ACCESS_URL)).toBe("hq_access");
  });

  it("refuses the owner of the tables", async () => {
    await expect(check(OWNER_URL)).rejects.toThrow(/can skip the Brain seal/);
  });

  it("refuses the record service's login: it can step into hq_ingest", async () => {
    expect(RECORD_URL).not.toBe("");
    await expect(check(RECORD_URL)).rejects.toThrow(/"hq_record", which can step into hq_ingest\./);
  });

  it("refuses the share-link login: it can step into hq_share", async () => {
    expect(GUEST_URL).not.toBe("");
    await expect(check(GUEST_URL)).rejects.toThrow(/"hq_guest", which can step into hq_share\./);
  });
});
