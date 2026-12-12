// Alan önizleme in Ayarlar (task S3.3): a definition written as a draft, the price, Önizle, the waiting state, the counts and
// examples, the words for a move into H, F or P, Uygula and Geri al, and the refusals. fetch answers with invented replies.

import { type BrainCard, brainSectionsReply, type ResectionLine } from "@hq/contracts";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../../test/fixtures.js";
import { open, type Replies, signedIn } from "../../test/open.js";
import {
  appliedSet,
  DRAFT_ID,
  draftSet,
  FOUR_THOUSAND,
  readySet,
  runningSet,
  TWELVE,
  undoneReply,
  WITH_GROUP,
} from "../../test/resection-fixtures.js";
import { moveWords, sourceWords, warnings } from "./Resection.js";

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
  await o.user.click(screen.getByRole("button", { name: "Kaydet" }));
  return { ...o, panel: await screen.findByRole("region", { name: "Alan önizleme" }) };
}

describe("Alan önizleme", () => {
  it("a definition made a draft says taslak on the row, shows the price, and moves nothing", async () => {
    const { calls, panel } = await toDraft(replies(draftSet()));
    expect(within(panel).getByText("0,90 $")).toBeTruthy();
    expect(within(panel).getByText(/1.507 canlı bilgiyi/)).toBeTruthy();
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

  it("a ready set moves both ways: counts, ten examples out and in, and the words for H and P", async () => {
    const { user, panel } = await toDraft(
      replies(draftSet(), {
        [`POST ${base}/resections/${DRAFT_ID}/preview`]: [202, { resection: readySet(TWELVE) }],
      }),
    );
    await user.click(within(panel).getByRole("button", { name: "Önizle" }));
    expect(await within(panel).findByText("12 bilgi yer değiştirir.")).toBeTruthy();
    expect(
      within(panel).getByText(/Operasyon: 9 bilgi buradan çıkar, 3 bilgi buraya gelir/),
    ).toBeTruthy();
    const counts = within(panel).getByRole("region", { name: "Alanların önce ve sonra sayıları" });
    expect(within(counts).getByText("−9")).toBeTruthy();
    const note = within(panel).getByRole("note").textContent ?? "";
    expect(note).toContain("bizde kalır");
    expect(note).toContain("kişisel bilgi sayılır, misafir görmez");
    expect(note).not.toContain("seviye");
    await user.click(within(counts).getByRole("button", { name: /^D\s*Operasyon/ }));
    // Nine out, with where each goes; three in, with where each comes from. No letters, no cut titles.
    expect(within(counts).getAllByText(/^→ /).length).toBe(9);
    expect(within(counts).getAllByText(/^← /).length).toBe(3);
    expect(counts.textContent).not.toContain("D → B");
    expect(counts.textContent).not.toContain("…");
  });

  it("4,000 moves are counted with their thousands and still show ten examples", async () => {
    const { user, panel } = await toDraft(
      replies(draftSet(), {
        [`POST ${base}/resections/${DRAFT_ID}/preview`]: [
          202,
          { resection: readySet(FOUR_THOUSAND, "big") },
        ],
      }),
    );
    await user.click(within(panel).getByRole("button", { name: "Önizle" }));
    expect(await within(panel).findByText("4.400 bilgi yer değiştirir.")).toBeTruthy();
    await user.click(within(panel).getByRole("button", { name: /^DOperasyon/ }));
    expect(within(panel).getAllByText("İlk 10 örnek gösteriliyor.").length).toBeGreaterThan(0);
  });

  it("a set of no moves says so and still lets the definition be applied", async () => {
    const { user, panel } = await toDraft(
      replies(draftSet(), {
        [`POST ${base}/resections/${DRAFT_ID}/preview`]: [202, { resection: readySet([]) }],
      }),
    );
    await user.click(within(panel).getByRole("button", { name: "Önizle" }));
    expect(await within(panel).findByText(/Hiçbir bilgi yer değiştirmez/)).toBeTruthy();
    expect(within(panel).getByRole("button", { name: "Uygula" })).toBeTruthy();
    expect(within(panel).queryByRole("note")).toBeNull();
  });

  it("Uygula is one POST to apply, then Geri al is one POST to undo", async () => {
    const { user, panel, calls } = await toDraft(
      replies(readySet(TWELVE), {
        [`POST ${base}/resections/${DRAFT_ID}/apply`]: [200, { resection: appliedSet() }],
        [`POST ${base}/resections/${DRAFT_ID}/undo`]: [200, undoneReply()],
      }),
    );
    await user.click(await within(panel).findByRole("button", { name: "Uygula" }));
    expect(
      await within(panel).findByText(/bilgi yer değiştirdi.*Geçmiş.te tek satır var/),
    ).toBeTruthy();
    expect(
      calls.filter((c) => c.call === `POST ${base}/resections/${DRAFT_ID}/apply`),
    ).toHaveLength(1);
    await user.click(within(panel).getByRole("button", { name: "Geri al" }));
    expect(await within(panel).findByText(/Geri alındı/)).toBeTruthy();
    expect(calls.filter((c) => c.call === `POST ${base}/resections/${DRAFT_ID}/undo`)).toHaveLength(
      1,
    );
  });

  it("over the cap says the new price and the cap, starts nothing, and leaves no Önizle", async () => {
    const dear = draftSet("mid");
    const { user, panel } = await toDraft(
      replies(dear, {
        [`POST ${base}/resections/${DRAFT_ID}/preview`]: [
          409,
          { error: "over_cap", cap_usd: 2, resection: dear },
        ],
      }),
    );
    await user.click(within(panel).getByRole("button", { name: "Önizle" }));
    const alert = (await within(panel).findByRole("alert")).textContent ?? "";
    expect(alert).toContain("3,23 $");
    expect(alert).toContain("üst sınır 2,00 $");
    expect(within(panel).queryByRole("button", { name: "Önizle" })).toBeNull();
    expect(within(panel).getByRole("button", { name: "Vazgeç" })).toBeTruthy();
    expect(within(panel).queryByText("Bilgiler yeni tanımla okunuyor.")).toBeNull();
  });

  it("applied says what moved and links Geçmiş", async () => {
    const { user, panel } = await toDraft(
      replies(readySet(TWELVE), {
        [`POST ${base}/resections/${DRAFT_ID}/apply`]: [200, undoneReply()],
      }),
    );
    await user.click(await within(panel).findByRole("button", { name: "Uygula" }));
    const said = (await within(panel).findByRole("status")).textContent ?? "";
    expect(said).toContain("12 bilgi yer değiştirdi: ");
    expect(said).toContain("Operasyon −9 +3, Pazar −2 +5, Ağ −1, İnsanlar +2, Sorunlar +2");
    expect(said).toContain("Operasyon −9");
    expect(within(panel).getByRole("link", { name: "Geçmiş'te aç" })).toBeTruthy();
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
    const { panel } = await toDraft(replies(readySet(TWELVE, "small", { stale: true })));
    expect((await within(panel).findByRole("alert")).textContent).toContain(
      "Bu taslak uygulanamaz",
    );
    expect(within(panel).queryByRole("button", { name: "Uygula" })).toBeNull();
  });

  it("a failed run says nothing moved", async () => {
    const { panel } = await toDraft(replies(draftSet("small", { state: "failed", cost_usd: 0.1 })));
    expect((await within(panel).findByRole("alert")).textContent).toContain(
      "Hiçbir bilgi yerinden oynamadı",
    );
  });

  it("words: a move into H or F stays ours, a move into P is level 3, nothing coming in says nothing", () => {
    const set = readySet(TWELVE);
    const by = (code: string) => set.counts?.find((c) => c.code === code);
    expect(warnings(by("H") as never)[0]).toContain("bizde kalır");
    expect(warnings(by("P") as never)[0]).toContain("kişisel bilgi sayılır, misafir görmez");
    expect(warnings(by("B") as never)).toEqual([]);
    expect(warnings(by("F") as never)).toEqual([]);
    expect(moveWords({ out: 214, in: 37 })).toBe("214 bilgi buradan çıkar, 37 bilgi buraya gelir");
  });

  it("each example shows its source, the name alone when it has no page, nothing when it has none", async () => {
    const { user, panel } = await toDraft(
      replies(draftSet(), {
        [`POST ${base}/resections/${DRAFT_ID}/preview`]: [202, { resection: readySet(TWELVE) }],
      }),
    );
    await user.click(within(panel).getByRole("button", { name: "Önizle" }));
    await within(panel).findByText("12 bilgi yer değiştirir.");
    await user.click(within(panel).getByRole("button", { name: /^D\s*Operasyon/ }));
    expect(
      within(panel).getAllByText(/^Kaynak: Örnek sözleşme \d\.pdf · \d+\. sayfa$/).length,
    ).toBeGreaterThan(0);
    expect(within(panel).getAllByText(/^Kaynak: Örnek sözleşme \d\.pdf$/).length).toBeGreaterThan(
      0,
    );
  });

  it("the ten that come in are other facts than the ten that go out", () => {
    const d = readySet(FOUR_THOUSAND, "big").counts?.find((c) => c.code === "D");
    const out = new Set(d?.examples_out.map((e) => e.claim_id));
    expect(d?.examples_in).toHaveLength(10);
    expect(d?.examples_out).toHaveLength(10);
    expect(d?.examples_in.filter((e) => out.has(e.claim_id))).toEqual([]);
    expect(
      new Set([...(d?.examples_in ?? []), ...(d?.examples_out ?? [])].map((e) => e.short)).size,
    ).toBe(20);
  });

  const withOurs = readySet(WITH_GROUP);
  const applyUrl = `POST ${base}/resections/${DRAFT_ID}/apply`;

  it("moves out of H or F are their own group, off by default: Uygula sends no flag unless it is ticked", async () => {
    const { user, panel, calls } = await toDraft(
      replies(withOurs, { [applyUrl]: [200, { resection: appliedSet() }] }),
    );
    const group = await within(panel).findByRole("region", { name: "Bizde olan bilgiler" });
    expect(group.textContent).toContain("4 bilgi");
    expect(group.textContent).toContain("müşteri görür");
    const tick = within(group).getByRole("checkbox", { name: /Bunları da taşı/ });
    expect(tick.getAttribute("aria-checked")).toBe("false");
    await user.click(within(panel).getByRole("button", { name: "Uygula" }));
    await within(panel).findByRole("status");
    expect(calls.find((c) => c.call === applyUrl)?.body).toBeUndefined();
  });

  it("ticked, Uygula sends include_out_of_ours", async () => {
    const { user, panel, calls } = await toDraft(
      replies(withOurs, { [applyUrl]: [200, { resection: appliedSet() }] }),
    );
    const group = await within(panel).findByRole("region", { name: "Bizde olan bilgiler" });
    await user.click(within(group).getByRole("checkbox", { name: /Bunları da taşı/ }));
    await user.click(within(panel).getByRole("button", { name: "Uygula" }));
    await within(panel).findByRole("status");
    expect(calls.find((c) => c.call === applyUrl)?.body).toEqual({ include_out_of_ours: true });
  });

  it.each([
    [409, "not_ready", "hazır değil"],
    [409, "stale", "Alanlar bu taslaktan sonra değişti"],
    [409, "set_changed", "bazı bilgiler değişti"],
    [409, "brain_archived", "arşivde"],
    [503, "copy_failed", "yedeği alınamadı"],
  ])(
    "Uygula refused with %i %s says it in plain words and moves nothing",
    async (status, error, words) => {
      const { user, panel } = await toDraft(
        replies(readySet(TWELVE), { [applyUrl]: [status, { error }] }),
      );
      await user.click(await within(panel).findByRole("button", { name: "Uygula" }));
      expect((await within(panel).findByRole("alert")).textContent).toContain(words);
      expect(within(panel).queryByRole("button", { name: "Geri al" })).toBeNull();
    },
  );

  it.each([
    ["not_applied", "uygulanmamış"],
    ["undo_expired", "30 gün"],
    ["stale", "yeniden değişti"],
  ])("Geri al refused with %s says it in plain words", async (error, words) => {
    const { user, panel } = await toDraft(
      replies(readySet(TWELVE), {
        [applyUrl]: [200, { resection: appliedSet() }],
        [`POST ${base}/resections/${DRAFT_ID}/undo`]: [409, { error }],
      }),
    );
    await user.click(await within(panel).findByRole("button", { name: "Uygula" }));
    await user.click(await within(panel).findByRole("button", { name: "Geri al" }));
    expect((await within(panel).findByRole("alert")).textContent).toContain(words);
  });

  it("ticking the group adds its four moves to the table, and unticked they are left out", async () => {
    const { user, panel } = await toDraft(replies(withOurs));
    expect(await within(panel).findByText("12 bilgi yer değiştirir.")).toBeTruthy();
    const counts = within(panel).getByRole("region", { name: "Alanların önce ve sonra sayıları" });
    const row = (name: RegExp) => within(counts).getByRole("button", { name }).textContent ?? "";
    expect(row(/^Y\s*Para/)).toContain("160");
    await user.click(within(panel).getByRole("checkbox", { name: /Bunları da taşı/ }));
    expect(await within(panel).findByText("16 bilgi yer değiştirir.")).toBeTruthy();
    expect(within(counts).getByRole("button", { name: /^Y\s*Para/ }).textContent).toContain("161");
  });

  it("a fact no file holds says it was typed by hand", () => {
    expect(sourceWords(null)).toBe("Kaynak: elle yazıldı");
    expect(sourceWords({ name: "Örnek sözleşme 9.pdf", page: null })).toBe(
      "Kaynak: Örnek sözleşme 9.pdf",
    );
  });

  it("Geri al that leaves facts where they are says how many", async () => {
    const { user, panel } = await toDraft(
      replies(readySet(TWELVE), {
        [applyUrl]: [200, { resection: appliedSet() }],
        [`POST ${base}/resections/${DRAFT_ID}/undo`]: [200, undoneReply(2)],
      }),
    );
    await user.click(await within(panel).findByRole("button", { name: "Uygula" }));
    await user.click(await within(panel).findByRole("button", { name: "Geri al" }));
    expect(
      await within(panel).findByText(/2 bilgi yerine dönmedi, sonradan değişmişti/),
    ).toBeTruthy();
  });

  it("leaving and coming back shows the preview that is still running or ready", async () => {
    const listed = (state: "running" | "ready") => ({
      resections: [{ ...(state === "ready" ? readySet(TWELVE) : runningSet()), codes: ["D"] }],
    });
    for (const state of ["running", "ready"] as const) {
      open(
        `/brains/${SLUG}/settings`,
        replies(state === "ready" ? readySet(TWELVE) : runningSet(), {
          [`GET ${base}/resections`]: [200, listed(state)],
        }),
      );
      const panel = await screen.findByRole("region", { name: "Alan önizleme" });
      if (state === "running")
        expect(within(panel).getByText("Bilgiler yeni tanımla okunuyor.")).toBeTruthy();
      else expect(await within(panel).findByText("12 bilgi yer değiştirir.")).toBeTruthy();
      cleanup();
    }
  });

  it("Kaydet twice makes one draft from the same words", async () => {
    const { user, calls, panel } = await toDraft(replies(draftSet()));
    expect(panel).toBeTruthy();
    const save = screen.getByRole("button", { name: "Kaydet" });
    await user.click(save);
    await user.click(save);
    expect(calls.filter((c) => c.call === `POST ${base}/resections`)).toHaveLength(1);
  });

  it("a founder's Geri al of a definition makes a draft with the kind's words; nothing is written live", async () => {
    const own = brainSectionsReply.parse({
      sections_version: 2,
      sections: sections.sections.map((x) =>
        x.code === "D"
          ? {
              ...x,
              definition: "Örnek değişmiş tanım",
              default: { ...x.default, definition: "Örnek kind tanımı" },
              own: { ...x.own, definition: true },
            }
          : x,
      ),
    });
    const { user, calls } = open(`/brains/${SLUG}/settings`, {
      ...replies(draftSet()),
      [`GET ${base}/sections`]: [200, own],
    });
    await user.click(await screen.findByRole("button", { name: /^D\s*Operasyon/ }));
    await user.click(screen.getByRole("button", { name: "Geri al: Operasyon" }));
    await screen.findByRole("region", { name: "Alan önizleme" });
    expect(calls.find((c) => c.call === `POST ${base}/resections`)?.body).toEqual({
      definitions: { D: "Örnek kind tanımı" },
    });
    expect(
      calls.filter((c) => c.call.startsWith("PATCH") || c.call.endsWith("/reset")),
    ).toHaveLength(0);
  });

  it("a kind with no definition: Geri al covers name and colour only, and says why", async () => {
    const own = brainSectionsReply.parse({
      sections_version: 2,
      sections: sections.sections.map((x) =>
        x.code === "D"
          ? {
              ...x,
              definition: "Örnek değişmiş tanım",
              default: { ...x.default, definition: null },
              own: { ...x.own, definition: true },
            }
          : x,
      ),
    });
    const { user } = open(`/brains/${SLUG}/settings`, {
      ...replies(draftSet()),
      [`GET ${base}/sections`]: [200, own],
    });
    await user.click(await screen.findByRole("button", { name: /^D\s*Operasyon/ }));
    expect(screen.getByText(/türünde tanım yok, tanım geri alınamaz/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Geri al/ })).toBeNull();
  });

  it("an engineer reads the definition and has no Geri al for it", async () => {
    const own = brainSectionsReply.parse({
      sections_version: 2,
      sections: sections.sections.map((x) =>
        x.code === "D" ? { ...x, own: { ...x.own, definition: true } } : x,
      ),
    });
    const { user } = open(`/brains/${SLUG}/settings`, {
      ...replies(draftSet()),
      "GET /api/me": [200, { ...sample.me, person: { ...sample.me.person, role: "engineer" } }],
      [`GET ${base}/sections`]: [200, own],
    });
    await user.click(await screen.findByRole("button", { name: /^D\s*Operasyon/ }));
    expect(screen.queryByRole("textbox", { name: "Tanım" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Geri al/ })).toBeNull();
  });

  it("Uygula pressed twice quickly sends one apply", async () => {
    const { user, panel, calls } = await toDraft(
      replies(readySet(TWELVE), { [applyUrl]: [200, { resection: appliedSet() }] }),
    );
    const press = await within(panel).findByRole("button", { name: "Uygula" });
    await user.dblClick(press);
    await within(panel).findByRole("status");
    expect(calls.filter((c) => c.call === applyUrl)).toHaveLength(1);
  });

  it("unticked, the example lists leave out the moves out of H and F too", async () => {
    const { user, panel } = await toDraft(replies(withOurs));
    await user.click(await within(panel).findByRole("button", { name: /^D\s*Operasyon/ }));
    const sorunlar = () => within(panel).queryAllByText(/^← Sorunlar$/).length;
    expect(sorunlar()).toBe(0);
    await user.click(within(panel).getByRole("checkbox", { name: /Bunları da taşı/ }));
    expect(sorunlar()).toBeGreaterThan(0);
  });

  it.each(["engineer", "guest", "customer"] as const)(
    "a %s cannot reach the preview: no way to make a draft, no Önizle, no dollar",
    async (role) => {
      open(`/brains/${SLUG}/settings`, {
        ...replies(draftSet()),
        "GET /api/me": [200, { ...sample.me, person: { ...sample.me.person, role } }],
      });
      await waitFor(() => expect(screen.getAllByText("Operasyon").length).toBeGreaterThan(0));
      const row = screen.queryByRole("button", { name: /^D\s*Operasyon/ });
      if (row) {
        const { default: userEvent } = await import("@testing-library/user-event");
        await userEvent.setup().click(row);
        // The definition is read, not written: no field to draft from.
        expect(screen.queryByRole("textbox", { name: "Tanım" })).toBeNull();
      }
      expect(screen.queryByRole("region", { name: "Alan önizleme" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Önizle" })).toBeNull();
      expect(document.body.textContent).not.toContain("0,90 $");
    },
  );

  it("a founder's definition is never saved directly: Kaydet makes a draft, and a rename still saves at once", async () => {
    const { user, calls } = open(`/brains/${SLUG}/settings`, {
      ...replies(draftSet()),
      [`PATCH ${base}/sections/D`]: [
        200,
        { sections_version: 1, section: { ...sections.sections[2], name: "Örnek Operasyon" } },
      ],
    });
    await user.click(await screen.findByRole("button", { name: /^D\s*Operasyon/ }));
    const name = screen.getByRole("textbox", { name: "Ad" });
    await user.clear(name);
    await user.type(name, "Örnek Operasyon");
    const def = screen.getByRole("textbox", { name: "Tanım" });
    await user.clear(def);
    await user.type(def, "Örnek yeni tanım");
    await user.click(screen.getByRole("button", { name: "Kaydet" }));
    await screen.findByRole("region", { name: "Alan önizleme" });
    expect(calls.find((c) => c.call.startsWith("PATCH"))?.body).toEqual({
      name: "Örnek Operasyon",
    });
    expect(calls.find((c) => c.call === `POST ${base}/resections`)?.body).toEqual({
      definitions: { D: "Örnek yeni tanım" },
    });
  });
});
