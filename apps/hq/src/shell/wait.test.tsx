// One rule for working and waiting (A3): waitOf, and what the strip, the deck and the rail say from it.

import { liveStep } from "@hq/contracts";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BUILT } from "../frame/built.js";
import * as sample from "../test/fixtures.js";
import { headingIs, open, signedIn } from "../test/open.js";
import { Deck, problemWord, STATE_WORD } from "./Deck.js";
import type { LiveStep } from "./liveFeed.js";
import { brainWorking, HELD_WAIT_NOTE, isWaitNote, WAIT_FRESH_MS, waitOf } from "./wait.js";

const NOW = new Date(2026, 10, 27, 14, 30, 0).getTime();
const ago = (ms: number) => new Date(NOW - ms).toISOString();
let seq = 0;
/** A step through the contract's own parser. */
const make = (rest: Record<string, unknown>): LiveStep =>
  liveStep.parse({ ...sample.step(++seq), ...rest });
const note = (ms: number, reason = "model_down", rest: Record<string, unknown> = {}) =>
  make({
    kind: "note",
    verb: "skipped",
    state: "skipped",
    target: null,
    reason,
    at: ago(ms),
    error: "waiting: no model key",
    ...rest,
  });
const work = (ms: number, rest: Record<string, unknown> = {}) => make({ at: ago(ms), ...rest });

describe("waitOf", () => {
  it("a fresh step that is not a note is working, with no reason", () => {
    expect(waitOf([work(2000)], NOW, null)).toMatchObject({ running: true, reason: null });
  });

  it("only a wait note: not working, and its reason", () => {
    const only = [note(2000, "cap")];
    expect(isWaitNote(only[0] as LiveStep)).toBe(true);
    expect(waitOf(only, NOW, null)).toMatchObject({ running: false, reason: "cap" });
  });

  it("a model step that answered after the note takes the reason away", () => {
    const steps = [work(30_000, { kind: "model", state: "ok" }), note(60_000)];
    expect(waitOf(steps, NOW, null)).toMatchObject({ running: false, reason: null });
  });

  it("the newest note names the reason when a model has not answered since", () => {
    expect(waitOf([note(5000, "no_room"), note(60_000, "model_down")], NOW, null).reason).toBe(
      "no_room",
    );
  });

  it("a note older than ten minutes names nothing", () => {
    expect(waitOf([note(11 * 60_000)], NOW, null)).toMatchObject({ running: false, reason: null });
  });

  it("a note with another reason, or a skipped step that is not a note, is not a wait note", () => {
    expect(isWaitNote(note(1000, "paused"))).toBe(false);
    expect(isWaitNote(work(1000, { verb: "skipped", state: "skipped", reason: "cap" }))).toBe(
      false,
    );
  });

  it("held_back is the loop's wait note only by its own text; a call or search held back is not, with or without a target", () => {
    // The same text the loop writes (services/access/test/db/hold-level3.test.ts pins it there).
    expect(HELD_WAIT_NOTE).toBe("waiting: this Brain holds level 3 text back");
    const loopNote = note(1000, "held_back", { error: HELD_WAIT_NOTE, target: null });
    expect(isWaitNote(loopNote)).toBe(true);
    expect(waitOf([loopNote], NOW, null)).toMatchObject({ running: false, reason: "held_back" });
    // A held call that names no target (Ask.target is optional) is not read as the loop's note.
    const heldCall = note(1000, "held_back", {
      error: "held back: this Brain holds level 3 text back",
      target: null,
    });
    expect(isWaitNote(heldCall)).toBe(false);
    expect(waitOf([heldCall], NOW, null)).toMatchObject({ reason: null });
    expect(
      isWaitNote(
        note(1000, "held_back", {
          error: "A web search was held back: it holds a personal identifier",
          target: "a web search held back",
        }),
      ),
    ).toBe(false);
    expect(isWaitNote(note(1000, "held_back", { error: null, target: null }))).toBe(false);
  });

  it("a wait note never makes the Brain work, and a step of another Brain does not either", () => {
    const steps = [
      note(1000, "model_down", { brain_slug: "ornek-a" }),
      work(2000, { brain_slug: "ornek-b" }),
    ];
    expect(brainWorking(steps, "ornek-a", NOW)).toBe(false);
    expect(brainWorking(steps, "ornek-b", NOW)).toBe(true);
  });

  it("until is the first moment the answer can change: the working step's, or the note's", () => {
    const w = work(2000);
    const n = note(1000);
    expect(waitOf([n, w], NOW, null).until).toBe(NOW - 2000 + 15_000);
    expect(waitOf([note(1000)], NOW, null).until).toBe(NOW - 1000 + WAIT_FRESH_MS);
    expect(waitOf([], NOW, null).until).toBeNull();
  });

  it("a lost feed is offline, over everything, and nothing blinks", () => {
    expect(waitOf([work(1000), note(2000)], NOW, "network")).toMatchObject({
      running: false,
      reason: "offline",
    });
  });

  it.each([10, 1000, 10_000])("answers in under 5 ms with %i steps", (n) => {
    const steps = Array.from({ length: n }, (_, i) => work(20_000 + i * 10));
    // The fastest of three readings: one reading of the clock also counts any moment the
    // machine gave to another test file, and processor time is counted in steps of about 4 ms on
    // some machines, too coarse for 5 ms.
    const once = () => {
      const t0 = performance.now();
      waitOf(steps, NOW, null);
      brainWorking(steps, "ornek-sirket", NOW);
      return performance.now() - t0;
    };
    const runs = [once(), once(), once()];
    expect(Math.min(...runs)).toBeLessThan(5);
  });
});

describe("the deck", () => {
  it("shows a wait note in neither tab, and the empty Şimdi carries the reason", () => {
    const steps = [note(2000, "model_down")];
    render(<Deck steps={steps} now={NOW} />);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Şu an çalışan bir iş yok.");
    expect(text).toContain("Sırada: model bekleniyor.");
    expect(document.querySelectorAll("li").length).toBe(0);
  });

  it("R2: Sorunlar says why a task failed, in words, and the state's word when there is no reason", async () => {
    const steps = [
      work(2000, {
        task_id: "00000000-0000-4000-8000-000000000901",
        kind: "note",
        verb: "failed",
        state: "failed",
        reason: "provider_refused",
      }),
      work(3000, {
        task_id: "00000000-0000-4000-8000-000000000902",
        kind: "note",
        verb: "failed",
        state: "failed",
        reason: "bad_reply",
      }),
      work(4000, {
        task_id: "00000000-0000-4000-8000-000000000903",
        verb: "read",
        state: "failed",
        reason: null,
      }),
    ];
    render(<Deck steps={steps} now={NOW} />);
    screen.getByRole("tab", { name: /Sorunlar/ }).click();
    const list = await screen.findByRole("list", { name: "Sorunlar" });
    const ends = within(list)
      .getAllByRole("listitem")
      .map((li) => li.lastElementChild?.textContent);
    expect(ends).toEqual(["model isteği geri çevirdi", "modelin yanıtı okunamadı", "olmadı"]);
  });

  it("R2 review 10: every reason a failed end can carry has its words, never the state's word alone", () => {
    const codes = [
      "provider_refused",
      "bad_reply",
      "tool_errors",
      "model_down",
      "timeout",
      "held_back",
      "other",
      "cap",
    ] as const;
    const said = codes.map((reason) =>
      problemWord(work(1000, { kind: "note", verb: "failed", state: "failed", reason })),
    );
    expect(said).not.toContain(STATE_WORD.failed);
    expect(said.slice(-3)).toEqual([
      "çok fazla kişisel veri",
      "beklenmeyen bir hata",
      "harcama sınırı doldu",
    ]);
  });

  it("an offline feed with no fresh rows says only the lost line under Şimdi", () => {
    render(<Deck steps={[work(60_000)]} now={NOW} failed="network" />);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Bağlantı yok, yeniden deniyor.");
    expect(text).not.toContain("Şu an çalışan bir iş yok.");
  });
});

describe("the strip", () => {
  const strip = () => screen.getByRole("contentinfo");
  const square = () => strip().querySelector("button i") as HTMLElement;
  const feed = (...steps: unknown[]) =>
    ({
      ...signedIn,
      "GET /api/live": [200, { steps, cursor: "3", reset: false }],
      "GET /api/live?after=3": [200, { steps: [], cursor: "3", reset: false }],
    }) as const;
  const at = (s: number) =>
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 27, 14, 0, s) });
  afterEach(() => vi.useRealTimers());

  it("a wait note alone: no blink, Sırada with its reason, the label says sırada", async () => {
    at(10);
    open(
      "/brains",
      feed(note(0, "model_down", { at: new Date(2026, 10, 27, 14, 0, 5).toISOString() })),
    );
    await headingIs("Beyinler");
    await vi.waitFor(() =>
      expect(strip().querySelector("p[aria-live]")?.textContent).toBe("Sırada: model bekleniyor."),
    );
    expect(square().className).not.toContain("live-blink");
    expect(screen.getByRole("button", { name: "Canlı şerit: sırada" })).toBeTruthy();
  });

  it("inside a Brain the reason is that Brain's own, not another Brain's newer note", async () => {
    at(10);
    const stamp = (sec: number) => new Date(2026, 10, 27, 14, 0, sec).toISOString();
    open(
      "/brains/ornek-danismanlik",
      feed(
        note(0, "cap", { brain_slug: "ornek-baska", at: stamp(8) }),
        note(0, "model_down", { brain_slug: "ornek-danismanlik", at: stamp(2) }),
      ),
    );
    await vi.waitFor(() =>
      expect(strip().querySelector("p[aria-live]")?.textContent).toBe("Sırada: model bekleniyor."),
    );
  });

  it("a Brain with no note of its own names no reason, whatever another Brain waits for", async () => {
    at(10);
    open(
      "/brains/ornek-danismanlik",
      feed(
        note(0, "cap", {
          brain_slug: "ornek-baska",
          at: new Date(2026, 10, 27, 14, 0, 8).toISOString(),
        }),
      ),
    );
    await vi.waitFor(() =>
      expect(screen.getByRole("button", { name: "Canlı şerit: sakin" })).toBeTruthy(),
    );
    expect(strip().querySelector("p[aria-live]")?.textContent).not.toContain("Sırada");
  });

  it("a fresh step blinks, and shows the step, not a note", async () => {
    at(10);
    open("/brains", feed(...sample.steps));
    await headingIs("Beyinler");
    await within(strip()).findByText("Ajan", { selector: "[data-newest] span" });
    expect(square().className).toContain("live-blink");
    expect(screen.getByRole("button", { name: "Canlı şerit: çalışıyor" })).toBeTruthy();
  });

  it("offline: the lost line once, the old steps kept in the deck", async () => {
    at(10);
    const { replies } = open("/brains", feed(...sample.steps));
    await headingIs("Beyinler");
    await within(strip()).findByText("Ajan", { selector: "[data-newest] span" });
    replies["GET /api/live?after=3"] = [500, { error: "x" }];
    expect(
      await within(strip()).findByText("Bağlantı yok, yeniden deniyor.", {}, { timeout: 4000 }),
    ).toBeTruthy();
    expect(strip().textContent?.match(/Bağlantı yok/g)?.length).toBe(1);
    expect(square().className).not.toContain("live-blink");
  }, 8000);
});

describe("the rail", () => {
  beforeEach(() => {
    BUILT.teams = true;
  });
  afterEach(() => {
    BUILT.teams = false;
    vi.useRealTimers();
  });
  const teams = {
    teams: [
      {
        key: "arastirma",
        mark: "AR",
        name: "Araştırma",
        working: 34,
        waiting_for_person: 1,
        stopped: 0,
      },
    ],
  };
  const feed = (...steps: unknown[]) => ({
    ...signedIn,
    "GET /api/teams": [200, teams] as const,
    "GET /api/live": [200, { steps, cursor: "3", reset: false }] as const,
    "GET /api/live?after=3": [200, { steps: [], cursor: "3", reset: false }] as const,
  });

  it("34 open tasks with nothing running: '34 açık iş', never çalışıyor, no corner", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 27, 15, 0, 0) });
    open("/", feed());
    await headingIs("Örnek Şirket");
    expect(
      await screen.findByRole("link", { name: "Araştırma, 1 bekliyor, 34 açık iş" }),
    ).toBeTruthy();
    expect(document.querySelector("[data-working]")).toBeNull();
    expect(document.body.textContent).not.toContain("çalışıyor");
  });

  it("a fresh step lights the corner", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 27, 14, 0, 10) });
    open("/", feed(sample.step(3, { at: new Date(2026, 10, 27, 14, 0, 8).toISOString() })));
    await headingIs("Örnek Şirket");
    await screen.findByRole("link", { name: "Araştırma, 1 bekliyor, 34 açık iş" });
    expect(document.querySelector("[data-working]")).toBeTruthy();
  });
});
