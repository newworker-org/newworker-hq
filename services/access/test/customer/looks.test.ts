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

describe("looksOf", () => {
  it("one look carries every signal that waits on the same claim, and the most points come first", () => {
    const looks = looksOf(
      [signal("a"), signal("b"), signal("c")],
      [line("a", ["1"], { possible: 12 }), line("b", ["2"]), line("c", ["2"], { possible: 8 })],
      [fact("1"), fact("2")],
    );
    expect(looks.map((l) => [l.signals.map((s) => s.key), l.claim?.id, l.points])).toEqual([
      [["b", "c"], "2", 18],
      [["a"], "1", 12],
    ]);
  });

  it("leads to the page the claim names, or else to the first that did not open for us", () => {
    const looked_at = [
      { address: "https://ornek.example/", opened: "content" },
      refused("https://raf.example/kap"),
      refused("https://www.magaza.example/ara?q=kap"),
    ];
    const at = (text: string, more: Partial<Fact> = {}) =>
      looksOf([signal("a")], [line("a", ["1"])], [fact("1", { text, looked_at, ...more })])[0]
        ?.address;
    expect(at("Bir kişi magaza.example’de aramalı.")).toBe("https://www.magaza.example/ara?q=kap");
    expect(at("Bir kişi ornek.example’nin ana sayfasına bakmalı.")).toBe("https://ornek.example/");
    expect(at("Bir kişi yeni-ornek.example.com’a bakmalı.")).toBe("https://raf.example/kap");
    expect(at("Bulamadık.", { looked_at: looked_at.slice(0, 1) })).toBeNull();
  });

  it("a page the checker could not open is one to look at", () => {
    const source_address = "https://haber.example/film";
    const [look] = looksOf(
      [signal("a")],
      [line("a", ["1"], { held_back: "cannot_open" })],
      [fact("1", { mark: "sourced", source_address })],
    );
    expect(look?.address).toBe(source_address);
  });

  it("the rest of a half is a question to the customer, not a page", () => {
    const [look] = looksOf(
      [signal("a", "Biliyor musunuz?")],
      [line("a", ["1"], { answer: "half", proven: 5, possible: 20 })],
      [fact("1", { mark: "sourced", source_address: "https://haber.example/film" })],
    );
    expect(look).toMatchObject({ claim: null, address: null, points: 15 });
  });

  it("leaves out what no look can change today", () => {
    const none = (lines: ReturnType<typeof line>[], claims: Fact[] = [], question?: string) =>
      expect(looksOf([signal("a", question)], lines, claims)).toEqual([]);
    none([line("a", ["1"], { proven: 10 })], [fact("1")]);
    // Its day has not come. Nobody has looked yet, and nothing says where. Its words were erased.
    none([line("a", ["1"], { held_back: "not_yet" })], [fact("1", { mark: "sourced" })]);
    none([line("a", [])]);
    none([line("a", ["1"])], [fact("1", { erased_at: "2026-12-25", text: null })]);
    // The customer was asked, and didn't know.
    const told = fact("t", { question: "a", who: "theirs:p" });
    none([line("a", ["1"])], [fact("1"), told], "Biliyor musunuz?");
  });
});
