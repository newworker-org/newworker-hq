// The Worker cannot read config/exam-folders.yaml, so it carries a copy (src/never-load-list.ts).
// This holds the copy to the file: a change to the file that is not copied fails here.

import { describe, expect, it } from "vitest";
import { readNeverLoad } from "../src/exam/folders.js";
import { underNeverLoadNames } from "../src/never-load.js";
import { NEVER_LOAD_LIST } from "../src/never-load-list.js";

describe("the Worker's never-load list", () => {
  it("is the same as config/exam-folders.yaml", () => {
    expect(NEVER_LOAD_LIST.map((folder) => [...folder])).toEqual(readNeverLoad());
  });

  it("refuses an office lock file by its name, in step with the app's copy", () => {
    expect(underNeverLoadNames(["a", ".~lock.Teklif 0001.docx#"], NEVER_LOAD_LIST)).toBe(
      "lock-file",
    );
    expect(underNeverLoadNames(["a", "~$Teklif.docx"], NEVER_LOAD_LIST)).toBe("lock-file");
    expect(underNeverLoadNames(["a", "Teklif ~$ 1.docx"], NEVER_LOAD_LIST)).toBeNull();
  });
});
