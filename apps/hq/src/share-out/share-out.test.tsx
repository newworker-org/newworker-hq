// "Paylaş" (S4D): the dialog that makes a share link and shows its code once, "5 gün uzat", and the
// "Dış Beyin" chip with the time left of the newest link made in this visit.

import type { BrainCard } from "@hq/contracts";
import { linkReply } from "@hq/contracts";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeQueryClient } from "../api/queries.js";
import { englishIn } from "../test/english.js";
import * as sample from "../test/fixtures.js";
import { answerWith, headingIs, later, open, type Replies, signedIn } from "../test/open.js";
import { forgetAll, remember, timeLeft } from "./made.js";
import { ShareDialog, shareable } from "./ShareDialog.js";
import { WORDS } from "./words.js";

const SLUG = "ornek-kimya";
const REPORTS = `GET /api/brains/${SLUG}/reports?scope=brain`;
const MAKE = `POST /api/brains/${SLUG}/links`;
const LINK_ID = "a0000000-0000-4000-8000-000000000001";
const ROOM_ID = "b0000000-0000-4000-8000-000000000002";
const EXTEND = `POST /api/links/${LINK_ID}/extend`;
const TOKEN = "Ornek_token_0123456789abcdefghijklmnopqrstu"; // 43 characters
const DAY = 86_400_000;

const uuid = (n: number) => `c0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const edition = (n: number, room: boolean, frozen: boolean, id = uuid(n)) => ({
  id,
  edition: n,
  room,
  frozen,
  written_at: "2026-12-03T10:00:00.000Z",
  written_by: "raporcu",
});
const reports = (editions: unknown[]) => [200, { latest: null, editions }] as const;

const expiresIn = (ms: number) => new Date(Date.now() + ms).toISOString();
const made = (expires = expiresIn(5 * DAY)) =>
  linkReply.parse({
    link: {
      id: LINK_ID,
      report_id: ROOM_ID,
      sections: ["I", "S"],
      expires_at: expires,
      revoked_at: null,
      locked: false,
      tries: 0,
    },
    path: `/p/${TOKEN}`,
    code: "042917",
  });

function dialog(replies: Replies) {
  const server = answerWith(replies);
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <ShareDialog slug={SLUG} name="Örnek Kimya" trigger="Dış Beyin" triggerClass="" />
    </QueryClientProvider>,
  );
  return { ...server, user: userEvent.setup() };
}

async function opened(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Dış Beyin" }));
  return screen.findByRole("dialog");
}

beforeEach(() => forgetAll());
afterEach(() => forgetAll());

describe("which edition is shared", () => {
  it("the newest frozen room edition; a draft room edition or an ordinary one is not", () => {
    expect(shareable([])).toBeNull();
    expect(shareable([edition(3, true, false), edition(2, false, true)])).toBeNull();
    expect(
      shareable([edition(3, true, false), edition(2, true, true), edition(1, true, true)])?.edition,
    ).toBe(2);
  });

  it("at scale: 1,000 editions with the room edition last is found in under 20 ms", () => {
    const many = Array.from({ length: 1000 }, (_, i) => edition(1000 - i, false, true));
    many[999] = edition(1, true, true);
    const start = performance.now();
    const found = shareable(many);
    const took = performance.now() - start;
    console.log(`shareable over 1,000 editions: ${took.toFixed(3)} ms`);
    expect(found?.edition).toBe(1);
    expect(took).toBeLessThan(20);
  });
});

describe("the dialog", () => {
  it("with no shareable edition: the sentence and no main action", async () => {
    const { user } = dialog({
      [REPORTS]: reports([edition(2, true, false), edition(1, false, true)]),
    });
    const box = await opened(user);
    expect(within(box).getByText(`Paylaş · Örnek Kimya`)).toBeTruthy();
    expect(await within(box).findByText(WORDS.none)).toBeTruthy();
    expect(within(box).queryByRole("button", { name: WORDS.make })).toBeNull();
  });

  it("makes a link: the body is exactly { report_id }; the address, the grouped code and Bitiş show; two presses send one POST", async () => {
    const answer = later();
    const { user, calls, count } = dialog({
      [REPORTS]: reports([edition(3, true, false), edition(2, true, true, ROOM_ID)]),
      [MAKE]: answer.reply,
    });
    const box = await opened(user);
    expect(await within(box).findByText("2. paylaşım baskısı · 3 Ara")).toBeTruthy();
    expect(within(box).getByText(WORDS.what)).toBeTruthy();
    const make = within(box).getByRole("button", { name: WORDS.make });
    await user.click(make);
    await user.click(make);
    await user.click(within(box).getByRole("button", { name: WORDS.making }));
    expect(
      within(box).getByRole("button", { name: WORDS.making }).getAttribute("aria-disabled"),
    ).toBe("true");
    // The dialog does not close while the link is being made.
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeTruthy();
    answer.answer(201, made());
    expect(await within(box).findByText("042 917")).toBeTruthy();
    expect(within(box).queryByRole("button", { name: WORDS.make })).toBeNull();
    expect(count(MAKE)).toBe(1);
    expect(calls.find((c) => c.call === MAKE)?.body).toEqual({ report_id: ROOM_ID });
    expect(within(box).getByText(`${location.origin}/p/${TOKEN}`)).toBeTruthy();
    expect(within(box).getByText(WORDS.once)).toBeTruthy();
    expect(box.querySelector("[data-ends]")?.textContent).toMatch(/^Bitiş: \d+ \S+ \d\d:\d\d$/);
    const go = within(box).getByRole("link", { name: WORDS.openLink });
    expect(go.getAttribute("target")).toBe("_blank");
    expect(go.getAttribute("rel")).toBe("noopener noreferrer");
    expect(document.body.textContent).not.toMatch(/\$/);
  });

  it("a failed make is not sent again by the client", async () => {
    const { user, count } = dialog({
      [REPORTS]: reports([edition(2, true, true, ROOM_ID)]),
      [MAKE]: [500, { error: "server_error" }],
    });
    const box = await opened(user);
    await user.click(await within(box).findByRole("button", { name: WORDS.make }));
    expect(await within(box).findByText(WORDS.noAnswer)).toBeTruthy();
    await new Promise((r) => setTimeout(r, 1200));
    expect(count(MAKE)).toBe(1);
  });

  it("closed and opened again: the code is gone from the page; the link stays with Bitiş and 5 gün uzat", async () => {
    const { user } = dialog({
      [REPORTS]: reports([edition(2, true, true, ROOM_ID)]),
      [MAKE]: [201, made()],
    });
    let box = await opened(user);
    await user.click(await within(box).findByRole("button", { name: WORDS.make }));
    expect(await within(box).findByText("042 917")).toBeTruthy();
    await user.click(within(box).getByRole("button", { name: WORDS.close }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    box = await opened(user);
    expect(await within(box).findByText(`${location.origin}/p/${TOKEN}`)).toBeTruthy();
    expect(document.body.innerHTML).not.toMatch(/042\s?917/);
    expect(within(box).getByRole("button", { name: WORDS.extend })).toBeTruthy();
    // A new link with a new code can be made; while a code shows, nothing else is offered.
    await user.click(within(box).getByRole("button", { name: WORDS.makeNew }));
    expect(await within(box).findByText("042 917")).toBeTruthy();
    expect(within(box).queryByRole("button", { name: WORDS.makeNew })).toBeNull();
    expect(within(box).queryByRole("button", { name: WORDS.make })).toBeNull();
  });

  it("5 gün uzat: one POST for two presses, the new Bitiş shown, a failure not sent again", async () => {
    const answer = later();
    const { user, count } = dialog({
      [REPORTS]: reports([edition(2, true, true, ROOM_ID)]),
      [MAKE]: [201, made(new Date(2026, 11, 13, 14, 5).toISOString())],
      [EXTEND]: answer.reply,
    });
    const box = await opened(user);
    await user.click(await within(box).findByRole("button", { name: WORDS.make }));
    await within(box).findByText("042 917");
    expect(box.querySelector("[data-ends]")?.textContent).toBe("Bitiş: 13 Ara 14:05");
    const extend = within(box).getByRole("button", { name: WORDS.extend });
    await user.click(extend);
    await user.click(extend);
    expect(
      within(box).getByRole("button", { name: WORDS.extending }).getAttribute("aria-disabled"),
    ).toBe("true");
    answer.answer(200, { expires_at: new Date(2026, 11, 18, 14, 5).toISOString() });
    await waitFor(() =>
      expect(box.querySelector("[data-ends]")?.textContent).toBe("Bitiş: 18 Ara 14:05"),
    );
    expect(count(EXTEND)).toBe(1);
  });

  it("5 gün uzat running: the dialog cannot be closed, and a press after a try to close sends no second POST", async () => {
    const answer = later();
    const { user, count } = dialog({
      [REPORTS]: reports([edition(2, true, true, ROOM_ID)]),
      [MAKE]: [201, made(new Date(2026, 11, 13, 14, 5).toISOString())],
      [EXTEND]: answer.reply,
    });
    const box = await opened(user);
    await user.click(await within(box).findByRole("button", { name: WORDS.make }));
    await within(box).findByText("042 917");
    await user.click(within(box).getByRole("button", { name: WORDS.extend }));
    // Close by the button and by Escape: the dialog stays, the call still runs.
    await user.click(within(box).getByRole("button", { name: WORDS.close }));
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBe(box);
    // The opener is behind the open dialog: nothing to reopen. The button still waits for its answer.
    const again = screen.getByRole("dialog");
    await user.click(within(again).getByRole("button", { name: WORDS.extending }));
    expect(count(EXTEND)).toBe(1);
    answer.answer(200, { expires_at: new Date(2026, 11, 18, 14, 5).toISOString() });
    await waitFor(() =>
      expect(again.querySelector("[data-ends]")?.textContent).toBe("Bitiş: 18 Ara 14:05"),
    );
    // Answered: now it closes.
    await user.click(within(again).getByRole("button", { name: WORDS.close }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(count(EXTEND)).toBe(1);
  });

  it.each([
    [409, "brain_archived", "Bu Beyin arşivde."],
    [404, "not_found", "Baskı bulunamadı."],
    [400, "bad_request", "Bu baskı paylaşılamaz: onaylı bir paylaşım baskısı değil."],
    [500, "server_error", "HQ yanıt vermedi."],
  ])("a make refused %i %s says %s", async (status, error, line) => {
    const { user } = dialog({
      [REPORTS]: reports([edition(2, true, true, ROOM_ID)]),
      [MAKE]: [status, { error }],
    });
    const box = await opened(user);
    await user.click(await within(box).findByRole("button", { name: WORDS.make }));
    expect((await within(box).findByRole("alert")).textContent).toBe(line);
  });

  it.each([
    [409, "already_decided", "Bu bağlantı kaldırılmış; uzatılamaz."],
    [404, "not_found", "Bağlantı bulunamadı."],
    [500, "server_error", "HQ yanıt vermedi."],
  ])("an extend refused %i %s says %s, and is sent once", async (status, error, line) => {
    const { user, count } = dialog({
      [REPORTS]: reports([edition(2, true, true, ROOM_ID)]),
      [MAKE]: [201, made()],
      [EXTEND]: [status, { error }],
    });
    const box = await opened(user);
    await user.click(await within(box).findByRole("button", { name: WORDS.make }));
    await user.click(await within(box).findByRole("button", { name: WORDS.extend }));
    expect((await within(box).findByRole("alert")).textContent).toBe(line);
    await new Promise((r) => setTimeout(r, 1200));
    expect(count(EXTEND)).toBe(1);
  });
});

describe("the words", () => {
  it("are Turkish, with no money", () => {
    // The values only: the keys are the contract's error codes.
    const values = (o: object): string[] =>
      Object.values(o).flatMap((v) =>
        typeof v === "string" ? [v] : typeof v === "object" ? values(v) : [],
      );
    const all = [
      ...values(WORDS),
      WORDS.head("Örnek"),
      WORDS.edition(2, "3 Ara"),
      WORDS.ends("3 Ara 10:00"),
    ].join(" ");
    expect(englishIn(all)).toEqual([]);
    expect(all).not.toMatch(/\$/);
  });
});

describe("the time left", () => {
  it("days from 24 hours up, hours under, then Süresi doldu", () => {
    const now = Date.UTC(2026, 11, 8, 12);
    const at = (ms: number) => new Date(now + ms).toISOString();
    expect(timeLeft(at(2 * DAY), now)).toBe("2 gün");
    expect(timeLeft(at(DAY), now)).toBe("1 gün");
    expect(timeLeft(at(5 * 3_600_000), now)).toBe("5 saat");
    expect(timeLeft(at(0), now)).toBe("Süresi doldu");
    expect(timeLeft(at(-DAY), now)).toBe("Süresi doldu");
  });
});

describe("the Dış Beyin chip", () => {
  const pub = { ...sample.brains[3], slug: SLUG, name: "Örnek Kimya", phase: "P1" } as BrainCard;
  const replies: Replies = {
    ...signedIn,
    "GET /api/brains": [200, { brains: [...sample.brains.filter((b) => b.id !== pub.id), pub] }],
    [`GET /api/brains/${SLUG}`]: [200, { ...sample.brain, brain: pub }],
    [REPORTS]: reports([]),
  };

  it("with no approved edition and no link: Dış Beyin · taslak, in grey-5", async () => {
    open(`/brains/${SLUG}`, replies);
    await headingIs("Örnek Kimya");
    const chip = await screen.findByRole("button", { name: /taslak/ });
    expect(chip.textContent).toBe("Dış Beyin ·taslak");
    expect(chip.className).toContain("text-grey-5");
    cleanup();
  });

  it("with an approved edition and no link made: Dış Beyin alone (a link's time left is not read yet)", async () => {
    open(`/brains/${SLUG}`, { ...replies, [REPORTS]: reports([edition(2, true, true)]) });
    await headingIs("Örnek Kimya");
    const chip = await screen.findByRole("button", { name: "Dış Beyin" });
    expect(chip.textContent).toBe("Dış Beyin");
    cleanup();
  });

  it("a link made 3 days ago shows 1 gün 23 sa, no yellow, and opens the dialog", async () => {
    const madeAt = Date.now() - 3 * DAY;
    remember(SLUG, {
      id: LINK_ID,
      path: `/p/${TOKEN}`,
      expires_at: new Date(madeAt + 5 * DAY).toISOString(),
      made_at: madeAt,
    });
    const { user } = open(`/brains/${SLUG}`, replies);
    await headingIs("Örnek Kimya");
    const chip = await screen.findByRole("button", { name: /^Dış Beyin/ });
    expect(chip.textContent).toBe("Dış Beyin1 gün 23 sa");
    // Five day squares: two left, paper; three spent, grey-3.
    expect([...chip.querySelectorAll("i")].map((i) => i.className.includes("bg-paper"))).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(chip.outerHTML).not.toMatch(/yellow/);
    await user.click(chip);
    const box = await screen.findByRole("dialog");
    expect(within(box).getByText("Paylaş · Örnek Kimya")).toBeTruthy();
    // The link of this visit, without its code; its edition is no longer offered, so nothing more.
    expect(await within(box).findByText(`${location.origin}/p/${TOKEN}`)).toBeTruthy();
    expect(within(box).getByRole("button", { name: WORDS.extend })).toBeTruthy();
    expect(within(box).queryByText(WORDS.none)).toBeNull();
    expect(document.body.textContent).not.toMatch(/\$/);
  });
});
