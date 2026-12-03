// Task C3a: the answer view leaves out a Known sentence with no fact that only repeats the text it
// quotes (the 3b smoke's a2 showed eight of them under Yorum, one a line of YAML). Pure: no database.

import { describe, expect, it } from "vitest";
import { liftedFrom } from "../src/data/ask.js";

describe("liftedFrom", () => {
  it("a sentence copied from its quote is lifted, also with glued words or quote marks", () => {
    expect(
      liftedFrom("El sıkıştığımız gün 0. gündür.", ["El sıkıştığımız gün 0. gündür. Sonra hukuk."]),
    ).toBe(true);
    expect(
      liftedFrom(
        "20 haftaİlk toplantıdan canlıya geçişe. Ürün kuruluma hazır olunca, 3. müşteriden itibaren geçerli.",
        [
          "| 20 hafta | İlk toplantıdan canlıya geçişe. Ürün kuruluma hazır olunca, 3. müşteriden itibaren geçerli. |",
        ],
      ),
    ).toBe(true);
    expect(
      liftedFrom("handshake: {Örnek A: 1, Örnek B: 3} # month of the handshake", [
        "handshake: {Örnek A: 1, Örnek B: 3} # month of the handshake, 0 = December 2026.",
      ]),
    ).toBe(true);
  });

  it("the Brain's own sentence about a quote is not", () => {
    expect(
      liftedFrom("Kurulum el sıkışmadan 12 hafta sonra biter.", [
        "Müşteriye el sıkışmadan 12 hafta sonra canlı deriz.",
      ]),
    ).toBe(false);
    expect(liftedFrom("Süre 12 hafta.", [])).toBe(false);
    expect(liftedFrom("", ["bir şey"])).toBe(false);
  });
});
