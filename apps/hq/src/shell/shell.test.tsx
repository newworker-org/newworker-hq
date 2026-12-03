import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import {
  everShown,
  hang,
  heading,
  headingIs,
  later,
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
    await headingIs("Sign in with your e-mail.");
    // The address the person is at, not the top of the HQ. A plain link: the browser loads it whole.
    expect(screen.getByRole("link", { name: "SIGN IN" }).getAttribute("href")).toBe("/brains?x=1");
    expect(document.title).toBe("HQ");
    noFrame();
  });

  it.each([
    ["a 401 with another body", [401, "<html>"]],
    ["a redirect to another site", redirect],
  ] as const)("%s is not signed in too", async (_, reply) => {
    open("/", { "GET /api/me": reply });
    await headingIs("Sign in with your e-mail.");
  });

  it("not on the list: says so, and sign out leads to the sign-in screen", async () => {
    const { user, count } = open("/", {
      "GET /api/me": [403, { error: "not_on_the_list" }],
      ...signOutTo(null),
    });
    await headingIs("This address is not on the list.");
    noFrame();
    await user.click(screen.getByRole("button", { name: "SIGN OUT" }));
    expect(await screen.findByText("Sign in with your e-mail.")).toBeTruthy();
    expect(count("POST /api/sign-out")).toBe(1);
  });

  it("not on the list: a sign out that fails says so", async () => {
    const { user } = open("/", { "GET /api/me": [403, { error: "not_on_the_list" }] });
    await user.click(await screen.findByRole("button", { name: "SIGN OUT" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Sign out did not work.");
    await headingIs("This address is not on the list.");
  });

  it("while it waits for the first answer: nothing, then one quiet line", async () => {
    open("/", { "GET /api/me": hang });
    expect(document.body.textContent).toBe("");
    expect((await screen.findByRole("status")).textContent).toBe("");
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Loading."));
    noFrame();
  });

  it("any other failure: says so, and Try again stays put with the focus while it asks again", async () => {
    const { user, replies, count } = open("/", {});
    await headingIs("The HQ did not answer.");
    noFrame();
    const slow = later();
    Object.assign(replies, signedIn, { "GET /api/me": slow.reply });
    const again = screen.getByRole("button", { name: "TRY AGAIN" });
    await user.click(again);
    await headingIs("Asking again.");
    expect(screen.getByRole("button", { name: "TRY AGAIN" })).toBe(again);
    expect(document.activeElement).toBe(again);
    await user.click(again);
    expect(count("GET /api/me")).toBe(2);
    slow.answer(200, sample.me);
    expect(await screen.findByRole("banner")).toBeTruthy();
  });

  it("without a network: says you are offline", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    open("/brains", {});
    await headingIs("You are offline.");
  });

  it("a reply that does not fit the contract is a failure, not a page", async () => {
    open("/", { ...signedIn, "GET /api/me": [200, { person: { name: "Örnek Kişi" } }] });
    await headingIs("The HQ did not answer.");
    expect(screen.queryByText("Örnek Kişi")).toBeNull();
  });
});

describe("signing out from the menu", () => {
  const pressSignOut = async (user: ReturnType<typeof open>["user"]) => {
    await user.click(await screen.findByRole("button", { name: sample.me.person.name }));
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));
  };

  it("without a next address: the sign-in screen, and /api/me is not asked again", async () => {
    const { user, count } = open("/brains", { ...signedIn, ...signOutTo(null) });
    await pressSignOut(user);
    expect(await screen.findByText("Sign in with your e-mail.")).toBeTruthy();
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
    await headingIs("Brains");
    await pressSignOut(user);
    expect((await screen.findByRole("alert")).textContent).toBe("Sign out did not work.");
    expect(screen.getByRole("banner")).toBeTruthy();
    await headingIs("Brains");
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
    ["/", "HQ, home", "Örnek Şirket", "Home · HQ"],
    ["/?x=1", "HQ, home", "Örnek Şirket", "Home · HQ"],
    ["/brains", "BRAINS", "Brains", "Brains · HQ"],
    ["/brains/", "BRAINS", "Brains", "Brains · HQ"],
    ["/live", "LIVE", "Live", "Live · HQ"],
  ] as const;

  it.each(places)(
    "%s: one heading, its place is the current one, its name is in the tab",
    async (address, link, title, tab) => {
      open(address);
      await waitFor(() =>
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title),
      );
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      const bar = within(screen.getByRole("banner"));
      const current = bar.getAllByRole("link").filter((a) => a.getAttribute("aria-current"));
      expect(current.map((a) => a.getAttribute("aria-label") ?? a.textContent)).toEqual([link]);
      expect(bar.getByRole("navigation", { name: "Places" })).toBeTruthy();
      expect(screen.getByRole("main")).toBeTruthy();
      expect(document.title).toBe(tab);
    },
  );

  it.each(["/nowhere", "/BRAINS", "/live/extra"])(
    "%s is no place: not found, no current mark, a way back",
    async (address) => {
      open(address);
      await headingIs("Not found");
      expect(document.title).toBe("Not found · HQ");
      const marked = screen.getAllByRole("link").filter((a) => a.getAttribute("aria-current"));
      expect(marked.map((a) => a.textContent)).toEqual(address === "/live/extra" ? ["LIVE"] : []);
      const back = within(screen.getByRole("main")).getByRole("link", { name: "BRAINS" });
      expect(back.getAttribute("href")).toBe("/brains");
    },
  );

  it("the menu shows the two places that remain, and no others", async () => {
    open("/brains");
    const bar = within(await screen.findByRole("banner"));
    const places = within(bar.getByRole("navigation", { name: "Places" }));
    expect(places.getAllByRole("link").map((a) => a.textContent)).toEqual(["BRAINS", "LIVE"]);
  });

  it.each(["/agents", "/queue", "/rules", "/brains/ornek-yok/report"])(
    "%s is no place any more",
    async (address) => {
      open(address);
      await headingIs("Not found");
    },
  );

  it("the strip says all idle and draws no worker squares", async () => {
    open("/live");
    const strip = within(await screen.findByRole("contentinfo"));
    expect(strip.getByText("All idle")).toBeTruthy();
    expect(strip.queryByRole("list")).toBeNull();
  });

  it("after a move the focus is on the heading, also when the heading comes later", async () => {
    const slow = later();
    const { user } = open("/live", {
      ...signedIn,
      "GET /api/brains/ornek-danismanlik": slow.reply,
    });
    expect(await heading()).not.toBe(document.activeElement);
    await user.click(screen.getByRole("link", { name: "BRAINS" }));
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Brains"));
    expect(document.activeElement?.tagName).toBe("H1");
    await user.click(await screen.findByRole("link", { name: "Örnek Danışmanlık" }));
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Brain"));
    slow.answer(200, sample.brain);
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Örnek Danışmanlık"));
    expect(document.activeElement?.tagName).toBe("H1");
  });
});

describe("Home", () => {
  it("is our own Brain, with its counts", async () => {
    open("/");
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Örnek Şirket"),
    );
    expect(screen.getByText("12", { selector: "b" }).parentElement?.textContent).toBe("12 claims");
    expect(screen.getByText("3", { selector: "b" }).parentElement?.textContent).toBe("3 gaps");
  });

  it("says so when our own Brain is not there", async () => {
    const others = sample.brains.filter((b) => b.kind !== "own");
    open("/", { ...signedIn, "GET /api/brains": [200, { brains: others }] });
    expect(await screen.findByText("Our own Brain is not here yet.")).toBeTruthy();
    await headingIs("Home");
  });

  it("has its heading while it waits, and Try again asks again", async () => {
    const { user, replies, count } = open("/", { ...signedIn, "GET /api/brains": [500, "no"] });
    expect(await screen.findByText("The HQ did not answer.")).toBeTruthy();
    await headingIs("Home");
    replies["GET /api/brains"] = [200, { brains: sample.brains }];
    await user.click(screen.getByRole("button", { name: "TRY AGAIN" }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Örnek Şirket"),
    );
    expect(count("GET /api/brains")).toBe(2);
  });
});

describe("a session that ends, and an HQ that stops answering, while a page is open", () => {
  it("a page's call answered 401: the sign-in screen at once, never 'did not answer'", async () => {
    const { user, replies, count } = open("/live");
    await heading();
    replies["GET /api/brains"] = [401, { error: "not_signed_in" }];
    const shown = everShown();
    await user.click(screen.getByRole("link", { name: "BRAINS" }));
    expect(await screen.findByText("Sign in with your e-mail.")).toBeTruthy();
    expect(shown("The HQ did not answer.")).toBe(false);
    // The 401 is believed as it is: /api/me is not asked a second time.
    expect(count("GET /api/me")).toBe(1);
    noFrame();
  });

  it("/api/me fails later: the frame and what the person typed stay", async () => {
    const { user, replies, queries, count } = open("/brains");
    await user.click(await screen.findByRole("button", { name: "NEW BRAIN" }));
    await user.type(await screen.findByRole("textbox", { name: "NAME" }), "Örnek Sigorta");
    replies["GET /api/me"] = [500, "no"];
    await queries.invalidateQueries({ queryKey: ["me"] });
    expect(count("GET /api/me")).toBe(2);
    expect(screen.getByRole("textbox", { name: "NAME" })).toHaveProperty("value", "Örnek Sigorta");
    expect(screen.getByRole("banner", { hidden: true })).toBeTruthy();
  });

  it("/api/me says later that the person is off the list: that screen", async () => {
    const { replies, queries } = open("/brains");
    await screen.findByRole("table");
    replies["GET /api/me"] = [403, { error: "not_on_the_list" }];
    await queries.invalidateQueries({ queryKey: ["me"] });
    await headingIs("This address is not on the list.");
    noFrame();
  });
});
