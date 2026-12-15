// Beyne sor on the prospect's page: the bar, the chat, the source note and the bad days of D3 that the server can tell apart.

import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Beyne } from "./Beyne.js";
import { B } from "./words.js";

const TOKEN = "A".repeat(43);
const CODE = "042917";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ASK_ID = uuid(1);
const FACT_1 = uuid(11);
const FACT_2 = uuid(12);
const Q = "Kaç mağazanız var?";

type Reply = { status: number; body?: unknown };
type Plan = {
  ask?: Reply | "offline";
  answer?: Reply;
  claims?: Record<string, Reply>;
};

const DONE = {
  id: ASK_ID,
  state: "done",
  found: true,
  known: [
    { n: 0, sentence: "Örnek Market 12 mağaza işletiyor.", facts: [FACT_1] },
    { n: 1, sentence: "Merkezi Örnek Şehir'de.", facts: [FACT_1, FACT_2] },
  ],
  sources: [FACT_1, FACT_2],
};
const CLAIMS: Record<string, Reply> = {
  [FACT_1]: {
    status: 200,
    body: {
      short: "12 mağaza",
      body: "Örnek Market bugün 12 mağaza işletiyor.",
      record: {
        title: "Mağazalarımız",
        url: "https://ornek-market.example/magazalar",
        doc_date: "2026-12-03",
      },
    },
  },
  [FACT_2]: {
    status: 200,
    body: {
      short: "Merkez",
      body: "Merkez Örnek Şehir'dedir.",
      record: { title: "Hakkımızda", url: null, doc_date: null },
    },
  },
};

function stub(plan: Plan = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const reply = (r: Reply) =>
        new Response(JSON.stringify(r.body ?? {}), {
          status: r.status,
          headers: { "content-type": "application/json" },
        });
      if (url.endsWith("/ask")) {
        if (plan.ask === "offline") throw new TypeError("offline");
        return reply(plan.ask ?? { status: 202, body: { id: ASK_ID } });
      }
      if (url.includes("/ask/")) return reply(plan.answer ?? { status: 200, body: DONE });
      const id = url.split("/claims/")[1] ?? "";
      return reply((plan.claims ?? CLAIMS)[id] ?? { status: 404 });
    }),
  );
  return calls;
}

const mount = () => render(<Beyne token={TOKEN} code={CODE} name="Örnek Market" />);
const field = () => screen.getByLabelText("Örnek Market hakkında bir soru yazın");
const button = () => screen.getByRole("button", { name: B.button("Örnek Market") });
/** The button at the page's corner opens the chat; the field is there only then. */
async function openChat(user: ReturnType<typeof userEvent.setup>) {
  await user.click(button());
  return field();
}
const chat = () => document.querySelector("[data-chat]") as HTMLElement;

async function ask(user: ReturnType<typeof userEvent.setup>, q = Q) {
  await openChat(user);
  await user.type(field(), `${q}{Enter}`);
}

describe("Beyne sor", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("at rest: one button, bottom right, 48 high, with the company's name; no field and the chat not shown", () => {
    stub();
    mount();
    const b = button();
    expect(b.textContent).toBe("Örnek Market Beynine sor");
    expect(b.className).toContain("h-12");
    expect(b.className).toContain("max-[639px]:w-full");
    const place = b.parentElement as HTMLElement;
    expect(place.className).toContain("fixed");
    expect(place.className).toContain("right-gutter");
    expect(place.className).toContain("bottom-gutter");
    expect(place.className).toContain("max-[639px]:left-gutter");
    expect(screen.queryByLabelText("Örnek Market hakkında bir soru yazın")).toBeNull();
    expect(chat().hidden).toBe(true);
  });

  it("opens on a press with the cursor in the field, three sample questions and the one line, and goes back with Sayfaya dön or Esc", async () => {
    stub();
    const user = userEvent.setup();
    mount();
    await openChat(user);
    expect(chat().hidden).toBe(false);
    expect(document.activeElement).toBe(field());
    expect(screen.getByText(B.label, { selector: "label" })).toBeTruthy();
    expect(screen.getByRole("button", { name: B.send })).toHaveProperty("disabled", true);
    for (const s of B.starters) expect(screen.getByRole("button", { name: s })).toBeTruthy();
    expect(screen.getByText(B.line)).toBeTruthy();
    expect(screen.queryByText(B.left)).toBeNull();
    // The button gives way to the chat while it is open.
    expect(screen.queryByRole("button", { name: B.button("Örnek Market") })).toBeNull();

    await user.click(screen.getByRole("button", { name: B.back }));
    await waitFor(() => expect(chat().hidden).toBe(true));
    expect(document.activeElement).toBe(button());
    expect(screen.queryByLabelText("Örnek Market hakkında bir soru yazın")).toBeNull();

    await openChat(user);
    expect(chat().hidden).toBe(false);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(chat().hidden).toBe(true));
    expect(document.activeElement).toBe(button());
  });

  it("asks, shows the working sign, then the answer with its numbers and the Kaynaklar line", async () => {
    const calls = stub();
    const user = userEvent.setup();
    mount();
    await ask(user);
    const post = calls.find((c) => c.url.endsWith("/ask"));
    expect(post?.init?.method).toBe("POST");
    expect(JSON.parse(String(post?.init?.body))).toEqual({ question: Q });
    expect((post?.init?.headers ?? {}) as Record<string, string>).toHaveProperty(
      "x-share-code",
      CODE,
    );
    expect(await screen.findByText(/Örnek Market 12 mağaza işletiyor\./)).toBeTruthy();
    expect(screen.getByText(Q)).toBeTruthy();
    expect(screen.queryByText(B.working)).toBeNull();
    expect(screen.getByText(B.sources)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^1\s*Mağazalarımız$/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^2\s*Hakkımızda$/ })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Kaynak 1" }).length).toBe(2);
    expect(screen.getByRole("button", { name: B.copy })).toBeTruthy();
    expect(field()).toHaveProperty("value", "");
  });

  it("opens a source as a small note, and a second press, Esc, then Esc again close it and the chat", async () => {
    stub();
    const user = userEvent.setup();
    mount();
    await ask(user);
    const number = (await screen.findAllByRole("button", { name: "Kaynak 1" }))[0] as HTMLElement;
    await user.click(number);
    const note = screen.getByRole("note");
    expect(within(note).getByText("Mağazalarımız")).toBeTruthy();
    expect(within(note).getByText("Örnek Market bugün 12 mağaza işletiyor.")).toBeTruthy();
    expect(within(note).getByText(/ornek-market\.example · 3 Ara 2026/)).toBeTruthy();
    const go = within(note).getByRole("link", { name: new RegExp(B.goto) });
    expect(go.getAttribute("href")).toBe("https://ornek-market.example/magazalar");
    expect(go.getAttribute("target")).toBe("_blank");

    await user.click(number);
    expect(screen.queryByRole("note")).toBeNull();

    await user.click(number);
    expect(screen.getByRole("note")).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("note")).toBeNull();
    expect(chat().hidden).toBe(false);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(chat().hidden).toBe(true));
    expect(document.activeElement).toBe(button());

    // The talk is kept: the button brings it back.
    await openChat(user);
    expect(screen.getByText(/Örnek Market 12 mağaza işletiyor\./)).toBeTruthy();
  });

  it("leaves a piece of the note out when the read lacks it", async () => {
    stub({
      claims: {
        [FACT_1]: CLAIMS[FACT_1] as Reply,
        [FACT_2]: {
          status: 200,
          body: { short: "Merkez", body: "Merkez Örnek Şehir'dedir.", record: null },
        },
      },
    });
    const user = userEvent.setup();
    mount();
    await ask(user);
    await user.click(
      (await screen.findAllByRole("button", { name: "Kaynak 2" }))[0] as HTMLElement,
    );
    const note = screen.getByRole("note");
    expect(within(note).getByText("Merkez Örnek Şehir'dedir.")).toBeTruthy();
    expect(within(note).queryByRole("link")).toBeNull();
  });

  it('says "Bilmiyorum…" with no sources line when nothing is found', async () => {
    stub({
      answer: {
        status: 200,
        body: { id: ASK_ID, state: "done", found: false, known: [], sources: [] },
      },
    });
    const user = userEvent.setup();
    mount();
    await ask(user, "Çalışanlarınızın maaşı ne kadar?");
    expect(await screen.findByText(B.unknown)).toBeTruthy();
    expect(screen.queryByText(B.sources)).toBeNull();
    expect(screen.queryByRole("button", { name: B.copy })).toBeNull();
  });

  it("keeps the first answer when a second question is asked", async () => {
    stub();
    const user = userEvent.setup();
    mount();
    await ask(user);
    await screen.findByText(/Örnek Market 12 mağaza/);
    await user.type(field(), "En güncel bilginiz hangisi?{Enter}");
    await waitFor(() => expect(screen.getAllByText(/Örnek Market 12 mağaza/).length).toBe(2));
    expect(screen.getByText(Q)).toBeTruthy();
  });

  it("counts from 400 characters, and stops typing at 500", async () => {
    stub();
    const user = userEvent.setup();
    mount();
    await openChat(user);
    await user.paste("a".repeat(400));
    expect(screen.queryByText(/\/ 500/)).toBeNull();
    await user.paste("a".repeat(37));
    expect(screen.getByText("437 / 500")).toBeTruthy();
    await user.paste("a".repeat(200));
    expect((field() as HTMLInputElement).value.length).toBe(500);
    expect(screen.getByText("500 / 500")).toBeTruthy();
    await user.type(field(), "b");
    expect((field() as HTMLInputElement).value.length).toBe(500);
  });

  describe("bad days", () => {
    it("spent: one sentence in place of the field; the earlier answer stays", async () => {
      const calls = stub();
      const user = userEvent.setup();
      mount();
      await ask(user);
      await screen.findByText(/Örnek Market 12 mağaza/);
      calls.length = 0;
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(JSON.stringify({ error: "link_cap" }), { status: 429 })),
      );
      await user.type(field(), "Bir soru daha{Enter}");
      expect(await screen.findByText(B.spent)).toBeTruthy();
      expect(screen.queryByLabelText("Örnek Market hakkında bir soru yazın")).toBeNull();
      expect(screen.getByText(/Örnek Market 12 mağaza/)).toBeTruthy();
      expect(screen.queryByText("Bir soru daha")).toBeNull();
    });

    it("asked too fast: one sentence under the question, and the question is back in the field", async () => {
      stub({ ask: { status: 429, body: { error: "too_many_requests" } } });
      const user = userEvent.setup();
      mount();
      await ask(user);
      expect(await screen.findByText(B.fast)).toBeTruthy();
      expect(field()).toHaveProperty("value", Q);
    });

    it.each([
      ["the month's cap", { status: 409, body: { error: "brain_cap" } }],
      ["the model is down", { status: 503, body: { error: "model_down" } }],
    ])("the Brain cannot answer now (%s)", async (_why, reply) => {
      stub({ ask: reply });
      const user = userEvent.setup();
      mount();
      await ask(user);
      expect(await screen.findByText(B.busy)).toBeTruthy();
      expect(field()).toHaveProperty("value", Q);
      expect(screen.queryByRole("button", { name: B.again })).toBeNull();
    });

    it("the answer failed: Yanıt yazılamadı. and Yeniden sor, which asks again", async () => {
      const calls = stub({
        answer: {
          status: 200,
          body: { id: ASK_ID, state: "failed", found: null, known: [], sources: [] },
        },
      });
      const user = userEvent.setup();
      mount();
      await ask(user);
      expect(await screen.findByText(B.failed)).toBeTruthy();
      const before = calls.filter((c) => c.url.endsWith("/ask")).length;
      await user.click(screen.getByRole("button", { name: B.again }));
      await waitFor(() =>
        expect(calls.filter((c) => c.url.endsWith("/ask")).length).toBe(before + 1),
      );
      expect(screen.getAllByText(Q).length).toBe(1);
    });

    it.each([
      ["a link that is gone (404)", { status: 404 }],
      ["a link that is locked (423)", { status: 423 }],
      ["a link whose answers are off (403)", { status: 403, body: { error: "answers_off" } }],
    ])("the link closed: %s", async (_why, reply) => {
      stub({ ask: reply });
      const user = userEvent.setup();
      mount();
      await ask(user);
      expect(await screen.findByText(B.closed)).toBeTruthy();
      expect(screen.queryByLabelText("Örnek Market hakkında bir soru yazın")).toBeNull();
    });

    it("offline: one sentence under the question, and the question is back in the field", async () => {
      stub({ ask: "offline" });
      const user = userEvent.setup();
      mount();
      await ask(user);
      expect(await screen.findByText(B.offline)).toBeTruthy();
      expect(field()).toHaveProperty("value", Q);
    });
  });

  it("says Biraz daha sürüyor. after ten seconds of waiting", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    stub({
      answer: {
        status: 200,
        body: { id: ASK_ID, state: "pending", found: null, known: [], sources: [] },
      },
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    mount();
    await ask(user);
    expect(await screen.findByText(B.working)).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_100);
    });
    expect(screen.getByText(B.slow)).toBeTruthy();
    vi.useRealTimers();
  });

  describe("the link's questions (F11.3)", () => {
    const left = () => document.querySelector("[data-left]")?.textContent;

    it("shows Kalan soru in the top row, and the number the ask gives back after a question", async () => {
      stub({ ask: { status: 202, body: { id: ASK_ID, left: 16 } } });
      const user = userEvent.setup();
      render(
        <Beyne
          token={TOKEN}
          code={CODE}
          name="Örnek Market"
          state={{ on: true, cap: 20, left: 17 }}
        />,
      );
      await openChat(user);
      expect(left()).toBe("Kalan soru 17");
      await user.type(field(), `${Q}{Enter}`);
      await screen.findByText(/Örnek Market 12 mağaza/);
      expect(left()).toBe("Kalan soru 16");
    });

    it("a link with no question left: the button reads Soru hakkı bitti and is closed; the chat does not open", async () => {
      stub();
      const user = userEvent.setup();
      render(
        <Beyne
          token={TOKEN}
          code={CODE}
          name="Örnek Market"
          state={{ on: true, cap: 20, left: 0 }}
        />,
      );
      const b = screen.getByRole("button", { name: B.spentButton });
      expect(b.getAttribute("aria-disabled")).toBe("true");
      expect(screen.queryByRole("button", { name: B.button("Örnek Market") })).toBeNull();
      await user.click(b);
      expect(chat().hidden).toBe(true);
      expect(screen.queryByLabelText("Örnek Market hakkında bir soru yazın")).toBeNull();
    });

    it("the last question spent in the chat: the button reads Soru hakkı bitti once the chat is closed", async () => {
      stub({ ask: { status: 429, body: { error: "link_cap" } } });
      const user = userEvent.setup();
      mount();
      await ask(user);
      expect(await screen.findByText(B.spent)).toBeTruthy();
      await user.click(screen.getByRole("button", { name: B.back }));
      const b = await screen.findByRole("button", { name: B.spentButton });
      expect(b.getAttribute("aria-disabled")).toBe("true");
    });

    it("410 link_closed: the link closed while the page was open", async () => {
      stub({ ask: { status: 410, body: { error: "link_closed" } } });
      const user = userEvent.setup();
      mount();
      await ask(user);
      expect(await screen.findByText(B.closed)).toBeTruthy();
    });
  });
});
