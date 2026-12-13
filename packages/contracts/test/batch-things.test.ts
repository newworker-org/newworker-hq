import { describe, expect, it } from "vitest";
import { BATCH_THINGS_CAP, batchThingsReply } from "../src/api.js";

const id = "3f2b8c1e-6a4d-4e7b-9c21-5d0e8a7f1b33";

describe("batchThingsReply (contract line F5.4)", () => {
  it("takes things with their fact ids, and an empty drop", () => {
    expect(
      batchThingsReply.safeParse({ things: [{ id, section_code: "B", facts: [id] }], more: false })
        .success,
    ).toBe(true);
    expect(batchThingsReply.safeParse({ things: [], more: true }).success).toBe(true);
  });
  it("refuses a bad id or a missing flag", () => {
    expect(
      batchThingsReply.safeParse({
        things: [{ id: "x", section_code: "B", facts: [] }],
        more: false,
      }).success,
    ).toBe(false);
    expect(batchThingsReply.safeParse({ things: [] }).success).toBe(false);
    expect(BATCH_THINGS_CAP).toBe(2000);
  });
});
