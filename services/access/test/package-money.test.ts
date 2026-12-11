// Money (C10, api.md) in GET and PUT package: only the roles that see money get the package's money and the
// lifts' amounts. In v1 only founders and engineers can sign in, so the mapping is tested here with the role set
// directly.

import { packageReply } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { packageForRole } from "../src/routes/package.js";

const reply = {
  package: {
    id: "00000000-0000-0000-0000-000000000711",
    month_usd: 10,
    per_team_usd: 4,
    ask_reserve_usd: 1,
    storage_bytes: 1_000_000_000,
    seats: 3,
    teams: 1,
    rounds: 2,
    starts_on: "2026-11-01",
    ends_on: null,
    paper: "Örnek sözleşme.pdf",
    created_by: null,
    created_at: "2026-11-01T09:00:00.000Z",
  },
  storage_bytes: 1_000_000_000,
  month: "2026-11-01",
  spent_usd: 3,
  share: 0.2,
  lifts: [
    {
      id: "00000000-0000-0000-0000-000000000721",
      month: "2026-11-01",
      amount_usd: 5,
      reason: "Örnek ek araştırma",
      created_by: "00000000-0000-0000-0000-000000000091",
      created_at: "2026-11-02T09:00:00.000Z",
    },
  ],
};

describe("packageForRole", () => {
  it("gives money to a founder and an engineer", () => {
    for (const role of ["founder", "engineer"] as const) {
      expect(packageForRole(reply, role)).toEqual(reply);
    }
  });

  it("gives a role that does not see money null in every money field, and keeps the rest", () => {
    const got = packageReply.parse(packageForRole(reply, "guest"));
    expect(got.package).toMatchObject({
      month_usd: null,
      per_team_usd: null,
      ask_reserve_usd: null,
      storage_bytes: 1_000_000_000,
      seats: 3,
    });
    expect(got.lifts.map((l) => l.amount_usd)).toEqual([null]);
    expect(got.lifts[0]?.reason).toBe("Örnek ek araştırma");
    // Contract list 7, line 13: the month's spend and its share are money too.
    expect(got.spent_usd).toBeNull();
    expect(got.share).toBeNull();
    expect(packageForRole({ ...reply, package: null }, "guest").package).toBeNull();
  });
});
