// Task C2.4: the customer's Sor, in a production build (nothing recorded). Bugün's "İlk sorunuzu sorun" with three
// questions from their files; a press asks it and opens Sor. Sor asks their one Brain: no picker, no count line, no
// keep or flag, no money or model in Ayrıntılar, and a full month says so without money.

import type { BrainCard, MapReply } from "@hq/contracts";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setApiRoot } from "../api/client.js";
import { makeQueryClient } from "../api/queries.js";
import { pace } from "../ask/store.js";
import { THEIR_ASK_BACK } from "../ask/Turn.js";
import { TODAY } from "../places/TheirToday.js";
import * as sample from "../test/fixtures.js";
import { answerWith, type Replies } from "../test/open.js";
import { CustomerApp } from "./Frame.js";
import { makeCustomerRouter } from "./routes.js";

const SLUG = "ornek-yapi";
const BRAIN = `/api/c/brains/${SLUG}`;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const QUESTION = "Örnek Yapı sözleşmesi ne zaman bitiyor?";
const SENTENCE = "Örnek Yapı sözleşmesi 31 Aralık 2027'de bitiyor.";
const card = { ...(sample.brains[6] as BrainCard), state: "customer", phase: null } as BrainCard;

const MAP: MapReply = {
  brain: { slug: SLUG, name: "Örnek Yapı", kind: "company", phase: null },
  sections: [],
  things: [],
  ties: [],
  holes: [],
  total: { claims: 12, ties: 0, holes: 0 },
};

const starter = (text: string, n: number) => ({
  text,
  from: "newest_source",
  ref: { kind: "thing", id: id(n) },
});

const answer = (state: "working" | "ready", back: unknown = null) => ({
  answer: {
    id: id(2),
    task_id: id(1),
    conversation_id: id(3),
    turn: 1,
    question: QUESTION,
    asked_by: { id: id(9), name: "Örnek Kişi" },
    asked_at: "2026-12-03T09:00:00.000Z",
    state,
    known: state === "ready" ? [{ n: 0, sentence: SENTENCE, facts: [id(5)], sources: [1] }] : [],
    thinking: [],
    unchecked: [],
    found: true,
    sources:
      state === "ready"
        ? [
            {
              n: 1,
              record_id: id(6),
              passage_id: id(7),
              title: "Örnek sözleşme",
              kind: "file",
              quote: SENTENCE,
            },
          ]
        : [],
    ms_total: state === "ready" ? 4200 : null,
    oldest_fact: null,
    level: 4,
    seen: 3,
    used: 1,
    searched: null,
    // The face sends 0, null and [] for these (auth/face.ts, "answer").
    cost_usd: 0,
    from_kept: false,
    kept: null,
    changed_at: null,
    flags: [],
    ask_back: back,
  },
});

const at = (more: Replies = {}): Replies => ({
  "GET /api/c/session": [200, { brain: { slug: SLUG, name: "Örnek Yapı" }, role: "member" }],
  [`GET ${BRAIN}`]: [200, { ...sample.brain, brain: card }],
  [`GET ${BRAIN}/package`]: [
    200,
    { package: null, storage_bytes: 0, month: "2026-12-01", lifts: [] },
  ],
  [`GET ${BRAIN}/storage`]: [200, { used_bytes: 0, allowance_bytes: 0, level: "ok" }],
  [`GET ${BRAIN}/teams`]: [200, { teams: [] }],
  [`GET ${BRAIN}/history`]: [200, { entries: [], next: null }],
  [`GET ${BRAIN}/conversations`]: [200, { conversations: [], next: null, total: 0 }],
  [`GET ${BRAIN}/starters`]: [
    200,
    {
      starters: [
        starter("Örnek Yapı sözleşmesi ne zaman bitiyor?", 11),
        starter("Örnek Yapı teminatı ne kadar?", 12),
        starter("Örnek Yapı'nın son raporunda ne var?", 13),
        starter("Dördüncü bir soru gösterilmez mi?", 14),
      ],
      empty: false,
    },
  ],
  ...more,
});

function openFrame(address: string, replies: Replies) {
  const server = answerWith(replies);
  const router = makeCustomerRouter(createMemoryHistory({ initialEntries: [address] }));
  const queries = makeQueryClient();
  queries.setQueryData(["brains", SLUG, "map"], MAP);
  render(<CustomerApp router={router} queries={queries} />);
  return { ...server, router, user: userEvent.setup() };
}

const asked = (more: Replies = {}) =>
  at({
    [`POST ${BRAIN}/ask`]: [
      202,
      { task_id: id(1), answer_id: id(2), conversation_id: id(3), turn: 1 },
    ],
    [`GET ${BRAIN}/tasks/${id(1)}/steps?after=0`]: [200, { state: "done", steps: [] }],
    [`GET ${BRAIN}/answers/${id(2)}`]: [200, answer("ready")],
    [`GET ${BRAIN}/conversations/${id(3)}/turns`]: [
      200,
      {
        conversation: {
          id: id(3),
          day: "2026-12-03",
          started_at: "2026-12-03T09:00:00.000Z",
          last_at: "2026-12-03T09:00:00.000Z",
          turns: 1,
          title: QUESTION,
          mine: true,
        },
        turns: [],
        older: 0,
      },
    ],
    ...more,
  });

beforeAll(() => setApiRoot("/api/c"));
afterAll(() => setApiRoot("/api"));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  pace.pollMs = 1000;
});

describe("their Sor (C2.4)", () => {
  it("Bugün asks the first question: three from their files; a press asks it and opens Sor", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    const app = openFrame(`/c/brains/${SLUG}/today`, asked());
    expect(await screen.findByText(TODAY.askHead)).toBeTruthy();
    const list = document.querySelector("[data-first-questions]") as HTMLElement;
    await waitFor(() => expect(list.querySelectorAll("button")).toHaveLength(3));
    expect(screen.queryByText("Dördüncü bir soru gösterilmez mi?")).toBeNull();
    await app.user.click(screen.getByRole("button", { name: QUESTION }));
    await waitFor(() => expect(app.count(`POST ${BRAIN}/ask`)).toBe(1));
    expect(app.calls.find((c) => c.call === `POST ${BRAIN}/ask`)?.body).toEqual({
      question: QUESTION,
    });
    await waitFor(() => expect(app.router.state.location.pathname).toBe(`/brains/${SLUG}/sor`));
    expect((await screen.findAllByText(SENTENCE)).length).toBeGreaterThan(0);
    // Every call stays on their door's path.
    expect(app.calls.every((c) => c.call.split(" ")[1]?.startsWith("/api/c/"))).toBe(true);
  });

  it("Sor asks their one Brain: no picker, no count line, no keep or flag, no money in Ayrıntılar", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    const app = openFrame(`/c/brains/${SLUG}/sor`, asked());
    const field = await screen.findByPlaceholderText("Örnek Yapı Beynine sorun");
    expect(document.querySelector("[data-brain]")).toBeNull();
    await app.user.type(field, `${QUESTION}{Enter}`);
    expect((await screen.findAllByText(SENTENCE)).length).toBeGreaterThan(0);
    // Their fold line names no count of steps (their Ayrıntılar shows only their own).
    expect(screen.queryByText(/adımda buldu/)).toBeNull();
    // One count, in their words; Ayrıntılar beside Kopyala, and no "…" with our marks behind it.
    expect(screen.getAllByRole("button", { name: /^1 dosya$/ }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Daha fazla" })).toBeNull();
    expect(screen.queryByText("İşaretle")).toBeNull();
    await app.user.click(
      screen.getAllByRole("button", { name: "Ayrıntılar" }).at(-1) as HTMLElement,
    );
    expect(await screen.findByText("Toplam süre")).toBeTruthy();
    for (const word of ["Maliyet", "Kaydedildi", "Model soruldu"])
      expect(screen.queryByText(word)).toBeNull();
    expect(screen.getByText("3 bilgiye bakıldı · 1'i cevapta")).toBeTruthy();
    // Their rail names their Brain; it never asks our counts, our list of Brains or who we are.
    expect(app.count(`GET ${BRAIN}/counts`)).toBe(0);
    expect(app.calls.some((c) => /\/api\/c\/(brains|me)$/.test(c.call.split(" ")[1] ?? ""))).toBe(
      false,
    );
    expect(app.calls.some((c) => c.call.includes("/marks"))).toBe(false);
  });

  it("a month whose questions are used up says so without money, and keeps what they wrote", async () => {
    vi.stubEnv("DEV", false);
    const app = openFrame(
      `/c/brains/${SLUG}/sor`,
      at({ [`POST ${BRAIN}/ask`]: [429, { error: "budget_reached" }] }),
    );
    const field = await screen.findByPlaceholderText("Örnek Yapı Beynine sorun");
    await app.user.type(field, `${QUESTION}{Enter}`);
    expect(
      await screen.findByText(
        /^Bu ayın soru hakkı doldu\. 1 \S+ yeniden açılır\. Yazdığınız burada duruyor\.$/,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/bütçe/)).toBeNull();
    expect((field as HTMLTextAreaElement).value).toBe(QUESTION);
  });

  it("a question back shows them the question and how to go on, never a choice they cannot send", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    const back = {
      question: "Hangi Örnek Konut projesini soruyorsunuz?",
      choices: [
        { n: 1, label: "Örnek Konut 1", thing_id: null },
        { n: 2, label: "Örnek Konut 2", thing_id: null },
      ],
      picked: null,
      picked_at: null,
      open: true,
    };
    const app = openFrame(
      `/c/brains/${SLUG}/sor`,
      asked({ [`GET ${BRAIN}/answers/${id(2)}`]: [200, answer("ready", back)] }),
    );
    await app.user.type(
      await screen.findByPlaceholderText("Örnek Yapı Beynine sorun"),
      `${QUESTION}{Enter}`,
    );
    expect(await screen.findByText(THEIR_ASK_BACK)).toBeTruthy();
    expect(screen.getAllByText("Hangi Örnek Konut projesini soruyorsunuz?").length).toBeGreaterThan(
      0,
    );
    expect(screen.queryByRole("button", { name: "Örnek Konut 1" })).toBeNull();
  });
});
