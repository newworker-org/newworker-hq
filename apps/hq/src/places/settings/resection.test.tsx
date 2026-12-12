// Alan önizleme in Ayarlar (task S3.3): a definition written as a draft, the price, Önizle, the waiting state, the counts and
// examples, the words for a move into H, F or P, Uygula and Geri al, and the refusals. fetch answers with invented replies.

import { type BrainCard, brainSectionsReply, type ResectionLine } from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../../test/fixtures.js";
import { open, type Replies, signedIn } from "../../test/open.js";
import { DRAFT_ID, draftSet, readySet, runningSet } from "../../test/resection-fixtures.js";
import { moveWords, refusalWords, warnings } from "./Resection.js";

const SLUG = "ornek-danismanlik";
const customer = {
  ...(sample.brains[2] as BrainCard),
  state: "customer",
  phase: "P4",
} as BrainCard;
const KIND = [
  ["I", "Kimlik", "data-2", false],
  ["B", "Pazar", "data-3", false],
  ["D", "Operasyon", "data-1", false],
  ["N", "Ağ", "data-5", false],
  ["P", "İnsanlar", "data-4", false],
  ["Y", "Para ve kurallar", "data-6", false],
  ["H", "Sorunlar", "grey-4", true],
  ["F", "Uygunluk", "grey-5", true],
] as const;
const sections = brainSectionsReply.parse({
  sections_version: 1,
  sections: KIND.map(([code, name, color, us_only], i) => ({
    code,
    pos: i + 1,
    us_only,
    name,
    color,
    definition: `Örnek tanım ${code}.`,
    default: { name, color, definition: `Örnek tanım ${code}.` },
    own: { name: false, color: false, definition: false },
  })),
});

const base = `/api/brains/${SLUG}`;
const one = (r: ResectionLine) => [200, { resection: r }] as const;
const replies = (first: ResectionLine, more: Replies = {}): Replies => ({
  ...signedIn,
  [`GET ${base}`]: [200, { ...sample.brain, brain: customer }],
  [`GET ${base}/sections`]: [200, sections],
  [`GET ${base}/package`]: [
    200,
    { package: null, storage_bytes: 50_000_000_000, month: "2026-12-01", lifts: [] },
  ],
  [`GET ${base}/storage`]: [200, { used_bytes: 0, allowance_bytes: 50_000_000_000, level: "ok" }],
  [`POST ${base}/resections`]: [201, { resection: first }],
  [`GET ${base}/resections/${DRAFT_ID}`]: one(first),
  ...more,
});

/** Opens Ayarlar, writes a new definition for D and makes the draft. */
async function toDraft(rep: Replies) {
  const o = open(`/brains/${SLUG}/settings`, rep);
  await waitFor(() => expect(screen.getAllByText("Operasyon").length).toBeGreaterThan(0));
  await o.user.click(await screen.findByRole("button", { name: /^DOperasyon/ }));
  const def = screen.getByRole("textbox", { name: "Tanım" });
  await o.user.clear(def);
  await o.user.type(def, "Örnek yeni tanım");
  await o.user.click(screen.getByRole("button", { name: "Taslak yap ve önizle" }));
  return { ...o, panel: await screen.findByRole("region", { name: "Alan önizleme" }) };
}

describe("Alan önizleme", () => {
  it("a definition made a draft says taslak on the row, shows the price, and moves nothing", async () => {
    const { calls, panel } = await toDraft(replies(draftSet()));
    expect(within(panel).getByText("0,42 $")).toBeTruthy();
    expect(within(panel).getByText(/520 canlı bilgiyi/)).toBeTruthy();
    expect(screen.getAllByText(/taslak/).length).toBeGreaterThan(0);
    expect(calls.find((c) => c.call === `POST ${base}/resections`)?.body).toEqual({
      definitions: { D: "Örnek yeni tanım" },
    });
    expect(calls.filter((c) => c.call.includes("/preview"))).toHaveLength(0);
    expect(calls.filter((c) => c.call.startsWith("PATCH"))).toHaveLength(0);
  });

  it("Önizle starts the run and the screen waits, with a live line", async () => {
    const { user, panel } = await toDraft(
      replies(draftSet(), {
        [`POST ${base}/resections/${DRAFT_ID}/preview`]: [202, { resection: runningSet() }],
      }),
    );
    await user.click(within(panel).getByRole("button", { name: "Önizle" }));
    expect(await within(panel).findByRole("status")).toBeTruthy();
    expect(within(panel).getByText("Bilgiler yeni tanımla okunuyor.")).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "Uygula" })).toBeNull();
  });

  it("a ready set shows counts before and after, and the examples out and in, with the words for H and P", async () => {
    const { user, panel } = await toDraft(
      replies(draftSet(), {
        [`POST ${base}/resections/${DRAFT_ID}/preview`]: [202, { resection: readySet(214) }],
      }),
    );
    await user.click(within(panel).getByRole("button", { name: "Önizle" }));
    expect(await within(panel).findByText("214 bilgi yer değiştirir.")).toBeTruthy();
    expect(
      within(panel).getByText(/D Operasyon: 214 bilgi buradan çıkar, 0 bilgi buraya gelir/),
    ).toBeTruthy();
    const counts = within(panel).getByRole("region", { name: "Alanların önce ve sonra sayıları" });
    expect(within(counts).getByText("−214")).toBeTruthy();
    expect(within(panel).getByRole("note").textContent).toContain("bizde kalır");
    expect(within(panel).getByRole("note").textContent).toContain("seviye 3");
    await user.click(within(counts).getByRole("button", { name: /^DOperasyon/ }));
    expect(within(counts).getAllByText(/Kaynak: Örnek sözleşme/).length).toBe(10);
  });

  it("4,000 moves are counted with their thousands and still show ten examples", async () => {
    const { user, panel } = await toDraft(
      replies(draftSet(), {
        [`POST ${base}/resections/${DRAFT_ID}/preview`]: [202, { resection: readySet(4000) }],
      }),
    );
    await user.click(within(panel).getByRole("button", { name: "Önizle" }));
    expect(await within(panel).findByText("4.000 bilgi yer değiştirir.")).toBeTruthy();
    await user.click(within(panel).getByRole("button", { name: /^DOperasyon/ }));
    expect(within(panel).getAllByText("İlk 10 örnek gösteriliyor.").length).toBeGreaterThan(0);
  });

  it("a set of no moves says so and still lets the definition be applied", async () => {
    const { user, panel } = await toDraft(
      replies(draftSet(), {
        [`POST ${base}/resections/${DRAFT_ID}/preview`]: [202, { resection: readySet(0) }],
      }),
    );
    await user.click(within(panel).getByRole("button", { name: "Önizle" }));
    expect(await within(panel).findByText(/Hiçbir bilgi yer değiştirmez/)).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Uygula" })).toBeTruthy();
    expect(within(panel).queryByRole("note")).toBeNull();
  });

  it("Uygula is one POST to apply, then Geri al is one POST to undo", async () => {
    const { user, panel, calls } = await toDraft(
      replies(readySet(12), {
        [`POST ${base}/resections/${DRAFT_ID}/apply`]: [
          200,
          { ok: true, history_id: "00000000-0000-4000-8000-0000000000aa" },
        ],
        [`POST ${base}/resections/${DRAFT_ID}/undo`]: [200, { ok: true }],
      }),
    );
    await user.click(await within(panel).findByRole("button", { name: "Uygula" }));
    expect(await within(panel).findByText(/Uygulandı\. Geçmiş'te tek satır var/)).toBeTruthy();
    expect(
      calls.filter((c) => c.call === `POST ${base}/resections/${DRAFT_ID}/apply`),
    ).toHaveLength(1);
    await user.click(within(panel).getByRole("button", { name: "Geri al" }));
    expect(await within(panel).findByText(/Geri alındı/)).toBeTruthy();
    expect(calls.filter((c) => c.call === `POST ${base}/resections/${DRAFT_ID}/undo`)).toHaveLength(
      1,
    );
  });

  it("over the cap says the new price and starts nothing", async () => {
    const dear = draftSet({ est_usd: 3.2 });
    const { user, panel } = await toDraft(
      replies(draftSet(), {
        [`POST ${base}/resections/${DRAFT_ID}/preview`]: [
          409,
          { error: "over_cap", resection: dear },
        ],
      }),
    );
    // The draft keeps the new price: the screen asks again and says it.
    await user.click(within(panel).getByRole("button", { name: "Önizle" }));
    expect(refusalWords("over_cap", 3.2)).toContain("3,20 $");
    expect((await within(panel).findByRole("alert")).textContent).toContain("üst sınırı aşıyor");
    expect(within(panel).queryByText("Bilgiler yeni tanımla okunuyor.")).toBeNull();
  });

  it.each([
    [409, "busy", "başka bir önizleme sürüyor"],
    [503, "no_price", "fiyat ya da ajan kartı tanımlı değil"],
    [409, "stale", "Alanlar bu taslaktan sonra değişti"],
  ])("a %i %s is said in plain words", async (status, error, words) => {
    const { user, panel } = await toDraft(
      replies(draftSet(), { [`POST ${base}/resections/${DRAFT_ID}/preview`]: [status, { error }] }),
    );
    await user.click(within(panel).getByRole("button", { name: "Önizle" }));
    expect((await within(panel).findByRole("alert")).textContent).toContain(words);
  });

  it("a set whose sections moved on is stale: the words, and no Uygula", async () => {
    const { panel } = await toDraft(replies(readySet(12, { stale: true })));
    expect((await within(panel).findByRole("alert")).textContent).toContain(
      "Bu taslak uygulanamaz",
    );
    expect(within(panel).queryByRole("button", { name: "Uygula" })).toBeNull();
  });

  it("a failed run says nothing moved", async () => {
    const { panel } = await toDraft(replies(draftSet({ state: "failed", cost_usd: 0.1 })));
    expect((await within(panel).findByRole("alert")).textContent).toContain(
      "Hiçbir bilgi yerinden oynamadı",
    );
  });

  it("words: a move into H or F stays ours, a move into P is level 3, nothing coming in says nothing", () => {
    const set = readySet(100);
    const by = (code: string) => set.counts?.find((c) => c.code === code);
    expect(warnings(by("H") as never)[0]).toContain("bizde kalır");
    expect(warnings(by("P") as never)[0]).toContain("seviye 3");
    expect(warnings(by("B") as never)).toEqual([]);
    expect(warnings(by("F") as never)).toEqual([]);
    expect(moveWords({ out: 214, in: 37 })).toBe("214 bilgi buradan çıkar, 37 bilgi buraya gelir");
  });
});
