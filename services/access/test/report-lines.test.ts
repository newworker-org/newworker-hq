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

  it("a dot inside a number is not a sentence end", () => {
    const body = `Örnek ciro 1.250 bin lira ${"ve devamı ".repeat(30)}`;
    expect(wholeLine(body, 60).endsWith("…")).toBe(true);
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
