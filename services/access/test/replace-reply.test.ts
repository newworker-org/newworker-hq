// Step (c): the fixed four-line reply. Pure.
import { describe, expect, it } from "vitest";
import { parseReply } from "../src/replace/reply.js";

const OK = "replaces: 2\nstatus_of_new: in_force\nsame_scope: yes\nquote: kira 55.000 TL'dir";

describe("parseReply", () => {
  it("reads the four lines", () => {
    expect(parseReply(OK, 3)).toEqual({
      replaces: 2,
      status: "in_force",
      scope: "yes",
      quote: "kira 55.000 TL'dir",
    });
  });
  it("takes any order, any case of the key and blank lines", () => {
    const text =
      "\nQUOTE: kira 55.000 TL'dir\n\nSame_Scope: yes\nstatus_of_new: in_force\nReplaces: 1\n";
    expect(parseReply(text, 1)?.replaces).toBe(1);
  });
  it("reads none, and allows an empty quote with it", () => {
    const r = parseReply("replaces: none\nstatus_of_new: other\nsame_scope: unknown\nquote:", 2);
    expect(r).toEqual({ replaces: null, status: "other", scope: "unknown", quote: "" });
  });
  it("keeps a colon inside the quote", () => {
    expect(parseReply(OK.replace("kira", "1. madde: kira"), 2)?.quote).toBe(
      "1. madde: kira 55.000 TL'dir",
    );
  });

  const refused: [string, string, number][] = [
    ["an unknown key", `${OK}\nreason: yeni kira`, 3],
    ["a line with no key", `${OK}\nbence değişti`, 3],
    ["a missing line", OK.split("\n").slice(0, 3).join("\n"), 3],
    ["a second replaces", `${OK}\nreplaces: 1`, 3],
    ["a number above the candidates", OK, 1],
    ["number 0", OK.replace("replaces: 2", "replaces: 0"), 3],
    ["a word for the number", OK.replace("replaces: 2", "replaces: iki"), 3],
    ["a status outside the list", OK.replace("in_force", "valid"), 3],
    ["a scope outside the list", OK.replace("same_scope: yes", "same_scope: maybe"), 3],
    ["an empty quote with a number", OK.replace("kira 55.000 TL'dir", ""), 3],
    ["an empty reply", "", 3],
  ];
  it.each(refused)("gives null for %s", (_name, text, n) => {
    expect(parseReply(text, n)).toBeNull();
  });
});
