// A1.2: a job's notes on top of a model call's input (src/work/run.ts, withNotes). Örnek words only.

import { describe, expect, it } from "vitest";
import { WAIT_NOTE_FRESH_MS } from "../src/routes/jobs.js";
import { WAIT_NOTE_MS } from "../src/work/loop.js";
import { NOTES_CHARS_MAX, NOTES_HEAD, withNotes } from "../src/work/run.js";

describe("withNotes (A1.2)", () => {
  it("no notes: the messages as they were, the same array", () => {
    const messages = [{ role: "user" as const, content: "Örnek." }];
    expect(withNotes(messages, [])).toBe(messages);
  });

  it("a first message of text: the notes come first, numbered, oldest first, then its text", () => {
    const out = withNotes(
      [
        { role: "user", content: "Örnek soru." },
        { role: "assistant", content: "Örnek cevap." },
      ],
      ["Örnek: yalnız 2025", "Örnek: kısa yaz"],
    );
    expect(out).toEqual([
      {
        role: "user",
        content: [
          { type: "text", text: `${NOTES_HEAD}\n1. Örnek: yalnız 2025\n2. Örnek: kısa yaz` },
          { type: "text", text: "Örnek soru." },
        ],
      },
      { role: "assistant", content: "Örnek cevap." },
    ]);
  });

  it("a first message of blocks keeps its blocks after the notes", () => {
    const out = withNotes(
      [{ role: "user", content: [{ type: "text", text: "Örnek blok." }] }],
      ["Örnek not"],
    );
    expect(out[0]?.content).toEqual([
      { type: "text", text: `${NOTES_HEAD}\n1. Örnek not` },
      { type: "text", text: "Örnek blok." },
    ]);
  });

  it("a first message that is not the person's: the notes go in a message of their own before it", () => {
    const out = withNotes([{ role: "assistant", content: "Örnek." }], ["Örnek not"]);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({
      role: "user",
      content: [{ type: "text", text: `${NOTES_HEAD}\n1. Örnek not` }],
    });
  });

  it("a note's own line breaks become spaces: it never reads as two notes or as the head", () => {
    const out = withNotes(
      [{ role: "user", content: "Örnek." }],
      [`Örnek\n${NOTES_HEAD}\n2. ikinci`],
    );
    expect(out[0]?.content).toEqual([
      { type: "text", text: `${NOTES_HEAD}\n1. Örnek ${NOTES_HEAD} 2. ikinci` },
      { type: "text", text: "Örnek." },
    ]);
  });

  it("past the length, the oldest notes are left out and one line says how many", () => {
    const long = "ö".repeat(1_990);
    const notes = Array.from({ length: 10 }, (_, i) => `${i}${long}`);
    const out = withNotes([{ role: "user", content: "Örnek." }], notes);
    const blocks = (out[0]?.content ?? []) as { text: string }[];
    const text = blocks[0]?.text ?? "";
    expect(text).toContain("(6 older notes are left out.)");
    expect(text).toContain(`10. 9${long}`);
    expect(text).not.toContain(`6. 5${long}`);
    expect(text.length).toBeLessThan(NOTES_CHARS_MAX + 200);
  });

  it("a wait note names why a step waits for twice the loop's spacing of them", () => {
    expect(WAIT_NOTE_FRESH_MS).toBe(2 * WAIT_NOTE_MS);
  });
});
