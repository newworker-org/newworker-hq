// Thread M: the gate that keeps the calls at the provider at one moment under a number (src/model/at-once.ts).

import { describe, expect, it } from "vitest";
import { AT_ONCE, atOnce, QUIET_MS, readAtOnce, tooManyAtOnce } from "../src/model/at-once.js";
import type { ModelProvider, ModelReply, ModelRequest } from "../src/model/provider.js";

const REQUEST = { model: "ornek-model", max_tokens: 1, messages: [] } as ModelRequest;
const REFUSAL = new Error(
  '429 {"type":"error","error":{"type":"rate_limit_error","message":"Number of concurrent requests across all models has exceeded your organization\'s limit."}}',
);

/** A provider whose calls end only when the test says so. */
function held() {
  const open: { resolve: () => void; reject: (e: unknown) => void }[] = [];
  let most = 0;
  let sent = 0;
  const call = () =>
    new Promise<void>((resolve, reject) => {
      sent += 1;
      open.push({ resolve, reject });
      most = Math.max(most, open.length);
    });
  const provider: ModelProvider = {
    countTokens: async () => {
      await call();
      return 1;
    },
    create: async () => {
      await call();
      return {} as ModelReply;
    },
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  return {
    provider,
    open,
    most: () => most,
    sent: () => sent,
    tick,
    end: async (error?: unknown) => {
      const o = open.shift();
      if (error === undefined) o?.resolve();
      else o?.reject(error);
      await tick();
    },
  };
}

describe("the gate of calls at the provider at once (thread M)", () => {
  it("reads its number from the environment: empty is 16, 1 to 64, anything else is refused", () => {
    expect(readAtOnce({})).toEqual({ atOnce: AT_ONCE.fallback });
    expect(readAtOnce({ HQ_MODEL_AT_ONCE: "64" })).toEqual({ atOnce: 64 });
    for (const bad of ["0", "65", "2.5", "on"]) {
      expect(readAtOnce({ HQ_MODEL_AT_ONCE: bad })).toHaveProperty("why");
    }
  });

  it("sends at most its number at once, the rest in the order they came, each once", async () => {
    const h = held();
    const gate = atOnce(h.provider, 3);
    const done: number[] = [];
    const all = Array.from({ length: 8 }, (_, i) =>
      (i % 2 === 0 ? gate.create(REQUEST) : gate.countTokens(REQUEST)).then(() => done.push(i)),
    );
    await h.tick();
    expect(gate.state()).toEqual({ places: 3, going: 3, waiting: 5 });
    while (h.open.length > 0) await h.end();
    await Promise.all(all);
    expect(h.most()).toBe(3);
    expect(h.sent()).toBe(8);
    expect(done).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(gate.state()).toEqual({ places: 3, going: 0, waiting: 0 });
  });

  it("refusals that come together cut once: seven of one burst take one quarter off, and a later one cuts again", async () => {
    const h = held();
    const gate = atOnce(h.provider, 16, () => 0);
    const calls = Array.from({ length: 16 }, () => gate.create(REQUEST));
    await h.tick();
    const refused = calls.slice(0, 7).map((c) => expect(c).rejects.toBe(REFUSAL));
    for (let i = 0; i < 7; i++) await h.end(REFUSAL);
    await Promise.all(refused);
    expect(gate.state().places).toBe(12);
    // The nine still out were sent before the cut too: a refusal of one of them cuts nothing more.
    const late = expect(calls[7]).rejects.toBe(REFUSAL);
    await h.end(REFUSAL);
    await late;
    expect(gate.state().places).toBe(12);
    for (let i = 0; i < 8; i++) await h.end();
    await Promise.all(calls.slice(8));
    // A call sent after the cut that is refused cuts again.
    const after = gate.create(REQUEST);
    await h.tick();
    const again = expect(after).rejects.toBe(REFUSAL);
    await h.end(REFUSAL);
    await again;
    expect(gate.state().places).toBe(9);
  });

  it("throws a refusal to whoever asked, takes a quarter off, and gives a place back a quiet minute later", async () => {
    const h = held();
    let now = 0;
    const said: string[] = [];
    const gate = atOnce(
      h.provider,
      8,
      () => now,
      (l) => said.push(l),
    );
    const first = gate.create(REQUEST);
    await h.tick();
    const refused = expect(first).rejects.toBe(REFUSAL);
    await h.end(REFUSAL);
    await refused;
    expect(h.sent()).toBe(1);
    expect(gate.state().places).toBe(6);
    expect(said).toEqual([
      "The provider says too many requests at once: 6 at once from now, not 8.",
    ]);
    // Another kind of failure changes nothing.
    const second = gate.create(REQUEST);
    await h.tick();
    const failed = expect(second).rejects.toThrow("529");
    await h.end(new Error("529 overloaded"));
    await failed;
    expect(gate.state().places).toBe(6);
    // One place back for each quiet minute, never above the number given.
    for (const want of [7, 8, 8]) {
      now += QUIET_MS;
      const call = gate.create(REQUEST);
      await h.tick();
      await h.end();
      await call;
      expect(gate.state().places).toBe(want);
    }
  });

  it("knows the provider's words for too many at once, and only those", () => {
    expect(tooManyAtOnce(REFUSAL)).toBe(true);
    expect(tooManyAtOnce(new Error("429 rate_limit_error: output tokens per minute"))).toBe(false);
  });
});
