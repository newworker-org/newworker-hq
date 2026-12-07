// Task SL1a: a dropped file's level (src/work/file-level.ts). Pure parts and the step with stand-in tools. Örnek data.

import { describe, expect, it } from "vitest";
import {
  decideFileLevel,
  fileLevelPrompt,
  levelFile,
  readFileLevelReply,
  ruleKeeps,
  SURE_MIN,
} from "../src/work/file-level.js";
import { readSorterConfig } from "../src/work/sorter-config.js";

const config = readSorterConfig();
const rules = config.fileLevel;
const plain = {
  title: "Örnek fiyat listesi.pdf",
  path: "Satış/2026",
  docKind: null,
  passages: 10,
  piiPassages: 0,
  whole: true,
};

describe("the file's level", () => {
  it("reads a reply of level 2 or 3 with sure; anything else, level 4 and level 1 too, is unreadable", () => {
    expect(readFileLevelReply('{"level": 2, "sure": 0.86}')).toEqual({ level: 2, sure: 0.86 });
    expect(readFileLevelReply(' {"level":3,"sure":1} ')).toEqual({ level: 3, sure: 1 });
    expect(readFileLevelReply('```json\n{"level": 2, "sure": 0.9}\n```')).toEqual({
      level: 2,
      sure: 0.9,
    });
    for (const bad of [
      '{"level": 1, "sure": 0.99}',
      '{"level": 4, "sure": 0.99}',
      '```json\n{"level": 4, "sure": 0.9}\n```',
      '{"level": 5, "sure": 0.99}',
      '{"level": "2", "sure": 0.9}',
      '{"level": 2}',
      '{"level": 2, "sure": 1.2}',
      '{"level": 2, "sure": -0.1}',
      '{"level": 2, "sure": 0.9, "why": "x"}',
      'Level: {"level": 2, "sure": 0.9}',
      '{"level": 2, "sure": 0.9} done',
      "{level: 2}",
      "",
    ]) {
      expect(readFileLevelReply(bad), bad).toBeNull();
    }
  });

  it("decide: level 2 below SURE_MIN (0.7) keeps the file unsorted at 3", () => {
    expect(SURE_MIN).toBe(0.7);
    expect(decideFileLevel(null, { level: 2, sure: 0.69 })).toEqual({
      write: null,
      words: "kept 3: unsure 0.69",
    });
    expect(decideFileLevel(null, null).write).toBeNull();
    expect(decideFileLevel(null, { level: 2, sure: 0.7 }).write).toEqual({
      level: 2,
      by: "model",
      conf: 0.7,
    });
    expect(decideFileLevel(null, { level: 3, sure: 0.9 }).write).toEqual({
      level: 3,
      by: "model",
      conf: 0.9,
    });
    // A rule wins over any reply.
    expect(decideFileLevel("cv", { level: 2, sure: 1 }).write).toEqual({
      level: 3,
      by: "rule",
      conf: null,
    });
  });

  it("decide: a cv, a people word in the path, or any one marked passage keeps 3 by rule, with no call", async () => {
    expect(ruleKeeps(plain, rules)).toBeNull();
    expect(ruleKeeps({ ...plain, docKind: "cv" }, rules)).toBe("cv");
    expect(ruleKeeps({ ...plain, path: "İNSAN KAYNAKLARI/2026" }, rules)).toBe("people_word");
    expect(ruleKeeps({ ...plain, path: "Arşiv/Bordro-Ocak" }, rules)).toBe("people_word");
    expect(ruleKeeps({ ...plain, title: "Örnek Özgeçmiş.docx" }, rules)).toBe("people_word");
    expect(ruleKeeps({ ...plain, title: "HR_list.xlsx" }, rules)).toBe("people_word");
    // A word glued to digits is still a word.
    for (const title of [
      "Bordro2026.xlsx",
      "CV2025.pdf",
      "maas2026",
      "2026Personel.xlsx",
      "Ocak_SGK3.pdf",
    ])
      expect(ruleKeeps({ ...plain, title }, rules), title).toBe("people_word");
    // The Turkish personnel words.
    for (const path of [
      "Özlük dosyaları",
      "Sicil",
      "Performans 2026",
      "Mülakat notları",
      "Disiplin",
      "Zimmet",
    ])
      expect(ruleKeeps({ ...plain, path }, rules), path).toBe("people_word");
    expect(ruleKeeps({ ...plain, title: "Örnek MÜŞTERİ LİSTESİ.xlsx" }, rules)).toBe("people_word");
    // Plurals, case endings and camel case: a people word of 4 letters or more is the start of a word.
    for (const name of [
      "Bordrolar 2026",
      "Maaşlar.xlsx",
      "Özgeçmişler",
      "Personeller",
      "İzinler",
      "Adaylar",
      "Sicili",
      "Özlük_dosyası",
      "Personelin_özlüğü",
      "MüşteriListesi.xlsx",
      "Çalışanlar",
      "Employees.csv",
    ])
      expect(ruleKeeps({ ...plain, title: name }, rules), name).toBe("people_word");
    // A short word stays whole: "ikinci", "teknik", "cvc", "hrs" are not people words.
    for (const name of ["İkinci çeyrek.pdf", "Teknik şartname", "CVC ölçüleri", "hrs.txt"])
      expect(ruleKeeps({ ...plain, title: name }, rules), name).toBeNull();
    expect(ruleKeeps({ ...plain, title: "Örnek müşteri memnuniyeti.pdf" }, rules)).toBeNull();
    expect(ruleKeeps({ ...plain, title: "Fiyat2026.xlsx" }, rules)).toBeNull();
    // Whole words only: "hr" inside a word, "ik" inside "teknik", "insan" alone.
    expect(ruleKeeps({ ...plain, path: "Shrink/Teknik/İnsan" }, rules)).toBeNull();
    // At the limit: one marked passage in a hundred keeps the whole file at 3.
    expect(ruleKeeps({ ...plain, passages: 100, piiPassages: 1 }, rules)).toBe("pii");
    expect(ruleKeeps({ ...plain, passages: 20000, piiPassages: 1 }, rules)).toBe("pii");
    expect(ruleKeeps({ ...plain, passages: 100, piiPassages: 0 }, rules)).toBeNull();
    // No text: the model would guess from the name alone. Kept 3 by its own rule, before "long".
    expect(ruleKeeps({ ...plain, passages: 0 }, rules)).toBe("empty");
    expect(ruleKeeps({ ...plain, passages: 0, whole: false }, rules)).toBe("empty");
    expect(ruleKeeps({ ...plain, passages: 1 }, rules)).toBeNull();
    // A file longer than what the model would be sent stays 3: the model never levels text it did not read.
    expect(ruleKeeps({ ...plain, whole: false }, rules)).toBe("long");

    // The step: a rule keeps 3 and asks nothing.
    const asked: unknown[] = [];
    const steps: Record<string, unknown>[] = [];
    const written: unknown[] = [];
    await levelFile(
      {
        fileLevel: {
          read: async () => ({
            ...plain,
            path: "Personel",
            held: false,
            cutBefore: false,
            firstText: "Örnek",
          }),
          write: async (...a: unknown[]) => {
            written.push(a);
            return true;
          },
        },
      } as never,
      rules,
      {
        ask: async (i: unknown) => {
          asked.push(i);
          throw new Error("no call expected");
        },
        step: async (s: Record<string, unknown>) => {
          steps.push(s);
          return {} as never;
        },
        failure: () => null,
      } as never,
      { brainId: "b", recordId: "r", dryRun: false, stepsBefore: [] },
    );
    expect(asked).toEqual([]);
    expect(written).toEqual([["b", "r", 3, "rule", null]]);
    expect(steps).toMatchObject([
      {
        verb: "levelled",
        state: "ok",
        target: "record:r level",
        error: "kept 3: rule people_word",
      },
    ]);
  });

  it("the prompt holds the name, the path and at most first_chars of text, inside the data block, with < escaped", () => {
    const text = `<b>Örnek</b> ${"a".repeat(rules.firstChars * 2)}`;
    const fence = "abcdabcdabcdabcdabcdabcd";
    const prompt = fileLevelPrompt(
      { name: "Örnek <dosya>.pdf", path: "Satış/<2026>", text },
      rules.firstChars,
      fence,
    );
    const lines = prompt.split("\n");
    expect(lines[1]).toBe(`=== DATA ${fence} ===`);
    expect(lines[3]).toBe(`=== END DATA ${fence} ===`);
    expect(lines).toHaveLength(4);
    expect(prompt).not.toContain("<");
    const block = JSON.parse(lines[2] as string) as { name: string; folder: string; text: string };
    expect(block.name).toBe("Örnek <dosya>.pdf");
    expect(block.folder).toBe("Satış/<2026>");
    expect(block.text).toBe(text.slice(0, rules.firstChars));
  });
});
