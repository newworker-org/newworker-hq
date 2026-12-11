// Kurallar (task K.2): five blocks from GET rules, read only; Onlar asks for the customer's read, which has no
// Sınırlar and no money; a line this Brain changed comes first with "bu Beyne özel"; a rule not yet built says so.

import { type BrainCard, rulesReply } from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, type Replies, signedIn } from "../test/open.js";

const SLUG = "ornek-danismanlik";
const customer = {
  ...(sample.brains[2] as BrainCard),
  state: "customer",
  phase: "P4",
} as BrainCard;
const line = (
  key: string,
  text: string,
  more: Partial<{ live: boolean; own: { by: string; at: string } }> = {},
) => ({
  key,
  text,
  live: more.live ?? true,
  own: more.own ?? null,
});
const ours = rulesReply.parse({
  brain: SLUG,
  view: "ours",
  blocks: [
    {
      key: "saklama",
      lines: [
        line("keep.files", "Yüklenen dosyalar Beyin silinene kadar saklanır."),
        line("keep.step_log_days", "Adım kayıtları 90 gün sonra silinir, Geçmiş satırları kalır.", {
          live: false,
        }),
      ],
    },
    { key: "kim", lines: [line("see.level_1", "1. düzey: herkese açık bilgi.")] },
    { key: "onay", lines: [line("gates.cap_raise", "Bir sınırı yükseltmeyi bir kişi onaylar.")] },
    {
      key: "bakim",
      lines: [
        line("upkeep.asleep_days", "60 gün dokunulmayan bir Beyin uykuya geçer.", { live: false }),
        line(
          "upkeep.proposals_a_morning",
          "Bakım her sabah en fazla 12 öneri getirir, kalanı bekler.",
          {
            live: false,
            own: { by: "Örnek Kurucu", at: "2026-12-10T22:30:00Z" },
          },
        ),
      ],
    },
    { key: "sinirlar", lines: [line("limits.month_usd", "Bu Beyin ayda en fazla 100 $ harcar.")] },
  ],
});
const theirs = rulesReply.parse({
  ...ours,
  view: "theirs",
  blocks: ours.blocks.filter((b) => b.key !== "sinirlar"),
});

const replies = (more: Replies = {}): Replies => ({
  ...signedIn,
  [`GET /api/brains/${SLUG}`]: [200, { ...sample.brain, brain: customer }],
  [`GET /api/brains/${SLUG}/rules`]: [200, ours],
  [`GET /api/brains/${SLUG}/rules?gorunum=onlar`]: [200, theirs],
  ...more,
});

const TITLES = ["Saklama", "Kim görür", "Her zaman bir kişi onaylar", "Bakım", "Sınırlar"];
const regions = () =>
  screen
    .getAllByRole("region")
    .map((r) => r.getAttribute("aria-label") ?? "")
    .filter((name) => TITLES.includes(name));

describe("Kurallar", () => {
  it("is a tab of the Brain with five blocks in order", async () => {
    open(`/brains/${SLUG}/rules`, replies());
    await headingIs("Kurallar");
    expect(await screen.findByRole("link", { name: "Kurallar" })).toBeTruthy();
    await screen.findByText("Yüklenen dosyalar Beyin silinene kadar saklanır.");
    expect(regions()).toEqual(TITLES);
    expect(screen.getByText("Bu Beyin ayda en fazla 100 $ harcar.")).toBeTruthy();
  });

  it("a rule not yet built says so; a line this Brain changed comes first, with who and when", async () => {
    open(`/brains/${SLUG}/rules`, replies());
    const bakim = await screen.findByRole("region", { name: "Bakım" });
    const items = within(bakim)
      .getAllByRole("listitem")
      .map((li) => li.textContent ?? "");
    expect(items[0]).toContain("12 öneri");
    // Its own value is no more built than the house's: both marks. The day is Istanbul's (01:30 on 11.12).
    expect(items[0]).toContain("bu Beyne özel · Örnek Kurucu · 11.12.2026 · henüz uygulanmıyor");
    expect(items[1]).toContain("henüz uygulanmıyor");
    // The head counts this Brain's own rules.
    expect(screen.getByText("1 kural bu Beyne özel.")).toBeTruthy();
    // Read only: nothing to press.
    expect(within(bakim).queryAllByRole("button")).toEqual([]);
  });

  it("in Onlar it asks for the customer's read: no Sınırlar, no money", async () => {
    const { user, calls } = open(`/brains/${SLUG}/rules`, replies());
    await screen.findByText("Bu Beyin ayda en fazla 100 $ harcar.");
    await user.click(within(screen.getByRole("banner")).getByRole("button", { name: "Onlar" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "Sınırlar" })).toBeNull());
    expect(calls.some((c) => c.call === `GET /api/brains/${SLUG}/rules?gorunum=onlar`)).toBe(true);
    expect(document.body.textContent).not.toContain("$");
  });

  it("a Brain with nothing of its own has no count under the heading", async () => {
    const plain = rulesReply.parse({
      ...ours,
      blocks: ours.blocks.map((b) => ({ ...b, lines: b.lines.map((l) => ({ ...l, own: null })) })),
    });
    open(`/brains/${SLUG}/rules`, replies({ [`GET /api/brains/${SLUG}/rules`]: [200, plain] }));
    await screen.findByText("Yüklenen dosyalar Beyin silinene kadar saklanır.");
    expect(screen.queryByText(/bu Beyne özel/)).toBeNull();
  });

  it("a customer's person always asks for the customer's read, with no switch to press", async () => {
    const { calls } = open(
      `/brains/${SLUG}/rules`,
      replies({
        "GET /api/me": [200, { ...sample.me, person: { ...sample.me.person, role: "customer" } }],
      }),
    );
    await screen.findByText("Yüklenen dosyalar Beyin silinene kadar saklanır.");
    expect(screen.queryByRole("region", { name: "Sınırlar" })).toBeNull();
    expect(calls.some((c) => c.call === `GET /api/brains/${SLUG}/rules?gorunum=onlar`)).toBe(true);
  });

  it("an error says what went wrong and offers to try again", async () => {
    open(
      `/brains/${SLUG}/rules`,
      replies({ [`GET /api/brains/${SLUG}/rules`]: [500, { error: "x" }] }),
    );
    expect(await screen.findByRole("button", { name: "Yeniden dene" })).toBeTruthy();
    expect(screen.getByText("Kurallar yüklenemedi.")).toBeTruthy();
  });
});
