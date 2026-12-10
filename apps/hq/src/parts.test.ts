// @vitest-environment node
// A screen uses only the bench's parts (design/README.md 11.6): no raw <button>, <input>,
// <textarea>, <select> or role="dialog" in a .tsx file outside ui/parts/ and the tests.
//
// A ratchet: the screens of today still draw about 170 raw buttons. parts-allow.json lists the
// files that may, as they stand now. A file not on the list that draws a raw control fails; a
// listed file that no longer draws one fails too, until it leaves the list. So the list only
// shrinks: the frame's files leave in task 4.3, the rest in stage 5.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const src = import.meta.dirname;
const RAW = /<(button|input|textarea|select)\b|role=["{]?["']?dialog["']?/;

const screens = readdirSync(src, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".tsx"))
  .map((entry) => relative(src, join(entry.parentPath, entry.name)).split("\\").join("/"))
  .filter(
    (file) =>
      !file.startsWith("ui/parts/") && !file.startsWith("test/") && !/\.test\.tsx$/.test(file),
  )
  .sort();

const drawsRaw = (file: string) => RAW.test(readFileSync(join(src, file), "utf8"));
const allowed: string[] = JSON.parse(readFileSync(join(src, "parts-allow.json"), "utf8"));

describe("the parts", () => {
  it("are what the screens draw with: a raw control only in a file on parts-allow.json", () => {
    expect(screens.length).toBeGreaterThan(50);
    expect(screens.filter((file) => drawsRaw(file) && !allowed.includes(file))).toEqual([]);
  });

  it("leave the allow list only shorter: a listed file that draws no raw control leaves it", () => {
    expect(allowed.filter((file) => !screens.includes(file) || !drawsRaw(file))).toEqual([]);
  });

  it("keep the allow list sorted and free of repeats", () => {
    expect(allowed).toEqual([...new Set(allowed)].sort());
  });

  it("see a raw control in every shape it is written", () => {
    for (const line of [
      '<button type="button">',
      "<input",
      "<textarea",
      "<select>",
      'role="dialog"',
      "role='dialog'",
    ])
      expect(RAW.test(line), line).toBe(true);
    expect(RAW.test('<Button kind="main" />')).toBe(false);
    expect(RAW.test('role="alertdialog"')).toBe(false);
  });

  it("keep the parts themselves in one folder, ui/parts/", () => {
    const parts = readdirSync(join(src, "ui", "parts")).filter((name) => name.endsWith(".tsx"));
    for (const name of [
      "Button.tsx",
      "Field.tsx",
      "Menu.tsx",
      "Picker.tsx",
      "CommandBar.tsx",
      "Tabs.tsx",
      "Card.tsx",
      "Row.tsx",
      "Sheet.tsx",
      "FloatPanel.tsx",
      "Window.tsx",
      "Dialog.tsx",
      "Flow.tsx",
      "Chip.tsx",
      "ProcessLine.tsx",
      "Toast.tsx",
      "PageState.tsx",
      "Switch.tsx",
      "Tile.tsx",
    ])
      expect(parts, name).toContain(name);
  });
});
