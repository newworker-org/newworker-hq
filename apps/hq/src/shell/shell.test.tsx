import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { open, signedIn } from "../test/open.js";

const heading = () => screen.findByRole("heading", { level: 1 });
const noFrame = () => {
  expect(screen.queryByRole("banner")).toBeNull();
  expect(screen.queryByRole("contentinfo")).toBeNull();
};

describe("signed in or not", () => {
  it("not signed in: one line and a link that loads the page again, no bar and no strip", async () => {
    open("/brains", { "GET /api/me": [401, { error: "not_signed_in" }] });
    expect((await heading()).textContent).toBe("Sign in with your e-mail.");
    expect(screen.getByRole("link", { name: "SIGN IN" }).getAttribute("href")).toBe(
      window.location.pathname + window.location.search,
    );
    noFrame();
  });

  it("not on the list: says so and offers to sign out", async () => {
    const { user, calls } = open("/", {
      "GET /api/me": [403, { error: "not_on_the_list" }],
      "POST /api/sign-out": [204],
    });
    expect((await heading()).textContent).toBe("This address is not on the list.");
    noFrame();
    await user.click(screen.getByRole("button", { name: "SIGN OUT" }));
    expect(calls.map((c) => c.call)).toContain("POST /api/sign-out");
  });

  it("any other failure: says the HQ did not answer, and asks again on request", async () => {
    const { user, replies } = open("/", {});
    expect((await heading()).textContent).toBe("The HQ did not answer.");
    noFrame();
    Object.assign(replies, signedIn);
    await user.click(screen.getByRole("button", { name: "TRY AGAIN" }));
    expect(await screen.findByRole("banner")).toBeTruthy();
  });

  it("a reply that does not fit the contract is a failure, not a page", async () => {
    open("/", { ...signedIn, "GET /api/me": [200, { person: { name: "Örnek Kişi" } }] });
    expect((await heading()).textContent).toBe("The HQ did not answer.");
    expect(screen.queryByText("Örnek Kişi")).toBeNull();
  });

  it("signing out from the menu ends the session and shows the sign-in screen", async () => {
    const { user, replies } = open("/queue");
    await user.click(await screen.findByRole("button", { name: sample.me.person.name }));
    Object.assign(replies, {
      "POST /api/sign-out": [204],
      "GET /api/me": [401, { error: "not_signed_in" }],
    });
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    expect(await screen.findByText("Sign in with your e-mail.")).toBeTruthy();
    noFrame();
  });
});

describe("the frame", () => {
  const places = [
    ["/", "HQ, home", "Örnek Şirket"],
    ["/brains", "BRAINS", "Brains"],
    ["/live", "LIVE", "Live"],
    ["/agents", "AGENTS", "Agents"],
    ["/queue", "QUEUE", "Queue"],
    ["/rules", "RULES", "Rules"],
  ] as const;

  it.each(places)(
    "%s: one heading, and its place is the current one",
    async (address, link, title) => {
      open(address);
      expect((await heading()).textContent).toBe(title);
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      const bar = within(screen.getByRole("banner"));
      const current = bar.getAllByRole("link").filter((a) => a.getAttribute("aria-current"));
      expect(current.map((a) => a.getAttribute("aria-label") ?? a.textContent)).toEqual([link]);
      expect(bar.getByRole("navigation", { name: "Places" })).toBeTruthy();
      expect(screen.getByRole("main")).toBeTruthy();
    },
  );

  it("an empty place says so in one line", async () => {
    open("/queue");
    expect(await screen.findByText("Nothing needs you.")).toBeTruthy();
  });

  it("the strip says all idle and draws no worker squares", async () => {
    open("/live");
    const strip = within(await screen.findByRole("contentinfo"));
    expect(strip.getByText("All idle")).toBeTruthy();
    expect(strip.queryByRole("list")).toBeNull();
  });

  it("Home is our own Brain, with its counts", async () => {
    open("/");
    expect((await heading()).textContent).toBe("Örnek Şirket");
    expect(screen.getByText("12", { selector: "b" }).parentElement?.textContent).toBe("12 claims");
    expect(screen.getByText("3", { selector: "b" }).parentElement?.textContent).toBe("3 gaps");
  });

  it("an address that is no place says not found, with a way back", async () => {
    open("/nowhere");
    expect((await heading()).textContent).toBe("Not found");
    expect(within(screen.getByRole("main")).getByRole("link", { name: "BRAINS" })).toBeTruthy();
  });

  it("a session that ends while the page is open leads to the sign-in screen", async () => {
    const { user, replies } = open("/live");
    await heading();
    Object.assign(replies, {
      "GET /api/me": [401, { error: "not_signed_in" }],
      "GET /api/brains": [401, { error: "not_signed_in" }],
    });
    await user.click(screen.getByRole("link", { name: "BRAINS" }));
    expect(await screen.findByText("Sign in with your e-mail.")).toBeTruthy();
  });
});
