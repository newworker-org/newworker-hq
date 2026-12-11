// The team page (/brains/<slug>/teams/<key>, A2.2): İşler lists the team's jobs newest first with a
// page after; Akış draws the team file (a loop, a condition, a branch, a gate, a planned step, a step
// the record service does) and a step opens its agent card. Ekipler's cards open the page and carry the
// line, the last job's time and the yellow waiting number. fetch answers with invented replies (Örnek
// names), each parsed through the contract's own shape.

import { agentCardReply, type BrainCard, brainTeamsReply, teamJobsReply } from "@hq/contracts";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { me } from "../test/fixtures.js";
import { headingIs, open, type Replies, signedIn } from "../test/open.js";
import { teamCard } from "./Teams.js";
import { startOf } from "./team/Team.js";
import { stepLines } from "./team/TeamFlow.js";

const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
// A fixed clock: noon today. "Son iş 12:00" must not turn into a date when the real clock is just past midnight.
const NOON = new Date().setHours(12, 0, 0, 0);
const ago = (minutes: number) => new Date(NOON - minutes * 60_000).toISOString();
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOON });
});
const OWN = { slug: "ornek-sirket", name: "Örnek Şirket" };
const ME = { id: me.person.id, name: me.person.name };

const s = (id: string, worker: string, rest: object = {}) => ({
  id,
  worker,
  planned: false,
  service: null,
  next: null,
  loop: null,
  branch: null,
  gate: null,
  ...rest,
});
const ARASTIRMA = {
  key: "arastirma",
  mark: "AR",
  name: "Araştırma",
  starts: ["research_round"],
  open_jobs: 1,
  line: "Bir şirketi açık kaynaklardan araştırır, bilgileri kaynağıyla yazar.",
  steps: [
    s("plan", "research-plan"),
    s("fetch", "fetcher", { service: "record" }),
    s("read", "reader"),
    s("check", "checker"),
    s("match", "matcher"),
    s("close", "research-close", {
      next: { to: "report", when: "report_asked" },
      loop: { to: "plan", when: "gaps_left", limit: { light: 1, standard: 2, deep: 3 } },
      branch: { team: "sunum", when: "deck_ticked" },
    }),
    s("report", "reporter"),
    s("grade", "grader"),
  ],
  waiting: 2,
  oldest_waiting: { job_id: guid(7), since: ago(90) },
  last_job_at: ago(5),
};
const TOPLANTI = {
  key: "toplanti",
  mark: "TO",
  name: "Toplantı",
  starts: ["transcript_pasted"],
  open_jobs: 0,
  line: "Bir toplantı notundan bilgi çıkarır; onayınızdan sonra Beyne girer.",
  steps: [
    s("debrief", "debriefer", { planned: true }),
    s("check", "checker"),
    s("grade", "grader", { gate: { item: "approve", label: "One approval in Bekleyen" } }),
  ],
  waiting: 0,
  oldest_waiting: null,
  last_job_at: null,
};
const SUNUM = { ...TOPLANTI, key: "sunum", mark: "SU", name: "Sunum", steps: [] };
const TEAMS = brainTeamsReply.parse({ teams: [ARASTIRMA, TOPLANTI, SUNUM] });

const line = (n: number, rest: object = {}) => ({
  id: guid(n),
  worker: "research-plan",
  kind: "research",
  brain: OWN,
  started_by: ME,
  state: "done",
  wait: null,
  at: null,
  stop_reason: null,
  ended_by: null,
  started_at: ago(n * 10),
  ended_at: ago(n * 10 - 5),
  cost_usd: 0.21,
  ...rest,
});
const PAGE1 = teamJobsReply.parse({
  jobs: [
    line(1, {
      state: "person",
      wait: {
        step_id: guid(201),
        reason: "approve",
        since: ago(9),
        until: ago(-60 * 24 * 3),
        item_id: null,
      },
      ended_at: null,
    }),
    line(2, { started_by: { id: guid(99), name: "Örnek Ortak" } }),
  ],
  next: ago(20),
  next_id: guid(2),
});
const PAGE2 = teamJobsReply.parse({
  jobs: [line(3, { started_by: null, state: "failed" })],
  next: null,
  next_id: null,
});
const CARD = agentCardReply.parse({
  card: {
    worker: "reader",
    name: "Reader",
    does: "Reads one source and writes facts.",
    reads: ["record", "passage"],
    writes: ["fact", "gap"],
    cap_usd: 0.25,
    tools: [],
  },
});

const JOBS = "GET /api/brains/ornek-sirket/teams/arastirma/jobs";
const replies = (more: Replies = {}): Replies => ({
  ...signedIn,
  "GET /api/brains/ornek-sirket/teams": [200, TEAMS],
  [JOBS]: [200, PAGE1],
  [`${JOBS}?before=${encodeURIComponent(PAGE1.next as string)}&before_id=${guid(2)}`]: [200, PAGE2],
  "GET /api/brains/ornek-sirket/teams/toplanti/jobs": [
    200,
    { jobs: [], next: null, next_id: null },
  ],
  "GET /api/workers/reader/card": [200, CARD],
  ...more,
});

const rows = () => Array.from(document.querySelectorAll<HTMLAnchorElement>("[data-job]"));

describe("the team page, İşler", () => {
  it("the team's jobs newest first: state, what, who started it, time, cost; each opens its job", async () => {
    open("/brains/ornek-sirket/teams/arastirma", replies());
    await headingIs("Araştırma");
    expect(screen.getByText(ARASTIRMA.line)).toBeTruthy();
    await waitFor(() => expect(rows()).toHaveLength(2));
    const first = rows()[0] as HTMLAnchorElement;
    expect(first.getAttribute("href")).toBe(`/jobs/${guid(1)}`);
    expect(within(first).getByText("Sizi bekliyor · onay")).toBeTruthy();
    expect(within(first).getByText("siz başlattınız")).toBeTruthy();
    expect(within(first).getByText("0,21 $")).toBeTruthy();
    expect(within(rows()[1] as HTMLElement).getByText("Örnek Ortak başlattı")).toBeTruthy();
    expect(within(rows()[1] as HTMLElement).getByText("Bitti")).toBeTruthy();
    expect(document.title).toBe("Araştırma · newworker · HQ");
  });

  it("the next page is asked with the cursor the service sent, then the button goes", async () => {
    const { user, count } = open("/brains/ornek-sirket/teams/arastirma", replies());
    await waitFor(() => expect(rows()).toHaveLength(2));
    await user.click(screen.getByRole("button", { name: "Daha eski işler" }));
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(within(rows()[2] as HTMLElement).getByText("kendiliğinden başladı")).toBeTruthy();
    expect(within(rows()[2] as HTMLElement).getByText("Hata verdi")).toBeTruthy();
    expect(
      count(`${JOBS}?before=${encodeURIComponent(PAGE1.next as string)}&before_id=${guid(2)}`),
    ).toBe(1);
    expect(screen.queryByRole("button", { name: "Daha eski işler" })).toBeNull();
  });

  it("a team with no job in this Brain says so; one no screen can start has no Başlat", async () => {
    open("/brains/ornek-sirket/teams/toplanti", replies());
    await headingIs("Toplantı");
    expect(await screen.findByText("Bu ekibin bu Beyinde henüz işi yok.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Başlat" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Durdur/ })).toBeNull();
  });

  it("Araştırma on our own Brain has Başlat on top", async () => {
    open("/brains/ornek-sirket/teams/arastirma", replies());
    await headingIs("Araştırma");
    expect(screen.getByRole("button", { name: "Başlat" })).toBeTruthy();
  });

  it("a team this Brain does not have, or a Brain that is not there, is not found", async () => {
    open("/brains/ornek-sirket/teams/ornek-yok", replies());
    await headingIs("Sayfa bulunamadı");
  });

  it("the Brain bar keeps Ekipler as the tab of a team's page", async () => {
    open("/brains/ornek-sirket/teams/arastirma", replies());
    await headingIs("Araştırma");
    const tab = await screen.findByRole("link", { name: "Ekipler" });
    await waitFor(() => expect(tab.getAttribute("aria-current")).toBe("page"));
  });
});

describe("the team page's address and a failed read", () => {
  it("an unknown tab is İşler, and a step id that is not one opens no card", async () => {
    open("/brains/ornek-sirket/teams/arastirma?sekme=ornek&adim=read", replies());
    await headingIs("Araştırma");
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(screen.queryByRole("complementary")).toBeNull();
    cleanup();
    open("/brains/ornek-sirket/teams/arastirma?sekme=akis&adim=Bad%20Step", replies());
    await screen.findByRole("list", { name: "Akış" });
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("a team's jobs that cannot be read say so, with Tekrar dene", async () => {
    open("/brains/ornek-sirket/teams/arastirma", replies({ [JOBS]: [500, { error: "server" }] }));
    await headingIs("Araştırma");
    expect(await screen.findByText("İşler okunamadı.", {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Tekrar dene|Yeniden dene/ })).toBeTruthy();
  });
});

describe("the team page, Akış", () => {
  it("draws the team file: every step in order, the loop, the condition, the branch, the record step", async () => {
    open("/brains/ornek-sirket/teams/arastirma?sekme=akis", replies());
    await headingIs("Araştırma");
    const flow = await screen.findByRole("list", { name: "Akış" });
    const steps = Array.from(flow.querySelectorAll("[data-step]"));
    expect(steps.map((el) => el.getAttribute("data-step"))).toEqual(
      ARASTIRMA.steps.map((st) => st.id),
    );
    const close = flow.querySelector("[data-step='close']") as HTMLElement;
    expect(within(close).getByText("Raporcu adımına geçer · rapor istendiyse")).toBeTruthy();
    expect(
      within(close).getByText(
        "Araştırma planı adımına döner · eksik kaldıysa · hafif 2, standart 3, derin 4 geçiş",
      ),
    ).toBeTruthy();
    expect(within(close).getByText("Sunum ekibine geçer · sunum istendiyse")).toBeTruthy();
    // The loop reads from both ends: the step it goes back to says so too.
    const plan = flow.querySelector("[data-step='plan']") as HTMLElement;
    expect(within(plan).getByText("Araştırma kapanışı buraya döner")).toBeTruthy();
    // The record service's step has no card to open.
    const fetch = flow.querySelector("[data-step='fetch']") as HTMLElement;
    expect(within(fetch).getByText("Sayfaları indirir")).toBeTruthy();
    expect(fetch.querySelector("a")).toBeNull();
    // Nothing of the file is shown as the code writes it.
    expect(flow.textContent).not.toMatch(/gaps_left|report_asked|deck_ticked|research-|light/);
  });

  it("draws a gate and a planned step: where a person decides, and a step not built yet", async () => {
    open("/brains/ornek-sirket/teams/toplanti?sekme=akis", replies());
    const flow = await screen.findByRole("list", { name: "Akış" });
    const grade = flow.querySelector("[data-step='grade']") as HTMLElement;
    expect(within(grade).getByText("Siz karar verirsiniz · Onay")).toBeTruthy();
    expect(flow.textContent).not.toMatch(/Bekleyen|approval/);
    const debrief = flow.querySelector("[data-step='debrief']") as HTMLElement;
    expect(within(debrief).getByText("Henüz kurulmadı")).toBeTruthy();
    expect(debrief.querySelector("a")).toBeNull();
  });

  it("a step opens its agent's card: what it does, reads, writes, its cap and skills", async () => {
    const { user, router } = open("/brains/ornek-sirket/teams/arastirma?sekme=akis", replies());
    const flow = await screen.findByRole("list", { name: "Akış" });
    await user.click(within(flow).getByRole("link", { name: /Okuyucu/ }));
    await waitFor(() =>
      expect(router.state.location.search).toEqual({ sekme: "akis", adim: "read" }),
    );
    const card = await screen.findByRole("complementary", { name: "Okuyucu" });
    await waitFor(() => expect(within(card).getByText("Kaynak, Parça")).toBeTruthy());
    expect(within(card).getByText("Bilgi, Eksik")).toBeTruthy();
    expect(within(card).getByText("0,25 $")).toBeTruthy();
    expect(within(card).getByText("Ek becerisi yok")).toBeTruthy();
    expect(within(card).getByText(/Bir kaynağı okur/)).toBeTruthy();
    expect(card.textContent).not.toMatch(/Reads one source/);
  });

  it("without money the card shows no cap", async () => {
    open(
      "/brains/ornek-sirket/teams/arastirma?sekme=akis&adim=read",
      replies({
        "GET /api/workers/reader/card": [200, { card: { ...CARD.card, cap_usd: null } }],
      }),
    );
    const card = await screen.findByRole("complementary", { name: "Okuyucu" });
    await waitFor(() => expect(within(card).getByText("Kaynak, Parça")).toBeTruthy());
    expect(within(card).queryByText("Bir işte en çok")).toBeNull();
  });
});

describe("the team page's rules", () => {
  const own = sample.own as BrainCard;
  const team = (key: string, starts: string[]) =>
    ({ key, mark: "XX", name: "Örnek", starts, open_jobs: 0 }) as Parameters<typeof startOf>[0];
  it("Başlat: a research round for Araştırma, Ekle for a team that starts from an upload, else none", () => {
    expect(startOf(team("arastirma", ["research_round"]), own)).toBe("research");
    expect(startOf(team("beyin", ["upload"]), own)).toBe("add");
    expect(startOf(team("toplanti", ["transcript_pasted"]), own)).toBeNull();
    expect(
      startOf(team("beyin", ["upload"]), { ...own, life: "archived" } as BrainCard),
    ).toBeNull();
  });

  it("an unknown condition or team is said in plain words, never as the file writes it", () => {
    const step = s("x", "reader", { branch: { team: "ornek-yok", when: "ornek_kosul" } });
    expect(stepLines(step as never, [step as never], () => null).map((l) => l.text)).toEqual([
      "Başka bir ekibe geçer · bir koşulla",
    ]);
  });
});

describe("Ekipler's cards, wider (A2-R1)", () => {
  it("open the team's page, carry the line, the last job's time and the yellow waiting number", async () => {
    open("/brains/ornek-sirket/teams", replies());
    await headingIs("Ekipler");
    const card = await screen.findByRole("article", { name: "Araştırma" });
    expect(within(card).getByTitle("Araştırma").getAttribute("href")).toBe(
      "/brains/ornek-sirket/teams/arastirma",
    );
    expect(within(card).getByText(ARASTIRMA.line)).toBeTruthy();
    expect(within(card).getByText(/^Son iş \d\d:\d\d$/)).toBeTruthy();
    expect(within(card).getByText("Sizi bekliyor")).toBeTruthy();
    const waiting = within(card).getByRole("link", { name: "2 iş sizi bekliyor" });
    expect(waiting.getAttribute("href")).toBe(`/jobs/${guid(7)}`);
    // Its flow is there for the point, as a line of steps.
    expect(within(card).getByRole("list", { name: "Araştırma akışı" }).children).toHaveLength(8);
  });

  it("a team with a job waiting for the person is Sizi bekliyor, before Çalışıyor", () => {
    const team = { ...ARASTIRMA, steps: ARASTIRMA.steps };
    expect(teamCard(team, new Set(["reader"])).state).toBe("person");
    expect(teamCard({ ...team, waiting: 0 }, new Set(["reader"])).state).toBe("working");
  });
});
