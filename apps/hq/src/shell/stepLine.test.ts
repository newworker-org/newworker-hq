import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { step } from "../test/fixtures.js";
import {
  CONTRACT_VERBS,
  costWord,
  hhmm,
  STEP_NOUN_WORDS,
  STEP_VERB_WORDS,
  stepLine,
} from "./stepLine.js";

const line = (rest: Parameters<typeof step>[1]) => stepLine(step(1, rest));
const RAW =
  /[0-9a-f]{8}-|change_set|record:|claim:|\bthings?\b|\bkeys?\b|\bmatches\b|\blines?\b|olmadı olmadı/;

describe("the one Turkish line of a step", () => {
  it("names the file, then what was done, then what it gave", () => {
    expect(line({ verb: "read", target: "Fatura 1", claims: 3 })).toBe("Fatura 1 okundu: 3 bilgi");
  });

  it("walks the verbs of docs/contracts/events.md: every one has a word", () => {
    const text = readFileSync(resolve(process.cwd(), "../../docs/contracts/events.md"), "utf8");
    const listed = /^Verbs: (.+)\.$/m
      .exec(text)?.[1]
      ?.match(/`([a-z_]+)`/g)
      ?.map((v) => v.slice(1, -1));
    expect(listed?.length).toBeGreaterThan(10);
    expect(CONTRACT_VERBS).toEqual(listed);
    for (const verb of listed ?? []) expect(STEP_VERB_WORDS[verb], verb).toBeTruthy();
  });

  it("never prints an id, English or a doubled word", () => {
    const shapes = [
      "change_set:0b4c0c6f-46ee-4a1b-9c1d-000000000001",
      "record:a8e4aaaa-46ee-4a1b-9c1d-000000000001 to:e5270000-46ee-4a1b-9c1d-000000000002",
      "record:a8e4aaaa-46ee-4a1b-9c1d-000000000001 judged",
      "0 lines",
      "42 things, 0 keys, 6 matches",
      "replace 3 of 5",
      "round pass 2 reads",
      "model:try",
      "a web search held back",
      "claim:00000000-46ee-4a1b-9c1d-000000000001",
      "whatever_engine_code",
    ];
    for (const verb of [
      ...CONTRACT_VERBS,
      "answered",
      "timed",
      "end_dates_applied",
      "replace_applied",
    ]) {
      for (const state of ["ok", "failed", "skipped", "blocked"] as const) {
        for (const target of [null, ...shapes]) {
          const said = line({ verb, target, state });
          expect(said, `${verb} ${state} ${target}`).not.toMatch(RAW);
          expect(said).not.toMatch(/\b(\p{L}+) \1\b/u);
        }
      }
    }
  });

  it("a detail with no mapping shows the step's own name alone", () => {
    expect(
      line({
        verb: "sorted",
        target:
          "record:a8e4aaaa-46ee-4a1b-9c1d-000000000001 to:e5270000-46ee-4a1b-9c1d-000000000002",
      }),
    ).toBe("Dosya sıralandı");
    expect(line({ verb: "merged", target: "whatever_engine_code" })).toBe("Birleştirildi");
  });

  it("a step that did not go through says its state once", () => {
    expect(line({ verb: "failed", state: "failed", target: null })).toBe("Yapılamadı");
    expect(line({ verb: "skipped", state: "skipped", target: "cevap" })).toBe("Atlandı");
  });

  it("counts read from the engine come out in Turkish", () => {
    expect(line({ verb: "read", target: "42 things, 0 keys, 6 matches" })).toBe(
      "Okundu: 6 eşleşme",
    );
    expect(line({ verb: "wrote", target: "0 lines" })).toBe("Yazıldı: 0 satır");
  });
});

describe("times and costs", () => {
  it("the hour is 11:13", () => {
    expect(hhmm(new Date(2026, 11, 7, 11, 13, 43).toISOString())).toBe("11:13");
    expect(hhmm(new Date(2026, 11, 7, 9, 5, 0).toISOString())).toBe("09:05");
  });

  it("a cost has two decimals, and under one cent it says so", () => {
    expect(costWord(0.06)).toBe("0,06 $");
    expect(costWord(0.42)).toBe("0,42 $");
    expect(costWord(12.5)).toBe("12,50 $");
    expect(costWord(0.000327)).toBe("< 0,01 $");
    expect(costWord(0.0099)).toBe("< 0,01 $");
    expect(costWord(0)).toBe("");
  });
});

describe("a line of Sorunlar says what was tried, then the verdict once", () => {
  it("every verb has a noun form, and a failed fetch never says it was fetched", () => {
    for (const verb of Object.keys(STEP_VERB_WORDS)) expect(STEP_NOUN_WORDS[verb]).toBeTruthy();
    const line = stepLine(
      { verb: "fetched", target: "kayit.pdf", state: "failed", claims: 0 },
      false,
    );
    expect(line).toBe("kayit.pdf indirme");
    expect(line).not.toMatch(/indirildi|yapılamadı/);
  });
});

describe("a detail with no known shape is never printed", () => {
  it("two-word engine codes leave the step's name alone", () => {
    for (const target of ["web search", "cap reached", "held back", "no-op"])
      expect(stepLine({ verb: "checked", target, state: "ok", claims: 0 })).toBe("Kontrol edildi");
    expect(stepLine({ verb: "read", target: "Fatura 1", state: "ok", claims: 0 })).toBe(
      "Fatura 1 okundu",
    );
  });
});

describe("a line with no name starts with a capital written out, never made by code", () => {
  it("every verb, as done and as tried", () => {
    for (const [verb, word] of Object.entries(STEP_VERB_WORDS)) {
      if (verb === "timed") continue; // a timed step that went through says "Cevap hazır"
      const said = stepLine({ verb, target: null, state: "ok", claims: 0 });
      expect([said.slice(1), said.charAt(0) !== word.charAt(0)]).toEqual([word.slice(1), true]);
    }
    for (const [verb, word] of Object.entries(STEP_NOUN_WORDS)) {
      const said = stepLine({ verb, target: null, state: "failed", claims: 0 }, false);
      expect([said.slice(1), said.charAt(0) !== word.charAt(0)]).toEqual([word.slice(1), true]);
    }
  });
});
