// Opens the whole app at an address, with fetch answered from a table of invented replies.

import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, vi } from "vitest";
import { App } from "../App.js";
import { makeQueryClient } from "../api/queries.js";
import { makeRouter } from "../router.js";
import * as sample from "./fixtures.js";

/** A status and a body, or a function for anything else (a slow answer, a redirect). */
export type Reply = readonly [status: number, body?: unknown] | ((init?: RequestInit) => unknown);
/** "GET /api/me" and the like. A call that is not in the table fails like a dead network. */
export type Replies = Record<string, Reply>;

export const signedIn: Replies = {
  "GET /api/me": [200, sample.me],
  "GET /api/month": [200, sample.month],
  // Live with nothing running: the first ask, and every ask after it.
  "GET /api/live": [200, { steps: [], cursor: "0", reset: false }],
  "GET /api/live?after=0": [200, { steps: [], cursor: "0", reset: false }],
  "GET /api/brains": [200, { brains: sample.brains }],
  "GET /api/brains/ornek-danismanlik": [200, sample.brain],
  "GET /api/brains/ornek-sirket": [200, { ...sample.brain, brain: sample.own }],
  // R3.2: the plan line's read, for a new company and for the sample Brains.
  "GET /api/research/plan": [200, sample.researchPlan],
  "GET /api/research/plan?brain=ornek-danismanlik": [200, sample.researchPlan],
  "GET /api/research/plan?brain=ornek-sigorta": [200, sample.researchPlan],
};

/** Our own Brain's Map: a Brain like any other since the two levels (designs/work-area.md part 11a). */
export const OWN = "/brains/ornek-sirket";

const respond = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

/** Never answers. It gives up only when the client's time limit stops the call. */
export const hang: Reply = (init) =>
  new Promise((_, reject) => {
    init?.signal?.addEventListener("abort", () =>
      reject(new DOMException("stopped", "AbortError")),
    );
  });

/** What fetch gives for a redirect that is not followed: Cloudflare sending the page to its sign-in. */
export const redirect: Reply = () => ({
  type: "opaqueredirect",
  status: 0,
  ok: false,
  json: () => Promise.reject(),
});

/** An answer that comes when the test says so. */
export function later() {
  let answer: (status: number, body?: unknown) => void = () => {};
  const waiting = new Promise<Response>((done) => {
    answer = (status, body) => done(respond(status, body));
  });
  return { reply: (() => waiting) as Reply, answer };
}

export function answerWith(replies: Replies) {
  const calls: { call: string; body: unknown }[] = [];
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const call = `${init?.method ?? "GET"} ${path}`;
    // A form or a part of an upload is kept as it is; any other body is JSON.
    const body =
      init?.body instanceof FormData || init?.body instanceof Blob
        ? init.body
        : init?.body
          ? JSON.parse(String(init.body))
          : undefined;
    calls.push({ call, body });
    const reply = replies[call];
    if (!reply) throw new TypeError("Failed to fetch");
    return typeof reply === "function" ? reply(init) : respond(...reply);
  });
  vi.stubGlobal("fetch", fetch);
  /** How often a call was made. */
  const count = (call: string) => calls.filter((c) => c.call === call).length;
  return { calls, count, fetch, replies };
}

export function open(address: string, replies: Replies = signedIn) {
  const server = answerWith({ ...replies });
  const router = makeRouter(createMemoryHistory({ initialEntries: [address] }));
  const queries = makeQueryClient();
  render(<App router={router} queries={queries} />);
  return { ...server, router, queries, user: userEvent.setup() };
}

export const heading = () => screen.findByRole("heading", { level: 1 });
/** Waits until the page's one heading says this. A page has a heading while it waits, too. */
export const headingIs = (text: string) =>
  waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(text));

/** Every text the page showed from now on, however briefly. */
export function everShown() {
  const seen: string[] = [];
  const watch = new MutationObserver(() => seen.push(document.body.textContent ?? ""));
  watch.observe(document.body, { childList: true, subtree: true, characterData: true });
  return (text: string) => {
    seen.push(document.body.textContent ?? "");
    return seen.some((shown) => shown.includes(text));
  };
}

/** Opens "Git" as a person does: press its button. The field is there at once. */
export async function openGit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /^Git/ }));
  return screen.findByRole("combobox", { name: "Git" });
}

/** Goes to a place by its name in "Git": open it, pick the name. */
export async function jump(user: ReturnType<typeof userEvent.setup>, name: string) {
  await openGit(user);
  await user.click(await screen.findByRole("option", { name: new RegExp(`^${name}`) }));
}

/** The bar's one scope switch, at any level. */
export const scopeSwitch = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>("header [data-part=scope-button]");
  if (!el) throw new Error("no scope switch in the bar");
  return el;
};

/** Opens the Brain window the way a person does: the switch, then its first row, Şirket kartı. */
export async function openCard(user: ReturnType<typeof userEvent.setup>) {
  await user.click(scopeSwitch());
  await user.click(await screen.findByRole("option", { name: /Şirket kartı/ }));
}
