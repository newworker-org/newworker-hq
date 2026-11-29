// The mix of the word list and the meaning list (data/fuse.ts), and the setting that turns meaning search on.

import { describe, expect, it } from "vitest";
import { FUSE_K, fuse } from "../src/data/fuse.js";
import { meaningFromEnv, readSearchConfig } from "../src/work/search-config.js";

describe("reciprocal rank fusion", () => {
  it("keeps the word list as it is when the meaning list is empty", () => {
    const got = fuse(["a", "b", "c"], []);
    expect(got.map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect(got.every((x) => x.via === "words")).toBe(true);
  });

  it("keeps an item found only by words and one found only by meaning", () => {
    const got = fuse(["w1", "w2"], ["m1", "m2"]);
    expect(Object.fromEntries(got.map((x) => [x.id, x.via]))).toEqual({
      w1: "words",
      w2: "words",
      m1: "meaning",
      m2: "meaning",
    });
  });

  it("scores 1 / (60 + rank) from each list, and an item in both lists beats one in a single list", () => {
    const got = fuse(["x", "both"], ["both", "y"]);
    expect(FUSE_K).toBe(60);
    const score = Object.fromEntries(got.map((g) => [g.id, g.score]));
    expect(score.both).toBeCloseTo(1 / 62 + 1 / 61, 12);
    expect(score.x).toBeCloseTo(1 / 61, 12);
    expect(got[0]?.id).toBe("both");
  });

  it("breaks a tie by the word list first, then the meaning list", () => {
    expect(fuse(["w1"], ["m1"]).map((x) => x.id)).toEqual(["w1", "m1"]);
    expect(fuse(["a", "b"], ["b", "a"]).map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("counts an id once if a list repeats it", () => {
    expect(fuse(["a", "a"], []).map((x) => x.id)).toEqual(["a"]);
  });
});

describe("config/search.yaml", () => {
  it("is valid and turns meaning on", () => {
    expect(readSearchConfig()).toEqual({ meaning: true });
  });
  it("is used only when a server address is set", () => {
    expect(meaningFromEnv({})).toBeNull();
    expect(meaningFromEnv({ HQ_MEANING_URL: "  " })).toBeNull();
    expect(meaningFromEnv({ HQ_MEANING_URL: "http://127.0.0.1:8790" })).not.toBeNull();
  });
});
