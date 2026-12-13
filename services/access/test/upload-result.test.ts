// Contract line F3.4: an upload's result in numbers, from the drop's counts alone. No database.

import { jobUpload, RECORD_STATES } from "@hq/contracts";
import { describe, expect, it } from "vitest";
import { UPLOAD_STEP_STATES, unreadableOf, uploadSteps, uploadView } from "../src/data/jobs.js";

describe("the four steps of a drop", () => {
  it("count each file at the step it reached and at every step before it", () => {
    const counts = {
      files: 9,
      "file:received": 1,
      "file:parsed": 1,
      "file:needs_you": 1,
      "file:sorted": 2,
      "file:read": 2,
      "file:needs_ocr": 1,
      "file:skipped": 1,
    };
    expect(uploadSteps(counts)).toEqual({ arrived: 9, read: 6, sorted: 4, understood: 2 });
  });

  it("never count a failed, unreadable or skipped file past Geldi", () => {
    const counts = { files: 3, "file:failed": 1, "file:needs_ocr": 1, "file:skipped": 1 };
    expect(uploadSteps(counts)).toEqual({ arrived: 3, read: 0, sorted: 0, understood: 0 });
  });

  it("name only record states, each later step a part of the one before", () => {
    const named = [
      ...UPLOAD_STEP_STATES.read,
      ...UPLOAD_STEP_STATES.sorted,
      ...UPLOAD_STEP_STATES.understood,
    ];
    expect(named.every((s) => (RECORD_STATES as readonly string[]).includes(s))).toBe(true);
    expect(UPLOAD_STEP_STATES.sorted.every((s) => UPLOAD_STEP_STATES.read.includes(s))).toBe(true);
    expect(UPLOAD_STEP_STATES.understood.every((s) => UPLOAD_STEP_STATES.sorted.includes(s))).toBe(
      true,
    );
  });

  it("are all zero for a drop with no counts yet", () => {
    expect(uploadSteps({})).toEqual({ arrived: 0, read: 0, sorted: 0, understood: 0 });
  });
});

describe("an upload job's numbers", () => {
  it("read Değişen, Okunamayan and the links from the drop's keys", () => {
    const counts = {
      "upload:sent": 12,
      "upload:kept": 10,
      "upload:refused:too_large": 1,
      "upload:refused:unsupported": 1,
      files: 10,
      "file:read": 7,
      "file:skipped": 1,
      "file:failed": 1,
      "file:needs_ocr": 1,
      "facts:live": 96,
      "facts:proposed": 3,
      "change:updated": 4,
      "links:live": 7,
    };
    expect(unreadableOf(counts)).toBe(5);
    const view = uploadView(counts);
    expect(view).toMatchObject({
      files: 12,
      facts_added: 96,
      facts_waiting: 3,
      changed: 4,
      unreadable: 5,
      links_added: 7,
      steps: { arrived: 10, read: 7, sorted: 7, understood: 7 },
    });
    expect(jobUpload.parse(view)).toEqual(view);
  });

  it("an older reply without the new fields still parses", () => {
    expect(jobUpload.parse({ files: 1, at_rest: 1, needs_you: 0, problems: 0 })).toBeTruthy();
  });
});
