// Task C2.3: the customer's frame under /c, with fetch answered by a table of Örnek replies. Their one Brain and
// nothing of ours: no house, no picker, no search, no Ekle, no Sor field on Bugün (Sor is its own tab, C2.4); seven tabs; the Sahip's Davet et, and none
// for an Üye.

import type { BrainCard, MapReply } from "@hq/contracts";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setApiRoot } from "../api/client.js";
import { makeQueryClient } from "../api/queries.js";
import { INVITE } from "../places/Invite.js";
import { PEOPLE_WORDS } from "../places/PeopleList.js";
import { TODAY } from "../places/TheirToday.js";
import * as sample from "../test/fixtures.js";
import { answerWith, type Replies } from "../test/open.js";
import { CustomerApp } from "./Frame.js";
import { makeCustomerRouter } from "./routes.js";
import { W } from "./words.js";

const SLUG = "ornek-yapi";
const card = { ...(sample.brains[6] as BrainCard), state: "customer", phase: null } as BrainCard;
const at = (role: "owner" | "member", more: Replies = {}): Replies => ({
  "GET /api/c/session": [200, { brain: { slug: SLUG, name: "Örnek Yapı" }, role }],
  [`GET /api/c/brains/${SLUG}`]: [200, { ...sample.brain, brain: card }],
  [`GET /api/c/brains/${SLUG}/package`]: [
    200,
    {
      package: {
        id: "00000000-0000-4000-8000-000000000038",
        month_usd: null,
        per_team_usd: null,
        ask_reserve_usd: null,
        storage_bytes: 50_000_000_000,
        seats: 3,
        teams: null,
        rounds: null,
        starts_on: "2026-12-01",
        ends_on: null,
        paper: null,
        created_by: null,
        created_at: "2026-12-01T09:00:00+03:00",
      },
      storage_bytes: 50_000_000_000,
      month: "2026-12-01",
      lifts: [],
    },
  ],
  [`GET /api/c/brains/${SLUG}/storage`]: [
    200,
    { used_bytes: 0, allowance_bytes: 50_000_000_000, level: "ok" },
  ],
  [`GET /api/c/brains/${SLUG}/teams`]: [200, { teams: [] }],
  "POST /api/c/sign-out": [200, { ok: true }],
  ...more,
});

/** Their Brain on the first day: nothing read yet. Development and tests read an invented full Map otherwise. */
const EMPTY: MapReply = {
  brain: { slug: SLUG, name: "Örnek Yapı", kind: "company", phase: null },
  sections: [],
  things: [],
  ties: [],
  holes: [],
  total: { claims: 0, ties: 0, holes: 0 },
};

function openFrame(address: string, replies: Replies, firstDay = false) {
  const server = answerWith(replies);
  const router = makeCustomerRouter(createMemoryHistory({ initialEntries: [address] }));
  const queries = makeQueryClient();
  if (firstDay) queries.setQueryData(["brains", SLUG, "map"], EMPTY);
  render(<CustomerApp router={router} queries={queries} />);
  return { ...server, router, user: userEvent.setup() };
}

beforeAll(() => setApiRoot("/api/c"));
afterAll(() => setApiRoot("/api"));
afterEach(() => vi.unstubAllGlobals());

const tabNames = () =>
  screen.getAllByRole("tab").map((a) => [a.textContent, a.getAttribute("href")]);

describe("their frame", () => {
  it("names their one Brain and shows seven tabs, all under /c, and nothing of ours", async () => {
    const { calls } = openFrame("/c/bugun", at("member"), true);
    await waitFor(() => expect(screen.getByText("Örnek Yapı")).toBeTruthy());
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(7));
    expect(tabNames()).toEqual([
      ["Bugün", `/c/brains/${SLUG}/today`],
      ["Beyin", `/c/brains/${SLUG}`],
      ["Sor", `/c/brains/${SLUG}/sor`],
      ["Ekipler", `/c/brains/${SLUG}/teams`],
      ["Geçmiş", `/c/brains/${SLUG}/live`],
      ["Kurallar", `/c/brains/${SLUG}/rules`],
      ["Raporlar", `/c/brains/${SLUG}/reports`],
    ]);
    expect(screen.getByText(W.member)).toBeTruthy();
    // No house, no picker list, no search or command bar, no Ekle, no Sor field, no strip.
    for (const name of [/^Git/, /^Ekle/, /^Sor/, /HQ/])
      expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    for (const a of document.querySelectorAll("a[href]"))
      expect(a.getAttribute("href")?.startsWith("/c/")).toBe(true);
    // Every call goes to their own door's path, never to ours.
    expect(calls.every((c) => c.call.split(" ")[1]?.startsWith("/api/c/"))).toBe(true);
  });

  it("an Üye has no Davet et, and the invitation place is not there for them", async () => {
    openFrame(`/c/brains/${SLUG}/davet`, at("member"));
    expect(await screen.findByText("Bu adreste bir sayfa yok.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: W.invite })).toBeNull();
    expect(screen.queryByRole("heading", { name: INVITE.title })).toBeNull();
  });

  it("another Brain's address goes to their own Bugün", async () => {
    const { router } = openFrame("/c/brains/ornek-enerji/rules", at("member"));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/brains/${SLUG}/today`));
  });

  it("the first screen is the next step: an Üye reads the rules while the Brain is made", async () => {
    openFrame(`/c/brains/${SLUG}/today`, at("member"), true);
    expect(await screen.findByText(TODAY.waitHead)).toBeTruthy();
    expect(screen.getByRole("button", { name: TODAY.waitGo })).toBeTruthy();
    // The package as a share used, never money.
    expect(await screen.findByText("Depolama: 0 B / 50 GB · %0 dolu")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/\$|USD|TL/);
  });

  it("a session that ended goes back to the sign-in with one line", async () => {
    openFrame("/c/bugun", { "GET /api/c/session": [401, { error: "not_signed_in" }] });
    expect(await screen.findByText(W.ended)).toBeTruthy();
    expect(screen.getByLabelText(W.email)).toBeTruthy();
  });

  it("Çıkış signs them out", async () => {
    const { user, count } = openFrame("/c/bugun", at("member"));
    await user.click(await screen.findByRole("button", { name: W.signOut }));
    await waitFor(() => expect(count("POST /api/c/sign-out")).toBe(1));
  });

  it("Çıkış that failed: the frame stays, says so, and the next press tries again", async () => {
    const { user, count } = openFrame(
      "/c/bugun",
      at("member", { "POST /api/c/sign-out": [500, { error: "failed" }] }),
    );
    const out = await screen.findByRole("button", { name: W.signOut });
    await user.click(out);
    expect(await screen.findByText(W.notSignedOut)).toBeTruthy();
    expect(screen.getAllByRole("tab")).toHaveLength(7);
    await user.click(out);
    await waitFor(() => expect(count("POST /api/c/sign-out")).toBe(2));
  });
});

/** Their Brain's people, as the service keeps them: the Sahip, then each invitation, real or held alike. */
function crew(seats: number | null, invited: string[] = []) {
  const reply = () => [
    200,
    {
      seats,
      people: [
        {
          name: "Örnek Ayşe",
          email: "ornek-ayse@ornek.example",
          role: "owner",
          state: "joined",
          expires_at: null,
        },
        ...invited.map((email) => ({
          name: null,
          email,
          role: "member",
          state: "invited",
          expires_at: new Date(Date.now() + 7 * 86_400_000 - 60_000).toISOString(),
        })),
      ],
    },
  ];
  return {
    "GET /api/c/people": () => new Response(JSON.stringify(reply()[1]), { status: 200 }),
    "POST /api/c/invitations": (init?: RequestInit) => {
      const { email } = JSON.parse(String(init?.body)) as { email: string };
      if (seats !== null && invited.length + 1 >= seats)
        return new Response(JSON.stringify({ error: "no_seat", seats }), { status: 409 });
      // An address of ours or another Brain's member is held: listed like any other (0066).
      if (!invited.includes(email)) invited.push(email);
      return new Response(JSON.stringify({ ok: true }), { status: 201 });
    },
  } satisfies Replies;
}

describe("the Sahip's invitations", () => {
  it("the first step for a Sahip is to invite the team, with the seats left; Davet et opens the place", async () => {
    const { user, router } = openFrame(`/c/brains/${SLUG}/today`, at("owner", crew(5)), true);
    expect(await screen.findByText(TODAY.inviteHead)).toBeTruthy();
    expect(await screen.findByText(/^4 iş arkadaşınızı daha/)).toBeTruthy();
    // The step's own button and the bar's say the same; the bar's is the one on every page.
    const bar = document.querySelector("header") as HTMLElement;
    await user.click(within(bar).getByRole("button", { name: W.invite }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/brains/${SLUG}/davet`));
    expect(await screen.findByRole("heading", { name: INVITE.title })).toBeTruthy();
    expect(await screen.findByText("1 / 5 kişi")).toBeTruthy();
    expect(screen.getByText(INVITE.left(4))).toBeTruthy();
  });

  it("lists every invitation alike, says the same line for every address, and never whether a mail went", async () => {
    const { user, calls } = openFrame(`/c/brains/${SLUG}/davet`, at("owner", crew(5)));
    for (const email of ["ornek-ali@ornek.example", "ornek-kurucu@ornek.example"]) {
      await user.type(await screen.findByLabelText(INVITE.email), email);
      await user.click(screen.getByRole("button", { name: INVITE.send }));
      expect(await screen.findByText(INVITE.sent)).toBeTruthy();
      expect(await screen.findByText(email)).toBeTruthy();
    }
    await screen.findByText("3 / 5 kişi");
    expect(screen.getAllByText(PEOPLE_WORDS.invited(7))).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/e-posta gitti|gönderildi|gitmedi/);
    expect(calls.filter((c) => c.call === "POST /api/c/invitations").map((c) => c.body)).toEqual([
      { email: "ornek-ali@ornek.example" },
      { email: "ornek-kurucu@ornek.example" },
    ]);
  });

  it("when every seat is taken, one plain line and no form", async () => {
    openFrame(
      `/c/brains/${SLUG}/davet`,
      at("owner", crew(3, ["ornek-ali@ornek.example", "ornek-veli@ornek.example"])),
    );
    expect(await screen.findByText(INVITE.full(3))).toBeTruthy();
    expect(screen.getByText("3 / 3 kişi")).toBeTruthy();
    expect(screen.queryByLabelText(INVITE.email)).toBeNull();
  });

  it("the invitation that takes the last seat leaves only the full line", async () => {
    const { user } = openFrame(
      `/c/brains/${SLUG}/davet`,
      at("owner", crew(3, ["ornek-ali@ornek.example"])),
    );
    await user.type(await screen.findByLabelText(INVITE.email), "ornek-son@ornek.example");
    await user.click(screen.getByRole("button", { name: INVITE.send }));
    expect(await screen.findByText(INVITE.full(3))).toBeTruthy();
    expect(screen.queryByText(INVITE.sent)).toBeNull();
    expect(screen.queryByLabelText(INVITE.email)).toBeNull();
  });

  it("a person past the seats, if the form was open, is refused by the service with one plain line", async () => {
    const { user } = openFrame(
      `/c/brains/${SLUG}/davet`,
      at("owner", {
        ...crew(3, ["ornek-ali@ornek.example"]),
        "POST /api/c/invitations": [409, { error: "no_seat", seats: 3 }],
      }),
    );
    await user.type(await screen.findByLabelText(INVITE.email), "ornek-altinci@ornek.example");
    await user.click(screen.getByRole("button", { name: INVITE.send }));
    expect((await screen.findByRole("alert")).textContent).toBe(INVITE.full(3));
  });
});

describe("no text field can be opened in their frame", () => {
  it("has no side handle, and , / ? and g jumps do nothing", async () => {
    const { user, router } = openFrame(`/c/brains/${SLUG}/rules`, at("member"));
    await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(7));
    expect(screen.queryByRole("button", { name: "Yan paneli aç" })).toBeNull();
    for (const keys of [",", "/", "?", "gb", "gt"]) {
      await user.keyboard(keys);
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(screen.queryByRole("combobox")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
    }
    expect(router.state.location.pathname).toBe(`/brains/${SLUG}/rules`);
    expect(screen.queryByText("Bu adreste bir sayfa yok.")).toBeNull();
  });
});

describe("their Raporlar (P.2 cards)", () => {
  it("shows their reports as cards with no button to ask for one, and a card's own page stays under /c", async () => {
    const id = "00000000-0000-4000-8000-0000000000a1";
    const { user, router } = openFrame(
      `/c/brains/${SLUG}/reports`,
      at("member", {
        [`GET /api/c/brains/${SLUG}/reports`]: [
          200,
          {
            made: "files",
            reports: [
              {
                id,
                number: 1,
                kind: "first",
                written_at: "2026-12-09T09:00:00+03:00",
                title: "Örnek Yapı ilk okuma",
                frozen: false,
                pdf: null,
                printing: false,
                topic: null,
                headline: null,
              },
            ],
          },
        ],
      }),
    );
    const list = await screen.findByRole("list", { name: "Raporlar" });
    expect(within(list).getByText("Örnek Yapı ilk okuma")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Rapor hazırla/ })).toBeNull();
    // A link written as ours goes through their router.
    const link = document.createElement("a");
    link.setAttribute("href", `/brains/${SLUG}/reports/${id}`);
    (document.querySelector("main") as HTMLElement).append(link);
    await user.click(link);
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/brains/${SLUG}/reports/${id}`),
    );
    expect(router.history.location.pathname).toBe(`/c/brains/${SLUG}/reports/${id}`);
  });
});
