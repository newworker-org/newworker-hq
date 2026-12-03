import { describe, expect, it } from "vitest";
import { comboOf, FRAME_KEYS, PLACES, typingIn, VERBS } from "./keys.js";

describe("the table of verbs and keys", () => {
  it("has twelve shared verbs and the rest under Daha", () => {
    expect(VERBS.filter((v) => v.group === "shared")).toHaveLength(12);
    expect(VERBS.filter((v) => v.group === "more").map((v) => v.name)).toEqual([
      "Yan yana aç",
      "Sabitle",
      "Ajan gönder",
      "Durdur",
      "Yeniden yaz",
      "Rapor hazırla",
      "Yenisiyle değiştir",
      "Güveni değiştir",
      "Özgün dosya",
      "Metin / Özgün",
    ]);
  });

  it("no two verbs share a key, and no verb takes a key of the frame", () => {
    const keys = [...VERBS.map((v) => v.key), ...FRAME_KEYS.map((k) => k.key)];
    expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([]);
  });

  it("no two verbs share a name", () => {
    const names = VERBS.map((v) => v.name);
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  });

  it("no two places share a letter after g", () => {
    const letters = PLACES.map((p) => p.key);
    expect(new Set(letters).size).toBe(letters.length);
  });

  it('"Sor" is `,` and "Git" is `/`, as ruled', () => {
    expect(VERBS.find((v) => v.id === "ask")?.key).toBe(",");
    expect(FRAME_KEYS.find((k) => k.id === "find")?.key).toBe("/");
  });
});

describe("what a key press is", () => {
  it("plain letters, Shift+letter, and the keys that are no letters", () => {
    expect(comboOf({ key: "s", shiftKey: false })).toBe("s");
    expect(comboOf({ key: "R", shiftKey: true })).toBe("Shift+r");
    expect(comboOf({ key: "r", shiftKey: true })).toBe("Shift+r");
    expect(comboOf({ key: "?", shiftKey: true })).toBe("?");
    expect(comboOf({ key: ".", shiftKey: false })).toBe(".");
    expect(comboOf({ key: "ş", shiftKey: false })).toBe("ş");
  });
});

describe("where the cursor is", () => {
  const make = (html: string) => {
    document.body.innerHTML = html;
    return document.body.firstElementChild;
  };
  it("a text box, a text area, a select and an editable box take text", () => {
    expect(typingIn(make('<input type="text">'))).toBe(true);
    expect(typingIn(make("<input>"))).toBe(true);
    expect(typingIn(make('<input type="search">'))).toBe(true);
    expect(typingIn(make("<textarea></textarea>"))).toBe(true);
    expect(typingIn(make("<select></select>"))).toBe(true);
    const box = document.createElement("div");
    // jsdom does not work out isContentEditable from the attribute.
    Object.defineProperty(box, "isContentEditable", { value: true });
    expect(typingIn(box)).toBe(true);
  });
  it("a button, a checkbox, a radio and the page do not", () => {
    expect(typingIn(make("<button></button>"))).toBe(false);
    expect(typingIn(make('<input type="checkbox">'))).toBe(false);
    expect(typingIn(make('<input type="radio">'))).toBe(false);
    expect(typingIn(document.body)).toBe(false);
    expect(typingIn(null)).toBe(false);
  });
});
