// Contract list 7 on Ayarlar and Bugün (WL7.3): the month's bar in Paket ve para, "Değişti · when · who" on a
// section, the delete day of a Brain marked for deletion, and the 80% and 100% notices on Bugün. fetch answers with
// invented replies (Örnek names). A role that may not see money gets no dollars.

import {
  type BrainCard,
  type BrainSectionLine,
  brainSectionsReply,
  packageReply,
  queueLine,
  queueReply,
} from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../../test/fixtures.js";
import { open, type Replies, signedIn } from "../../test/open.js";
import { KIND_WORD } from "../../waiting/words.js";
import { changedWord } from "../Settings.js";
import { REASON_TITLE, reasonOf } from "../../waiting/LineCard.js";
import { deleteLine } from "./Danger.js";
import { monthWords, percentOf } from "./Package.js";

const SLUG = "ornek-danismanlik";
const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const customer = {
  ...(sample.brains[2] as BrainCard),
  state: "customer",
  phase: "P4",
} as BrainCard;
const pkg = (rest: object = {}) =>
  packageReply.parse({
    package: {
      id: guid(501),
      month_usd: 400,
      per_team_usd: 100,
      ask_reserve_usd: 20,
      storage_bytes: 1e9,
      seats: 5,
      teams: 3,
      rounds: 4,
      starts_on: "2026-12-01",
      ends_on: null,
      paper: null,
      created_by: guid(1),
      created_at: "2026-12-01T09:00:00Z",
    },
    storage_bytes: 1e9,
    month: "2026-12-01",
    lifts: [
      {
        id: guid(601),
        month: "2026-12-01",
        amount_usd: 100,
        reason: "Örnek ek tur",
        created_by: guid(1),
        created_at: "2026-12-08T10:00:00Z",
      },
    ],
    spent_usd: 410,
    share: 0.82,
    ...rest,
  });
const section = (rest: Partial<BrainSectionLine> = {}) => ({
  code: "D",
  pos: 1,
  us_only: false,
  name: "Depo ve sevkiyat",
  color: "data-1",
  definition: null,
  default: { name: "Operasyon", color: "data-1", definition: null },
  own: { name: true, color: false, definition: false },
  changed: { at: "2026-12-11T09:30:00Z", by: { id: guid(1), name: "Örnek Kurucu" } },
  ...rest,
});
const replies = (reply: unknown, more: Replies = {}): Replies => ({
  ...signedIn,
  [`GET /api/brains/${SLUG}`]: [200, { ...sample.brain, brain: customer }],
  [`GET /api/brains/${SLUG}/sections`]: [
    200,
    brainSectionsReply.parse({ sections_version: 2, sections: [section()] }),
  ],
  [`GET /api/brains/${SLUG}/package`]: [200, reply],
  [`GET /api/brains/${SLUG}/storage`]: [
    200,
    { used_bytes: 1e8, allowance_bytes: 1e9, level: "ok" },
  ],
  ...more,
});

describe("Ayarlar, contract list 7", () => {
  it("the month's bar: spent against the allowance with its lifts, and the share", async () => {
    open(`/brains/${SLUG}/settings`, replies(pkg()));
    const bar = await screen.findByRole("region", { name: "Bu ay" });
    expect(within(bar).getByText("410 $ / 500 $ · %82")).toBeTruthy();
    expect(bar.querySelector("[data-share]")?.getAttribute("data-share")).toBe("82");
  });

  it("reached by Paket ve para'yı aç (#bu-ay), the bar brings itself into view once the package is read", async () => {
    const seen: Element[] = [];
    const before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(this);
    };
    try {
      open(`/brains/${SLUG}/settings#bu-ay`, replies(pkg()));
      const bar = await screen.findByRole("region", { name: "Bu ay" });
      await waitFor(() => expect(seen).toContain(bar));
    } finally {
      Element.prototype.scrollIntoView = before;
    }
  });

  it("a full month: the words and the bar turn to the risk colour, the bar stops at 100", async () => {
    open(`/brains/${SLUG}/settings`, replies(pkg({ spent_usd: 525, share: 1.05 })));
    const bar = await screen.findByRole("region", { name: "Bu ay" });
    expect(within(bar).getByText("525 $ / 500 $ · %105").className).toContain("text-risk");
    const track = bar.querySelector("[data-share]");
    expect(track?.getAttribute("data-share")).toBe("100");
    expect(track?.className).toContain("progress-value]:bg-risk");
  });

  it("a role that may not see money gets no bar and no dollars at all", async () => {
    const guestPkg = pkg({ spent_usd: null, share: null });
    const money = {
      ...guestPkg,
      package: guestPkg.package && {
        ...guestPkg.package,
        month_usd: null,
        per_team_usd: null,
        ask_reserve_usd: null,
      },
      lifts: guestPkg.lifts.map((l) => ({ ...l, amount_usd: null })),
    };
    open(`/brains/${SLUG}/settings`, replies(packageReply.parse(money)));
    const block = await screen.findByRole("region", { name: "Paket ve para" });
    await new Promise((done) => setTimeout(done, 100));
    expect(screen.queryByRole("region", { name: "Bu ay" })).toBeNull();
    expect(block.textContent).not.toMatch(/\$/);
  });

  it("a changed section says when and who", async () => {
    open(`/brains/${SLUG}/settings`, replies(pkg()));
    expect(await screen.findByText(/^Değişti · \d\d\.\d\d\.2026 · Örnek Kurucu$/)).toBeTruthy();
  });

  it("a Brain marked for deletion shows the day and who asked in Tehlike bölgesi", async () => {
    const marked = {
      ...customer,
      life: "to_be_deleted",
      delete_after: "2026-12-25",
      delete_asked: { by: { id: guid(1), name: "Örnek Kurucu" }, at: "2026-12-11T09:00:00Z" },
    };
    open(`/brains/${SLUG}/settings`, {
      ...replies(pkg()),
      [`GET /api/brains/${SLUG}`]: [200, { ...sample.brain, brain: marked }],
    });
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    expect(
      within(zone).getByText(
        /^Silinecek: 25\.12\.2026 · (\d+ gün kaldı|bekleme bitti) · isteyen Örnek Kurucu$/,
      ),
    ).toBeTruthy();
  });

  it("the share is read to the server's four places: 0.29 is %29, not %28", () => {
    expect(percentOf(0.29)).toBe(29);
    expect(percentOf(0.57)).toBe(57);
    expect(percentOf(1.13)).toBe(113);
    expect(percentOf(0.9999)).toBe(99);
    expect(monthWords(pkg({ spent_usd: 145, share: 0.29 }))).toBe("145 $ / 500 $ · %29");
  });

  it("the words: Değişti, the month, the delete day", () => {
    // Put back to its default: Geçmiş has a line, but the section is not changed.
    expect(
      changedWord(
        section({ own: { name: false, color: false, definition: false } }) as BrainSectionLine,
      ),
    ).toBe("");
    // The day is Istanbul's: 22:30 UTC on the 11th is the 12th there.
    expect(
      changedWord(
        section({ changed: { at: "2026-12-11T22:30:00Z", by: null } }) as BrainSectionLine,
      ),
    ).toBe("Değişti · 12.12.2026");
    expect(changedWord(section({ changed: null }) as BrainSectionLine)).toBe("Değişti");
    expect(
      changedWord(
        section({
          own: { name: false, color: false, definition: false },
          changed: null,
        }) as BrainSectionLine,
      ),
    ).toBe("");
    expect(monthWords(pkg({ share: 1.05, spent_usd: 525 }))).toBe("525 $ / 500 $ · %105");
    expect(monthWords(pkg({ package: null, lifts: [], share: null, spent_usd: 9.4 }))).toBe(
      "9,40 $",
    );
    expect(monthWords(pkg({ spent_usd: null, share: null }))).toBeNull();
    const marked = {
      life: "to_be_deleted" as const,
      delete_after: "2026-12-25",
      delete_asked: { by: { id: guid(1), name: "Örnek Kurucu" }, at: "2026-12-11T09:00:00Z" },
    };
    const now = new Date(2026, 11, 11, 23, 30);
    expect(deleteLine(marked, now)).toBe(
      "Silinecek: 25.12.2026 · 14 gün kaldı · isteyen Örnek Kurucu",
    );
    expect(deleteLine({ ...marked, delete_asked: null }, now)).toBe(
      "Silinecek: 25.12.2026 · 14 gün kaldı",
    );
    expect(deleteLine(marked, new Date(2026, 11, 24, 0, 5))).toContain("· 1 gün kaldı ·");
    expect(deleteLine(marked, new Date(2026, 11, 25, 8))).toContain("· bekleme bitti ·");
    expect(deleteLine({ ...marked, delete_after: null })).toBeNull();
    expect(deleteLine({ ...marked, life: "active" })).toBeNull();
  });
});

describe("Bugün, the 80% and 100% notices", () => {
  const notice = queueLine.parse({
    id: guid(1001),
    kind: "allowance",
    title: "Örnek Danışmanlık bu ayın iş hakkının %80'ini kullandı.",
    state: "open",
    created_at: "2026-12-11T08:00:00Z",
    brain: { slug: SLUG, name: "Örnek Danışmanlık" },
    points_at: null,
    allowance: { level: 80, month: "2026-12-01" },
  });

  it("is a reason of its own, İş hakkı, decided with Gördüm", async () => {
    expect(reasonOf(notice)).toBe("allowance");
    expect(REASON_TITLE.allowance).toBe("İş hakkı");
    open("/today", {
      ...signedIn,
      "GET /api/queue?state=open&limit=50": [
        200,
        queueReply.parse({ items: [notice], next: null, next_id: null }),
      ],
    });
    const section = await waitFor(() => {
      const el = document.querySelector('[data-reason="allowance"]');
      if (!el) throw new Error("not yet");
      return el as HTMLElement;
    });
    expect(within(section).getByRole("heading", { name: "İş hakkı" })).toBeTruthy();
    expect(within(section).getByRole("button", { name: "Gördüm" })).toBeTruthy();
    expect(within(section).queryByRole("button", { name: "Reddet" })).toBeNull();
    expect(within(section).queryByRole("link", { name: "Paket ve para'yı aç" })).toBeNull();
    expect(
      within(section).getByRole("button", { name: "Gördüm" }).getAttribute("title"),
    ).toBeNull();
    expect(section.textContent).not.toMatch(/\$/);
    expect(KIND_WORD("allowance")).toBe("İş hakkı");
  });

  it("the 100% notice stands the same way", async () => {
    const full = {
      ...notice,
      id: guid(1002),
      allowance: { level: 100 as const, month: "2026-12-01" },
    };
    open("/today", {
      ...signedIn,
      "GET /api/queue?state=open&limit=50": [
        200,
        queueReply.parse({ items: [full], next: null, next_id: null }),
      ],
    });
    const section = await waitFor(() => {
      const el = document.querySelector('[data-reason="allowance"]');
      if (!el) throw new Error("not yet");
      return el as HTMLElement;
    });
    expect(within(section).getByRole("button", { name: "Gördüm" })).toBeTruthy();
    // At 100% there is a move left: the package, at its month bar.
    const go = within(section).getByRole("link", { name: "Paket ve para'yı aç" });
    expect(go.getAttribute("href")).toBe(`/brains/${SLUG}/settings#bu-ay`);
  });
});
