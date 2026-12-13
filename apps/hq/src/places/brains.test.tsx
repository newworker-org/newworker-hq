import type { BrainCard } from "@hq/contracts";
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import {
  hang,
  heading,
  headingIs,
  jump,
  later,
  open,
  type Replies,
  signedIn,
} from "../test/open.js";

const h1 = () => screen.getByRole("heading", { level: 1, hidden: true }).textContent;

const withPhase = (name: string, rest: Partial<BrainCard>): BrainCard => {
  const found = sample.brains.find((b) => b.name === name) as BrainCard;
  return { ...found, ...rest };
};

const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

const listing: Replies = {
  ...signedIn,
  "GET /api/brains": [
    200,
    {
      brains: [
        { ...sample.own, files: 5 },
        withPhase("Örnek Danışmanlık", { phase: "P2", sector: "Danışmanlık", files: 3, holes: 4 }),
        withPhase("Örnek Enerji", {
          phase: "P1",
          sector: "Enerji",
          claims: 23000,
          waiting: 2,
          next_step: { item: "p1-siparis", owner: "them", since: day(6) },
        }),
        withPhase("Örnek Lojistik", { phase: "P4", sector: "Lojistik", waiting: 1 }),
        withPhase("Örnek Arşiv", { life: "archived", phase: "P3" }),
      ],
    },
  ],
};

const rowOf = (name: string) =>
  within(screen.getByRole("table"))
    .getByRole("link", { name })
    .closest("tr") as HTMLTableRowElement;
const cellsOf = (name: string) => Array.from(rowOf(name).cells, (c) => c.textContent);

describe("Brains", () => {
  it("lists the customers' Brains in groups in phase order and leaves our own Brain out (F4)", async () => {
    open("/brains", listing);
    const table = await screen.findByRole("table");
    expect(within(table).queryByRole("link", { name: "newworker" })).toBeNull();
    expect(screen.queryByText("Kendi Beynimiz")).toBeNull();
    // The track is above the table.
    const track = screen.getByRole("button", { name: /^P0 / });
    expect(track.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const heads = within(table)
      .getAllByRole("rowgroup")
      .slice(1)
      .map((g) => g.querySelector("th")?.textContent);
    expect(heads[0]).toMatch(/^P1 · Görüşüldü 1 Beyin2 karar bekliyor$/);
    expect(heads[1]).toBe("P2 · Açıldı 1 Beyin");
    expect(heads[2]).toMatch(/^P4 · Sınanıyor 1 Beyin1 karar bekliyor$/);
    expect(screen.queryByText("Örnek Arşiv")).toBeNull();
  });

  it("says in one line how many Brains are on their way, as the phase tiles count them, and how many wait for me", async () => {
    open("/brains", listing);
    await screen.findByRole("table");
    expect(screen.getByText("3 Beyin yolda. 2 tanesi kararınızı bekliyor.")).toBeTruthy();
  });

  it("leaves out the second sentence when none waits", async () => {
    open("/brains", {
      ...signedIn,
      "GET /api/brains": [
        200,
        { brains: [sample.own, withPhase("Örnek Enerji", { phase: "P1", waiting: 0 })] },
      ],
    });
    expect(await screen.findByText("1 Beyin yolda.")).toBeTruthy();
  });

  it("has the columns in the brief's order and no Sağlık column", async () => {
    open("/brains", listing);
    const table = within(await screen.findByRole("table"));
    expect(table.getAllByRole("columnheader").map((c) => c.textContent)).toEqual([
      "Şirket",
      "Sektör",
      "Bilgi",
      "Bilinmeyen",
      "Dosya",
      "Sıradaki adım",
      "Son hareket",
      "Sizi bekleyen",
    ]);
    expect(screen.queryByText(/Sağlık|İzle|Zayıf/)).toBeNull();
  });

  it("writes a row from the card, with a dash for what the card does not say", async () => {
    open("/brains", listing);
    await screen.findByRole("table");
    const enerji = cellsOf("Örnek Enerji");
    expect(enerji[0]).toBe("Örnek Enerji");
    expect(enerji[1]).toBe("Enerji");
    expect(enerji.slice(2, 5)).toEqual(["23.000", "—", "—"]);
    expect(enerji[5]).toBe("Sipariş formu imzasıonlarda6 gün");
    expect(enerji[7]).toBe("2 karar");
    const dan = cellsOf("Örnek Danışmanlık");
    expect(dan[5]).toBe("—");
    expect(dan.slice(2, 5)).toEqual(["11", "4", "3"]);
    expect(dan[7]).toBe("—");
  });

  it("tags a Brain whose Dış Beyin link is open with its time left, and no other (F3)", async () => {
    const inDays = (n: number) => new Date(Date.now() + n * 86_400_000 + 60_000).toISOString();
    const share = (state: "draft" | "open" | "ended", expires_at: string | null) => ({
      state,
      link_id: "5b1d1c52-8f0f-4c7c-9a64-2f6a3f5e7a10",
      expires_at,
      opens: 0,
      last_opened_at: null,
    });
    open("/brains", {
      ...signedIn,
      "GET /api/brains": [
        200,
        {
          brains: [
            sample.own,
            withPhase("Örnek Enerji", { phase: "P1", share: share("open", inDays(3)) }),
            withPhase("Örnek Danışmanlık", { phase: "P2", share: share("draft", null) }),
            withPhase("Örnek Lojistik", { phase: "P4", share: share("ended", inDays(-1)) }),
          ],
        },
      ],
    });
    await screen.findByRole("table");
    const tag = within(rowOf("Örnek Enerji")).getByText("Paylaşımda");
    expect(tag.closest("[data-part=public-tag]")?.textContent).toMatch(/Paylaşımda· 3 gün/);
    expect(document.querySelectorAll("[data-part=public-tag]").length).toBe(1);
  });

  it("counts the Brains in each phase and says how many decisions wait", async () => {
    open("/brains", listing);
    await screen.findByRole("table");
    expect(screen.getByRole("button", { name: "P0 Aday 0" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "P1 Görüşüldü 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "P5 Çalışıyor 0" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Beni bekleyen · 2" })).toBeTruthy();
    expect(screen.getByText("3 / 3 Beyin")).toBeTruthy();
  });

  it("a press on a phase filters the rows, and a second press clears it", async () => {
    const { user } = open("/brains", listing);
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "P2 Açıldı 1" }));
    expect(screen.getByText("1 / 3 Beyin")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Örnek Enerji" })).toBeNull();
    expect(screen.getByRole("link", { name: "Örnek Danışmanlık" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "P2 Açıldı 1" }));
    expect(screen.getByText("3 / 3 Beyin")).toBeTruthy();
  });

  it("searches by name with Turkish case folding, and filters the ones that wait for me", async () => {
    const { user } = open("/brains", listing);
    await screen.findByRole("table");
    await user.type(screen.getByRole("textbox", { name: "Şirket ara" }), "LOJİSTİK");
    expect(screen.getByText("1 / 3 Beyin")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Örnek Lojistik" })).toBeTruthy();
    await user.clear(screen.getByRole("textbox", { name: "Şirket ara" }));
    await user.click(screen.getByRole("button", { name: "Beni bekleyen · 2" }));
    expect(screen.getByText("2 / 3 Beyin")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Örnek Danışmanlık" })).toBeNull();
  });

  it("filters by a sector taken from the sectors present", async () => {
    const { user } = open("/brains", listing);
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Sektör: hepsi" }));
    expect((await screen.findAllByRole("menuitem")).map((i) => i.textContent)).toEqual([
      "Hepsi",
      "Danışmanlık",
      "Enerji",
      "Lojistik",
    ]);
    await user.click(screen.getByRole("menuitem", { name: "Enerji" }));
    expect(screen.getByText("1 / 3 Beyin")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sektör: Enerji" })).toBeTruthy();
  });

  it("a group folds on a press and unfolds on the next", async () => {
    const { user } = open("/brains", listing);
    await screen.findByRole("table");
    const head = screen.getByRole("button", { name: "P1 · Görüşüldü 1 Beyin" });
    await user.click(head);
    expect(screen.queryByRole("link", { name: "Örnek Enerji" })).toBeNull();
    await user.click(head);
    expect(screen.getByRole("link", { name: "Örnek Enerji" })).toBeTruthy();
  });

  it("the first day: six empty tiles, then one sentence and the one action", async () => {
    const { user } = open("/brains", {
      ...signedIn,
      "GET /api/brains": [200, { brains: [sample.own] }],
    });
    expect(await screen.findByRole("button", { name: "İlk şirketi araştır" })).toBeTruthy();
    for (const name of ["P0 Aday 0", "P5 Çalışıyor 0"]) {
      const tile = screen.getByRole("button", { name });
      expect(tile).toHaveProperty("disabled", true);
    }
    expect(screen.queryByRole("textbox", { name: "Şirket ara" })).toBeNull();
    expect(screen.getByRole("button", { name: "Yeni Beyin" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "İlk şirketi araştır" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy());
  });

  it("says which tile and which button are pressed, and which group is open", async () => {
    const { user } = open("/brains", listing);
    await screen.findByRole("table");
    const tile = screen.getByRole("button", { name: "P2 Açıldı 1" });
    expect(tile.getAttribute("aria-pressed")).toBe("false");
    await user.click(tile);
    expect(tile.getAttribute("aria-pressed")).toBe("true");
    const need = screen.getByRole("button", { name: "Beni bekleyen · 2" });
    expect(need.getAttribute("aria-pressed")).toBe("false");
    await user.click(need);
    expect(need.getAttribute("aria-pressed")).toBe("true");
    await user.click(tile);
    await user.click(need);
    const head = screen.getByRole("button", { name: "P1 · Görüşüldü 1 Beyin" });
    expect(head.getAttribute("aria-expanded")).toBe("true");
    await user.click(head);
    expect(head.getAttribute("aria-expanded")).toBe("false");
  });

  it("finds a company by a search with i for ı, and the label is for screen readers only", async () => {
    const { user } = open("/brains", {
      ...signedIn,
      "GET /api/brains": [
        200,
        { brains: [sample.own, withPhase("Örnek Enerji", { name: "Örnek IT", phase: "P1" })] },
      ],
    });
    await screen.findByRole("table");
    const box = screen.getByRole("textbox", { name: "Şirket ara" });
    expect(box.getAttribute("placeholder")).toBe("Şirket ara");
    expect(document.querySelector("label[for]")?.className).toContain("sr-only");
    await user.type(box, "it");
    expect(screen.getByRole("link", { name: "Örnek IT" })).toBeTruthy();
  });

  it("shows search matches even in a folded group", async () => {
    const { user } = open("/brains", listing);
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "P1 · Görüşüldü 1 Beyin" }));
    expect(screen.queryByRole("link", { name: "Örnek Enerji" })).toBeNull();
    await user.type(screen.getByRole("textbox", { name: "Şirket ara" }), "enerji");
    expect(screen.getByRole("link", { name: "Örnek Enerji" })).toBeTruthy();
  });

  it("when nothing matches, says so with one action that clears the search and filters", async () => {
    const { user } = open("/brains", listing);
    await screen.findByRole("table");
    await user.type(screen.getByRole("textbox", { name: "Şirket ara" }), "zzz");
    expect(screen.getByText("Bu süzgece uyan Beyin yok.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Süzgeci temizle" }));
    expect(screen.getByText("3 / 3 Beyin")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Şirket ara" })).toHaveProperty("value", "");
  });

  it("draws no Sektör menu when no Brain has a sector, and no Beni bekleyen when no card says waiting", async () => {
    open("/brains", {
      ...signedIn,
      "GET /api/brains": [
        200,
        { brains: [sample.own, withPhase("Örnek Enerji", { phase: "P1", sector: null })] },
      ],
    });
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: /^Sektör/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Beni bekleyen/ })).toBeNull();
  });

  it("counts the Brains with no phase in the track, so it adds up to the total", async () => {
    open("/brains", {
      ...signedIn,
      "GET /api/brains": [
        200,
        {
          brains: [
            sample.own,
            withPhase("Örnek Enerji", { phase: "P1" }),
            withPhase("Örnek Lojistik", { phase: null }),
          ],
        },
      ],
    });
    await screen.findByRole("table");
    expect(screen.getByRole("button", { name: "Aşaması yok 1" })).toBeTruthy();
    expect(screen.getByText("2 / 2 Beyin")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Aşaması yok 1 Beyin" })).toBeTruthy();
  });

  it("moves the clock on every minute, so 'bugün' becomes 'dün' after midnight", async () => {
    vi.useFakeTimers({
      toFake: ["setInterval", "clearInterval", "Date"],
      now: new Date(2026, 11, 10, 23, 30),
    });
    try {
      open("/brains", {
        ...signedIn,
        "GET /api/brains": [
          200,
          {
            brains: [
              sample.own,
              withPhase("Örnek Enerji", {
                phase: "P1",
                updated_at: new Date(2026, 11, 10, 23, 0).toISOString(),
              }),
            ],
          },
        ],
      });
      await screen.findByRole("table");
      expect(cellsOf("Örnek Enerji")[6]).toBe("bugün 23.00");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000 * 60);
      });
      expect(cellsOf("Örnek Enerji")[6]).toBe("dün 23.00");
    } finally {
      vi.useRealTimers();
    }
  });

  it("says so when there is no Brain at all", async () => {
    open("/brains", { ...signedIn, "GET /api/brains": [200, { brains: [] }] });
    expect(
      await screen.findByText("Henüz Beyin yok. Eklediğiniz Beyinler burada görünür."),
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("has its heading while it waits, then says it is loading", async () => {
    open("/brains", { ...signedIn, "GET /api/brains": hang });
    await headingIs("Beyinler");
    expect(screen.queryByText("Yükleniyor.")).toBeNull();
    expect(await screen.findByText("Yükleniyor.")).toBeTruthy();
  });

  it("a failure keeps Try again in place, and it asks again", async () => {
    const { user, replies, count } = open("/brains", {
      ...signedIn,
      "GET /api/brains": [500, "no"],
    });
    const again = await screen.findByRole("button", { name: "Yeniden dene" });
    expect(screen.getByRole("alert").textContent).toBe("HQ yanıt vermedi.");
    const slow = later();
    replies["GET /api/brains"] = slow.reply;
    await user.click(again);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Yeniden soruluyor."));
    expect(document.activeElement).toBe(again);
    expect(count("GET /api/brains")).toBe(2);
    slow.answer(200, { brains: sample.brains });
    expect(await screen.findByRole("table")).toBeTruthy();
  });

  it("without a network it says you are offline, not an empty page", async () => {
    const { user, replies, queries } = open("/live");
    await heading();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    delete replies["GET /api/brains"];
    // The bottom strip read the Brains already (W2.1): the page must ask, offline.
    queries.removeQueries({ queryKey: ["brains"], exact: true });
    await jump(user, "Beyinler");
    expect(await screen.findByText("Çevrimdışısınız.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Yeniden dene" })).toBeTruthy();
    expect(screen.getByRole("banner")).toBeTruthy();
  });
});

describe("one Brain", () => {
  it("a row opens it: name, its frame of a public Brain, its Map, its name in the tab", async () => {
    const { user } = open("/brains");
    await user.click(await screen.findByRole("link", { name: "Örnek Danışmanlık" }));
    await waitFor(() => expect(h1()).toBe("Örnek Danışmanlık"));
    expect(document.title).toBe("Örnek Danışmanlık · HQ");
    // A company Brain without a phase is drawn as a public Brain: the chip and the public tabs.
    expect(screen.getByRole("button", { name: "Dış Beyin · taslak" })).toBeTruthy();
    expect(
      within(screen.getByRole("navigation", { name: "Yerler" }))
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Bugün", "Harita", "Raporlar", "Ekipler", "Geçmiş", "Kurallar", "Ayarlar"]);
    // The sections are the Map's areas now: the groups panel lists them (map/view.test.tsx).
    expect(await screen.findByRole("searchbox", { name: "Haritada ara" })).toBeTruthy();
    // Inside a Brain the row of places is the Brain's, and it marks Harita.
    expect(
      within(screen.getByRole("banner"))
        .getByRole("link", { name: "Harita" })
        .getAttribute("aria-current"),
    ).toBe("page");
  });

  it("an unknown slug says not found, with a link to Brains that is not marked current", async () => {
    open("/brains/ornek-yok", {
      ...signedIn,
      "GET /api/brains/ornek-yok": [404, { error: "not_found" }],
    });
    await headingIs("Sayfa bulunamadı");
    const back = within(screen.getByRole("main")).getByRole("link", { name: "Bugün" });
    expect(back.getAttribute("href")).toBe("/today");
    expect(back.getAttribute("aria-current")).toBeNull();
  });

  it("an address that cannot be a slug is not found, and the HQ is not asked", async () => {
    const { calls } = open("/brains/a%2Fb");
    await headingIs("Sayfa bulunamadı");
    // Only what the frame asks on every page: who is there, the strip's feed, wait and numbers (today's spend
    // among them, list 7), and the rail's jobs. Nothing about a Brain.
    expect(calls.map((c) => c.call).sort()).toEqual([
      "GET /api/brains",
      "GET /api/jobs",
      "GET /api/live",
      "GET /api/me",
      "GET /api/month",
      "GET /api/queue?state=open",
      // The bottom strip's count of open clashes (S3.1d): the total of one line of Bekleyen's clash items.
      "GET /api/queue?state=open&kind=clash&limit=1",
      "GET /api/queues",
      "GET /api/teams",
    ]);
  });

  it("a reply that does not fit the contract is not drawn, and Try again asks again", async () => {
    const broken = { ...sample.brain, sections: [{ code: "I", name: "Identity" }] };
    const { user, replies, count } = open("/brains/ornek-danismanlik", {
      ...signedIn,
      "GET /api/brains/ornek-danismanlik": [200, broken],
    });
    expect(await screen.findByText("HQ yanıt vermedi.")).toBeTruthy();
    expect(h1()).toBe("Beyin");
    expect(screen.queryByText("Identity")).toBeNull();
    // The bar waits for the Brain too: its name is not drawn from a reply that does not fit.
    expect(screen.queryByText("Örnek Danışmanlık")).toBeNull();
    replies["GET /api/brains/ornek-danismanlik"] = [200, sample.brain];
    await user.click(screen.getByRole("button", { name: "Yeniden dene" }));
    await waitFor(() => expect(h1()).toBe("Örnek Danışmanlık"));
    expect(count("GET /api/brains/ornek-danismanlik")).toBe(2);
  });
});

describe("Yeni Beyin, the one door (R3.3)", () => {
  const made: Replies = {
    ...signedIn,
    "POST /api/brains": [201, { brain: sample.created }],
    "GET /api/brains/ornek-sigorta": [200, { ...sample.brain, brain: sample.created }],
  };
  const posts = (calls: ReturnType<typeof open>["calls"]) =>
    calls.filter((c) => c.call === "POST /api/brains");

  async function sector(user: ReturnType<typeof open>["user"]) {
    await user.click(await screen.findByRole("button", { name: "Yeni Beyin" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Yeni Beyin" }));
    await user.click(dialog.getByRole("radio", { name: "Sektör Beyni" }));
    await user.type(dialog.getByRole("textbox", { name: "Ad" }), "Örnek Sigorta");
    await user.type(dialog.getByRole("textbox", { name: "Sektör" }), " Sigorta ");
    return dialog;
  }

  it("is one button that asks the kind first; Şirket goes on to Bu mu?", async () => {
    const { user } = open("/brains", made);
    expect(await screen.findAllByRole("button", { name: "Yeni Beyin" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Yeni araştırma" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Yeni Beyin" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Yeni Beyin" }));
    expect(dialog.getByRole("radio", { name: "Şirket" })).toHaveProperty("checked", true);
    await user.click(dialog.getByRole("button", { name: "Devam" }));
    // A new step draws a new window: asked for again each time.
    expect(await screen.findByRole("button", { name: "Bul" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Geri" }));
    expect(await screen.findByRole("radio", { name: "Şirket" })).toBeTruthy();
  });

  it("makes a sector Brain, asks for the list again, and lands on it", async () => {
    const { user, calls, count } = open("/brains", made);
    const dialog = await sector(user);
    // No research road for a sector Brain: it opens empty.
    expect(dialog.getByText("Sektör Beyni · Sigorta")).toBeTruthy();
    expect(dialog.getByText("boş açılır")).toBeTruthy();
    expect(dialog.queryByText("Ara ve oku")).toBeNull();
    await user.click(dialog.getByRole("button", { name: "Oluştur" }));
    await waitFor(() => expect(h1()).toBe("Örnek Sigorta"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(posts(calls).map((c) => c.body)).toEqual([
      { name: "Örnek Sigorta", kind: "sector", sector: "Sigorta" },
    ]);
    expect(count("GET /api/brains")).toBe(2);
  });

  it("asks for a name before it calls the HQ, and leaves out an empty sector", async () => {
    const { user, calls } = open("/brains", made);
    await user.click(await screen.findByRole("button", { name: "Yeni Beyin" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("radio", { name: "Sektör Beyni" }));
    await user.click(dialog.getByRole("button", { name: "Oluştur" }));
    expect(await dialog.findByText("Bir ad verin.")).toBeTruthy();
    expect(posts(calls)).toHaveLength(0);
    await user.type(dialog.getByRole("textbox", { name: "Ad" }), "Örnek Sigorta{Enter}");
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0]?.body).toEqual({ name: "Örnek Sigorta", kind: "sector" });
  });

  it("says the name is taken next to the name", async () => {
    const { user } = open("/brains", {
      ...made,
      "POST /api/brains": [409, { error: "slug_taken" }],
    });
    const dialog = await sector(user);
    await user.click(dialog.getByRole("button", { name: "Oluştur" }));
    expect((await dialog.findByRole("alert")).textContent).toBe("Bu ad kullanılıyor.");
    await user.type(dialog.getByRole("textbox", { name: "Ad" }), " 2");
    expect(dialog.queryByRole("alert")).toBeNull();
  });

  it("a person who has walked away is not pulled to the new Brain", async () => {
    const slow = later();
    const { user, router } = open("/brains", { ...made, "POST /api/brains": slow.reply });
    const dialog = await sector(user);
    await user.click(dialog.getByRole("button", { name: "Oluştur" }));
    await act(() => router.navigate({ to: "/live" }));
    await act(async () => slow.answer(201, { brain: sample.created }));
    expect(router.state.location.pathname).toBe("/live");
  });

  it("a Brain made whose answer cannot be read is not made twice; a refusal stays off the name", async () => {
    const { user, calls } = open("/brains", { ...made, "POST /api/brains": [201, { nope: 1 }] });
    const dialog = await sector(user);
    await user.click(dialog.getByRole("button", { name: "Oluştur" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(posts(calls)).toHaveLength(1);
    cleanup();
    const again = open("/brains", { ...made, "POST /api/brains": [500, "no"] });
    const second = await sector(again.user);
    await again.user.click(second.getByRole("button", { name: "Oluştur" }));
    expect((await second.findByRole("alert")).textContent).toBe("HQ yanıt vermedi.");
    expect(second.getByRole("textbox", { name: "Ad" }).getAttribute("aria-invalid")).not.toBe(
      "true",
    );
  });

  it("while it is on its way: one create only, and no way out", async () => {
    const slow = later();
    const { user, calls } = open("/brains", { ...made, "POST /api/brains": slow.reply });
    const dialog = await sector(user);
    const create = dialog.getByRole("button", { name: "Oluştur" });
    await user.dblClick(create);
    await user.keyboard("{Enter}");
    await user.click(dialog.getByRole("button", { name: "Kapat" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(posts(calls)).toHaveLength(1);
    slow.answer(201, { brain: sample.created });
    await waitFor(() => expect(h1()).toBe("Örnek Sigorta"));
  });
});
