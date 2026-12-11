// Contract list 7 on the job and team pages (WL7.2): a drop's fact counts, a step's count in its sentence, the step's
// own log, a job named by its subject, and "Bütün Beyinlerde" on our own team's page. fetch answers with invented
// replies (Örnek names), parsed through the contract's own shapes. A role that may not see money sees no dollars.

import { brainTeamsReply, jobReply, taskTrace, teamJobsReply } from "@hq/contracts";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { jobName, tileName } from "../shell/jobs.js";
import { countedLine } from "../shell/stepLine.js";
import { me } from "../test/fixtures.js";
import { open, type Replies, signedIn } from "../test/open.js";

const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const JOB = guid(1);
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const LOJ = { slug: "ornek-lojistik", name: "Örnek Lojistik" };
const ME = { id: me.person.id, name: me.person.name };

const step = (n: number, rest: object = {}) => ({
  id: guid(100 + n),
  parent_id: null,
  worker: "reader",
  kind: "research",
  state: "done",
  wait_reason: null,
  stop_reason: null,
  started_at: ago(60 - n),
  ended_at: ago(59 - n),
  last: { verb: "wrote", at: ago(59 - n), count: 14, unit: "bilgi" },
  cost_usd: 0.02,
  ...rest,
});
const job = (rest: object = {}) =>
  jobReply.parse({
    job: {
      id: JOB,
      worker: "reader",
      kind: "research",
      brain: LOJ,
      started_by: ME,
      state: "done",
      wait: null,
      at: null,
      stop_reason: null,
      ended_by: null,
      started_at: ago(60),
      ended_at: ago(5),
      cost_usd: 0.02,
      steps: [step(1)],
      more: false,
      notes: [],
      result: null,
      ...rest,
    },
  });
const trace = (cost: number | null) =>
  taskTrace.parse({
    task: {
      id: guid(101),
      worker: "reader",
      kind: "research",
      state: "done",
      handover: null,
      brain: LOJ,
      steps: [
        {
          n: 1,
          station: "read",
          verb: "read",
          state: "ok",
          target: "Örnek fatura 1",
          ms: 900,
          claims: 3,
          cost_usd: cost,
          at: ago(58),
        },
      ],
      grade: null,
    },
  });
const page = (reply: unknown, more: Replies = {}) =>
  open(`/jobs/${JOB}`, { ...signedIn, [`GET /api/jobs/${JOB}`]: [200, reply], ...more });

describe("the job page, contract list 7", () => {
  it("a drop says what it added and what waits, each count opening its list", async () => {
    page(
      job({
        kind: "upload",
        result: { kind: "batch", id: guid(600) },
        upload: {
          files: 3,
          at_rest: 3,
          needs_you: 0,
          problems: 0,
          facts_added: 12,
          facts_waiting: 3,
        },
      }),
    );
    const line = await waitFor(() => {
      const el = document.querySelector("[data-drop-facts]");
      if (!el) throw new Error("not yet");
      return el as HTMLElement;
    });
    expect(line.textContent).toBe("12 bilgi eklendi · 3 onay bekliyor");
    expect(within(line).getByRole("link", { name: "12 bilgi eklendi" }).getAttribute("href")).toBe(
      `/brains/ornek-lojistik/uploads/${guid(600)}`,
    );
    expect(within(line).getByRole("link", { name: "3 onay bekliyor" }).getAttribute("href")).toBe(
      "/brains/ornek-lojistik/today",
    );
  });

  it("a not-yet step has no button; an opened log closes again from the keyboard", async () => {
    const { user } = page(
      job({
        state: "running",
        ended_at: null,
        steps: [step(1), step(2, { state: "queued", last: null })],
      }),
      { [`GET /api/tasks/${guid(101)}`]: [200, trace(0.1)] },
    );
    await screen.findByRole("button", { name: /14 bilgi yazıldı/ });
    expect(document.querySelectorAll('[data-step="queued"] button')).toHaveLength(0);
    const row = screen.getByRole("button", { name: /14 bilgi yazıldı/ });
    row.focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("list", { name: "Adımın kaydı" });
    expect(row.getAttribute("aria-expanded")).toBe("true");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByRole("list", { name: "Adımın kaydı" })).toBeNull());
  });

  it("a drop without the counts draws no fact line", async () => {
    page(job({ kind: "upload", upload: { files: 3, at_rest: 3, needs_you: 0, problems: 0 } }));
    await screen.findByRole("region", { name: "Adımlar" });
    expect(document.querySelector("[data-drop-facts]")).toBeNull();
  });

  it("a step says its count, and a press opens its own log with the cost for us", async () => {
    const { user } = page(job(), { [`GET /api/tasks/${guid(101)}`]: [200, trace(0.004)] });
    const row = await screen.findByRole("button", { name: /14 bilgi yazıldı/ });
    await user.click(row);
    const log = await screen.findByRole("list", { name: "Adımın kaydı" });
    expect(log.textContent).toContain("Örnek fatura 1 okundu: 3 bilgi");
    expect(log.textContent).toContain("< 0,01 $");
  });

  it("a role that may not see money gets no cost in the step's log", async () => {
    const { user } = page(job({ cost_usd: null, steps: [step(1, { cost_usd: null })] }), {
      [`GET /api/tasks/${guid(101)}`]: [200, trace(null)],
    });
    await user.click(await screen.findByRole("button", { name: /14 bilgi yazıldı/ }));
    const log = await screen.findByRole("list", { name: "Adımın kaydı" });
    expect(log.textContent).not.toMatch(/\$/);
  });

  it("the page names the job by its subject", async () => {
    page(
      job({
        subject: { kind: "company", id: null, name: "Örnek Kimya A.Ş.", files: null },
      }),
    );
    expect(
      (await screen.findByRole("heading", { level: 1, name: "Araştırma · Örnek Kimya A.Ş." }))
        .textContent,
    ).toBeTruthy();
  });
});

describe("the words of list 7 on jobs", () => {
  const base = job().job;
  it("a step's count goes before its word; without one the word alone", () => {
    expect(countedLine({ verb: "read", count: 14, unit: "sayfa" })).toBe("14 sayfa okundu");
    // The count is the whole step's facts: the word comes from the unit, not from the last line's verb.
    expect(countedLine({ verb: "asked", count: 14, unit: "bilgi" })).toBe("14 bilgi yazıldı");
    expect(countedLine({ verb: "judged", count: 3, unit: "bilgi" })).toBe("3 bilgi yazıldı");
    expect(countedLine({ verb: "read" })).toBe("okundu");
    expect(countedLine({ verb: "read", count: 0, unit: "bilgi" })).toBe("okundu");
  });

  it("a job names its subject, else its Brain; inside its Brain a round keeps its depth", () => {
    const company = {
      ...base,
      subject: { kind: "company" as const, id: null, name: "Örnek Kimya", files: null },
    };
    expect(jobName(company)).toBe("Araştırma · Örnek Kimya");
    expect(jobName({ ...base, subject: null })).toBe("Araştırma · Örnek Lojistik");
    expect(tileName(company, "ornek-lojistik", "Derin")).toBe("Araştırma · Derin");
    const meeting = {
      ...base,
      kind: "summary" as const,
      subject: { kind: "meeting" as const, id: guid(9), name: "Örnek görüşme", files: null },
    };
    expect(tileName(meeting, "ornek-lojistik")).toBe("Özet · Örnek görüşme");
    // At the HQ a meeting keeps its Brain beside it.
    expect(jobName(meeting)).toBe("Özet · Örnek görüşme · Örnek Lojistik");
    const drop = {
      ...base,
      kind: "upload" as const,
      subject: { kind: "drop" as const, id: null, name: null, files: 4 },
    };
    expect(jobName(drop)).toBe("Ekle · 4 dosya · Örnek Lojistik");
  });
});

const TEAMS = brainTeamsReply.parse({
  teams: [
    {
      key: "arastirma",
      mark: "AR",
      name: "Araştırma",
      starts: ["research_round"],
      open_jobs: 0,
      line: null,
      steps: [],
      waiting: 0,
      oldest_waiting: null,
      last_job_at: null,
    },
  ],
});
const everywhere = teamJobsReply.parse({
  jobs: [
    {
      id: guid(50),
      worker: "research-plan",
      kind: "research",
      brain: { slug: "ornek-kimya", name: "Örnek Kimya" },
      started_by: ME,
      state: "done",
      wait: null,
      at: null,
      stop_reason: null,
      ended_by: null,
      started_at: ago(30),
      ended_at: ago(10),
      cost_usd: 1.2,
      subject: { kind: "company", id: null, name: "Örnek Kimya A.Ş.", files: null },
    },
  ],
  next: null,
  next_id: null,
});
const team = (role: string): Replies => ({
  ...signedIn,
  "GET /api/me": [200, { ...me, person: { ...me.person, role } }],
  "GET /api/brains/ornek-sirket/teams": [200, TEAMS],
  "GET /api/brains/ornek-sirket/teams/arastirma/jobs": [
    200,
    { jobs: [], next: null, next_id: null },
  ],
  "GET /api/teams/arastirma/jobs": [200, everywhere],
});

describe("Bütün Beyinlerde on our own team's page", () => {
  it("a founder sees the team's jobs in every Brain, each named by its subject", async () => {
    open("/brains/ornek-sirket/teams/arastirma", team("founder"));
    const list = await screen.findByRole("list", { name: "Bütün Beyinlerde" });
    const row = within(list).getByRole("link");
    expect(row.getAttribute("href")).toBe(`/jobs/${guid(50)}`);
    expect(row.textContent).toContain("Araştırma · Örnek Kimya A.Ş.");
    expect(row.textContent).toContain("1,20 $");
  });

  it("an engineer sees it too; a refusal draws nothing", async () => {
    open("/brains/ornek-sirket/teams/arastirma", team("engineer"));
    expect(await screen.findByRole("list", { name: "Bütün Beyinlerde" })).toBeTruthy();
    cleanup();
    open("/brains/ornek-sirket/teams/arastirma", {
      ...team("founder"),
      "GET /api/teams/arastirma/jobs": [403, { error: "not_allowed" }],
    });
    await screen.findByText("Bu ekibin bu Beyinde henüz işi yok.");
    await new Promise((done) => setTimeout(done, 100));
    expect(screen.queryByText("Bütün Beyinlerde")).toBeNull();
  });

  it("a guest is not asked, and sees no list and no money", async () => {
    const { count } = open("/brains/ornek-sirket/teams/arastirma", team("guest"));
    await screen.findByText("Bu ekibin bu Beyinde henüz işi yok.");
    await new Promise((done) => setTimeout(done, 100));
    expect(count("GET /api/teams/arastirma/jobs")).toBe(0);
    expect(screen.queryByRole("list", { name: "Bütün Beyinlerde" })).toBeNull();
  });
});
