// Where a file is when nobody works on it: the done steps stay, nothing is "now", the note says Sırada and why (A3C).

import { describe, expect, it } from "vitest";
import { whereIs } from "./steps.js";
import type { Item } from "./useUpload.js";

const line = (state: string) =>
  ({
    id: "00000000-0000-4000-8000-000000000001",
    name: "Örnek.pdf",
    state,
    doc_kind: null,
    claims: 0,
    needs_you: false,
  }) as never;
const item = (state?: string): Item => ({
  key: "f1",
  slug: "ornek-depo",
  name: "Örnek.pdf",
  path: "",
  file: null,
  batch: "b",
  phase: "kept",
  bytes: 1,
  ...(state ? { line: line(state) } : {}),
});
const working = { working: true, reason: null } as const;
const idle = (reason: "model_down" | "cap" | "no_room" | "offline" | null) =>
  ({ working: false, reason }) as const;

describe("whereIs while a runner is on the Brain", () => {
  it("is as before: the next step is happening now", () => {
    expect(whereIs(item("received"), false, working)).toMatchObject({
      done: 1,
      working: 1,
      note: null,
    });
    expect(whereIs(item("parsed"), false, working)).toMatchObject({
      done: 2,
      working: 2,
      note: null,
    });
    expect(whereIs(item("sorted"), false, working)).toMatchObject({
      done: 3,
      working: 3,
      note: null,
    });
    expect(whereIs(item(), false, working)).toMatchObject({ done: 1, working: 1 });
  });
  it("is the same with no wait given", () => {
    expect(whereIs(item("parsed"))).toEqual(whereIs(item("parsed"), false, working));
  });
});

describe("whereIs while nobody works on the Brain", () => {
  it("keeps the done steps and works on none", () => {
    for (const [state, done] of [
      ["received", 1],
      ["parsed", 2],
      ["sorted", 3],
    ] as const) {
      const at = whereIs(item(state), false, idle(null));
      expect(at.done).toBe(done);
      expect(at.working).toBeNull();
      expect(at.note).toBe("Sırada.");
      expect(at.stopped).toBe(false);
    }
    expect(whereIs(item(), false, idle(null))).toMatchObject({
      done: 1,
      working: null,
      note: "Sırada.",
    });
  });
  it("names the reason for the steps that need a model", () => {
    expect(whereIs(item("parsed"), false, idle("model_down")).note).toBe(
      "Sırada: model bekleniyor.",
    );
    expect(whereIs(item("sorted"), false, idle("cap")).note).toBe("Sırada: çalışma sınırı doldu.");
    expect(whereIs(item("sorted"), false, idle("no_room")).note).toBe(
      "Sırada: bu ayın bütçesi doldu.",
    );
  });
  it("says only 'Sırada.' for a file the reader of files has not yet read: it needs no model", () => {
    expect(whereIs(item("received"), false, idle("model_down")).note).toBe("Sırada.");
    expect(whereIs(item(), false, idle("cap")).note).toBe("Sırada.");
  });
  it("names a lost feed on every step", () => {
    expect(whereIs(item("received"), false, idle("offline")).note).toBe(
      "Bağlantı yok, yeniden deniyor.",
    );
    expect(whereIs(item("parsed"), false, idle("offline")).note).toBe(
      "Bağlantı yok, yeniden deniyor.",
    );
  });
  it("leaves the rest alone: needs you, read, refused", () => {
    expect(whereIs(item("needs_you"), false, idle("cap"))).toMatchObject({
      needsYou: true,
      note: "sizi bekliyor",
    });
    expect(whereIs(item("read"), false, idle("cap")).done).toBe(4);
    expect(whereIs({ ...item(), phase: "waiting" }, false, idle("cap")).note).toBe("Sırada.");
  });
});
