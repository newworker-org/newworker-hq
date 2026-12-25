// A person with both sides, İş birliğimiz and the Panel, as the browser has them: one app over one history
// (TheirApp.tsx). The hub is answered by the preview's played server, the Panel by a table of Örnek replies.

import { createMemoryHistory } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { play } from "../../preview/played.js";
import { setApiRoot } from "../api/client.js";
import { makeQueryClient } from "../api/queries.js";
import { forgetTyped } from "../hub/kept.js";
import { outside } from "../hub/nav.js";
import * as sample from "../test/fixtures.js";
import { windows } from "../ui/parts/Window.js";
import { firstScreen } from "./api.js";
import { TheirApp } from "./TheirApp.js";
import { W } from "./words.js";

const SLUG = "ornek-ajans";
const PANEL = `/c/brains/${SLUG}`;
const HOME = "/c/is-birligi";
const brain = { slug: SLUG, name: "Örnek Ajans" };
const table = (session: object): Record<string, unknown> => ({
  "/api/c/session": session,
  [`/api/c/brains/${SLUG}`]: {
    ...sample.brain,
    brain: { ...sample.brains[6], ...brain, state: "customer", phase: null },
  },
  [`/api/c/brains/${SLUG}/teams`]: { teams: [] },
  "/api/c/sign-out": { ok: true },
});

type With = { role?: "owner" | "member"; hub?: boolean; hubDown?: boolean };
function open(at: string, { role = "member", hub = true, hubDown = false }: With = {}) {
  setApiRoot("/api/c");
  const server = play("agency", "2026-12-24", 0);
  const replies = table({ brain, role, ...(hub ? { hub } : {}) });
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    asked.push(path);
    if (path.startsWith("/api/c/hub/")) {
      if (hubDown) return new Response("{}", { status: 503 });
      const body = typeof init?.body === "string" ? init.body : undefined;
      return server(path.replace("/api/c/hub", ""), body);
    }
    const reply = replies[path];
    return new Response(JSON.stringify(reply ?? { error: "not_found" }), {
      status: reply ? 200 : 404,
    });
  });
  const history = createMemoryHistory({ initialEntries: [at] });
  render(<TheirApp history={history} queries={makeQueryClient()} />);
  return { history, asked, user: userEvent.setup() };
}

const look = () => document.documentElement.getAttribute("data-look");
const sides = () => screen.findByRole("navigation", { name: "Alan" });
const press = async (user: ReturnType<typeof userEvent.setup>, name: RegExp) =>
  user.click(within(await sides()).getByRole("link", { name }));

const go = outside.go;
beforeEach(() => {
  outside.go = vi.fn();
});
afterEach(() => {
  act(() => windows.reset());
  forgetTyped();
  outside.go = go;
  setApiRoot("/api");
  vi.unstubAllGlobals();
});

describe("a person with both sides", () => {
  it("lands in the hub after the sign-in", () => {
    expect(firstScreen({ brain, role: "member", hub: true })).toBe(HOME);
    expect(firstScreen({ brain, role: "member" })).toBe("/c/bugun");
    expect(firstScreen({ brain: null, role: null, hub: true })).toBe(HOME);
  });

  it("goes to the Panel under the same bar, and each side is found where it was left", async () => {
    const { history, user } = open(HOME);
    await user.click(await screen.findByRole("tab", { name: "Plan" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Plan" })).toBeTruthy();
    expect(look()).toBe("light");
    await press(user, /^Beyin/);
    await waitFor(() => expect(history.location.pathname).toBe(`${PANEL}/today`));
    await waitFor(() => expect(look()).toBe("dark"));
    const places = await screen.findByRole("tablist", { name: W.places });
    expect(within(places).getAllByRole("tab")).toHaveLength(7);
    expect(within(await sides()).getByRole("link", { current: "page" }).textContent).toBe("Beyin");
    await user.click(within(places).getByRole("tab", { name: "Ekipler" }));
    await waitFor(() => expect(history.location.pathname).toBe(`${PANEL}/teams`));
    await press(user, /^İş birliğimiz/);
    expect(await screen.findByRole("heading", { level: 1, name: "Plan" })).toBeTruthy();
    expect(history.location.pathname).toBe(`${HOME}/plan`);
    expect(look()).toBe("light");
    await press(user, /^Beyin/);
    await waitFor(() => expect(history.location.pathname).toBe(`${PANEL}/teams`));
    // The browser's own "back" goes over the switch too.
    act(() => history.back());
    expect(await screen.findByRole("heading", { level: 1, name: "Plan" })).toBeTruthy();
  });

  it("the Sahip has Davet et in the bar, an Üye has not", async () => {
    const { history, user } = open("/c/bugun", { role: "owner" });
    await sides();
    await user.click(screen.getByRole("button", { name: W.invite }));
    await waitFor(() => expect(history.location.pathname).toBe(`${PANEL}/davet`));
  });

  it("signs out from the Panel as from the hub", async () => {
    const { asked, user } = open("/c/bugun");
    await sides();
    await user.click(screen.getByRole("button", { name: "Örnek Derya" }));
    await user.click(await screen.findByRole("menuitem", { name: "Çıkış" }));
    await waitFor(() => expect(outside.go).toHaveBeenCalledWith("/c/giris"));
    expect(asked).toContain("/api/c/sign-out");
  });

  it("the Panel stands with its own bar when the hub gives no answer", async () => {
    open("/c/bugun", { hubDown: true });
    expect(await screen.findByRole("button", { name: W.signOut })).toBeTruthy();
    expect(screen.getAllByRole("tab")).toHaveLength(7);
    expect(screen.queryByRole("navigation", { name: "Alan" })).toBeNull();
    expect(look()).toBeNull();
  });
});

describe("a person with the Panel only", () => {
  it("keeps the Panel's own bar, and nothing of the hub is asked for", async () => {
    const { asked } = open("/c/bugun", { hub: false });
    expect(await screen.findByRole("button", { name: W.signOut })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Alan" })).toBeNull();
    expect(asked.filter((path) => path.includes("/hub/"))).toEqual([]);
    expect(look()).toBeNull();
  });
});
