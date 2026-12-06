// The Worker cannot read config/exam-folders.yaml, so it carries a copy (src/never-load-list.ts).
// This holds the copy to the file: a change to the file that is not copied fails here.

import { describe, expect, it } from "vitest";
import { readNeverLoad } from "../src/exam/folders.js";
import { NEVER_LOAD_LIST } from "../src/never-load-list.js";

describe("the Worker's never-load list", () => {
  it("is the same as config/exam-folders.yaml", () => {
    expect(NEVER_LOAD_LIST.map((folder) => [...folder])).toEqual(readNeverLoad());
  });
});
