// Tehlike bölgesi in Ayarlar (task S1.3), first level: Duraklat, Sürdür, Arşivle, Arşivden çıkar on the Brain's
// life. Every move from every state as the database allows, and no other. fetch answers with invented replies.

import {
  BRAIN_LIFE_MOVES,
  BRAIN_LIVES,
  type BrainCard,
  type BrainLife,
  brainSectionsReply,
  PERSON_ROLES,
} from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../../test/fixtures.js";
import { open, type Replies, signedIn } from "../../test/open.js";
import { COPY_FAILED, copyText, type Move, movesFor } from "./Danger.js";

const SLUG = "ornek-danismanlik";
const brainOf = (life: BrainLife) =>
  ({ ...(sample.brains[2] as BrainCard), state: "customer", phase: "P4", life }) as BrainCard;
const replies = (life: BrainLife, role = "founder", more: Replies = {}): Replies => ({
  ...signedIn,
  "GET /api/me": [200, { ...sample.me, person: { ...sample.me.person, role } }],
  [`GET /api/brains/${SLUG}`]: [200, { ...sample.brain, brain: brainOf(life) }],
  [`GET /api/brains/${SLUG}/sections`]: [
    200,
    brainSectionsReply.parse({ sections_version: 1, sections: [] }),
  ],
  [`GET /api/brains/${SLUG}/package`]: [
    200,
    { package: null, storage_bytes: 50_000_000_000, month: "2026-12-01", lifts: [] },
  ],
  [`GET /api/brains/${SLUG}/storage`]: [
    200,
    { used_bytes: 0, allowance_bytes: 50_000_000_000, level: "ok" },
  ],
  [`GET /api/brains/${SLUG}/copies`]: [200, { copies: [], store: true }],
  ...more,
});
const TO: Record<Move, BrainLife> = {
  pause: "paused",
  resume: "active",
  archive: "archived",
  unarchive: "active",
};

describe("Tehlike bölgesi", () => {
  it("offers only moves the database allows, from every state, for every role", () => {
    for (const life of BRAIN_LIVES)
      for (const role of PERSON_ROLES)
        for (const kind of ["company", "own"] as const)
          for (const move of movesFor({ kind, life }, role)) {
            expect(BRAIN_LIFE_MOVES[life]).toContain(TO[move]);
            if (kind === "own") expect(TO[move]).not.toBe("archived");
          }
  });

  it("founders and engineers pause and resume; only a founder archives and unarchives; a guest has none", () => {
    expect(movesFor({ kind: "company", life: "active" }, "founder")).toEqual(["pause", "archive"]);
    expect(movesFor({ kind: "company", life: "paused" }, "founder")).toEqual(["resume", "archive"]);
    expect(movesFor({ kind: "company", life: "archived" }, "founder")).toEqual(["unarchive"]);
    expect(movesFor({ kind: "company", life: "to_be_deleted" }, "founder")).toEqual([]);
    expect(movesFor({ kind: "company", life: "active" }, "engineer")).toEqual(["pause"]);
    expect(movesFor({ kind: "company", life: "archived" }, "engineer")).toEqual([]);
    expect(movesFor({ kind: "own", life: "active" }, "founder")).toEqual(["pause"]);
    expect(movesFor({ kind: "company", life: "active" }, "guest")).toEqual([]);
  });

  it("sits closed at the bottom; Duraklat is one POST and the state line follows", async () => {
    const { user, calls } = open(
      `/brains/${SLUG}/settings`,
      replies("active", "founder", {
        [`POST /api/brains/${SLUG}/pause`]: [200, { brain: brainOf("paused") }],
      }),
    );
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    const regions = screen.getAllByRole("region").filter((r) => r.parentElement?.tagName === "DIV");
    expect(regions.at(-1)).toBe(zone);
    expect(within(zone).queryByRole("button", { name: "Duraklat" })).toBeNull();
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    await user.click(within(zone).getByRole("button", { name: "Duraklat" }));
    await waitFor(() => expect(within(zone).getByText(/Beyin duraklatıldı/)).toBeTruthy());
    expect(calls.filter((c) => c.call.startsWith("POST")).map((c) => c.call)).toEqual([
      `POST /api/brains/${SLUG}/pause`,
    ]);
    expect(within(zone).getByRole("button", { name: "Sürdür" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Sürdür"));
  });

  it("Arşivle asks first in a dialog; Vazgeç sends nothing, Arşivle sends one POST", async () => {
    const { user, calls } = open(
      `/brains/${SLUG}/settings`,
      replies("active", "founder", {
        [`POST /api/brains/${SLUG}/archive`]: [200, { brain: brainOf("archived") }],
      }),
    );
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    await user.click(within(zone).getByRole("button", { name: "Arşivle" }));
    let dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Vazgeç" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.some((c) => c.call.startsWith("POST"))).toBe(false);
    await user.click(within(zone).getByRole("button", { name: "Arşivle" }));
    dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Arşivle" }));
    await waitFor(() => expect(within(zone).getByText(/Beyin arşivde/)).toBeTruthy());
    expect(calls.filter((c) => c.call.startsWith("POST")).map((c) => c.call)).toEqual([
      `POST /api/brains/${SLUG}/archive`,
    ]);
    expect(within(zone).getByRole("button", { name: "Arşivden çıkar" })).toBeTruthy();
  });

  it("a refused move says so in one line", async () => {
    const { user } = open(
      `/brains/${SLUG}/settings`,
      replies("paused", "engineer", {
        [`POST /api/brains/${SLUG}/resume`]: [409, { error: "not_allowed" }],
      }),
    );
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    expect(within(zone).queryByRole("button", { name: "Arşivle" })).toBeNull();
    await user.click(within(zone).getByRole("button", { name: "Sürdür" }));
    expect((await within(zone).findByRole("alert")).textContent).toContain("bu adıma geçemez");
  });

  it("a refused archive shows its line in the dialog, and an old error never opens with it", async () => {
    const { user } = open(
      `/brains/${SLUG}/settings`,
      replies("active", "founder", {
        [`POST /api/brains/${SLUG}/pause`]: [409, { error: "not_allowed" }],
        [`POST /api/brains/${SLUG}/archive`]: [500, { error: "server_error" }],
      }),
    );
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    await user.click(within(zone).getByRole("button", { name: "Duraklat" }));
    await within(zone).findByRole("alert");
    await user.click(within(zone).getByRole("button", { name: "Arşivle" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("alert")).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Arşivle" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("Yeniden deneyin");
  });

  it("a guest sees no zone", async () => {
    open(`/brains/${SLUG}/settings`, replies("active", "guest"));
    await screen.findByRole("region", { name: "Paket ve para" });
    expect(screen.queryByRole("region", { name: "Tehlike bölgesi" })).toBeNull();
  });
});

// Plan 3, task U2.1: the Kopyala level. Founders only; the copies still kept, and "Şimdi yedek al".
const copy = (n: number, why: string, bytes: number) => ({
  id: `00000000-0000-4000-8000-0000000000c${n}`,
  made_at: `2026-12-0${n}T11:0${n}:00.000Z`,
  why,
  made_by: n === 3 ? null : { id: "00000000-0000-4000-8000-000000000091", name: "Örnek Kurucu" },
  bytes,
  rows: 120 * n,
  kept_until: `2027-01-0${n}`,
});

describe("Kopyala", () => {
  it("one copy is one line: when, why and size", () => {
    const at = new Date("2026-12-01T11:05:00.000Z");
    expect(copyText({ made_at: at.toISOString(), why: "flush", bytes: 3_200_000 })).toMatch(
      /^01\.12\.2026 \d\d:05 · Boşalt öncesi · 3,2 MB$/,
    );
  });

  it("a founder with no copy sees so, makes one now, and it is listed first", async () => {
    const made = copy(4, "hand", 840_000);
    const { user, calls } = open(
      `/brains/${SLUG}/settings`,
      replies("active", "founder", {
        [`POST /api/brains/${SLUG}/copies`]: [200, { copy: made }],
      }),
    );
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    const level = await within(zone).findByRole("region", { name: "Kopyala" });
    await within(level).findByText("Henüz yedek yok.");
    await user.click(within(level).getByRole("button", { name: "Şimdi yedek al" }));
    const list = await within(level).findByRole("list", { name: "Yedekler" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(list.textContent).toContain("Elle · 840 KB");
    expect(list.textContent).toContain("Kaydedildi");
    await waitFor(() => expect(list.textContent).not.toContain("Kaydedildi"), { timeout: 3000 });
    expect(calls.filter((c) => c.call.startsWith("POST")).map((c) => c.call)).toEqual([
      `POST /api/brains/${SLUG}/copies`,
    ]);
  });

  it("lists three copies, newest first, with who made each", async () => {
    const three = [
      copy(3, "sunday", 5_100_000_000),
      copy(2, "flush", 3_200_000),
      copy(1, "hand", 900),
    ];
    const { user } = open(
      `/brains/${SLUG}/settings`,
      replies("archived", "founder", {
        [`GET /api/brains/${SLUG}/copies`]: [200, { copies: three, store: true }],
      }),
    );
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    const list = await within(zone).findByRole("list", { name: "Yedekler" });
    const rows = within(list)
      .getAllByRole("listitem")
      .map((r) => r.textContent);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain("Pazar yedeği · 5,1 GB");
    expect(rows[0]).toContain("Gece işi");
    expect(rows[1]).toContain("Boşalt öncesi · 3,2 MB");
    expect(rows[2]).toContain("Elle · 900 B");
    expect(rows[2]).toContain("Örnek Kurucu");
  });

  it("a copy that fails says so in one line, and nothing is listed", async () => {
    const { user } = open(
      `/brains/${SLUG}/settings`,
      replies("active", "founder", {
        [`POST /api/brains/${SLUG}/copies`]: [503, { error: "copy_failed" }],
      }),
    );
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    const level = await within(zone).findByRole("region", { name: "Kopyala" });
    await user.click(within(level).getByRole("button", { name: "Şimdi yedek al" }));
    expect((await within(level).findByRole("alert")).textContent).toBe(COPY_FAILED);
    expect(within(level).queryByRole("list")).toBeNull();
  });

  it("an engineer sees no Kopyala, and nothing asks for the copies", async () => {
    const { user, calls } = open(`/brains/${SLUG}/settings`, replies("active", "engineer"));
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    await within(zone).findByRole("button", { name: "Duraklat" });
    expect(within(zone).queryByRole("region", { name: "Kopyala" })).toBeNull();
    expect(calls.some((c) => c.call.endsWith("/copies"))).toBe(false);
  });
});
