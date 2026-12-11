// Ekipler inside a Brain (task A2.1): one card per team from GET /api/brains/:slug/teams; on a public
// Brain our own teams after them, drawn apart. fetch answers with invented replies (Örnek names).

import { type BrainCard, brainTeamsReply } from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, type Replies, signedIn } from "../test/open.js";
import { visitorCards } from "./Teams.js";

const team = (key: string, mark: string, name: string, open_jobs = 0) => ({
  key,
  mark,
  name,
  starts: ["upload"],
  open_jobs,
});
const OURS = brainTeamsReply.parse({
  teams: [
    team("arastirma", "AR", "Araştırma", 1),
    team("toplanti", "TO", "Toplantı"),
    team("sunum", "SU", "Sunum"),
    team("beyin", "BE", "Beyin ekibi"),
  ],
});
const customer = { ...sample.brains[4], phase: "P4" } as BrainCard;
const many = (n: number) =>
  brainTeamsReply.parse({
    teams: Array.from({ length: n }, (_, i) =>
      team(
        `ekip-${i}`,
        `${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`,
        `Örnek Ekip ${i + 1}`,
        i % 3 === 0 ? 1 : 0,
      ),
    ),
  });

const replies = (more: Replies = {}): Replies => ({
  ...signedIn,
  "GET /api/brains/ornek-sirket/teams": [200, OURS],
  "GET /api/brains/ornek-lojistik": [200, { ...sample.brain, brain: customer }],
  "GET /api/brains/ornek-danismanlik/teams": [
    200,
    brainTeamsReply.parse({ teams: [team("beyin", "BE", "Beyin ekibi")] }),
  ],
  "GET /api/brains/ornek-danismanlik/research": [200, { rounds: [] }],
  ...more,
});

const cards = () => Array.from(document.querySelectorAll<HTMLElement>("[data-part='card.team']"));
const names = () => cards().map((c) => c.getAttribute("aria-label"));

describe("Ekipler", () => {
  it("our own Brain: one card per team from the read, mark, name and state in a word; no count", async () => {
    open("/brains/ornek-sirket/teams", replies());
    await headingIs("Ekipler");
    await waitFor(() => expect(cards()).toHaveLength(4));
    expect(names()).toEqual(["Araştırma", "Toplantı", "Sunum", "Beyin ekibi"]);
    const first = cards()[0] as HTMLElement;
    expect(within(first).getByText("AR")).toBeTruthy();
    expect(within(first).getByText("Çalışıyor")).toBeTruthy();
    expect(within(cards()[1] as HTMLElement).getByText("Boşta")).toBeTruthy();
    // No counts and nothing that blinks (his word): the card shows no number.
    expect(first.textContent).not.toMatch(/\d/);
    expect(document.querySelector(".live-blink")).toBeNull();
    // No visitors on our own Brain, and no "Yeni ekip iste" until its item kind exists.
    expect(document.querySelector("[data-visitor]")).toBeNull();
    expect(screen.queryByText(/Yeni ekip iste/)).toBeNull();
    expect(document.title).toBe("Ekipler · newworker · HQ");
  });

  it("a public Brain: its own teams, then ours apart, as visitors with a dashed edge", async () => {
    open("/brains/ornek-danismanlik/teams", replies());
    await headingIs("Ekipler");
    await waitFor(() => expect(document.querySelectorAll("[data-visitor]")).toHaveLength(3));
    expect(names()).toEqual(["Beyin ekibi", "Araştırma", "Toplantı", "Sunum"]);
    const visitors = screen.getByRole("region", { name: "newworker ekipleri" });
    expect(within(visitors).getByText("newworker ekipleri")).toBeTruthy();
    for (const card of within(visitors).getAllByRole("article"))
      expect(card.className).toContain("border-dashed");
    // What our Araştırma does on our Brain is not what it does here: no open round here, Boşta.
    expect(within(visitors).getAllByText("Boşta")).toHaveLength(3);
  });

  it("a customer's Brain with 0 teams says so in one sentence", async () => {
    open(
      "/brains/ornek-lojistik/teams",
      replies({ "GET /api/brains/ornek-lojistik/teams": [200, { teams: [] }] }),
    );
    await headingIs("Ekipler");
    expect(await screen.findByText("Bu Beyinde henüz ekip yok.")).toBeTruthy();
    expect(cards()).toHaveLength(0);
    expect(document.querySelector("[data-visitor]")).toBeNull();
  });

  it.each([3, 30])("a customer's Brain with %i teams: one card each, none of ours", async (n) => {
    open(
      "/brains/ornek-lojistik/teams",
      replies({ "GET /api/brains/ornek-lojistik/teams": [200, many(n)] }),
    );
    await headingIs("Ekipler");
    await waitFor(() => expect(cards()).toHaveLength(n));
    expect(document.querySelector("[data-visitor]")).toBeNull();
    expect(screen.getAllByText("Çalışıyor")).toHaveLength(Math.ceil(n / 3));
  });

  it("the HQ's old address /teams lands on our own Brain's Ekipler", async () => {
    const { router } = open("/teams", replies());
    await headingIs("Ekipler");
    await waitFor(() => expect(router.state.location.pathname).toBe("/brains/ornek-sirket/teams"));
  });

  it("an unknown Brain's Ekipler is not found", async () => {
    open(
      "/brains/ornek-yok/teams",
      replies({ "GET /api/brains/ornek-yok": [404, { error: "not_found" }] }),
    );
    await headingIs("Sayfa bulunamadı");
  });
});

describe("visitorCards", () => {
  it("are ours minus what the Brain has itself; Araştırma works only while a round is open here", () => {
    const own = [{ key: "beyin", mark: "BE", name: "Beyin ekibi", open_jobs: 0 }];
    expect(visitorCards(OURS.teams, own, true).map((t) => [t.key, t.state])).toEqual([
      ["arastirma", "working"],
      ["toplanti", "idle"],
      ["sunum", "idle"],
    ]);
    expect(visitorCards(OURS.teams, own, false)[0]?.state).toBe("idle");
  });
});
