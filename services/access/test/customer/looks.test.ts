// Which looks of a person could still move a score (src/customer/looks.ts).

import { describe, expect, it } from "vitest";
import type { Signal } from "../../src/customer/forms.js";
import { looksOf } from "../../src/customer/looks.js";

const signal = (key: string, customer_question?: string): Signal => ({
  ...{ key, ask: `${key}?`, full: { points: 40, when: "x" }, none: { when: "y" } },
  ...(customer_question && { customer_question }),
});
type Fact = Parameters<typeof looksOf>[2][number];
const fact = (id: string, more: Partial<Fact> = {}): Fact => ({
  ...{ id, question: "q", who: "agent:researcher", mark: "unknown", text: "Bulamadık." },
  ...{ source_address: null, looked_at: null, erased_at: null },
  ...more,
});
const line = (key: string, claims: string[], more: object = {}) => ({
  ...{ key, claims, answer: "unknown", held_back: null, proven: 0, possible: 10 },
  ...more,
});
const refused = (address: string) => ({ address, opened: "refused" });
const WHERE = "Bir kişi magaza.example’de aramalı.";
const NOBODY = { names: [], home: null, sites: [] };

describe("looksOf", () => {
  it("one look carries every signal that waits on the same claim, and the most points come first", () => {
    const looks = looksOf(
      [signal("a"), signal("b"), signal("c")],
      [line("a", ["1"], { possible: 12 }), line("b", ["2"]), line("c", ["2"], { possible: 8 })],
      [fact("1", { text: WHERE }), fact("2", { text: WHERE })],
      NOBODY,
    );
    expect(looks.map((l) => [l.signals.map((s) => s.key), l.claim?.id, l.points])).toEqual([
      [["b", "c"], "2", 18],
      [["a"], "1", 12],
    ]);
  });

  it("leads to the page the claim names, and never to one it doesn't name", () => {
    const looked_at = [
      { address: "https://ornek.example/", opened: "content" },
      refused("https://raf.example/kap"),
      refused("https://www.magaza.example/ara?q=kap"),
    ];
    const at = (text: string, question?: string) =>
      looksOf([signal("a", question)], [line("a", ["1"])], [fact("1", { text, looked_at })], {
        ...NOBODY,
        names: ["Ornek.example"],
      }).map((l) => l.address);
    expect(at(WHERE)).toEqual(["https://www.magaza.example/ara?q=kap"]);
    expect(at("Bir kişi ornek.example’nin ana sayfasına bakmalı.")).toEqual([
      "https://ornek.example/",
    ]);
    // Without words that say where, only a question to the customer is worth their minute. A brand called like its site
    // is no address either, and a missing space makes none.
    for (const text of [
      "Bulamadık.",
      "Ornek.example’nin haberi yok.",
      "Haber yok.Bir kişi bakmalı.",
    ]) {
      expect(at(text)).toEqual([]);
      expect(at(text, "Biliyor musunuz?")).toEqual([null]);
    }
  });

  it("makes no link of a site that only the sentence names, unless it is the brand's own or one we wrote down", () => {
    const known = {
      ...{ names: [], home: "https://www.ornek.example/tr" },
      sites: ["Kayit.example", "www.dergi.example"],
    };
    const at = (site: string) =>
      looksOf(
        [signal("a")],
        [line("a", ["1"])],
        [fact("1", { text: `Bir kişi ${site}’e bakmalı.` })],
        known,
      ).map((l) => [l.address, l.place]);
    expect(at("www.yabanci.example")).toEqual([[null, "www.yabanci.example"]]);
    expect(at("ornek.example.com")).toEqual([[null, "ornek.example.com"]]);
    expect(at("yabanci.kayit.example")).toEqual([[null, "yabanci.kayit.example"]]);
    expect(at("yabanciornek.example")).toEqual([[null, "yabanciornek.example"]]);
    expect(at("ornek.example")).toEqual([["https://ornek.example", null]]);
    expect(at("magaza.ornek.example")).toEqual([["https://magaza.ornek.example", null]]);
    expect(at("kayit.example")).toEqual([["https://kayit.example", null]]);
    expect(at("dergi.example")).toEqual([["https://dergi.example", null]]);
  });

  it("a guess says nothing about where to look", () => {
    const text = "Rakibi magaza.example olabilir.";
    const looks = (question?: string) =>
      looksOf(
        [signal("a", question)],
        [line("a", ["1"])],
        [fact("1", { mark: "guess", text })],
        NOBODY,
      );
    expect(looks()).toEqual([]);
    expect(looks("Biliyor musunuz?")).toMatchObject([{ address: null }]);
  });

  it("a page the checker could not open is one to look at", () => {
    const source_address = "https://haber.example/film";
    const looks = (held_back: string | null) =>
      looksOf(
        [signal("a")],
        [line("a", ["1"], { held_back })],
        [fact("1", { mark: "sourced", source_address })],
        NOBODY,
      );
    expect(looks("cannot_open")).toMatchObject([{ address: source_address }]);
    // It opened, and the answer isn't on it.
    expect(looks(null)).toEqual([]);
  });

  it("the rest of a half is a question to the customer, not a page", () => {
    const [look] = looksOf(
      [signal("a", "Biliyor musunuz?")],
      [line("a", ["1"], { answer: "half", proven: 5, possible: 20 })],
      [fact("1", { mark: "sourced", source_address: "https://haber.example/film" })],
      NOBODY,
    );
    expect(look).toMatchObject({ claim: null, address: null, points: 15 });
  });

  it("leaves out what no look can change today", () => {
    const none = (lines: ReturnType<typeof line>[], claims: Fact[] = [], question?: string) =>
      expect(looksOf([signal("a", question)], lines, claims, NOBODY)).toEqual([]);
    none([line("a", ["1"], { proven: 10 })], [fact("1", { text: WHERE })]);
    // Its day has not come. Nobody has looked yet, and nothing says where. Its words were erased.
    none([line("a", ["1"], { held_back: "not_yet" })], [fact("1", { mark: "sourced" })]);
    none([line("a", [])]);
    none([line("a", ["1"])], [fact("1", { erased_at: "2026-12-25", text: null })]);
    // The customer was asked, and didn't know.
    const told = fact("t", { question: "a", who: "theirs:p" });
    none([line("a", ["1"])], [fact("1"), told], "Biliyor musunuz?");
  });
});
