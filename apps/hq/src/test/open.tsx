// Opens the whole app at an address, with fetch answered from a table of invented replies.

import { createMemoryHistory } from "@tanstack/react-router";
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { App } from "../App.js";
import { makeQueryClient } from "../api/queries.js";
import { makeRouter } from "../router.js";
import * as sample from "./fixtures.js";

/** "GET /api/me" and the like, each with a status and a body. A missing call fails like a dead network. */
export type Replies = Record<string, [status: number, body?: unknown]>;

export const signedIn: Replies = {
  "GET /api/me": [200, sample.me],
  "GET /api/brains": [200, { brains: sample.brains }],
  "GET /api/brains/ornek-danismanlik": [200, sample.brain],
};

export function answerWith(replies: Replies) {
  const calls: { call: string; body: unknown }[] = [];
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    const call = `${init?.method ?? "GET"} ${path}`;
    calls.push({ call, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const reply = replies[call];
    if (!reply) throw new TypeError("Failed to fetch");
    const [status, body] = reply;
    return new Response(body === undefined ? null : JSON.stringify(body), { status });
  });
  vi.stubGlobal("fetch", fetch);
  return { calls, fetch, replies };
}

export function open(address: string, replies: Replies = signedIn) {
  const server = answerWith({ ...replies });
  const router = makeRouter(createMemoryHistory({ initialEntries: [address] }));
  render(<App router={router} queries={makeQueryClient()} />);
  return { ...server, router, user: userEvent.setup() };
}
