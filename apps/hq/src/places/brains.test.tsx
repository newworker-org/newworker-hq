import type { BrainCard } from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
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

describe("Brains", () => {
  it("groups the other Brains by state, lists our own first, and does not count archived ones", async () => {
    // The sample meetings are in 2026. In another year the rows would show the year.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 26) });
    open("/brains");
    const table = within(await screen.findByRole("table"));
    const groups = table.getAllByRole("rowgroup").slice(1);
    const names = groups.map((group) =>
      within(group)
        .getAllByRole("row")
        .map((row) => (row.querySelector("a") ?? row)?.textContent),
    );
    expect(names).toEqual([
      ["Bizim Beynimiz1", "newworker"],
      ["Müşteriler1", "Örnek Lojistik"],
      ["Adaylar1", "Örnek Enerji"],
      ["Hedefler2", "Örnek Danışmanlık", "Örnek Yapı"],
      ["Sektör Beyinleri1", "Örnek Sektör"],
    ]);
    expect(table.queryByText(sample.own.name)).toBeNull();
    expect(table.queryByText("Örnek Arşiv")).toBeNull();
    // The old "gaps" count is gone: the only such column is BOŞLUK, the Map's number.
    expect(screen.getByRole("table").textContent).not.toMatch(/gaps?/i);
    const row = table.getByRole("link", { name: "Örnek Enerji" }).closest("tr");
    expect(Array.from(row?.cells ?? [], (c) => c.textContent)).toEqual([
      "",
      "Örnek Enerji",
      "Energy",
      "17 bilgi",
      "–",
      "Pzt 30 Kas",
    ]);
  });

  it("shows the card's holes in the BOŞLUK column, and a dash without the field", async () => {
    const [a, b] = sample.brains.filter((x) => x.state === "target" && x.life === "active") as [
      BrainCard,
      BrainCard,
    ];
    open("/brains", {
      ...signedIn,
      "GET /api/brains": [200, { brains: [{ ...a, holes: 1234 }, { ...b, holes: 0 }, sample.own] }],
    });
    const table = within(await screen.findByRole("table"));
    expect(table.getByRole("columnheader", { name: "Boşluk" })).toBeTruthy();
    const cellsOf = (name: string) =>
      Array.from(
        table.getByRole("link", { name }).closest("tr")?.cells ?? [],
        (c) => c.textContent,
      );
    expect(cellsOf(a.name)[4]).toBe("1.234 boşluk");
    expect(cellsOf(b.name)[4]).toBe("0 boşluk");
    expect(cellsOf("newworker")[4]).toBe("–");
    expect(screen.getByRole("table").textContent).not.toMatch(/gaps?/i);
  });

  it("writes a big number with the Turkish dot", async () => {
    const enerji = sample.brains.find(
      (b) => b.name === "Örnek Enerji",
    ) as (typeof sample.brains)[number];
    open("/brains", {
      ...signedIn,
      "GET /api/brains": [200, { brains: [{ ...enerji, claims: 23000 }] }],
    });
    const table = within(await screen.findByRole("table"));
    const row = table.getByRole("link", { name: "Örnek Enerji" }).closest("tr");
    expect(Array.from(row?.cells ?? [], (c) => c.textContent)).toContain("23.000 bilgi");
  });

  it("with only our own Brain the table shows that one row, and opens the Map", async () => {
    open("/brains", { ...signedIn, "GET /api/brains": [200, { brains: [sample.own] }] });
    const table = within(await screen.findByRole("table"));
    expect(table.getByRole("link", { name: "newworker" }).getAttribute("href")).toBe("/map");
    expect(screen.queryByText("Henüz Beyin yok. Eklediğiniz Beyinler burada görünür.")).toBeNull();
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
    expect(screen.getByText("Dış Beyin")).toBeTruthy();
    expect(
      within(screen.getByRole("navigation", { name: "Yerler" }))
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Bugün", "Harita", "Raporlar"]);
    // The sections are the Map's areas now: the groups panel lists them (map/view.test.tsx).
    expect(await screen.findByRole("list", { name: "Gruplar" })).toBeTruthy();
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
    // Only what the frame asks on every page: who is there, the strip's feed, wait and numbers, and the
    // rail's jobs. Nothing about a Brain.
    expect(calls.map((c) => c.call).sort()).toEqual([
      "GET /api/brains",
      "GET /api/jobs",
      "GET /api/live",
      "GET /api/me",
      "GET /api/queue?state=open",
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

describe("New Brain", () => {
  const made: Replies = {
    ...signedIn,
    "POST /api/brains": [201, { brain: sample.created }],
    "GET /api/brains/ornek-sigorta": [200, { ...sample.brain, brain: sample.created }],
  };
  const posts = (calls: ReturnType<typeof open>["calls"]) =>
    calls.filter((c) => c.call === "POST /api/brains");

  async function fill(user: ReturnType<typeof open>["user"]) {
    await user.click(await screen.findByRole("button", { name: "Yeni Beyin" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Yeni Beyin" }));
    await user.type(dialog.getByRole("textbox", { name: "Ad" }), "Örnek Sigorta");
    await user.type(dialog.getByRole("textbox", { name: "Sektör" }), " Insurance ");
    return dialog;
  }

  it("makes the Brain, asks for the list again, and opens the Brain", async () => {
    const { user, calls, count } = open("/brains", made);
    const dialog = await fill(user);
    expect(dialog.getByRole("radio", { name: "Şirket" })).toHaveProperty("checked", true);
    await user.click(dialog.getByRole("button", { name: "Oluştur" }));
    await waitFor(() => expect(h1()).toBe("Örnek Sigorta"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(posts(calls).map((c) => c.body)).toEqual([
      { name: "Örnek Sigorta", kind: "company", sector: "Insurance" },
    ]);
    expect(count("GET /api/brains")).toBe(2);
  });

  it("sends the kind that was chosen, and leaves out an empty sector", async () => {
    const { user, calls } = open("/brains", made);
    await user.click(await screen.findByRole("button", { name: "Yeni Beyin" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("radio", { name: "Sektör Beyni" }));
    await user.type(dialog.getByRole("textbox", { name: "Ad" }), "Örnek Sigorta{Enter}");
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0]?.body).toEqual({ name: "Örnek Sigorta", kind: "sector" });
  });

  it("while it is on its way: one create only, the button says so and keeps the focus, no way out", async () => {
    const slow = later();
    const { user, calls } = open("/brains", { ...made, "POST /api/brains": slow.reply });
    const dialog = await fill(user);
    const create = dialog.getByRole("button", { name: "Oluştur" });
    await user.dblClick(create);
    await user.keyboard("{Enter}");
    expect(create.textContent).toBe("Oluşturuluyor");
    expect(create.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(create);
    await user.keyboard("{Escape}");
    await user.click(dialog.getByRole("button", { name: "Kapat" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(posts(calls)).toHaveLength(1);
    slow.answer(201, { brain: sample.created });
    await waitFor(() => expect(h1()).toBe("Örnek Sigorta"));
  });

  it("a person who has walked away is not pulled to the new Brain", async () => {
    const slow = later();
    const { user, router, count } = open("/brains", { ...made, "POST /api/brains": slow.reply });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Oluştur" }));
    await router.navigate({ to: "/live" });
    await screen.findByText("Geçmiş", { selector: "h1" });
    slow.answer(201, { brain: sample.created });
    await new Promise((done) => setTimeout(done, 50));
    expect(router.state.location.pathname).toBe("/live");
    expect(h1()).toBe("Geçmiş");
    // The list is marked old all the same: the bottom strip's numbers ask again at once (W2.1), so
    // Beyinler has the new list when they come back.
    await waitFor(() => expect(count("GET /api/brains")).toBe(2));
    await jump(user, "Beyinler");
    await headingIs("Beyinler");
    expect(count("GET /api/brains")).toBeGreaterThanOrEqual(2);
  });

  it("says the name is taken next to the name, until the name is changed", async () => {
    const { user } = open("/brains", {
      ...signedIn,
      "POST /api/brains": [409, { error: "slug_taken" }],
    });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Oluştur" }));
    const line = await dialog.findByRole("alert");
    expect(line.textContent).toBe("Bu ad kullanılıyor.");
    const name = dialog.getByRole("textbox", { name: "Ad" });
    expect(name.getAttribute("aria-describedby")).toBe(line.id);
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(dialog.getByRole("button", { name: "Oluştur" }).getAttribute("aria-disabled")).toBe(
      "false",
    );
    // The dialog stays open over Brains.
    expect(h1()).toBe("Beyinler");
    await user.type(name, " 2");
    expect(dialog.queryByRole("alert")).toBeNull();
    expect(name.getAttribute("aria-invalid")).toBe("false");
  });

  it("opens empty again after it was closed with an error in it", async () => {
    const { user } = open("/brains", { ...signedIn, "POST /api/brains": [500, "no"] });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Oluştur" }));
    expect((await dialog.findByRole("alert")).textContent).toBe("HQ yanıt vermedi.");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Yeni Beyin" }));
    const again = within(await screen.findByRole("dialog"));
    expect(again.queryByRole("alert")).toBeNull();
    expect(again.getByRole("textbox", { name: "Ad" })).toHaveProperty("value", "");
  });

  it.each([
    [[400, { error: "bad_request" }], "HQ bunu kabul etmedi. Adı ve sektörü kontrol edin."],
    [[500, { error: "boom" }], "HQ yanıt vermedi."],
    [[404, { error: "not_found" }], "HQ yanıt vermedi."],
  ] as const)("a refusal %j says: %s", async (reply, words) => {
    const { user } = open("/brains", { ...signedIn, "POST /api/brains": reply });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Oluştur" }));
    expect((await dialog.findByRole("alert")).textContent).toBe(words);
    expect(dialog.getByRole("textbox", { name: "Ad" })).toHaveProperty("value", "Örnek Sigorta");
  });

  it("a 201 that cannot be read says it was made, and offers Brains instead of a second create", async () => {
    const { user, count } = open("/brains", { ...signedIn, "POST /api/brains": [201, "<html>"] });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Oluştur" }));
    expect((await dialog.findByRole("alert")).textContent).toBe(
      "Beyin oluşturuldu, ama HQ'nun yanıtı okunamadı.",
    );
    expect(dialog.queryByRole("button", { name: "Oluştur" })).toBeNull();
    await waitFor(() => expect(count("GET /api/brains")).toBe(2));
    await user.click(dialog.getByRole("link", { name: "Beyinler" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(h1()).toBe("Beyinler");
  });

  it("a 401 on create leads to the sign-in screen, not to 'did not answer'", async () => {
    const { user } = open("/brains", {
      ...signedIn,
      "POST /api/brains": [401, { error: "not_signed_in" }],
    });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Oluştur" }));
    expect(await screen.findByText("E-postanızla giriş yapın.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("HQ yanıt vermedi.")).toBeNull();
  });

  it("asks for a name before it calls the HQ", async () => {
    const { user, calls } = open("/brains");
    await user.click(await screen.findByRole("button", { name: "Yeni Beyin" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByRole("textbox", { name: "Ad" }), "   ");
    await user.click(dialog.getByRole("button", { name: "Oluştur" }));
    expect((await dialog.findByRole("alert")).textContent).toBe("Bir ad verin.");
    expect(posts(calls)).toHaveLength(0);
  });
});
