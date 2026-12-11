// Paket ve para in Ayarlar (task S1.2): the package's limits, storage used as a share, this month's lifts with
// their reasons, and "Bu ay için yükselt" for a founder. fetch answers with invented replies.

import { type BrainCard, brainSectionsReply, packageReply } from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../../test/fixtures.js";
import { open, type Replies, signedIn } from "../../test/open.js";
import { amountOf, dollars, packageLines, share, sizeWords } from "./Package.js";

const SLUG = "ornek-danismanlik";
const GB = 1e9;
const customer = {
  ...(sample.brains[2] as BrainCard),
  state: "customer",
  phase: "P4",
} as BrainCard;
const pkg = packageReply.parse({
  package: {
    id: "00000000-0000-4000-8000-000000000501",
    month_usd: 400,
    per_team_usd: 100,
    ask_reserve_usd: 20,
    storage_bytes: GB,
    seats: 5,
    teams: 3,
    rounds: 4,
    starts_on: "2026-12-01",
    ends_on: null,
    paper: "Örnek sözleşme, 1 Aralık 2026",
    created_by: "00000000-0000-4000-8000-000000000001",
    created_at: "2026-12-01T09:00:00Z",
  },
  storage_bytes: GB,
  month: "2026-12-01",
  lifts: [
    {
      id: "00000000-0000-4000-8000-000000000601",
      month: "2026-12-01",
      amount_usd: 50,
      reason: "Örnek Lojistik ek araştırma istedi",
      created_by: "00000000-0000-4000-8000-000000000001",
      created_at: "2026-12-08T10:00:00Z",
    },
  ],
});
const none = packageReply.parse({
  package: null,
  storage_bytes: 50_000_000_000,
  month: "2026-12-01",
  lifts: [],
});
const replies = (reply = pkg, more: Replies = {}): Replies => ({
  ...signedIn,
  [`GET /api/brains/${SLUG}`]: [200, { ...sample.brain, brain: customer }],
  [`GET /api/brains/${SLUG}/sections`]: [
    200,
    brainSectionsReply.parse({ sections_version: 1, sections: [] }),
  ],
  [`GET /api/brains/${SLUG}/package`]: [200, reply],
  [`GET /api/brains/${SLUG}/storage`]: [
    200,
    { used_bytes: Math.round(0.82 * GB), allowance_bytes: GB, level: "warn" },
  ],
  ...more,
});
const block = () => screen.findByRole("region", { name: "Paket ve para" });

describe("Paket ve para", () => {
  it("shows the package's limits, storage as a share, and this month's lifts with their reasons", async () => {
    open(`/brains/${SLUG}/settings`, replies());
    const b = await block();
    await waitFor(() => expect(within(b).getByText("400 $ · bu ay +50 $")).toBeTruthy());
    expect(within(b).getByText("100 $")).toBeTruthy();
    await waitFor(() => expect(within(b).getByText(/%82 dolu/)).toBeTruthy());
    expect(within(b).getByText("01.12.2026 - açık")).toBeTruthy();
    const lifts = within(b).getByRole("region", { name: "Bu ayın yükseltmeleri" });
    expect(within(lifts).getByText("Örnek Lojistik ek araştırma istedi")).toBeTruthy();
    expect(within(lifts).getByText("08.12.2026")).toBeTruthy();
  });

  it("a Brain with no package says so in one line and keeps its storage", async () => {
    open(`/brains/${SLUG}/settings`, replies(none));
    const b = await block();
    expect(
      await within(b).findByText("Bu Beynin paketi yok. newworker'ın ortak sınırlarıyla çalışır."),
    ).toBeTruthy();
    expect(within(b).queryByRole("button", { name: "Bu ay için yükselt" })).toBeNull();
    await waitFor(() => expect(within(b).getByText(/50 GB · %/)).toBeTruthy());
  });

  it("a reply with no money draws the lifts and the limits without a dollar", async () => {
    const hidden = packageReply.parse({
      ...pkg,
      package: { ...pkg.package, month_usd: null, per_team_usd: null, ask_reserve_usd: null },
      lifts: pkg.lifts.map((l) => ({ ...l, amount_usd: null })),
    });
    open(`/brains/${SLUG}/settings`, replies(hidden));
    const b = await block();
    expect(await within(b).findByText("Örnek Lojistik ek araştırma istedi")).toBeTruthy();
    expect(b.textContent).not.toContain("$");
    expect(b.textContent).not.toContain("null");
  });

  it("a founder lifts this month with an amount and one line of reason: one POST", async () => {
    const { user, calls } = open(
      `/brains/${SLUG}/settings`,
      replies(pkg, {
        [`POST /api/brains/${SLUG}/package/lifts`]: [
          201,
          { lift: { ...pkg.lifts[0], id: "00000000-0000-4000-8000-000000000602", amount_usd: 25 } },
        ],
      }),
    );
    const b = await block();
    await user.click(await within(b).findByRole("button", { name: "Bu ay için yükselt" }));
    await user.click(within(b).getByRole("button", { name: "Yükselt" }));
    expect((await within(b).findByRole("alert")).textContent).toContain("dolar");
    await user.type(within(b).getByRole("textbox", { name: "Tutar ($)" }), "25");
    expect(within(b).getByText("Bu ayın hakkı 450 $ → 475 $ olur.")).toBeTruthy();
    await user.type(within(b).getByRole("textbox", { name: "Neden" }), "Örnek ek tur");
    await user.click(within(b).getByRole("button", { name: "Yükselt" }));
    await waitFor(() =>
      expect(calls.find((c) => c.call.startsWith("POST"))?.body).toEqual({
        amount_usd: 25,
        reason: "Örnek ek tur",
      }),
    );
    expect(await within(b).findByText("Kaydedildi")).toBeTruthy();
  });

  it("an engineer sees the package and cannot lift it", async () => {
    open(`/brains/${SLUG}/settings`, {
      ...replies(),
      "GET /api/me": [200, { ...sample.me, person: { ...sample.me.person, role: "engineer" } }],
    });
    const b = await block();
    await waitFor(() => expect(within(b).getByText("400 $ · bu ay +50 $")).toBeTruthy());
    expect(within(b).queryByRole("button", { name: "Bu ay için yükselt" })).toBeNull();
  });

  it("a role that does not see money sees shares, never dollars", () => {
    const hidden = packageReply.parse({
      ...pkg,
      package: { ...pkg.package, month_usd: null, per_team_usd: null, ask_reserve_usd: null },
      lifts: pkg.lifts.map((l) => ({ ...l, amount_usd: null })),
    });
    const lines = packageLines(hidden, 0.5 * GB);
    expect(lines.map(([, v]) => v).join(" ")).not.toContain("$");
    expect(lines.find(([k]) => k === "Depolama")?.[1]).toContain("%50 dolu");
  });

  it("reads an amount as a person types it, and rounds a share down", () => {
    expect(amountOf("50")).toBe(50);
    expect(amountOf("12,5")).toBe(12.5);
    expect(amountOf("0")).toBeNull();
    expect(amountOf("abc")).toBeNull();
    expect(share(996, 1000)).toBe(99);
    expect(share(1000, 1000)).toBe(100);
    expect(sizeWords(50_000_000_000)).toBe("50 GB");
    expect(dollars(1250)).toBe("1.250 $");
    expect(dollars(12.5)).toBe("12,50 $");
    expect(sizeWords(3_200_000_000)).toBe("3,2 GB");
  });
});
