// A talk, built from the steps the database keeps (src/case-run/talk.ts). Pure.

import { describe, expect, it } from "vitest";
import { readTalk, requestOf, type Said } from "../../src/case-run/talk.js";
import type { StepSaid } from "../../src/data/customer/runs.js";

const TOOL = { name: "search", description: "Arar", input_schema: { type: "object" as const } };
const use = (id: string, name = "search", input: unknown = {}) => ({
  ...{ type: "tool_use", id, name, input },
});
const says = (stop: string, ...content: unknown[]): [StepSaid["kind"], Said] => [
  "model",
  { reply: JSON.stringify(content), stop },
];
const answer = (tool: string, more: Partial<Said> = {}): [StepSaid["kind"], Said] => [
  "search",
  { tool, text: `answer to ${tool}`, ...more },
];
const ORDER: [StepSaid["kind"], Said] = [
  "order",
  { system: "Sen araştırmacısın", tools: [TOOL], text: "Örnek Saat'e bak" },
];
/** Steps as the database gives them back: the words went through JSON. */
const steps = (...said: [StepSaid["kind"], Said | null][]): StepSaid[] =>
  said.map(([kind, message], i) => ({
    ...{ n: i + 1, part: "gather", talk: 1, kind, state: "ok", pageId: null },
    at: `2026-12-25T10:0${i}:00Z`,
    message: JSON.parse(JSON.stringify(message)),
  }));
const text = (t: string) => ({ type: "text", text: t });

describe("a talk", () => {
  it("begins with its order: our words, the tools and what to do", () => {
    const t = readTalk(steps(ORDER));
    expect(t).toMatchObject({ system: "Sen araştırmacısın", tools: [TOOL], turns: 0, calls: [] });
    expect(t.messages).toEqual([{ role: "user", content: [text("Örnek Saat'e bak")] }]);
  });

  it("answers all calls of a turn in one message, in the order they were answered, then says what we add", () => {
    const thought = { type: "thinking", thinking: "", signature: "imza" };
    const t = readTalk(
      steps(
        ORDER,
        says("tool_use", thought, use("a"), use("b")),
        answer("a"),
        answer("b", { failed: true }),
        ["order", { text: "Bir de şuna bak" }],
      ),
    );
    expect(t.messages.slice(1)).toEqual([
      { role: "assistant", content: [thought, use("a"), use("b")] },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "a", content: [text("answer to a")] },
          { type: "tool_result", tool_use_id: "b", content: [text("answer to b")], is_error: true },
          text("Bir de şuna bak"),
        ],
      },
    ]);
    expect(t.calls).toEqual([]);
  });

  it("knows which calls still wait, so a run goes on in the middle of a turn", () => {
    const all = steps(
      ORDER,
      says("tool_use", use("a"), use("b", "open", { page: 2 })),
      answer("a"),
    );
    expect(readTalk(all).calls).toEqual([{ id: "b", name: "open", input: { page: 2 } }]);
  });

  it("leaves out an answer that was cut off, and says so until one came whole", () => {
    const cut = steps(ORDER, says("max_tokens", text("yarım"), use("a")));
    expect(readTalk(cut)).toMatchObject({ cut: true, calls: [], turns: 1 });
    expect(readTalk(cut).messages).toEqual(readTalk(steps(ORDER)).messages);
    const whole = steps(ORDER, says("max_tokens", text("yarım")), says("tool_use", use("a")));
    expect(readTalk(whole)).toMatchObject({ cut: false, turns: 2, calls: [{ id: "a" }] });
  });

  it("leaves out a call that failed and an answer that said nothing", () => {
    const t = readTalk(steps(ORDER, ["model", null], says("end_turn"), ["note", null]));
    expect(t.messages).toHaveLength(1);
    expect(t.idle).toBe(true);
  });

  it("knows when the agent only talked, until we said something again", () => {
    const talked = [ORDER, says("end_turn", text("Bitti."))] as const;
    expect(readTalk(steps(...talked)).idle).toBe(true);
    expect(readTalk(steps(...talked, ["note", { text: "Dosyayı ver" }])).idle).toBe(false);
  });

  it("begins a new piece of work with a new order, and keeps what it has seen", () => {
    const page = {
      ...{ n: 1, id: "id-1", address: "https://a.example/", opened: "content" as const },
      ...{ title: "T", day: null, at: "2026-12-25T10:00:00Z", own: 900 },
    };
    const t = readTalk(
      steps(
        ORDER,
        answer("a", { lookup: 1, page, knows: { "/b": "https://a.example/b" } }),
        answer("b", { took: { key: "c1" }, refused: ["c2"], done: true }),
        ["order", { text: "Bir iddia düştü" }],
      ),
    );
    expect(t).toMatchObject({ done: false, took: [], refused: [], left: [], lookups: 1 });
    expect([t.turns, t.orderedAt]).toEqual([0, "2026-12-25T10:03:00Z"]);
    expect([t.pages.size, t.knows.size, t.system]).toEqual([1, 1, "Sen araştırmacısın"]);
  });

  it("adds up what was learnt on the way: lookups, pages, addresses and what was handed in", () => {
    const page = (n: number) => ({
      ...{ n, id: `id-${n}`, address: `https://a.example/${n}`, opened: "content" as const },
      ...{ title: "T", day: null, at: "2026-12-25T10:00:00Z", own: 900 },
    });
    const t = readTalk(
      steps(
        ["order", { text: "x", knows: { "https://a.example/": "https://a.example/" } }],
        answer("a", { lookup: 1, knows: { "/b": "https://a.example/b" } }),
        answer("b", { lookup: 1, page: page(1) }),
        answer("c", { page: page(1) }),
        answer("d", { lookup: 1, page: page(2), knows: { "/b": "https://c.example/b" } }),
        answer("e", { took: { key: "c1" }, refused: ["c2"] }),
        answer("f", { took: { key: "c3" }, refused: ["c2"], done: true }),
      ),
    );
    expect(t.lookups).toBe(3);
    expect([...t.pages.keys()]).toEqual([1, 2]);
    // What was shown last under a short address is what it stands for.
    expect(t.knows.get("/b")).toBe("https://c.example/b");
    expect(t.took).toEqual([{ key: "c1" }, { key: "c3" }]);
    expect(t.refused).toEqual(["c2", "c2"]);
    expect(t.done).toBe(true);
  });
});

describe("a request", () => {
  const turn = (id: string) => [says("tool_use", use(id)), answer(id)] as const;
  const marks = (r: ReturnType<typeof requestOf>) =>
    r.messages.flatMap((m, i) =>
      (m.content as { cache_control?: unknown }[]).flatMap((b, j) =>
        b.cache_control ? [[i, j]] : [],
      ),
    );

  it("marks our words and the ends of the last two messages of ours, so old text is read from the cache", () => {
    const r = requestOf(readTalk(steps(ORDER, ...turn("a"), ...turn("b"))));
    expect(r.system).toEqual([
      { ...text("Sen araştırmacısın"), cache_control: { type: "ephemeral" } },
    ]);
    expect(marks(r)).toEqual([
      [2, 0],
      [4, 0],
    ]);
  });

  it("only ever grows: a longer talk begins with the shorter one, word for word", () => {
    const bare = (...all: Parameters<typeof steps>) =>
      JSON.parse(
        JSON.stringify(requestOf(readTalk(steps(...all))).messages, (k, v) =>
          k === "cache_control" ? undefined : v,
        ),
      ) as unknown[];
    const short = bare(ORDER, ...turn("a"));
    expect(bare(ORDER, ...turn("a"), ...turn("b")).slice(0, short.length)).toEqual(short);
  });
});
