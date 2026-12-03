// config/ask.yaml is read strictly: the switch is a true or false, and an unknown key is refused. The file we ship is off.

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readAskConfig } from "../src/work/ask-config.js";

const write = (text: string) => {
  const file = join(mkdtempSync(join(tmpdir(), "ask-config-")), "ask.yaml");
  writeFileSync(file, text);
  return file;
};

describe("config/ask.yaml", () => {
  it("the shipped file has the switch off", () => {
    expect(readAskConfig()).toEqual({ tapNextTurn: false });
  });
  it("reads true", () => {
    expect(readAskConfig(write("tap_next_turn: true\n"))).toEqual({ tapNextTurn: true });
  });
  it("refuses an unknown key, a missing key and a word for a boolean", () => {
    expect(() => readAskConfig(write("tap_next_turn: true\ntap_nexttun: true\n"))).toThrow();
    expect(() => readAskConfig(write("{}\n"))).toThrow();
    expect(() => readAskConfig(write('tap_next_turn: "yes"\n'))).toThrow();
  });
});
