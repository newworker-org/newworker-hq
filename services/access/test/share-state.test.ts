// Contract line F3.2: the share state rule, without a database. Names start with "Örnek".

import { describe, expect, it } from "vitest";
import { publicPhase, type ShareFacts, shareOf } from "../src/data/brains.js";

const link = (reads: boolean): NonNullable<ShareFacts>["link"] => ({
  link_id: "00000000-0000-4000-8000-000000000001",
  reads,
  expires_at: "2026-12-16T10:00:00.000000Z",
  opens: 2,
  last_opened_at: "2026-12-12T18:40:00.000000Z",
});

describe("publicPhase", () => {
  it("is true for a company Brain in P0 and P1 only; a sector Brain and our own never", () => {
    expect(publicPhase({ kind: "sector", phase: "P0" })).toBe(false);
    expect(publicPhase({ kind: "sector", phase: "P1" })).toBe(false);
    expect(publicPhase({ kind: "own", phase: null })).toBe(false);
    expect(
      ["P0", "P1", "P2", "P3", "P4", "P5", null].map((p) =>
        publicPhase({ kind: "company", phase: p as never }),
      ),
    ).toEqual([true, true, false, false, false, false, false]);
  });
});

describe("shareOf", () => {
  it("is null when the phase cannot be public (no facts), or nothing was made", () => {
    expect(shareOf(null)).toBeNull();
    expect(shareOf({ room: false, link: null })).toBeNull();
  });
  it("is draft for a room edition and no link", () => {
    expect(shareOf({ room: true, link: null })).toEqual({
      state: "draft",
      link_id: null,
      expires_at: null,
      opens: 0,
      last_opened_at: null,
    });
  });
  it("is open for a link that reads, with its fields", () => {
    expect(shareOf({ room: true, link: link(true) })).toEqual({
      state: "open",
      link_id: "00000000-0000-4000-8000-000000000001",
      expires_at: "2026-12-16T10:00:00.000000Z",
      opens: 2,
      last_opened_at: "2026-12-12T18:40:00.000000Z",
    });
  });
  it("is ended for links none of which reads, with the newest one's fields", () => {
    expect(shareOf({ room: true, link: link(false) })?.state).toBe("ended");
  });
  it("is public by a link alone, without a room edition row", () => {
    expect(shareOf({ room: false, link: link(true) })?.state).toBe("open");
  });
});
