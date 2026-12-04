import { describe, expect, it } from "vitest";
import {
  apiError,
  brainCard,
  brainsReply,
  cardReply,
  companyCard,
  LIVE_CURSOR,
  liveReply,
  mapReply,
  markBody,
  meReply,
  monthReply,
  newBrain,
  pickBody,
  pickReply,
  signOutReply,
  slug,
} from "../src/index.js";

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

describe("the shapes under /api", () => {
  it("a person, as the screen gets it", () => {
    const reply = {
      person: { id: id(1), name: "Örnek Kişi", email: "ornek@example.com", role: "founder" },
      own_brain: { slug: "ornek", name: "Örnek" },
    };
    expect(meReply.parse(reply)).toEqual(reply);
    expect(meReply.parse({ ...reply, own_brain: null }).own_brain).toBeNull();
    expect(meReply.safeParse({ person: reply.person }).success).toBe(false);
  });

  it("a refusal has a fixed code", () => {
    expect(apiError.safeParse({ error: "not_on_the_list" }).success).toBe(true);
    expect(apiError.safeParse({ error: "something else" }).success).toBe(false);
  });

  it("a Brain card carries text dates and counts", () => {
    const card = {
      id: id(2),
      kind: "company",
      slug: "ornek-danismanlik",
      name: "Örnek Danışmanlık",
      state: "prospect",
      sector: null,
      phase: "P1",
      next_meeting: "2026-12-01",
      claims: 76,
      gaps: 3,
      updated_at: "2026-11-26T20:00:00.000Z",
    };
    expect(brainsReply.parse({ brains: [card] }).brains[0]).toEqual(card);
    expect(brainsReply.safeParse({ brains: [{ ...card, claims: -1 }] }).success).toBe(false);
    expect(brainsReply.safeParse({ brains: [{ ...card, next_meeting: "1 Dec" }] }).success).toBe(
      false,
    );
  });

  it("a Brain card's phase is P0 to P5 or null", () => {
    const card = {
      id: id(2),
      kind: "own",
      slug: "ornek-biz",
      name: "Örnek Biz",
      state: "ours",
      sector: null,
      phase: null,
      next_meeting: null,
      claims: 0,
      gaps: 0,
      updated_at: "2026-11-26T20:00:00.000Z",
    };
    expect(brainCard.parse(card).phase).toBeNull();
    expect(brainCard.safeParse({ ...card, phase: "P6" }).success).toBe(false);
    expect(brainCard.safeParse({ ...card, phase: undefined }).success).toBe(false);
  });

  it("the Map: ties have a < b, counts are never below zero", () => {
    const map = {
      brain: { slug: "ornek-gida", name: "Örnek Gıda", kind: "company", phase: "P0" },
      sections: [
        { code: "B", name: "Örnek", color: "#000000", pos: 1, us_only: false, claims: 2, holes: 1 },
      ],
      things: [
        { id: id(3), name: "Örnek", section_code: "B", kind: "org", claims: 2, latest_at: null },
      ],
      ties: [{ a: id(3), b: id(4), n: 1 }],
      holes: [{ section_code: "B", question_code: "B1", label: "Örnek" }],
      total: { claims: 2, ties: 1, holes: 1 },
    };
    expect(mapReply.parse(map)).toEqual(map);
    expect(mapReply.safeParse({ ...map, ties: [{ a: id(4), b: id(3), n: 1 }] }).success).toBe(
      false,
    );
    expect(mapReply.safeParse({ ...map, total: { ...map.total, holes: -1 } }).success).toBe(false);
  });

  it("the card: field states and group keys are fixed words", () => {
    const card = {
      title: null,
      tags: [],
      groups: [{ key: "who", fields: [{ label: "Örnek", value: null, state: "found" }] }],
      voice: null,
      for_us: [],
    };
    expect(cardReply.parse({ phase: "P2", card })).toEqual({ phase: "P2", card });
    expect(companyCard.safeParse({ ...card, groups: [{ key: "other", fields: [] }] }).success).toBe(
      false,
    );
    const field = { label: "Örnek", value: "x", state: "guessed" };
    expect(companyCard.safeParse({ ...card, voice: field }).success).toBe(false);
  });

  it("a slug is safe inside an address", () => {
    for (const bad of ["..", ".", "a/b", "A", "a--b", "-a", "a-", "örnek", ""]) {
      expect(slug.safeParse(bad).success, bad).toBe(false);
    }
    expect(slug.safeParse("ornek-danismanlik-2").success).toBe(true);
  });

  it("after sign-out the screen is sent to an address on this site, or nowhere", () => {
    expect(signOutReply.safeParse({ next: "/cdn-cgi/access/logout" }).success).toBe(true);
    expect(signOutReply.safeParse({ next: null }).success).toBe(true);
    expect(signOutReply.safeParse({ next: "https://example.com/" }).success).toBe(false);
  });

  it("a new Brain is a company or a sector, never our own", () => {
    expect(newBrain.parse({ name: "  Örnek Enerji ", kind: "company" }).name).toBe("Örnek Enerji");
    expect(newBrain.safeParse({ name: "Örnek", kind: "own" }).success).toBe(false);
    expect(newBrain.safeParse({ name: " ", kind: "company" }).success).toBe(false);
  });

  it("a live step has no kept message", () => {
    const step = {
      seq: 7,
      task_id: id(3),
      n: 1,
      brain_id: id(2),
      worker: "reader",
      worker_version: 1,
      kind: "model",
      verb: "wrote",
      target: "Örnek rapor",
      state: "ok",
      model: null,
      tokens_in: null,
      tokens_out: null,
      tokens_cache_read: null,
      tokens_cache_write: null,
      cost_usd: 0.02,
      ms: 900,
      claims: 2,
      error: null,
      at: "2026-11-26T20:00:00.000Z",
      brain_slug: "ornek-danismanlik",
      brain_name: "Örnek Danışmanlık",
    };
    const parsed = liveReply.parse({
      steps: [{ ...step, message: { secret: true } }],
      cursor: "7",
      reset: false,
    });
    expect(parsed.steps[0]).toEqual(step);
    expect(
      liveReply.safeParse({ steps: [{ ...step, seq: undefined }], cursor: "7", reset: false })
        .success,
    ).toBe(false);
    const split = { ...step, tokens_cache_write: 40, tokens_cache_write_1h: 2000 };
    expect(liveReply.parse({ steps: [split], cursor: "7", reset: false }).steps[0]).toEqual(split);
    expect(
      liveReply.safeParse({
        steps: [{ ...step, tokens_cache_write_1h: -1.5 }],
        cursor: "7",
        reset: false,
      }).success,
    ).toBe(false);
  });

  it("the month's money: a month as YYYY-MM, money as numbers, the cap may be missing", () => {
    const month = { month: "2026-11", spent_usd: 37.59, cap_usd: 150 };
    expect(monthReply.parse(month)).toEqual(month);
    expect(monthReply.parse({ ...month, cap_usd: null }).cap_usd).toBeNull();
    for (const bad of ["2026-13", "2026-1", "26-11", "2026-11-01", ""]) {
      expect(monthReply.safeParse({ ...month, month: bad }).success).toBe(false);
    }
    expect(monthReply.safeParse({ ...month, spent_usd: -1 }).success).toBe(false);
    expect(monthReply.safeParse({ ...month, spent_usd: "37.59" }).success).toBe(false);
    expect(monthReply.safeParse({ month: "2026-11", spent_usd: 0 }).success).toBe(false);
  });

  it("Ask (0013): a mark body, a tap, and the live cursor", () => {
    expect(markBody.safeParse({ kind: "keep", answer_id: id(1) }).success).toBe(true);
    expect(markBody.safeParse({ kind: "flag", reason: "wrong", claim_id: id(1) }).success).toBe(
      true,
    );
    expect(markBody.safeParse({ kind: "flag", reason: "wrong" }).success).toBe(false);
    expect(markBody.safeParse({ kind: "flag", reason: "nice", answer_id: id(1) }).success).toBe(
      false,
    );
    expect(pickBody.safeParse({ n: 0 }).success).toBe(true);
    expect(pickBody.safeParse({ n: 6 }).success).toBe(false);
    // The tap replies with the question back only: nothing is queued (F3-1).
    const view = { question: "Hangi?", choices: [], picked: 1, picked_at: null, open: false };
    expect(pickReply.parse({ ask_back: view, next: {} })).toEqual({ ask_back: view });
    expect(LIVE_CURSOR.test("0")).toBe(true);
    expect(LIVE_CURSOR.test(`12.3.${id(5)}.4`)).toBe(true);
    expect(LIVE_CURSOR.test("12.3")).toBe(false);
    expect(LIVE_CURSOR.test(`12.3.${id(5)}`)).toBe(false);
  });
});
