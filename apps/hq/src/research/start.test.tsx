// The research start window: depths and caps, the address, the body sent, a new company in two calls,
// one press for two clicks, the cap line, the refusals, and where it opens. fetch is answered from a table.

import { notifyManager, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../api/queries.js";
import * as sample from "../test/fixtures.js";
import { answerWith, later, open, type Replies, signedIn } from "../test/open.js";
import { webAddress } from "./address.js";
import { StartWindow } from "./StartWindow.js";

const TASK = "00000000-0000-4000-8000-0000000000aa";
const BRAIN = "ornek-danismanlik";
const RESEARCH = `POST /api/brains/${BRAIN}/research`;
const ROUNDS = `GET /api/brains/${BRAIN}/research`;
const sent = (calls: { call: string; body: unknown }[], call: string) =>
  calls.filter((c) => c.call === call).map((c) => c.body);

const card = (fields: [string, string | null, "found" | "ours" | "confirmed" | null][]) => ({
  phase: null,
  card: {
    title: "Örnek",
    tags: [],
    groups: [
      { key: "who", fields: fields.map(([label, value, state]) => ({ label, value, state })) },
    ],
    voice: null,
    for_us: [],
  },
});

/** A query client that already holds this Brain's card (tests read an invented one otherwise). */
function holding(value: unknown) {
  const queries = makeQueryClient();
  queries.setQueryData(["brains", BRAIN, "card"], value);
  return queries;
}

/** The window on its own, for a Brain or for a new company. */
function window_(
  replies: Replies,
  brain: { slug: string; name: string } | null,
  queries = makeQueryClient(),
) {
  // No round yet: the read just before each send answers an empty list, unless a test says otherwise.
  const server = answerWith({ ...signedIn, [ROUNDS]: [200, { rounds: [] }], ...replies });
  const started = vi.fn();
  render(
    <QueryClientProvider client={queries}>
      <StartWindow open brain={brain} onClose={() => {}} onStarted={started} />
    </QueryClientProvider>,
  );
  return { ...server, started, queries, user: userEvent.setup() };
}
const here = { slug: BRAIN, name: "Örnek Danışmanlık" };
const ok: Replies = { [RESEARCH]: [202, { task_id: TASK }] };
const press = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole("button", { name: "Başlat" }));

/** "Bu mu?" finds one company: the site carries the name typed (R3.1). */
const SITE = "ornek-sigorta.com.tr";
const CANDIDATE = {
  domain: SITE,
  address: `https://${SITE}/`,
  title: "Örnek Sigorta",
  name: "Örnek Sigorta",
  sector: "Finans",
  letter: "Ö",
  legal: { name: "Örnek Sigorta Anonim Şirketi", read_at: `https://${SITE}/kvkk`, outside: null },
  fresh: { date: "2025-01-01", how: "year" },
  since: "2013-01-01",
  units: false,
  named: true,
  brain: null,
};
const FOUND: Replies = {
  "POST /api/identity": [
    200,
    { found: "one", candidates: [CANDIDATE], searched: false, search_usd: 0 },
  ],
};
/** What POST /api/brains carries after "Bu mu?" is confirmed. */
const IDENTITY = {
  domain: SITE,
  legal_name: "Örnek Sigorta Anonim Şirketi",
  legal_read_at: `https://${SITE}/kvkk`,
  legal_outside: null,
  unit: "company",
  since: "2013-01-01",
};
/** Types the name, presses Bul and confirms the one found: the window moves on to the request. */
async function confirm(user: ReturnType<typeof userEvent.setup>, name = "Örnek Sigorta") {
  // The door's first step, the kind, when the window is still on it (R3.3).
  const first = await screen.findByRole("button", { name: /^(Devam|Bul)$/ });
  if (first.textContent === "Devam") await user.click(first);
  await user.type(await screen.findByLabelText("Şirketin adı"), name);
  await user.click(screen.getByRole("button", { name: "Bul" }));
  await user.click(await screen.findByRole("button", { name: "Onayla" }));
  await screen.findByRole("button", { name: "Başlat" });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the plan line", () => {
  const PLAN = "GET /api/research/plan?brain=ornek-danismanlik";
  it("names each depth by what comes out, and reads its questions and cap from the service", async () => {
    const { user } = window_(ok, here);
    expect(await screen.findByText("+ sorular, ikinci okuma")).toBeTruthy();
    expect(screen.getByText("kimlik, açık listeler, dijital iz")).toBeTruthy();
    expect(screen.getByText("+ ekip önerileri, eleştirmen")).toBeTruthy();
    expect(screen.getByRole("radio", { name: /Standart/ })).toHaveProperty("checked", true);
    expect(screen.getByRole("group", { name: "Derinlik" })).toBeTruthy();
    expect(screen.getByText("Derinlik").className).not.toMatch(/sr-only/);
    expect(
      await screen.findByRole("button", { name: "14 soru · 8 alan · en çok 12,00 $" }),
    ).toBeTruthy();
    // The cap covers the checks, and each pass gets its share.
    expect(screen.getByText("3 geçiş · geçiş başına yaklaşık 4,00 $, denetim dahil")).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: /Hafif/ }));
    expect(screen.getByRole("button", { name: "6 soru · 6 alan · en çok 3,00 $" })).toBeTruthy();
  });

  it("draws Ne olacak by the depth: Derin adds the team proposals and the critic", async () => {
    const { user } = window_(ok, here);
    await screen.findByRole("button", { name: /^14 soru/ });
    const plan = () => document.querySelector("[data-plan]") as HTMLElement;
    expect(
      within(plan()).getByText("açık kaynaklar taranır, açık kalanlar ikinci kez"),
    ).toBeTruthy();
    expect(within(plan()).queryByText("Eleştirmen")).toBeNull();
    await user.click(screen.getByRole("radio", { name: /Derin/ }));
    expect(within(plan()).getByText("Ekip önerileri")).toBeTruthy();
    expect(within(plan()).getByText("Eleştirmen")).toBeTruthy();
    await user.click(screen.getByRole("radio", { name: /Hafif/ }));
    expect(within(plan()).queryByText("Eleştirmen")).toBeNull();
  });

  it("follows the config: another cap or count from the read is what the screen says", async () => {
    const changed = {
      ...sample.researchPlan,
      depths: {
        ...sample.researchPlan.depths,
        standard: { questions: 10, passes: 2, cap_usd: 15 },
      },
    };
    window_({ ...ok, [PLAN]: [200, changed] }, here);
    expect(
      await screen.findByRole("button", { name: "10 soru · 8 alan · en çok 15,00 $" }),
    ).toBeTruthy();
    expect(screen.getByText("2 geçiş · geçiş başına yaklaşık 7,50 $, denetim dahil")).toBeTruthy();
  });

  it("opens to untick questions, and the round is sent only the ticked ones", async () => {
    const { user, calls } = window_(ok, here);
    await user.click(
      await screen.findByRole("button", { name: "14 soru · 8 alan · en çok 12,00 $" }),
    );
    const list = screen.getByRole("list", { name: "Sorular" });
    const boxes = within(list).getAllByRole("button", { pressed: true });
    expect(boxes).toHaveLength(14);
    await user.click(within(list).getByRole("button", { name: /tam unvanı/ }));
    await user.click(within(list).getByRole("button", { name: /markaları/ }));
    // I1 and I2 were the Kimlik questions among the first 14: the area goes with them.
    expect(within(list).getByRole("button", { name: /tam unvanı/, pressed: false })).toBeTruthy();
    expect(screen.getByRole("button", { name: "12 soru · 7 alan · en çok 12,00 $" })).toBeTruthy();
    await press(user);
    await waitFor(() => expect(sent(calls, RESEARCH)).toHaveLength(1));
    const body = sent(calls, RESEARCH)[0] as { only: string[] };
    expect(body.only).toHaveLength(12);
    expect(body.only).not.toContain("I1");
    expect(body.only).not.toContain("I2");
    expect(body.only[0]).toBe("B1");
  });

  it("says why Başlat does nothing when the plan cannot be read", async () => {
    const { user, calls } = window_({ ...ok, [PLAN]: [503, { error: "research_down" }] }, here);
    await screen.findByRole("button", { name: "Başlat" });
    await press(user);
    expect(
      await screen.findByText("Plan okunamadı; tur başlamaz. Biraz sonra yeniden deneyin."),
    ).toBeTruthy();
    expect(sent(calls, RESEARCH)).toHaveLength(0);
  });

  it("refuses a round with none ticked, and sends the one ticked again", async () => {
    const { user, calls } = window_(ok, here);
    await user.click(await screen.findByRole("button", { name: /^14 soru/ }));
    for (const box of within(screen.getByRole("list", { name: "Sorular" })).getAllByRole("button"))
      await user.click(box);
    await press(user);
    expect(await screen.findByText("En az bir soru bırakın.")).toBeTruthy();
    expect(sent(calls, RESEARCH)).toHaveLength(0);
    await user.click(
      within(screen.getByRole("list", { name: "Sorular" })).getAllByRole(
        "button",
      )[0] as HTMLElement,
    );
    await press(user);
    await waitFor(() => expect(sent(calls, RESEARCH)).toHaveLength(1));
    expect(sent(calls, RESEARCH)[0]).toEqual({ depth: "standard", only: ["I1"] });
  });
});

describe("Sunum", () => {
  it("is off with Hafif, and never sent with it", async () => {
    const { user, calls } = window_(ok, here);
    const tick = await screen.findByRole("button", { name: "Sunum da hazırlansın" });
    await user.click(tick);
    expect(tick.getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("radio", { name: /Hafif/ }));
    expect(screen.queryByRole("button", { name: "Sunum da hazırlansın" })).toBeNull();
    expect(screen.getByText("Sunum için Standart ya da Derin seçin.")).toBeTruthy();
    await press(user);
    await waitFor(() =>
      expect(sent(calls, RESEARCH)).toEqual([{ depth: "light", only: sample.planKeys("light") }]),
    );
  });
});

describe("webAddress", () => {
  it("keeps the host, the path and the scheme, and nothing else", () => {
    expect(webAddress("ornek.com.tr")).toBe("https://ornek.com.tr");
    expect(webAddress("HTTPS://Ornek.com.tr/Hakkimizda/")).toBe("https://ornek.com.tr/Hakkimizda");
    expect(webAddress("http://ornek.com.tr?a=1#b")).toBe("http://ornek.com.tr");
    expect(webAddress("  ")).toBe("");
  });
  it("refuses what is not a company's address", () => {
    for (const text of [
      "javascript:alert(1)",
      "ftp://ornek.com.tr",
      "ornek",
      "192.168.1.1",
      "[::1]",
      "kullanici:sifre@ornek.com.tr",
      "ornek.com.tr:8080",
      `ornek.com.tr/${"a".repeat(288)}`,
    ]) {
      expect(webAddress(text), text).toBeNull();
    }
  });
});

describe("the body", () => {
  it("sends no note for spaces, and the address and the filled rows as the card", async () => {
    const { user, calls, started } = window_(ok, here, holding(card([])));
    await user.type(await screen.findByLabelText(/Web adresi/), "ornek.com.tr");
    await user.type(screen.getByLabelText(/Talimat/), "   ");
    await user.click(screen.getByRole("button", { name: "Alan ekle" }));
    await user.click(screen.getByRole("button", { name: "Alan ekle" }));
    const [first, second] = screen.getAllByLabelText("Alan");
    await user.type(first as HTMLElement, "Ürün");
    await user.type(screen.getAllByLabelText("Değer")[0] as HTMLElement, "Örme kumaş");
    await user.type(second as HTMLElement, "Boş");
    await press(user);
    await waitFor(() =>
      expect(sent(calls, RESEARCH)).toEqual([
        {
          depth: "standard",
          card: { "Web sitesi": "https://ornek.com.tr", Ürün: "Örme kumaş" },
          only: sample.planKeys("standard"),
        },
      ]),
    );
    expect(started).toHaveBeenCalledWith(
      expect.objectContaining({ slug: BRAIN, word: "Standart", questions: 14 }),
    );
  });

  it("leaves a confirmed label out with its line, and stops on a duplicate", async () => {
    const { user, calls } = window_(ok, here, holding(card([["Kuruluş", "1987", "confirmed"]])));
    await screen.findByLabelText(/Web adresi/);
    await user.click(screen.getByRole("button", { name: "Alan ekle" }));
    await user.type(screen.getByLabelText("Alan"), "kuruluş");
    await user.type(screen.getByLabelText("Değer"), "1990");
    expect(await screen.findByText("Onaylı alan: değişmez.")).toBeTruthy();
    await press(user);
    await waitFor(() =>
      expect(sent(calls, RESEARCH)).toEqual([
        { depth: "standard", only: sample.planKeys("standard") },
      ]),
    );
  });

  it("stops on a label written twice", async () => {
    const { user, calls } = window_(ok, here, holding(card([])));
    await screen.findByLabelText(/Web adresi/);
    await user.click(screen.getByRole("button", { name: "Alan ekle" }));
    await user.click(screen.getByRole("button", { name: "Alan ekle" }));
    const labels = screen.getAllByLabelText("Alan");
    const values = screen.getAllByLabelText("Değer");
    await user.type(labels[0] as HTMLElement, "Ürün");
    await user.type(values[0] as HTMLElement, "a");
    await user.type(labels[1] as HTMLElement, " ürün ");
    await user.type(values[1] as HTMLElement, "b");
    await press(user);
    expect(await screen.findByText("Bu alan iki kez yazıldı.")).toBeTruthy();
    expect(sent(calls, RESEARCH)).toHaveLength(0);
  });

  it("neither checks nor sends the card's own address when it is left as it is", async () => {
    const stored = "http://ornek.com.tr:8080/?a=1";
    const { user, calls } = window_(ok, here, holding(card([["Web sitesi", stored, "found"]])));
    await waitFor(() =>
      expect((screen.getByLabelText(/Web adresi/) as HTMLInputElement).value).toBe(stored),
    );
    await press(user);
    await waitFor(() =>
      expect(sent(calls, RESEARCH)).toEqual([
        { depth: "standard", only: sample.planKeys("standard") },
      ]),
    );
    expect(screen.queryByText("Geçerli bir web adresi yazın.")).toBeNull();
  });

  it("draws no Alan ekle at eight rows", async () => {
    const { user } = window_(ok, here);
    for (let i = 0; i < 8; i++) {
      await user.click(await screen.findByRole("button", { name: "Alan ekle" }));
    }
    expect(screen.queryByRole("button", { name: "Alan ekle" })).toBeNull();
  });

  it("refuses a bad address with its line and the focus", async () => {
    const { user, calls } = window_(ok, here);
    await user.type(await screen.findByLabelText(/Web adresi/), "ornek");
    await press(user);
    expect((await screen.findByRole("alert")).textContent).toBe("Geçerli bir web adresi yazın.");
    expect(document.activeElement).toBe(screen.getByLabelText(/Web adresi/));
    expect(sent(calls, RESEARCH)).toEqual([]);
  });
});

describe("a new company", () => {
  const NEW = "POST /api/brains";
  it("makes the Brain, then the round; a refused round is not made twice", async () => {
    let round = 0;
    const { user, calls, count } = window_(
      {
        ...FOUND,
        [NEW]: [201, { brain: sample.created }],
        // The second press reads the made Brain's rounds before it sends.
        [`GET /api/brains/${sample.created.slug}/research`]: [200, { rounds: [] }],
        [`POST /api/brains/${sample.created.slug}/research`]: () => {
          round += 1;
          return round === 1
            ? new Response(JSON.stringify({ error: "budget_reached" }), { status: 429 })
            : new Response(JSON.stringify({ task_id: TASK }), { status: 202 });
        },
      },
      null,
    );
    await confirm(user);
    await press(user);
    expect(await screen.findByText("Aylık sınır doldu; bu tur şimdi başlatılamaz.")).toBeTruthy();
    expect(screen.queryByLabelText("Şirketin adı")).toBeNull();
    expect(screen.getByText("Araştırma · Örnek Sigorta")).toBeTruthy();
    expect(sent(calls, NEW)).toEqual([
      { name: "Örnek Sigorta", kind: "company", identity: IDENTITY },
    ]);
    await press(user);
    await waitFor(() => expect(count(`POST /api/brains/${sample.created.slug}/research`)).toBe(2));
    expect(count(NEW)).toBe(1);
  });

  it("goes to the Brain it made when the window is closed after a refused round", async () => {
    const { user, router } = open("/brains?arastir=1", {
      ...signedIn,
      ...FOUND,
      [NEW]: [201, { brain: sample.created }],
      [`POST /api/brains/${sample.created.slug}/research`]: [429, { error: "budget_reached" }],
    });
    await confirm(user);
    await press(user);
    expect(await screen.findByText("Aylık sınır doldu; bu tur şimdi başlatılamaz.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Kapat" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/brains/${sample.created.slug}`),
    );
    // The address that opened the window is replaced: Back does not open it again.
    expect(router.history.length).toBe(1);
  });

  it("folds after Başlat and lands on the Brain it made; Back does not open the window again", async () => {
    const slug = sample.created.slug;
    const { user, router } = open("/brains?arastir=1", {
      ...signedIn,
      ...FOUND,
      [NEW]: [201, { brain: sample.created }],
      [`POST /api/brains/${slug}/research`]: [202, { task_id: TASK }],
      [`GET /api/brains/${slug}`]: [200, { ...sample.brain, brain: sample.created }],
    });
    await confirm(user);
    await press(user);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/brains/${slug}`));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.history.length).toBe(1);
  });

  it("asks for a name or a site, and gives the name back to change when it is taken", async () => {
    const { user, count, calls } = window_(
      { ...FOUND, [NEW]: [409, { error: "slug_taken" }] },
      null,
    );
    await user.click(await screen.findByRole("button", { name: "Devam" }));
    await user.click(await screen.findByRole("button", { name: "Bul" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Bir ad ya da site yazın.");
    expect(count("POST /api/identity")).toBe(0);
    await confirm(user);
    await press(user);
    expect(await screen.findByText("Bu ad kullanılıyor.")).toBeTruthy();
    // The name comes back to be changed; the site confirmed stays.
    const box = screen.getByLabelText("Şirketin adı") as HTMLInputElement;
    expect(box.value).toBe("Örnek Sigorta");
    await user.clear(box);
    await user.type(box, "Örnek Sigorta İkinci");
    await press(user);
    await waitFor(() => expect(sent(calls, NEW).length).toBe(2));
    expect(sent(calls, NEW)[1]).toEqual({
      name: "Örnek Sigorta İkinci",
      kind: "company",
      identity: IDENTITY,
    });
  });
});

describe("pressed twice", () => {
  it("sends one round", async () => {
    const slow = later();
    const { user, count } = window_({ [RESEARCH]: slow.reply }, here);
    const start = await screen.findByRole("button", { name: "Başlat" });
    await user.dblClick(start);
    expect(count(RESEARCH)).toBe(1);
    await act(async () => slow.answer(202, { task_id: TASK }));
  });

  it("makes one Brain and sends one round for a new company", async () => {
    const made = later();
    const round = `POST /api/brains/${sample.created.slug}/research`;
    const { user, count } = window_(
      { ...FOUND, "POST /api/brains": made.reply, [round]: [202, { task_id: TASK }] },
      null,
    );
    await confirm(user);
    await user.dblClick(screen.getByRole("button", { name: "Başlat" }));
    expect(count("POST /api/brains")).toBe(1);
    await act(async () => made.answer(201, { brain: sample.created }));
    await waitFor(() => expect(count(round)).toBe(1));
    expect(count("POST /api/brains")).toBe(1);
  });
});

describe("the cap line", () => {
  it("disables a depth with no room, and the footer says the cap and the room", async () => {
    window_({ "GET /api/month": [200, { month: "2026-12", spent_usd: 140, cap_usd: 150 }] }, here);
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: /Derin/ })).toHaveProperty("disabled", true),
    );
    expect(screen.getByRole("radio", { name: /Standart/ })).toHaveProperty("disabled", true);
    expect(screen.getByRole("radio", { name: /Hafif/ })).toHaveProperty("disabled", false);
    expect(screen.getAllByText("Bu ay yer yok")).toHaveLength(2);
    // The chosen Standart gave way to the one that fits.
    expect(screen.getByRole("radio", { name: /Hafif/ })).toHaveProperty("checked", true);
    // The footer alone says the money: the cap and the month's room, in one form.
    expect(screen.getByText("en çok 3,00 $")).toBeTruthy();
    expect(screen.getByText("HQ'da bu ay kalan 10,00 $")).toBeTruthy();
    expect(screen.queryByText(/harcar/)).toBeNull();
  });

  it("says the month is full and draws no Başlat when no depth fits", async () => {
    window_({ "GET /api/month": [200, { month: "2026-12", spent_usd: 149, cap_usd: 150 }] }, here);
    expect(await screen.findByText("Aylık sınır doldu; bu tur şimdi başlatılamaz.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Başlat" })).toBeNull();
    for (const name of [/Hafif/, /Standart/, /Derin/]) {
      expect(screen.getByRole("radio", { name })).toHaveProperty("disabled", true);
    }
  });

  it("draws no Başlat without a month cap", async () => {
    window_({ "GET /api/month": [200, { month: "2026-12", spent_usd: 1, cap_usd: null }] }, here);
    expect(await screen.findByText("Aylık sınır tanımlı değil; tur başlamaz.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Başlat" })).toBeNull();
  });
});

describe("the refusals", () => {
  const cases: [number, unknown, string][] = [
    [429, { error: "budget_reached" }, "Aylık sınır doldu; bu tur şimdi başlatılamaz."],
    [409, { error: "brain_archived" }, "Bu Beyin arşivde."],
    [
      409,
      { error: "card_unreadable" },
      "Şirket kartı okunamıyor. Kart olduğu gibi bırakıldı; önce kartı düzeltin.",
    ],
    [400, { error: "bad_request" }, "HQ bunu kabul etmedi. Alanları kontrol edin."],
    [404, { error: "not_found" }, "Bu Beyin bulunamadı."],
    [500, { error: "server_error" }, "HQ yanıt vermedi."],
  ];
  for (const [status, body, text] of cases) {
    it(`${status} ${(body as { error: string }).error}`, async () => {
      const { user } = window_({ [RESEARCH]: [status, body] }, here);
      await press(user);
      expect(await screen.findByText(text)).toBeTruthy();
    });
  }
  it("says offline", async () => {
    const { user } = window_({}, here);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await press(user);
    expect(await screen.findByText("Çevrimdışısınız.")).toBeTruthy();
  });
});

describe("where it opens", () => {
  const company = { ...signedIn, [RESEARCH]: [202, { task_id: TASK }] as const };
  it("shows Araştır on a company Brain in Biz, and key b opens the window", async () => {
    const { user } = open(`/brains/${BRAIN}`, company);
    const button = await screen.findByRole("button", { name: "Araştır" });
    await user.click(button);
    expect(await screen.findByText("Araştırma · Örnek Danışmanlık")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByText("Araştırma · Örnek Danışmanlık")).toBeNull());
    await user.keyboard("b");
    // İş ver opens on the job to start: with no team of the Brain's own, our part is the whole list.
    expect(await screen.findByText("İş ver · Örnek Danışmanlık")).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Araştırma turu" }));
    expect(await screen.findByText("Araştırma · Örnek Danışmanlık")).toBeTruthy();
  });

  it("in a customer's Onlar view İş ver offers nothing of ours: the key does nothing", async () => {
    const cust = { ...sample.brains[4], slug: "ornek-tekstil", name: "Örnek Tekstil", phase: "P3" };
    const { user } = open("/brains/ornek-tekstil", {
      ...signedIn,
      "GET /api/brains/ornek-tekstil": [200, { ...sample.brain, brain: cust }],
    } as never);
    await user.click(await screen.findByRole("button", { name: "Onlar" }));
    await user.keyboard("b");
    await new Promise((done) => setTimeout(done, 50));
    expect(screen.queryByText("İş ver · Örnek Tekstil")).toBeNull();
    expect(screen.queryByText("newworker ekibi")).toBeNull();
  });

  it("İş ver lists the Brain's own teams first, then our Araştırma apart, inside the dashed edge", async () => {
    const { user } = open(`/brains/${BRAIN}`, {
      ...company,
      [`GET /api/brains/${BRAIN}/teams`]: [
        200,
        {
          teams: [
            { key: "beyin", mark: "BE", name: "Beyin ekibi", starts: ["upload"], open_jobs: 2 },
            {
              key: "toplanti",
              mark: "TO",
              name: "Toplantı",
              starts: ["transcript_pasted"],
              open_jobs: 0,
            },
          ],
        },
      ],
    });
    await screen.findByRole("button", { name: "Araştır" });
    await user.keyboard("b");
    const list = await screen.findByRole("list", { name: "Ekipler" });
    const rows = within(list).getAllByRole("listitem");
    // A team with nothing a screen can start is left out: the question is which job starts.
    expect(rows.map((r) => r.querySelector("p")?.textContent)).toEqual([
      "Beyin ekibi",
      "Araştırma",
    ]);
    expect(rows[0]?.textContent).toContain("2 açık iş");
    expect(within(rows[0] as HTMLElement).getByRole("button", { name: "Dosya ekle" })).toBeTruthy();
    // Ours stands apart: the dashed edge, and the row says whose team it is.
    const ours = rows[1] as HTMLElement;
    expect(ours.hasAttribute("data-ours")).toBe(true);
    expect(ours.className).toContain("border-dashed");
    expect(ours.textContent).toContain("newworker ekibi");
    // While choosing, the left column holds only step 1, and "Ne olacak" draws the first starter's road.
    const plan = document.querySelector("[data-plan]") as HTMLElement;
    expect(plan.textContent).toContain("Geldi");
    expect(plan.textContent).toContain("Anlaşıldı");
    expect(screen.queryByText("Sonuç")).toBeNull();
    // The pointer on "Araştırma turu" draws the research road instead.
    await user.hover(within(ours).getByRole("button", { name: "Araştırma turu" }));
    expect(plan.textContent).not.toContain("Geldi");
    expect(plan.textContent).toContain("Taslak");
  });

  it("is not on our own Brain, a sector Brain or an archived Brain", async () => {
    for (const [slug, brain] of [
      ["ornek-sirket", sample.own],
      ["ornek-sektor", sample.brains.find((b) => b.slug === "ornek-sektor")],
      ["ornek-arsiv", sample.brains.find((b) => b.slug === "ornek-arsiv")],
    ] as const) {
      const { queries } = open(`/brains/${slug}`, {
        ...company,
        [`GET /api/brains/${slug}`]: [200, { ...sample.brain, brain }],
      });
      await screen.findByRole("heading", { level: 1, hidden: true });
      await waitFor(() => expect(queries.isFetching()).toBe(0));
      expect(screen.queryByRole("button", { name: "Araştır" })).toBeNull();
      cleanup();
    }
  });

  it("opens the one door, on its kind step, at /brains?arastir=1 and /brains?yeni=1", async () => {
    open("/brains?arastir=1");
    expect(await screen.findByRole("heading", { name: "Ne için bir Beyin?" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Şirket" })).toHaveProperty("checked", true);
    cleanup();
    open("/brains?yeni=1");
    expect(await screen.findByRole("heading", { name: "Ne için bir Beyin?" })).toBeTruthy();
    const button = screen.getByRole("button", { name: "Yeni Beyin", hidden: true });
    expect(within(document.body).getByRole("dialog")).toBeTruthy();
    expect(button).toBeTruthy();
  });
});

describe("the end", () => {
  const done = {
    task_id: TASK,
    depth: "standard",
    state: "done",
    started_at: "2026-12-10T10:00:00Z",
    questions_asked: 14,
    questions_answered: 14,
    pages_read: 212,
    new_claims: 38,
    gaps_left: 4,
    make_deck: false,
    cost_usd: 3.1,
  };
  /** A Brain page where the round started by Başlat is done at once, its job with or without a report. */
  function ended(report: boolean) {
    let started = false;
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    return open(`/brains/${BRAIN}`, {
      ...signedIn,
      [ROUNDS]: () => json({ rounds: started ? [done] : [] }),
      [RESEARCH]: () => {
        started = true;
        return new Response(JSON.stringify({ task_id: TASK }), { status: 202 });
      },
      "GET /api/jobs": () =>
        json({
          jobs: started
            ? [
                {
                  id: TASK,
                  worker: "research-plan",
                  kind: "research",
                  brain: { slug: BRAIN, name: "Örnek Danışmanlık" },
                  started_by: { id: sample.me.person.id, name: "Örnek Kişi" },
                  state: "done",
                  wait: null,
                  at: null,
                  stop_reason: null,
                  ended_by: null,
                  started_at: "2026-12-10T10:00:00Z",
                  ended_at: "2026-12-10T10:20:00Z",
                  cost_usd: 3.1,
                  result: report
                    ? { kind: "report", id: "00000000-0000-4000-8000-0000000000cc" }
                    : null,
                },
              ]
            : [],
        }),
    });
  }

  it("ends on what was made: the line, Raporu aç first, Haritada gör second", async () => {
    const { user, router } = ended(true);
    await user.click(await screen.findByRole("button", { name: "Araştır" }));
    await press(user);
    expect(await screen.findByRole("heading", { name: "Araştırma bitti" })).toBeTruthy();
    expect(
      screen.getByText("Örnek Danışmanlık Beyni 38 yeni bilgi öğrendi. 4 soru açık kaldı."),
    ).toBeTruthy();
    expect(
      within(screen.getByRole("dialog")).queryByText("Araştırma başladı: Standart, 14 soru."),
    ).toBeNull();
    const open = await screen.findByRole("button", { name: "Raporu aç" });
    const map = screen.getByRole("button", { name: "Haritada gör" });
    expect(open.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tamam" })).toBeNull();
    await user.click(open);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/brains/${BRAIN}/reports`));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("without a report yet, Haritada gör is the one way on", async () => {
    const { user } = ended(false);
    await user.click(await screen.findByRole("button", { name: "Araştır" }));
    await press(user);
    expect(await screen.findByRole("heading", { name: "Araştırma bitti" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Haritada gör" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Raporu aç" })).toBeNull();
  });

  it("shows what the money buys before Başlat: the steps, the gate and the draft", async () => {
    window_({}, here);
    await screen.findByRole("button", { name: "Başlat" });
    for (const text of [
      "Ara ve oku",
      "Yaz",
      "Denetle",
      "siz onaylamadan dışarı çıkmaz",
      "Taslak rapor",
    ])
      expect(screen.getByText(text)).toBeTruthy();
  });
});

describe("one job, two ways in", () => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  /** The strip's list: the round's job, running, once it was started. */
  const jobs = (slug: string, name: string, started: () => boolean) => () =>
    json({
      jobs: started()
        ? [
            {
              id: TASK,
              worker: "research-plan",
              kind: "research",
              brain: { slug, name },
              started_by: { id: sample.me.person.id, name: "Örnek Kişi" },
              state: "running",
              wait: null,
              at: null,
              stop_reason: null,
              ended_by: null,
              started_at: "2026-12-10T10:00:00Z",
              ended_at: null,
              cost_usd: 0.2,
              result: null,
            },
          ]
        : [],
    });
  const tile = () => document.querySelector(`[data-job-id="${TASK}"]`);

  it("starts the same round from İş ver and from Yeni Beyin: both fold into its job tile on the Brain's Map", async () => {
    let fromTeamStarted = false;
    const fromTeam = open(`/brains/${BRAIN}`, {
      ...signedIn,
      [ROUNDS]: [200, { rounds: [] }],
      [RESEARCH]: () => {
        fromTeamStarted = true;
        return json({ task_id: TASK }, 202);
      },
      "GET /api/jobs": jobs(BRAIN, "Örnek Danışmanlık", () => fromTeamStarted),
    });
    await screen.findByRole("button", { name: "Araştır" });
    await fromTeam.user.keyboard("b");
    await fromTeam.user.click(await screen.findByRole("button", { name: "Araştırma turu" }));
    await screen.findByText("Araştırma · Örnek Danışmanlık");
    await press(fromTeam.user);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(fromTeam.router.state.location.pathname).toBe(`/brains/${BRAIN}`));
    await waitFor(() => expect(tile()).toBeTruthy());
    const firstBody = sent(fromTeam.calls, RESEARCH);
    cleanup();

    const slug = sample.created.slug;
    let fromDoorStarted = false;
    const fromDoor = open("/brains?yeni=1", {
      ...signedIn,
      ...FOUND,
      "POST /api/brains": [201, { brain: sample.created }],
      [`POST /api/brains/${slug}/research`]: () => {
        fromDoorStarted = true;
        return json({ task_id: TASK }, 202);
      },
      [`GET /api/brains/${slug}`]: [200, { ...sample.brain, brain: sample.created }],
      "GET /api/jobs": jobs(slug, sample.created.name, () => fromDoorStarted),
    });
    await confirm(fromDoor.user);
    await press(fromDoor.user);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(fromDoor.router.state.location.pathname).toBe(`/brains/${slug}`));
    await waitFor(() => expect(tile()).toBeTruthy());

    expect(firstBody).toEqual([{ depth: "standard", only: sample.planKeys("standard") }]);
    // The same round; a new company's card also gets the site confirmed at "Bu mu?".
    expect(sent(fromDoor.calls, `POST /api/brains/${slug}/research`)).toEqual([
      {
        depth: "standard",
        card: { "Web sitesi": `https://${SITE}` },
        only: sample.planKeys("standard"),
      },
    ]);
  });
});

describe("at scale", () => {
  it("checks a card of 1,000 fields against 8 rows and presses in under 50 ms", async () => {
    const fields = Array.from({ length: 1000 }, (_, i) => ({
      label: `Alan ${i}`,
      value: `Değer ${i}`,
      state: i % 3 === 0 ? ("confirmed" as const) : ("found" as const),
    }));
    const groups = (["who", "shape", "what", "run"] as const).map((key, k) => ({
      key,
      fields: fields.slice(k * 250, k * 250 + 250),
    }));
    const big = {
      phase: null,
      card: { title: "Örnek", tags: [], groups, voice: null, for_us: [] },
    };
    // Drawn first with an empty card, the 8 rows typed: only what follows is measured.
    const { user, calls, queries } = window_(ok, here, holding(card([])));
    await screen.findByLabelText(/Web adresi/);
    for (let i = 0; i < 8; i++) {
      await user.click(screen.getByRole("button", { name: "Alan ekle" }));
    }
    const labels = screen.getAllByLabelText("Alan");
    const values = screen.getAllByLabelText("Değer");
    for (const [i, box] of labels.entries()) {
      fireEvent.change(box, { target: { value: i % 2 ? `Alan ${i * 3}` : `Yeni ${i}` } });
      fireEvent.change(values[i] as HTMLElement, { target: { value: `v${i}` } });
    }
    const start = screen.getByRole("button", { name: "Başlat" });
    // The card's arrival is drawn at once, inside the measure, not on the next timer.
    notifyManager.setScheduler((run) => run());
    const t0 = performance.now();
    act(() => {
      queries.setQueryData(["brains", BRAIN, "card"], big);
    });
    const checked = performance.now() - t0;
    const t1 = performance.now();
    act(() => {
      fireEvent.click(start);
    });
    const pressed = performance.now() - t1;
    notifyManager.setScheduler((run) => setTimeout(run, 0));
    console.log(
      `start window: confirmed check ${checked.toFixed(1)} ms, press ${pressed.toFixed(1)} ms`,
    );
    expect(screen.getAllByText("Onaylı alan: değişmez.")).toHaveLength(4);
    expect(checked + pressed).toBeLessThan(50);
    await waitFor(() =>
      expect(sent(calls, RESEARCH)).toEqual([
        {
          depth: "standard",
          card: { "Yeni 0": "v0", "Yeni 2": "v2", "Yeni 4": "v4", "Yeni 6": "v6" },
          only: sample.planKeys("standard"),
        },
      ]),
    );
  });
});
