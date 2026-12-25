import type { HubOursChange } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { again, linesOf } from "./changes.js";

const nil = { stage: null, was: null, person: null, by: null, within: null, product: null };
const base = { id: "d", object_id: "r", at: "", name: "Örnek", state: "waiting" as const };
const change = (
  object: HubOursChange["object"],
  words: HubOursChange["change"],
  on: Partial<HubOursChange> = {},
): HubOursChange => ({
  ...{ ...nil, ...base, now: null, place: null, clash: null },
  ...{ object, change: words, ...on },
});
const PEOPLE = [{ id: "p", name: "Örnek Nil", title: null, side: "theirs" as const }];
const said = (one: HubOursChange) =>
  linesOf(one, PEOPLE).map(({ label, before, after }) => [label, before, after]);

describe("a change in words", () => {
  it("says each word of a row as it was and as it will be", () => {
    const words = {
      name: "Yeni",
      approver: "p",
      state: "dropped",
      reason: "Örnek neden",
      after: "x",
    };
    const was = { name: "Eski", approver: null, state: "planned", after: null };
    expect(said(change("stage", words, { was, place: [1, 3] }))).toEqual([
      ["Ad", "Eski", "Yeni"],
      ["Onay yetkisi", "Seçilmedi", "Örnek Nil"],
      ["Durum", "Planlandı", "Vazgeçildi, Örnek neden"],
      ["Sıra", "1. sırada", "3. sırada"],
    ]);
    const result = { day: "2026-12-20", passed: false, result: 6.5, out_of: 10 };
    expect(said(change("test", { limit: null, result }, { was: { limit: 8 } }))).toEqual([
      ["Sınır", "8", "Yok"],
      ["Sonuç", "Yok", "Geçmedi, 6,5 / 10, 20 Aralık"],
    ]);
  });

  it("says a question, a new row and what goes in one line", () => {
    const fresh = { object_id: null };
    const day = { day: "2027-01-14", reason: "Örnek neden", seen: { agreed: "2027-01-08" } };
    expect(said(change("stage_date", day, fresh))).toEqual([
      ["Yeni tarih", "8 Ocak", "14 Ocak, Örnek neden"],
    ]);
    expect(said(change("approval", {}, fresh))).toEqual([
      ["Onay iste", null, "Müşteriye sorulacak"],
    ]);
    expect(said(change("approval", { taken_back: true }))[0]?.[2]).toBe("Geri alınacak");
    expect(said(change("delivery", { removed: true }))).toEqual([["Kaldır", null, "Kaldırılacak"]]);
    expect(said(change("stage", { name: "Örnek", day: "2027-01-14" }, fresh))).toEqual([
      ["Yeni aşama", null, "14 Ocak"],
    ]);
    expect(said(change("delivery", { name: "Örnek" }, fresh))).toEqual([
      ["Yeni teslim", null, "Planlandı"],
    ]);
    const value = { day: "2026-12-21", value: 12.5, seen: null };
    expect(said(change("measure_value", value, fresh))).toEqual([["21 Aralık", "Yok", "12,5"]]);
  });

  it("offers what stands there now only for the word that changed", () => {
    const one = change(
      "stage",
      { name: "Bizimki", ready: 30 },
      {
        was: { name: "Eski", ready: 0 },
        now: { name: "Başka", ready: 0 },
        clash: { why: "changed", keys: ["name"] },
      },
    );
    expect(linesOf(one, []).map((line) => line.now)).toEqual(["Başka", null]);
    expect(again(one, "name")).toEqual({ object: "stage", id: "r", change: { name: "Bizimki" } });
  });

  it("is written once more without what the service added itself", () => {
    const day = { stage_id: "s", day: "2027-01-14", reason: "Örnek", seen: {} };
    expect(again(change("stage_date", day, { object_id: null }), null)).toEqual({
      ...{ object: "stage_date", change: { stage_id: "s", day: "2027-01-14", reason: "Örnek" } },
    });
  });
});
