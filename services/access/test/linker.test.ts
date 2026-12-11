// T8-3: the link step's pure parts (src/work/linker.ts) and its switch file.
import { describe, expect, it } from "vitest";
import {
  endName,
  keyOfWord,
  linkPieces,
  linkRequest,
  passageOfQuote,
  plainWord,
} from "../src/work/linker.js";
import { readLinksConfig } from "../src/work/links-config.js";

const passage = (id: string, body: string, context: string | null = null) => ({
  id,
  record_id: "r",
  page: 1,
  body,
  context,
});
const LIST = [
  { key: "uses", label: "kullanır", words: ["uses", "runs on"], code_only: false },
  { key: "replaced_by", label: "yerini aldı", words: [], code_only: true },
  { key: "sits beside", label: "sits beside", words: ["sits beside"], code_only: false },
];

describe("the link step (T8-3)", () => {
  it("is off everywhere as shipped", () => {
    expect(readLinksConfig().brains.size).toBe(0);
  });

  it("maps plain words to a key, never to a code-only one", () => {
    expect(keyOfWord("Runs  On", LIST)).toBe("uses");
    expect(keyOfWord("uses", LIST)).toBe("uses");
    expect(keyOfWord("sits beside", LIST)).toBe("sits beside");
    expect(keyOfWord("replaced_by", LIST)).toBeNull();
    expect(keyOfWord("is hosted by", LIST)).toBeNull();
    expect(plainWord("  Is Part  Of ")).toBe("is part of");
  });

  it("cuts passages into pieces of about N words, each under its heading line", () => {
    const ps = [
      passage("1", "bir iki üç dört", "Örnek > A"),
      passage("2", "beş altı yedi"),
      passage("3", "sekiz dokuz on on bir"),
    ];
    const pieces = linkPieces(ps, 7);
    expect(pieces.map((p) => p.passages.map((x) => x.id))).toEqual([["1", "2"], ["3"]]);
    expect(pieces[0]?.text).toBe("[Örnek > A]\nbir iki üç dört\n\nbeş altı yedi");
    expect(linkRequest("Örnek Şirket", "Örnek belge", pieces[0] as never, "N")).toContain(
      "=== DATA N ===\n[Örnek > A]",
    );
  });

  it("finds the passage a quote is in, and keeps the Brain's own name as the Brain gives it", () => {
    const piece = linkPieces(
      [passage("1", "Örnek A, Örnek B kullanır."), passage("2", "Başka bir cümle.")],
      400,
    )[0];
    expect(passageOfQuote(piece as never, "örnek a, örnek b KULLANIR")?.id).toBe("1");
    expect(passageOfQuote(piece as never, "yok böyle bir söz")).toBeNull();
    expect(endName("ÖRNEK ŞİRKET", "Örnek Şirket")).toBe("Örnek Şirket");
    expect(endName(" Örnek B ", "Örnek Şirket")).toBe("Örnek B");
  });
});
