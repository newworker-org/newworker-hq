import { act, screen, waitFor, within } from "@testing-library/react";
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

/** The phase groups as the page draws them: heading text, then the names of its blocks. */
const groups = () =>
  screen
    .getAllByRole("region")
    .map((g) => [
      g.querySelector("h2")?.textContent,
      ...Array.from(g.querySelectorAll("a"), (a) => a.querySelector("span.truncate")?.textContent),
    ]);
const picks = () =>
  within(screen.getByRole("main"))
    .getAllByRole("button", { pressed: undefined })
    .filter((b) => b.hasAttribute("aria-pressed"));

describe("Beyinler", () => {
  it("our own Brain wide on top; the rest by phase, P0 to P5; archived ones are not in it", async () => {
    open("/brains");
    await headingIs("Beyinler");
    const own = await screen.findByRole("link", { name: sample.own.name });
    expect(own.getAttribute("href")).toBe("/");
    expect(own.textContent).toContain("12 bilgi · 3 boşluk");
    expect(within(own).getByRole("img", { name: "Çalışıyor" })).toBeTruthy();
    expect(groups()).toEqual([
      ["P0Bulundu3", "Örnek Danışmanlık", "Örnek Sektör", "Örnek Yapı"],
      ["P1Görüşüldü1", "Örnek Enerji"],
      ["P3Yükleniyor1", "Örnek Lojistik"],
    ]);
    expect(screen.queryByText("Örnek Arşiv")).toBeNull();
    // Our own Brain is not a block of the grid.
    expect(screen.getAllByRole("region").some((g) => g.textContent?.includes("Örnek Şirket"))).toBe(
      false,
    );
  });

  it("a block is a link to its Brain: name, phase word, numbers from data", async () => {
    open("/brains");
    const link = await screen.findByRole("link", { name: /Örnek Enerji/ });
    expect(link.getAttribute("href")).toBe("/brains/ornek-enerji");
    expect(link.textContent).toContain("P1 Görüşüldü");
    expect(link.textContent).toContain("17 bilgi · 5 boşluk");
    // A Brain with no claims says so, in one line.
    expect(screen.getByRole("link", { name: /Örnek Sektör/ }).textContent).toContain("4 bilgi");
  });

  it("the phase counts are the picker: press one to see only that phase, press it again for all", async () => {
    const { user } = open("/brains");
    await screen.findByRole("link", { name: /Örnek Enerji/ });
    const counts = picks().map((b) => b.textContent);
    expect(counts).toEqual([
      "Hepsi 5",
      "P0 Bulundu 3",
      "P1 Görüşüldü 1",
      "P2 Açıldı 0",
      "P3 Yükleniyor 1",
      "P4 Sınanıyor 0",
      "P5 Çalışıyor 0",
      "Arşiv 1",
    ]);
    await user.click(screen.getByRole("button", { name: /^P1 / }));
    expect(groups()).toEqual([["P1Görüşüldü1", "Örnek Enerji"]]);
    expect(screen.getByRole("button", { name: /^P1 / }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: /^P1 / }));
    expect(groups()).toHaveLength(3);
    // A phase with nobody in it says so.
    await user.click(screen.getByRole("button", { name: /^P4 / }));
    expect(screen.getByText("Bu aşamada Beyin yok.")).toBeTruthy();
    expect(screen.queryAllByRole("region")).toHaveLength(0);
  });

  it("archived Brains are apart, behind their own pick", async () => {
    const { user } = open("/brains");
    await screen.findByRole("link", { name: /Örnek Enerji/ });
    await user.click(screen.getByRole("button", { name: /^Arşiv/ }));
    expect(screen.getByRole("link", { name: /Örnek Arşiv/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Örnek Enerji/ })).toBeNull();
  });

  it("asks for a small cloud's Map only when it comes into view", async () => {
    const watching: IntersectionObserverCallback[] = [];
    class Watch {
      constructor(callback: IntersectionObserverCallback) {
        watching.push(callback);
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal("IntersectionObserver", Watch);
    const { queries } = open("/brains");
    await screen.findByRole("link", { name: /Örnek Enerji/ });
    const map = ["brains", "ornek-enerji", "map"];
    expect(watching.length).toBeGreaterThan(5);
    expect(queries.getQueryData(map)).toBeUndefined();
    act(() => {
      for (const call of watching) {
        call([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
      }
    });
    await waitFor(() => expect(queries.getQueryData(map)).toBeTruthy());
  });

  it("says so when there is no other Brain", async () => {
    open("/brains", { ...signedIn, "GET /api/brains": [200, { brains: [sample.own] }] });
    expect(
      await screen.findByText("Henüz başka Beyin yok. Eklediğiniz Beyinler burada görünür."),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: sample.own.name })).toBeTruthy();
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
    const again = await screen.findByRole("button", { name: "YENİDEN DENE" });
    expect(screen.getByRole("alert").textContent).toBe("HQ yanıt vermedi.");
    const slow = later();
    replies["GET /api/brains"] = slow.reply;
    await user.click(again);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Yeniden soruluyor."));
    expect(document.activeElement).toBe(again);
    expect(count("GET /api/brains")).toBe(2);
    slow.answer(200, { brains: sample.brains });
    expect(await screen.findByRole("link", { name: /Örnek Enerji/ })).toBeTruthy();
  });

  it("without a network it says you are offline, not an empty page", async () => {
    const { user, replies } = open("/live");
    await heading();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    delete replies["GET /api/brains"];
    await jump(user, "Beyinler");
    expect(await screen.findByText("Çevrimdışısınız.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "YENİDEN DENE" })).toBeTruthy();
    expect(screen.getByRole("banner")).toBeTruthy();
  });
});

describe("one Brain", () => {
  it("a row opens it: name, its frame of a public Brain, its Map, its name in the tab", async () => {
    const { user } = open("/brains");
    await user.click(await screen.findByRole("link", { name: /Örnek Danışmanlık/ }));
    await waitFor(() => expect(h1()).toBe("Örnek Danışmanlık"));
    expect(document.title).toBe("Örnek Danışmanlık · HQ");
    // A company Brain without a phase is drawn as a public Brain: the chip and the public tabs.
    expect(screen.getByText("Dış Beyin")).toBeTruthy();
    expect(
      within(screen.getByRole("navigation", { name: "Beynin sekmeleri" }))
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Harita", "Rapor", "Kaynaklar", "Paylaş"]);
    // The sections are the Map's areas now: the groups panel lists them (map/view.test.tsx).
    expect(await screen.findByRole("list", { name: "Gruplar" })).toBeTruthy();
    // Inside a Brain the row of places marks Beyinler.
    expect(
      within(screen.getByRole("banner"))
        .getByRole("link", { name: "Beyinler" })
        .getAttribute("aria-current"),
    ).toBe("page");
  });

  it("an unknown slug says not found, with a link to Brains that is not marked current", async () => {
    open("/brains/ornek-yok", {
      ...signedIn,
      "GET /api/brains/ornek-yok": [404, { error: "not_found" }],
    });
    await headingIs("Not found");
    const back = within(screen.getByRole("main")).getByRole("link", { name: "BRAINS" });
    expect(back.getAttribute("href")).toBe("/brains");
    expect(back.getAttribute("aria-current")).toBeNull();
  });

  it("an address that cannot be a slug is not found, and the HQ is not asked", async () => {
    const { calls } = open("/brains/a%2Fb");
    await headingIs("Not found");
    // Only what the frame asks on every page: who is there, and the strip's feed. Nothing about a
    // Brain.
    expect(calls.map((c) => c.call).sort()).toEqual(["GET /api/live", "GET /api/me"]);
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
    expect(screen.queryByText("Örnek Danışmanlık")).toBeNull();
    replies["GET /api/brains/ornek-danismanlik"] = [200, sample.brain];
    await user.click(screen.getByRole("button", { name: "YENİDEN DENE" }));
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
    await user.click(await screen.findByRole("button", { name: "YENİ BEYİN" }));
    const dialog = within(await screen.findByRole("dialog", { name: "YENİ BEYİN" }));
    await user.type(dialog.getByRole("textbox", { name: "NAME" }), "Örnek Sigorta");
    await user.type(dialog.getByRole("textbox", { name: "SECTOR" }), " Insurance ");
    return dialog;
  }

  it("makes the Brain, asks for the list again, and opens the Brain", async () => {
    const { user, calls, count } = open("/brains", made);
    const dialog = await fill(user);
    expect(dialog.getByRole("radio", { name: "COMPANY" })).toHaveProperty("checked", true);
    await user.click(dialog.getByRole("button", { name: "Create" }));
    await waitFor(() => expect(h1()).toBe("Örnek Sigorta"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(posts(calls).map((c) => c.body)).toEqual([
      { name: "Örnek Sigorta", kind: "company", sector: "Insurance" },
    ]);
    expect(count("GET /api/brains")).toBe(2);
  });

  it("sends the kind that was chosen, and leaves out an empty sector", async () => {
    const { user, calls } = open("/brains", made);
    await user.click(await screen.findByRole("button", { name: "YENİ BEYİN" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("radio", { name: "SECTOR BRAIN" }));
    await user.type(dialog.getByRole("textbox", { name: "NAME" }), "Örnek Sigorta{Enter}");
    await waitFor(() => expect(posts(calls)).toHaveLength(1));
    expect(posts(calls)[0]?.body).toEqual({ name: "Örnek Sigorta", kind: "sector" });
  });

  it("while it is on its way: one create only, the button says so and keeps the focus, no way out", async () => {
    const slow = later();
    const { user, calls } = open("/brains", { ...made, "POST /api/brains": slow.reply });
    const dialog = await fill(user);
    const create = dialog.getByRole("button", { name: "Create" });
    await user.dblClick(create);
    await user.keyboard("{Enter}");
    expect(create.textContent).toBe("Creating");
    expect(create.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(create);
    await user.keyboard("{Escape}");
    await user.click(dialog.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(posts(calls)).toHaveLength(1);
    slow.answer(201, { brain: sample.created });
    await waitFor(() => expect(h1()).toBe("Örnek Sigorta"));
  });

  it("a person who has walked away is not pulled to the new Brain", async () => {
    const slow = later();
    const { user, router, count } = open("/brains", { ...made, "POST /api/brains": slow.reply });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Create" }));
    await router.navigate({ to: "/live" });
    await screen.findByText("Geçmiş", { selector: "h1" });
    slow.answer(201, { brain: sample.created });
    await new Promise((done) => setTimeout(done, 50));
    expect(router.state.location.pathname).toBe("/live");
    expect(h1()).toBe("Geçmiş");
    // The list is marked old all the same: Brains asks again when they come back.
    expect(count("GET /api/brains")).toBe(1);
    await jump(user, "Beyinler");
    await waitFor(() => expect(count("GET /api/brains")).toBe(2));
  });

  it("says the name is taken next to the name, until the name is changed", async () => {
    const { user } = open("/brains", {
      ...signedIn,
      "POST /api/brains": [409, { error: "slug_taken" }],
    });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Create" }));
    const line = await dialog.findByRole("alert");
    expect(line.textContent).toBe("That name is taken.");
    const name = dialog.getByRole("textbox", { name: "NAME" });
    expect(name.getAttribute("aria-describedby")).toBe(line.id);
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(dialog.getByRole("button", { name: "Create" }).getAttribute("aria-disabled")).toBe(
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
    await user.click(dialog.getByRole("button", { name: "Create" }));
    expect((await dialog.findByRole("alert")).textContent).toBe("The HQ did not answer.");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "YENİ BEYİN" }));
    const again = within(await screen.findByRole("dialog"));
    expect(again.queryByRole("alert")).toBeNull();
    expect(again.getByRole("textbox", { name: "NAME" })).toHaveProperty("value", "");
  });

  it.each([
    [[400, { error: "bad_request" }], "The HQ did not take that. Check the name and the sector."],
    [[500, { error: "boom" }], "The HQ did not answer."],
    [[404, { error: "not_found" }], "The HQ did not answer."],
  ] as const)("a refusal %j says: %s", async (reply, words) => {
    const { user } = open("/brains", { ...signedIn, "POST /api/brains": reply });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Create" }));
    expect((await dialog.findByRole("alert")).textContent).toBe(words);
    expect(dialog.getByRole("textbox", { name: "NAME" })).toHaveProperty("value", "Örnek Sigorta");
  });

  it("a 201 that cannot be read says it was made, and offers Brains instead of a second create", async () => {
    const { user, count } = open("/brains", { ...signedIn, "POST /api/brains": [201, "<html>"] });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Create" }));
    expect((await dialog.findByRole("alert")).textContent).toBe(
      "It was made, but the HQ's answer could not be read.",
    );
    expect(dialog.queryByRole("button", { name: "Create" })).toBeNull();
    await waitFor(() => expect(count("GET /api/brains")).toBe(2));
    await user.click(dialog.getByRole("link", { name: "BRAINS" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(h1()).toBe("Beyinler");
  });

  it("a 401 on create leads to the sign-in screen, not to 'did not answer'", async () => {
    const { user } = open("/brains", {
      ...signedIn,
      "POST /api/brains": [401, { error: "not_signed_in" }],
    });
    const dialog = await fill(user);
    await user.click(dialog.getByRole("button", { name: "Create" }));
    expect(await screen.findByText("E-postanızla giriş yapın.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("The HQ did not answer.")).toBeNull();
  });

  it("asks for a name before it calls the HQ", async () => {
    const { user, calls } = open("/brains");
    await user.click(await screen.findByRole("button", { name: "YENİ BEYİN" }));
    const dialog = within(await screen.findByRole("dialog"));
    await user.type(dialog.getByRole("textbox", { name: "NAME" }), "   ");
    await user.click(dialog.getByRole("button", { name: "Create" }));
    expect((await dialog.findByRole("alert")).textContent).toBe("Give it a name.");
    expect(posts(calls)).toHaveLength(0);
  });
});
