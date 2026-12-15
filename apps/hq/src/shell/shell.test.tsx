import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { BUILT } from "../frame/built.js";
import { sampleMap } from "../map/sample.js";
import * as sample from "../test/fixtures.js";
import {
  everShown,
  hang,
  heading,
  headingIs,
  jump,
  later,
  OWN,
  open,
  redirect,
  signedIn,
} from "../test/open.js";
import { browser } from "./signOut.js";

const noFrame = () => {
  expect(screen.queryByRole("banner")).toBeNull();
  expect(screen.queryByRole("contentinfo")).toBeNull();
};
const signOutTo = (next: string | null) => ({ "POST /api/sign-out": [200, { next }] }) as const;

describe("signed in or not", () => {
  it("not signed in: one line and a link that loads the same address again, no bar and no strip", async () => {
    open("/brains?x=1", { "GET /api/me": [401, { error: "not_signed_in" }] });
    await headingIs("E-postanızla giriş yapın.");
    // The address the person is at, not the top of the HQ. A plain link: the browser loads it whole.
    expect(screen.getByRole("link", { name: "Giriş yapın" }).getAttribute("href")).toBe(
      "/brains?x=1",
    );
    expect(document.title).toBe("HQ");
    noFrame();
  });

  it.each([
    ["a 401 with another body", [401, "<html>"]],
    ["a redirect to another site", redirect],
  ] as const)("%s is not signed in too", async (_, reply) => {
    open("/", { "GET /api/me": reply });
    await headingIs("E-postanızla giriş yapın.");
  });

  it("not on the list: says so, and sign out leads to the sign-in screen", async () => {
    const { user, count } = open("/", {
      "GET /api/me": [403, { error: "not_on_the_list" }],
      ...signOutTo(null),
    });
    await headingIs("Bu adres listede yok.");
    noFrame();
    await user.click(screen.getByRole("button", { name: "Çıkış" }));
    expect(await screen.findByText("E-postanızla giriş yapın.")).toBeTruthy();
    expect(count("POST /api/sign-out")).toBe(1);
  });

  it("not on the list: a sign out that fails says so", async () => {
    const { user } = open("/", { "GET /api/me": [403, { error: "not_on_the_list" }] });
    await user.click(await screen.findByRole("button", { name: "Çıkış" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Çıkış yapılamadı.");
    await headingIs("Bu adres listede yok.");
  });

  it("while it waits for the first answer: nothing, then one quiet line", async () => {
    open("/", { "GET /api/me": hang });
    expect(document.body.textContent).toBe("");
    expect((await screen.findByRole("status")).textContent).toBe("");
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Yükleniyor."));
    noFrame();
  });

  it("any other failure: says so, and Try again stays put with the focus while it asks again", async () => {
    const { user, replies, count } = open("/", {});
    await headingIs("HQ yanıt vermedi.");
    noFrame();
    const slow = later();
    Object.assign(replies, signedIn, { "GET /api/me": slow.reply });
    const again = screen.getByRole("button", { name: "Yeniden dene" });
    await user.click(again);
    await headingIs("Yeniden soruluyor.");
    expect(screen.getByRole("button", { name: "Yeniden dene" })).toBe(again);
    expect(document.activeElement).toBe(again);
    await user.click(again);
    expect(count("GET /api/me")).toBe(2);
    slow.answer(200, sample.me);
    expect(await screen.findByRole("banner")).toBeTruthy();
  });

  it("without a network: says you are offline", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    open("/brains", {});
    await headingIs("Çevrimdışısınız.");
  });

  it("a reply that does not fit the contract is a failure, not a page", async () => {
    open("/", { ...signedIn, "GET /api/me": [200, { person: { name: "Örnek Kişi" } }] });
    await headingIs("HQ yanıt vermedi.");
    expect(screen.queryByText("Örnek Kişi")).toBeNull();
  });
});

describe("signing out from the menu", () => {
  const pressSignOut = async (user: ReturnType<typeof open>["user"]) => {
    await user.click(await screen.findByRole("button", { name: sample.me.person.name }));
    await user.click(await screen.findByRole("menuitem", { name: "Çıkış" }));
  };

  it("without a next address: the sign-in screen, and /api/me is not asked again", async () => {
    const { user, count } = open("/brains", { ...signedIn, ...signOutTo(null) });
    await pressSignOut(user);
    expect(await screen.findByText("E-postanızla giriş yapın.")).toBeTruthy();
    noFrame();
    expect(count("POST /api/sign-out")).toBe(1);
    expect(count("GET /api/me")).toBe(1);
  });

  it("with a next address: the browser loads it", async () => {
    const go = vi.spyOn(browser, "go").mockImplementation(() => {});
    const { user } = open("/brains", { ...signedIn, ...signOutTo("/cdn-cgi/access/logout") });
    await pressSignOut(user);
    await waitFor(() => expect(go).toHaveBeenCalledWith("/cdn-cgi/access/logout"));
  });

  it.each([
    ["the HQ fails", true],
    ["there is no network", false],
  ])("when %s: says sign out did not work, and the page stays", async (_, online) => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
    const { user } = open("/brains", { ...signedIn, "POST /api/sign-out": [500, "no"] });
    await headingIs("Beyinler");
    await pressSignOut(user);
    expect((await screen.findByRole("alert")).textContent).toBe("Çıkış yapılamadı.");
    expect(screen.getByRole("banner")).toBeTruthy();
    await headingIs("Beyinler");
    // Opening the menu again takes the line away.
    await user.click(screen.getByRole("button", { name: sample.me.person.name }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("the phone shows the first letter of the name as it was typed, never changed by code", async () => {
    const person = { ...sample.me.person, name: "ilker ışık" };
    open("/", { ...signedIn, "GET /api/me": [200, { ...sample.me, person }] });
    const trigger = await screen.findByRole("button", { name: "ilker ışık" });
    expect(trigger.querySelector("[aria-hidden]")?.textContent).toBe("i");
  });
});

describe("the frame", () => {
  const places = [
    // "/" is the HQ's Bugün; "/map", the old address of our own Brain's Map, forwards to it.
    ["/", "Bugün", "Bugün · HQ", "Bugün"],
    ["/?x=1", "Bugün", "Bugün · HQ", "Bugün"],
    ["/map", "Örnek Şirket", "newworker · HQ", "Harita"],
    ["/today", "Bugün", "Bugün · HQ", "Bugün"],
    ["/brains", "Beyinler", "Beyinler · HQ", "Beyinler"],
    ["/brains/", "Beyinler", "Beyinler · HQ", "Beyinler"],
    ["/live", "Geçmiş", "Geçmiş · HQ", "Geçmiş"],
  ] as const;

  it.each(places)(
    "%s: one heading, the place marked in the bar's row, its name is in the tab",
    async (address, title, tab, name) => {
      open(address);
      await waitFor(() =>
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title),
      );
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      const bar = within(screen.getByRole("banner"));
      const marked = bar
        .getAllByRole("link")
        .filter((a) => a.getAttribute("aria-current") === "page");
      expect(marked.map((a) => a.textContent || a.getAttribute("aria-label"))).toContain(name);
      // The mark leads to Bugün, and is the current place only there.
      const mark = bar.getByRole("link", { name: "HQ · Bugün" });
      expect(mark.getAttribute("aria-current") === "page").toBe(title === "Bugün");
      expect(screen.getByRole("main")).toBeTruthy();
      expect(document.title).toBe(tab);
    },
  );

  it("the bar's row of places is the HQ's five (Ölçüm is gone; Ekipler, Dosyalar and Raporlar wait for their pages), at 48 px; search and the person on the right", async () => {
    open("/brains");
    const banner = await screen.findByRole("banner");
    expect(banner.firstElementChild?.className).toContain("h-bar");
    const nav = within(within(banner).getByRole("navigation", { name: "Yerler" }));
    expect(nav.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Bugün", "/today"],
      ["Beyinler", "/brains"],
      ["Sohbetler", "/sor"],
      ["Geçmiş", "/live"],
      ["Kurallar", "/rules"],
    ]);
    // No ask field, no Sor and no key button in the top bar: search (Git) and the account mark.
    expect(within(banner).queryByRole("textbox")).toBeNull();
    expect(within(banner).queryByRole("button", { name: /^Sor/ })).toBeNull();
    expect(within(banner).getByRole("button", { name: /^Git/ })).toBeTruthy();
    expect(within(banner).getByRole("button", { name: "Örnek Kişi" })).toBeTruthy();
  });

  it("/rules is the house's Kurallar: it reads GET rules, heading and title, its tab is the current one", async () => {
    const house = {
      brain: null,
      view: "ours",
      blocks: [
        {
          key: "saklama",
          lines: [
            {
              key: "keep.files",
              text: "Yüklenen dosyalar Beyin silinene kadar saklanır.",
              live: true,
              own: null,
            },
          ],
        },
      ],
    };
    open("/rules", { ...signedIn, "GET /api/rules": [200, house] });
    await headingIs("Kurallar");
    expect(await screen.findByRole("region", { name: "Saklama" })).toBeTruthy();
    expect(document.title).toBe("Kurallar · HQ");
    // The house's Kurallar is a tab of the HQ's bar, and the current one.
    expect(
      within(screen.getByRole("banner"))
        .getByRole("link", { name: "Kurallar" })
        .getAttribute("aria-current"),
    ).toBe("page");
  });

  it.each(["/nowhere", "/BRAINS", "/live/extra"])(
    "%s is no place: not found, no current mark, a way back",
    async (address) => {
      open(address);
      await headingIs("Sayfa bulunamadı");
      expect(document.title).toBe("Sayfa bulunamadı · HQ");
      const marked = screen.getAllByRole("link").filter((a) => a.getAttribute("aria-current"));
      expect(marked).toEqual([]);
      const back = within(screen.getByRole("main")).getByRole("link", { name: "Bugün" });
      expect(back.getAttribute("href")).toBe("/today");
    },
  );

  it.each(["/agents", "/queue", "/brains/ornek-yok/report"])(
    "%s is no place any more",
    async (address) => {
      open(address);
      await headingIs("Sayfa bulunamadı");
    },
  );

  it("after a move the focus is on the heading, also when the heading comes later", async () => {
    const slow = later();
    const { user } = open("/live", {
      ...signedIn,
      "GET /api/brains/ornek-danismanlik": slow.reply,
    });
    expect(await heading()).not.toBe(document.activeElement);
    await jump(user, "Beyinler");
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Beyinler"));
    expect(document.activeElement?.tagName).toBe("H1");
    await user.click(await screen.findByRole("link", { name: "Örnek Danışmanlık" }));
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Beyin"));
    slow.answer(200, sample.brain);
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Örnek Danışmanlık"));
    expect(document.activeElement?.tagName).toBe("H1");
  });
});

const f = (n: number) => n.toLocaleString("tr-TR");

describe("our own Brain", () => {
  it("is a Brain like any other, with the Map's counts in the Map's head", async () => {
    open(OWN);
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Örnek Şirket"),
    );
    // The counts are in the Map's head (map/BrainMapView.tsx), from the Map's totals; the bar
    // no longer repeats them.
    await waitFor(() =>
      expect(document.querySelector("[data-map-count]")?.textContent).toContain(
        `${f(sampleMap.total.claims)} bilgi`,
      ),
    );
    expect(document.querySelector("[data-counts]")?.textContent ?? "").not.toMatch(/bilgi/);
    // Task C3a: the Brain header is Turkish. Page 5a: Home shows our Brain's Map.
    expect(await screen.findByRole("searchbox", { name: "Haritada ara" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/claims?|gaps?|No cloud/);
  });

  it("its old address /map says so when our own Brain is not there", async () => {
    const others = sample.brains.filter((b) => b.kind !== "own");
    open("/map", { ...signedIn, "GET /api/brains": [200, { brains: others }] });
    expect(await screen.findByText("Kendi Beynimiz henüz burada değil.")).toBeTruthy();
    await headingIs("Harita");
  });

  it("its old address /map has its heading while it waits, and Try again asks again", async () => {
    const { user, replies, count } = open("/map", { ...signedIn, "GET /api/brains": [500, "no"] });
    expect(await screen.findByText("HQ yanıt vermedi.")).toBeTruthy();
    await headingIs("Harita");
    replies["GET /api/brains"] = [200, { brains: sample.brains }];
    await user.click(screen.getByRole("button", { name: "Yeniden dene" }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Örnek Şirket"),
    );
    expect(count("GET /api/brains")).toBe(2);
  });
});

describe("a session that ends, and an HQ that stops answering, while a page is open", () => {
  it("a page's call answered 401: the sign-in screen at once, never 'did not answer'", async () => {
    const { user, replies, count, queries } = open("/nowhere");
    await heading();
    replies["GET /api/brains"] = [401, { error: "not_signed_in" }];
    const shown = everShown();
    // The strip has the Brains already (W2.1): the page asks again, and that call is the 401.
    await queries.invalidateQueries({ queryKey: ["brains"], exact: true, refetchType: "none" });
    await user.keyboard("gb");
    expect(await screen.findByText("E-postanızla giriş yapın.")).toBeTruthy();
    expect(shown("HQ yanıt vermedi.")).toBe(false);
    // The 401 is believed as it is: /api/me is not asked a second time.
    expect(count("GET /api/me")).toBe(1);
    noFrame();
  });

  it("/api/me fails later: the frame and what the person typed stay", async () => {
    const { user, replies, queries, count } = open("/brains");
    await user.click(await screen.findByRole("button", { name: "Yeni Beyin" }));
    await user.type(await screen.findByRole("textbox", { name: "Şirketin adı" }), "Örnek Sigorta");
    replies["GET /api/me"] = [500, "no"];
    await queries.invalidateQueries({ queryKey: ["me"] });
    expect(count("GET /api/me")).toBe(2);
    expect(screen.getByRole("textbox", { name: "Şirketin adı" })).toHaveProperty(
      "value",
      "Örnek Sigorta",
    );
    expect(screen.getByRole("banner", { hidden: true })).toBeTruthy();
  });

  it("/api/me says later that the person is off the list: that screen", async () => {
    const { replies, queries } = open("/brains");
    await screen.findByRole("table");
    replies["GET /api/me"] = [403, { error: "not_on_the_list" }];
    await queries.invalidateQueries({ queryKey: ["me"] });
    await headingIs("Bu adres listede yok.");
    noFrame();
  });
});
