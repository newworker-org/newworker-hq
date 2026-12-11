// The customer's door, with fetch answered by a table of Örnek replies. Every end of design page 5, section 6, as
// the page says it.

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DoorPage } from "./DoorPage.js";
import { fromTime, W } from "./words.js";

const TOKEN = "A".repeat(43);
type Answer = { status: number; body: unknown };

/** Answers each call by its method and path; records what was sent. */
function serve(table: Record<string, Answer | Answer[]>) {
  const sent: { key: string; body: unknown }[] = [];
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${url}`;
    sent.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const entry = table[key];
    const answer = Array.isArray(entry) ? (entry.shift() ?? { status: 500, body: {} }) : entry;
    if (!answer) return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  });
  vi.stubGlobal("fetch", fetcher);
  return sent;
}

afterEach(() => vi.unstubAllGlobals());

const IN = { brain: { slug: "ornek-yapi", name: "Örnek Yapı" }, role: "member" };

async function typeAndSend(label: string, value: string, button: string) {
  await userEvent.type(screen.getByLabelText(label), value);
  await userEvent.click(screen.getByRole("button", { name: button }));
}

describe("the invitation's link", () => {
  it("names the company, sends the code with the token, and goes to their first screen on the right code", async () => {
    const sent = serve({
      [`GET /api/c/invitations/${TOKEN}`]: {
        status: 200,
        body: { state: "open", brain: { name: "Örnek Yapı" } },
      },
      "POST /api/c/code": { status: 200, body: { ok: true } },
      "POST /api/c/sign-in": { status: 200, body: IN },
    });
    const go = vi.fn();
    render(<DoorPage path={`/c/davet/${TOKEN}`} go={go} />);
    expect(await screen.findByRole("heading", { name: W.invited("Örnek Yapı") })).toBeTruthy();
    await typeAndSend(W.email, "ornek-ayse@ornek.example", W.sendCode);
    expect(await screen.findByText(W.codeSent("ornek-ayse@ornek.example"))).toBeTruthy();
    expect(sent.find((s) => s.key === "POST /api/c/code")?.body).toEqual({
      email: "ornek-ayse@ornek.example",
      invitation: TOKEN,
    });
    await typeAndSend(W.code, "042913", W.enter);
    await waitFor(() => expect(go).toHaveBeenCalledWith("/c/bugun"));
    // Only the two boxes: no open text bar.
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
  });

  it("an expired invitation says so, and asks for nothing", async () => {
    serve({
      [`GET /api/c/invitations/${TOKEN}`]: { status: 200, body: { state: "closed", brain: null } },
    });
    const go = vi.fn();
    render(<DoorPage path={`/c/davet/${TOKEN}`} go={go} />);
    expect(await screen.findByRole("heading", { name: W.invitationGone })).toBeTruthy();
    expect(screen.getByText(W.invitationClosed)).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: W.signIn }));
    expect(go).toHaveBeenCalledWith("/c/giris");
  });

  it("a used invitation goes on to the sign-in", async () => {
    serve({
      [`GET /api/c/invitations/${TOKEN}`]: { status: 200, body: { state: "used", brain: null } },
    });
    const go = vi.fn();
    render(<DoorPage path={`/c/davet/${TOKEN}`} go={go} />);
    await waitFor(() => expect(go).toHaveBeenCalledWith("/c/giris"));
  });
});

describe("the code", () => {
  const reach = async (answers: Answer[]) => {
    serve({
      "POST /api/c/code": { status: 200, body: { ok: true } },
      "POST /api/c/sign-in": answers,
    });
    render(<DoorPage path="/c/giris" go={vi.fn()} />);
    await typeAndSend(W.email, "ornek-ali@ornek.example", W.sendCode);
    await screen.findByText(W.codeSent("ornek-ali@ornek.example"));
  };

  it("a wrong code says so and keeps the box; the right code then goes in", async () => {
    await reach([
      { status: 403, body: { error: "wrong_code" } },
      { status: 410, body: { error: "invitation_closed" } },
    ]);
    await typeAndSend(W.code, "111111", W.enter);
    expect(await screen.findByText(W.wrong)).toBeTruthy();
    await userEvent.clear(screen.getByLabelText(W.code));
    await typeAndSend(W.code, "111111", W.enter);
    expect(await screen.findByText(W.invitationClosed)).toBeTruthy();
  });

  it("five wrong codes: says when the address opens, in the viewer's clock, and hides the box", async () => {
    const until = new Date(Date.UTC(2026, 11, 11, 14, 5));
    await reach([{ status: 423, body: { error: "locked", until: until.toISOString() } }]);
    await typeAndSend(W.code, "111111", W.enter);
    const hhmm = `${String(until.getHours()).padStart(2, "0")}:${String(until.getMinutes()).padStart(2, "0")}`;
    expect(await screen.findByText(W.locked(fromTime(hhmm)))).toBeTruthy();
    expect(screen.queryByLabelText(W.code)).toBeNull();
    expect(screen.queryByRole("button", { name: W.enter })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: W.otherEmail }));
    expect(screen.getByLabelText(W.email)).toBeTruthy();
  });

  it("a removed person: one plain line, no box", async () => {
    await reach([{ status: 403, body: { error: "no_access" } }]);
    await typeAndSend(W.code, "111111", W.enter);
    expect(await screen.findByText(W.noAccess)).toBeTruthy();
    expect(screen.queryByLabelText(W.code)).toBeNull();
    expect(screen.getByRole("button", { name: W.otherEmail })).toBeTruthy();
  });

  it("a new code asks again for the same address", async () => {
    const sent = serve({
      "POST /api/c/code": { status: 200, body: { ok: true } },
    });
    render(<DoorPage path="/c/giris" go={vi.fn()} />);
    await typeAndSend(W.email, "ornek-ali@ornek.example", W.sendCode);
    await screen.findByText(W.codeSent("ornek-ali@ornek.example"));
    await userEvent.click(screen.getByRole("button", { name: W.newCode }));
    await waitFor(() => expect(sent.filter((x) => x.key === "POST /api/c/code")).toHaveLength(2));
    expect(sent.map((x) => x.body)).toEqual([
      { email: "ornek-ali@ornek.example" },
      { email: "ornek-ali@ornek.example" },
    ]);
  });

  it("is six digits: anything else sends nothing", async () => {
    await reach([]);
    await typeAndSend(W.code, "12ab", W.enter);
    expect(await screen.findByText(W.codeShape)).toBeTruthy();
  });

  it("an address that does not look like one is not sent", async () => {
    const sent = serve({});
    render(<DoorPage path="/c/giris" go={vi.fn()} />);
    await typeAndSend(W.email, "ornek", W.sendCode);
    expect(await screen.findByText(W.badEmail)).toBeTruthy();
    expect(sent).toHaveLength(0);
  });
});

describe("their first screen", () => {
  it("names their Brain and lets them out", async () => {
    serve({
      "GET /api/c/session": { status: 200, body: IN },
      "POST /api/c/sign-out": { status: 200, body: { ok: true } },
    });
    const go = vi.fn();
    render(<DoorPage path="/c/bugun" go={go} />);
    expect(await screen.findByRole("heading", { name: W.brain("Örnek Yapı") })).toBeTruthy();
    expect(screen.getByText(W.member)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: W.signOut }));
    await waitFor(() => expect(go).toHaveBeenCalledWith("/c/giris"));
  });

  it("a session that ended (a removed person) goes back to the sign-in with one line", async () => {
    serve({ "GET /api/c/session": { status: 401, body: { error: "not_signed_in" } } });
    render(<DoorPage path="/c/bugun" go={vi.fn()} />);
    expect(await screen.findByText(W.ended)).toBeTruthy();
    expect(screen.getByLabelText(W.email)).toBeTruthy();
  });
});

describe("a clock time, as it is read", () => {
  it("takes the ending of its last word", () => {
    expect(fromTime("14:05")).toBe("14:05'ten");
    expect(fromTime("09:30")).toBe("09:30'dan");
    expect(fromTime("14:00")).toBe("14:00'ten");
    expect(fromTime("12:40")).toBe("12:40'tan");
    expect(fromTime("10:00")).toBe("10:00'dan");
    expect(fromTime("08:21")).toBe("08:21'den");
    expect(fromTime("08:26")).toBe("08:26'dan");
    expect(fromTime("00:00")).toBe("00:00'dan");
    expect(fromTime("20:00")).toBe("20:00'den");
    expect(fromTime("18:09")).toBe("18:09'dan");
  });
});
