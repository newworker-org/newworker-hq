// Report lines are whole sentences, and a Reader's `short` ends on a whole word (R4 item 2).
import { describe, expect, it } from "vitest";
import { wholeLine } from "../src/data/reports.js";
import { cutWord } from "../src/work/reader.js";

const sentence = (n: number, end = ".") => {
  const words = "Örnek şirketin resmi unvanı ve sahibinin kim olduğu belgelerde açıkça yazmıyor";
  let s = "";
  while (Array.from(s).length < n) s += `${words} `;
  return `${Array.from(s)
    .slice(0, n - 1)
    .join("")
    .trimEnd()}${end}`;
};

describe("a report's line from a fact's body", () => {
  it("a body of 140 characters is the line, whole", () => {
    const body = sentence(140);
    expect(Array.from(body).length).toBeLessThanOrEqual(140);
    expect(wholeLine(body, 240)).toBe(body);
  });

  it("a body of 300 characters in two sentences gives the first sentence", () => {
    const first = sentence(150);
    const body = `${first} ${sentence(149, "?")}`;
    expect(Array.from(body).length).toBeGreaterThan(240);
    expect(wholeLine(body, 240)).toBe(first);
  });

  it("a body of 300 characters in one sentence ends on a whole word and …", () => {
    const body = sentence(300);
    const line = wholeLine(body, 240);
    expect(Array.from(line).length).toBeLessThanOrEqual(240);
    expect(line.endsWith("…")).toBe(true);
    const kept = line.slice(0, -1);
    expect(body.startsWith(`${kept} `)).toBe(true);
  });

  const longCut = (body: string) => {
    expect(Array.from(body).length).toBeGreaterThan(240);
    const line = wholeLine(body, 240);
    expect(Array.from(line).length).toBeLessThanOrEqual(240);
    expect(line.endsWith("…")).toBe(true);
    expect(body.startsWith(`${line.slice(0, -1)} `)).toBe(true);
    return line;
  };

  it.each([
    ["A.Ş.", "Örnek Yapı A.Ş. 2019 yılında kuruldu ve"],
    ["an ordinal", "Şirket 2024 yılının 3. çeyreğinde büyüdü ve"],
    ["Ltd. Şti.", "Örnek Ticaret Ltd. Şti. bu yıl açıldı ve"],
    ["Dr., No., Tel., Sn., vb.", "Sn. Örnek Dr. Örnek No. 5 Tel. 0 ve vb. konular ile"],
    ["a number", "Örnek ciro 1.250 bin lira oldu ve"],
  ])("%s is not a sentence end", (_, start) => {
    longCut(`${start} ${"devamında başka işler de yapıldı ".repeat(10)}sonra bitti.`);
  });

  it("a dot at the cut point followed by a digit is not a sentence end", () => {
    const lead = "devamında başka işler de yapıldı ".repeat(6);
    const pad = "x".repeat(239 - Array.from(`Örnek ${lead} ciro 1`).length);
    const body = `Örnek ${lead}${pad} ciro 1.250 bin lira ${"ve devamı ".repeat(5)}bitti.`;
    expect(Array.from(body)[239]).toBe(".");
    expect(Array.from(body)[240]).toBe("2");
    expect(longCut(body).endsWith("ciro…")).toBe(true);
  });
});

describe("a Reader's short label", () => {
  it("ends on a whole word, never inside one", () => {
    const text =
      "Örnek Yapı: şirketin resmi unvanı, sahibinin kim olduğu ve kuruluş yılı belgelerde yok";
    const short = cutWord(text, 48);
    expect(Array.from(short).length).toBeLessThanOrEqual(48);
    expect(short.endsWith("…")).toBe(true);
    expect(text.startsWith(`${short.slice(0, -1)} `)).toBe(true);
  });

  it("a text that fits stays whole", () => {
    expect(cutWord("Örnek kısa söz", 48)).toBe("Örnek kısa söz");
  });
});
