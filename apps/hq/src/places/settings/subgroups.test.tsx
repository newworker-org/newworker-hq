// Alt gruplar in Ayarlar, Alanlar (task S6.1): the states with 0, 12 and 300 subgroups, and each act as one call.
// fetch answers with invented replies (src/test/fixtures-subgroups.ts), Örnek names only.

import { type BrainCard, brainSectionsReply } from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../../test/fixtures.js";
import { countsSample, sectionSample, subgroupOf } from "../../test/fixtures-subgroups.js";
import { open, type Replies, signedIn } from "../../test/open.js";
import { subgroupSentence } from "../historyWords.js";
import { actRefusal, countWords, formClash, keeps, pageOf, signWords } from "./Subgroups.js";

const SLUG = "ornek-danismanlik";
const customer = {
  ...(sample.brains[2] as BrainCard),
  state: "customer",
  phase: "P4",
} as BrainCard;
const sections = brainSectionsReply.parse({
  sections_version: 1,
  sections: [
    ["I", "Kimlik", "data-2"],
    ["B", "Pazar", "data-3"],
  ].map(([code, name, color], i) => ({
    code,
    pos: i + 1,
    us_only: false,
    name,
    color,
    definition: `Örnek tanım ${code}.`,
    default: { name, color, definition: `Örnek tanım ${code}.` },
    own: { name: false, color: false, definition: false },
  })),
});
const replies = (subgroups: number, more: Replies = {}): Replies => ({
  ...signedIn,
  [`GET /api/brains/${SLUG}`]: [200, { ...sample.brain, brain: customer }],
  [`GET /api/brains/${SLUG}/sections`]: [200, sections],
  [`GET /api/brains/${SLUG}/package`]: [
    200,
    { package: null, storage_bytes: 50_000_000_000, month: "2026-12-01", lifts: [] },
  ],
  [`GET /api/brains/${SLUG}/storage`]: [
    200,
    { used_bytes: 0, allowance_bytes: 50_000_000_000, level: "ok" },
  ],
  [`GET /api/brains/${SLUG}/subgroups`]: [200, countsSample(subgroups)],
  [`GET /api/brains/${SLUG}/subgroups/B`]: [200, sectionSample("B", subgroups)],
  [`GET /api/brains/${SLUG}/subgroups/I`]: [200, sectionSample("I", 0, 0)],
  ...more,
});

/** The row button a name sits in. */
const rowOf = (name: HTMLElement) => name.closest("button") as HTMLElement;

/** Opens Ayarlar and unfolds Pazar (B); answers its Alt gruplar block. */
async function pazar(subgroups: number, more: Replies = {}) {
  const at = open(`/brains/${SLUG}/settings`, replies(subgroups, more));
  const areas = await screen.findByRole("region", { name: "Alanlar" });
  const row = await within(areas).findByRole("button", { name: /Pazar/ });
  await at.user.click(row);
  const block = await within(areas).findByRole("region", { name: "Alt gruplar" });
  return { ...at, areas, block };
}

describe("Alt gruplar: the words", () => {
  it("says signs, the legal forms that differ, who stays, and pages of 50", () => {
    // Facts and links apart; a count that is 0 is left out.
    expect(signWords(subgroupOf(0))).toBe("38 bilgi · 2 bağ · elle");
    expect(signWords(subgroupOf(1))).toBe("36 bilgi · 3 bağ · kimlik no");
    expect(signWords(subgroupOf(3))).toBe("2 bilgi");
    expect(signWords(subgroupOf(4))).toBe("1 bilgi · 1 bağ");
    expect(signWords({ ...subgroupOf(3), facts: 0, links: 1, signs: 1 })).toBe("1 bağ");
    expect(signWords({ ...subgroupOf(3), facts: 0, links: 0, signs: 0 })).toBe("0 bilgi");
    expect(formClash(subgroupOf(1), subgroupOf(2))).toEqual(["A.Ş.", "Ltd."]);
    expect(formClash(subgroupOf(1), subgroupOf(0))).toBeNull();
    expect(keeps(subgroupOf(3), subgroupOf(1)).id).toBe(subgroupOf(1).id);
    const many = Array.from({ length: 300 }, (_, i) => subgroupOf(i));
    expect(pageOf(many, "", 2)).toMatchObject({ from: 51, to: 100, total: 300, pages: 6 });
    expect(pageOf(many, "", 99).page).toBe(6);
    const found = pageOf(many, "örnek TRAKYA", 1);
    expect(found.total).toBe(many.filter((m) => m.name.startsWith("Örnek Trakya")).length);
    expect(found.rows.every((r) => r.name.startsWith("Örnek Trakya"))).toBe(true);
    // Every name is its own, and none is the Brain's.
    const all = Array.from({ length: 300 }, (_, i) => subgroupOf(i, 300).name);
    expect(new Set(all).size).toBe(300);
    expect(all.some((x) => x.includes("Danışmanlık"))).toBe(false);
    expect(countWords(countsSample(12), "B")).toBe("12 alt grup");
    expect(countWords(undefined, "B")).toBe("");
    // A press that changes nothing never says "Kaydedilemedi".
    expect(actRefusal("no_change")).toBe("Bu zaten böyle; değişecek bir şey yok.");
    expect(actRefusal("no_subgroup")).toContain("En az biri alt grup olmalı");
    expect(actRefusal("other_section")).toContain("ayrı alanlarda");
  });
});

describe("Alt gruplar: the sample replies agree at any line", () => {
  it("raising the line to 3 moves exactly the subgroups with 2 signs, and nothing else", () => {
    const at2 = sectionSample("B", 12);
    const at3 = sectionSample("B", 12, 40, 3);
    const two = at2.subgroups.filter((s) => s.signs === 2 && !s.by_hand && !s.keyed);
    expect([at2.subgroups.length, at2.candidates.total]).toEqual([12, 40]);
    expect(two.length).toBe(9);
    expect([at3.subgroups.length, at3.candidates.total]).toEqual([3, 49]);
    expect(
      at3.candidates.items
        .filter((c) => c.signs === 2)
        .map((c) => c.id)
        .sort(),
    ).toEqual(two.map((t) => t.id).sort());
    const counts = countsSample(12, { value: 3, house: 2, own: true });
    const before = countsSample(12);
    for (const s of counts.sections) {
      const was = before.sections.find((b) => b.code === s.code);
      // Every section keeps its things: what leaves the subgroups joins the candidates.
      expect(s.subgroups + s.candidates).toBe((was?.subgroups ?? 0) + (was?.candidates ?? 0));
    }
    expect(counts.sections.find((s) => s.code === "B")).toMatchObject({
      subgroups: 3,
      candidates: 49,
    });
    expect(counts.sections.find((s) => s.code === "I")).toMatchObject({
      subgroups: 15,
      candidates: 5,
    });
  });
});

describe("Alt gruplar: the states", () => {
  it("0 subgroups: one plain sentence, and the candidates under the line", async () => {
    const { block, areas } = await pazar(0);
    expect(
      await within(block).findByText(/Bu alanda henüz alt grup yok\. Bir konu en az 2 bilgi/),
    ).toBeTruthy();
    expect(within(block).getByText("0 alt grup · 40 aday")).toBeTruthy();
    expect(within(block).getByRole("button", { name: /40 aday/ })).toBeTruthy();
    expect(within(areas).getByText("0 alt grup")).toBeTruthy();
    expect(within(areas).getByText("20 alt grup")).toBeTruthy();
  });

  it("12 subgroups: every one in sight with its signs, no search", async () => {
    const { block } = await pazar(12);
    await within(block).findByText("Örnek Kervan");
    expect(within(block).getByText("38 bilgi · 2 bağ · elle")).toBeTruthy();
    expect(within(block).getAllByText(/\d bilgi|\d bağ/).length).toBe(12);
    expect(within(block).queryByRole("textbox", { name: "Alt gruplarda ara" })).toBeNull();
    expect(within(block).getByText("12 alt grup · 40 aday")).toBeTruthy();
  });

  it("300 subgroups: 50 a page, a search, and the count of the whole", async () => {
    const { block, user } = await pazar(300);
    await within(block).findByText("1 - 50 / 300");
    expect(within(block).getAllByText(/\d bilgi|\d bağ/).length).toBe(50);
    await user.click(within(block).getByRole("button", { name: "Sonraki sayfa" }));
    expect(within(block).getByText("51 - 100 / 300")).toBeTruthy();
    await user.type(
      within(block).getByRole("textbox", { name: "Alt gruplarda ara" }),
      "Karadeniz Gıda",
    );
    expect(within(block).getByText("1 - 1 / 1")).toBeTruthy();
    expect(within(block).getByText("Örnek Karadeniz Gıda")).toBeTruthy();
  });
});

describe("Alt gruplar: the acts", () => {
  it("rename sends the new name once", async () => {
    const { block, user, calls } = await pazar(12, {
      [`POST /api/brains/${SLUG}/subgroups/things/${subgroupOf(0).id}/name`]: [
        200,
        { id: subgroupOf(0).id, name: "Örnek Kervan Yeni" },
      ],
    });
    await user.click(rowOf(await within(block).findByText("Örnek Kervan")));
    const name = within(block).getByRole("textbox", { name: "Ad" });
    await user.clear(name);
    await user.type(name, "Örnek Kervan Yeni");
    await user.click(within(block).getByRole("button", { name: "Kaydet" }));
    await waitFor(() =>
      expect(calls.filter((c) => c.call.startsWith("POST"))).toEqual([
        {
          call: `POST /api/brains/${SLUG}/subgroups/things/${subgroupOf(0).id}/name`,
          body: { name: "Örnek Kervan Yeni" },
        },
      ]),
    );
  });

  it("Aynı mı? warns on two legal forms, merges on Aynı, and Geri al takes it back", async () => {
    const a = subgroupOf(2); // Ltd.
    const b = subgroupOf(1); // A.Ş., older: it stays
    const { block, user, calls } = await pazar(12, {
      [`POST /api/brains/${SLUG}/subgroups/merge`]: [
        200,
        { match_id: "00000000-0000-4000-8000-000000009001", kept: b.id, merged: a.id },
      ],
      [`POST /api/brains/${SLUG}/subgroups/merges/00000000-0000-4000-8000-000000009001/undo`]: [
        200,
        { undone: true, match_id: "00000000-0000-4000-8000-000000009001" },
      ],
    });
    await user.click(rowOf(await within(block).findByText(a.name)));
    await user.click(within(block).getByRole("button", { name: "Aynı mı?" }));
    await user.click(await screen.findByText(new RegExp(`^${b.name} ·`)));
    expect(within(block).getByText(`${a.name} ile ${b.name} aynı mı?`)).toBeTruthy();
    expect(within(block).getByText(/“Örnek Liman A\.Ş\.” adı kalır/)).toBeTruthy();
    expect(
      within(block).getByText(/Biri Ltd\., öteki A\.Ş\.: iki ayrı şirket olabilir/),
    ).toBeTruthy();
    await user.click(within(block).getByRole("button", { name: "Aynı" }));
    expect(
      await within(block).findByText(
        /Birleştirildi: Örnek Liman Ltd\., Örnek Liman A\.Ş\. içine girdi/,
      ),
    ).toBeTruthy();
    await user.click(within(block).getByRole("button", { name: "Geri al" }));
    expect(await within(block).findByText("Geri alındı. İkisi yine ayrı.")).toBeTruthy();
    expect(calls.filter((c) => c.call.startsWith("POST")).map((c) => c.body)).toEqual([
      { a: a.id, b: b.id },
      undefined,
    ]);
  });

  it("Alt grup yap on a candidate, and the line changed and taken back in one click", async () => {
    const candidate = sectionSample("B", 12).candidates.items[0];
    // The counts as the server would read them after each change of the line.
    let now = countsSample(12);
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    const { block, user, calls, areas } = await pazar(12, {
      [`GET /api/brains/${SLUG}/subgroups`]: () => json(now),
      [`GET /api/brains/${SLUG}/subgroups/B`]: () =>
        json(sectionSample("B", 12, 40, now.line.value)),
      [`POST /api/brains/${SLUG}/subgroups/things/${candidate?.id}/make`]: [
        200,
        { id: candidate?.id },
      ],
      [`PUT /api/brains/${SLUG}/subgroups/line`]: () => {
        now = countsSample(12, { value: 3, house: 2, own: true });
        return json(now);
      },
      [`DELETE /api/brains/${SLUG}/subgroups/line`]: () => {
        now = countsSample(12);
        return json(now);
      },
    });
    await user.click(within(block).getByRole("button", { name: /40 aday/ }));
    await user.click(
      within(block).getAllByRole("button", { name: "Alt grup yap" })[0] as HTMLElement,
    );
    await waitFor(() =>
      expect(calls.some((c) => c.call.endsWith(`${candidate?.id}/make`))).toBe(true),
    );
    // Said above the list like a merge, but with no Geri al: a thing is never deleted.
    const madeLine = await within(block).findByText(
      `Alt grup yapıldı: ${candidate?.name}. Bu geri alınamaz; gerekirse başka bir alt grupla birleştirin.`,
    );
    expect(madeLine.closest("[role=status]")?.querySelector("button")).toBeNull();

    await user.click(within(areas).getByRole("button", { name: /2 bilgi ya da bağ/ }));
    await user.click(await screen.findByText("3 bilgi ya da bağ"));
    expect(await within(areas).findByText("3 alt grup")).toBeTruthy();
    // Only the 2-sign subgroups moved: Pazar's nine went under the line, I lost its five.
    expect(within(areas).getByText("15 alt grup")).toBeTruthy();
    expect(await within(block).findByText("3 alt grup · 49 aday")).toBeTruthy();
    // A 2-sign subgroup is now a candidate; a strong one stays.
    expect(within(block).getByText(subgroupOf(3).name).closest("[data-candidate]")).toBeTruthy();
    expect(within(block).getByText("Örnek Liman Ltd.")).toBeTruthy();
    expect(within(areas).getByText("Değişti")).toBeTruthy();
    await user.click(within(areas).getByRole("button", { name: "Geri al: 2" }));
    expect(await within(areas).findByText("12 alt grup")).toBeTruthy();
    expect(await within(block).findByText("12 alt grup · 40 aday")).toBeTruthy();
    expect(within(areas).queryByRole("button", { name: "Geri al: 2" })).toBeNull();
    expect(
      calls.filter((c) => c.call.includes("/subgroups/line")).map((c) => [c.call, c.body]),
    ).toEqual([
      [`PUT /api/brains/${SLUG}/subgroups/line`, { value: 3 }],
      [`DELETE /api/brains/${SLUG}/subgroups/line`, undefined],
    ]);
  });

  it("an archived Brain: the subgroups are read, no act is offered", async () => {
    const { block, areas, user } = await pazar(12, {
      [`GET /api/brains/${SLUG}`]: [
        200,
        { ...sample.brain, brain: { ...customer, life: "archived" } },
      ],
    });
    await user.click(rowOf(await within(block).findByText("Örnek Kervan")));
    expect(
      within(block).getByText("Alt grupları kurucular ve mühendisler değiştirir."),
    ).toBeTruthy();
    expect(within(block).queryByRole("button", { name: "Aynı mı?" })).toBeNull();
    expect(within(areas).queryByRole("button", { name: /bilgi ya da bağ/ })).toBeNull();
  });
});

describe("Alt gruplar: the Geçmiş lines", () => {
  it("each act says what it did, in one sentence", () => {
    expect(subgroupSentence("subgroup_rename", "Örnek Kervan Yeni")).toBe(
      "Alt grubun adı değişti: Örnek Kervan Yeni",
    );
    expect(subgroupSentence("subgroup_merge", "Örnek Liman Ltd. → Örnek Liman A.Ş.")).toBe(
      "Alt gruplar birleştirildi: Örnek Liman Ltd. → Örnek Liman A.Ş.",
    );
    expect(subgroupSentence("subgroup_make", "Örnek Battaniye 138")).toBe(
      "Alt grup yapıldı: Örnek Battaniye 138",
    );
    expect(subgroupSentence("rule_set", "things.subgroup_at", "3")).toBe("Alt grup çizgisi 3 oldu");
    expect(subgroupSentence("rule_reset", "things.subgroup_at")).toBe(
      "Alt grup çizgisi olağan ayarına döndü",
    );
    expect(subgroupSentence("subgroup_unmerge", "Örnek Liman Ltd. → Örnek Liman A.Ş.")).toBe(
      "Alt grup birleştirmesi geri alındı: Örnek Liman Ltd. → Örnek Liman A.Ş.",
    );
    expect(subgroupSentence("section_edit", "B")).toBeNull();
  });
});
