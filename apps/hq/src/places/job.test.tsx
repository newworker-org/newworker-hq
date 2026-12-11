// The job page (/jobs/<id>, A2.3): steps with their notes in time, the waiting card on top, a stuck job's
// Tekrar dene, the note box and İşi bitir while it is open, and a finished job's result first. fetch
// answers with invented replies (Örnek names), each parsed through the contract's own shape.

import { jobEndReply, jobNoteReply, jobReply, queueLine, queueReply } from "@hq/contracts";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { me } from "../test/fixtures.js";
import { open, type Replies, signedIn } from "../test/open.js";
import { day, dollars, jobWord, lineOf, stepSentence, when } from "./Job.js";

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
  last: { verb: "read", at: ago(59 - n) },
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
      state: "running",
      wait: null,
      at: {
        step_id: guid(103),
        worker: "reader",
        state: "running",
        since: ago(1),
        done: 2,
        total: 3,
      },
      stop_reason: null,
      ended_by: null,
      started_at: ago(60),
      ended_at: null,
      cost_usd: 0.06,
      steps: [step(1), step(2), step(3, { state: "running", ended_at: null })],
      more: false,
      notes: [],
      result: null,
      ...rest,
    },
  });

const page = (reply: unknown, more: Replies = {}) =>
  open(`/jobs/${JOB}`, { ...signedIn, [`GET /api/jobs/${JOB}`]: [200, reply], ...more });

const steps = () => Array.from(document.querySelectorAll("[data-step]"));

describe("the job page", () => {
  it("a running job: its name, where it stands, one line per step, the note box and İşi bitir", async () => {
    page(job());
    await screen.findByRole("heading", { level: 1, name: "Araştırma · Örnek Lojistik" });
    expect(screen.getByText("Çalışıyor · 2/3")).toBeTruthy();
    await waitFor(() => expect(steps().length).toBe(3));
    expect(steps()[2]?.getAttribute("data-step")).toBe("running");
    expect(screen.getByRole("button", { name: "Not ekle" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "İşi bitir" })).toBeTruthy();
    // Nothing on this page says Durdur.
    expect(screen.queryByRole("button", { name: /Durdur/ })).toBeNull();
  });

  it("a job that waits for me shows the decision itself on top, the same card as on Bugün", async () => {
    const item = (kind: string, rest: object) =>
      queueLine.parse({
        id: guid(700),
        kind,
        title: `Örnek bekleyen ${kind}`,
        state: "open",
        created_at: ago(30),
        brain: LOJ,
        points_at: null,
        ...rest,
      });
    for (const [reason, word, kind, query, buttons] of [
      ["approve", "onay", "approve", "", ["Onayla", "Reddet"]],
      ["question", "soru", "question", "&kind=question", ["2025", "2024"]],
      ["cap", "sınır", "spend", "&kind=spend", ["Sınırı yükselt", "İşi bitir"]],
    ] as const) {
      const line = item(kind, {
        ...(kind === "question"
          ? {
              question: {
                question: "Hangi yıl?",
                choices: [
                  { key: "y2025", label: "2025" },
                  { key: "y2024", label: "2024" },
                ],
                pick: "y2025",
                why: "Örnek neden.",
                chosen: null,
              },
            }
          : {}),
        ...(kind === "spend" ? { cap: { cap: "job", raisable: true, waiting: 1 } } : {}),
      });
      page(
        job({
          state: "person",
          wait: {
            step_id: guid(103),
            reason,
            since: ago(30),
            until: new Date(Date.now() + 7 * 86_400_000).toISOString(),
            item_id: guid(700),
          },
          steps: [step(1), step(3, { state: "person", wait_reason: reason, ended_at: null })],
        }),
        {
          [`GET /api/queue?state=open&brain=ornek-lojistik${query}&limit=50`]: [
            200,
            queueReply.parse({ items: [line], next: null, next_id: null }),
          ],
        },
      );
      const card = await screen.findByRole("region", { name: "Sizi bekliyor" });
      expect(
        await within(card).findByText(
          word === "onay" ? "Onay" : word === "soru" ? "Soru" : "Sınır",
        ),
      ).toBeTruthy();
      const decide = await within(card).findByRole("group", { name: "Karar" });
      expect(
        within(decide)
          .getAllByRole("button")
          .map((b) => b.textContent),
      ).toEqual([...buttons]);
      cleanup();
    }
  });

  it("a waiting card whose item is not among the open ones opens it on Bugün", async () => {
    page(
      job({
        state: "person",
        wait: {
          step_id: guid(103),
          reason: "approve",
          since: ago(30),
          until: ago(-60),
          item_id: guid(700),
        },
      }),
      {
        "GET /api/queue?state=open&brain=ornek-lojistik&limit=50": [
          200,
          queueReply.parse({ items: [], next: null, next_id: null }),
        ],
      },
    );
    const open = await screen.findByRole("link", { name: "Bugün'de aç" });
    expect(open.getAttribute("href")).toBe(`/brains/ornek-lojistik/today?is=${guid(700)}`);
  });

  it("a stuck job says how long and puts itself back in line with Tekrar dene", async () => {
    const retry = `POST /api/jobs/${JOB}/retry`;
    const { user, calls } = page(
      job({
        at: {
          step_id: guid(103),
          worker: "reader",
          state: "running",
          since: ago(25),
          done: 2,
          total: 3,
        },
      }),
      { [retry]: [200, { job: { id: JOB, put_back: 1 } }] },
    );
    const card = await screen.findByRole("region", { name: "Takıldı" });
    expect(screen.getByText("Takıldı · 25 dk")).toBeTruthy();
    await user.click(within(card).getByRole("button", { name: "Tekrar dene" }));
    await waitFor(() => expect(calls.some((c) => c.call === retry)).toBe(true));
  });

  it("a note is sent from the box and sits in the line where it was given", async () => {
    const note = `POST /api/jobs/${JOB}/notes`;
    const { user, calls } = page(
      job({
        notes: [{ id: guid(800), by: ME, body: "Örnek not: yalnızca 2025.", at: ago(57.5) }],
      }),
      {
        [note]: [
          200,
          jobNoteReply.parse({
            note: { id: guid(801), by: ME, body: "Örnek ikinci not", at: ago(0) },
          }),
        ],
      },
    );
    await screen.findByText("Örnek not: yalnızca 2025.");
    // Between the step that started before it and the one after.
    const rows = Array.from(document.querySelectorAll("[data-step],[data-note]")).map((r) =>
      r.hasAttribute("data-note") ? "note" : "step",
    );
    expect(rows).toEqual(["step", "step", "note", "step"]);
    await user.type(screen.getByLabelText("Not"), "Örnek ikinci not");
    await user.click(screen.getByRole("button", { name: "Not ekle" }));
    await waitFor(() => expect(calls.some((c) => c.call === note)).toBe(true));
    expect(calls.find((c) => c.call === note)?.body).toEqual({ body: "Örnek ikinci not" });
  });

  it("İşi bitir asks once, then ends the job", async () => {
    const end = `POST /api/jobs/${JOB}/end`;
    const { user, calls } = page(job(), {
      [end]: [200, jobEndReply.parse({ job: { id: JOB, state: "stopped", stopped: 1 } })],
    });
    await user.click(await screen.findByRole("button", { name: "İşi bitir" }));
    const kept = await screen.findByText("Şimdiye kadar yapılan saklanır.");
    const dialog = kept.closest("[data-part='dialog']") as HTMLElement;
    expect(calls.some((c) => c.call === end)).toBe(false);
    await user.click(within(dialog).getByRole("button", { name: "İşi bitir" }));
    await waitFor(() => expect(calls.some((c) => c.call === end)).toBe(true));
  });

  it("a job I ended says so, keeps its steps, and offers no note box", async () => {
    page(
      job({
        state: "stopped",
        stop_reason: "ended",
        ended_by: ME,
        at: null,
        ended_at: ago(5),
        steps: [step(1), step(2, { state: "stopped", stop_reason: "ended" })],
      }),
    );
    await screen.findByText("Durdu: siz bitirdiniz");
    expect(steps().length).toBe(2);
    expect(screen.queryByRole("button", { name: "Not ekle" })).toBeNull();
    expect(screen.queryByRole("button", { name: "İşi bitir" })).toBeNull();
    expect(screen.getByText(/durduruldu · /)).toBeTruthy();
  });

  it("a finished upload shows its result first, a link to its drop", async () => {
    page(
      job({
        kind: "upload",
        state: "done",
        at: null,
        ended_at: ago(5),
        result: { kind: "batch", id: guid(600) },
        upload: { files: 3, at_rest: 3, needs_you: 0, problems: 0 },
      }),
    );
    const result = await screen.findByRole("region", { name: "Sonuç" });
    const steps = screen.getByRole("region", { name: "Adımlar" });
    expect(result.compareDocumentPosition(steps) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(result).getByText("3 dosya · 3 okundu")).toBeTruthy();
    expect(within(result).getByRole("link", { name: "Dosyaları aç" }).getAttribute("href")).toBe(
      `/brains/ornek-lojistik/uploads/${guid(600)}`,
    );
  });

  it("a job of 40 steps draws 40 lines; past the read's limit it says how many it shows", async () => {
    page(
      job({
        steps: Array.from({ length: 40 }, (_, i) => step(i + 1)),
        more: true,
      }),
    );
    await waitFor(() => expect(steps().length).toBe(40));
    expect(screen.getByText("İlk 40 adım gösteriliyor.")).toBeTruthy();
  });

  it("an unknown job opens the place that says so", async () => {
    open(`/jobs/${JOB}`, {
      ...signedIn,
      [`GET /api/jobs/${JOB}`]: [404, { error: { code: "not_found", message: "no" } }],
    });
    await screen.findByRole("heading", { level: 1 });
    expect(document.querySelector("[data-step]")).toBeNull();
  });
});

describe("the job page's words", () => {
  const base = job().job;
  it("say who ended a job, and why one stopped", () => {
    const stopped = { ...base, state: "stopped" as const, at: null };
    expect(jobWord({ ...stopped, stop_reason: "ended", ended_by: ME }, Date.now(), ME.id)).toBe(
      "Durdu: siz bitirdiniz",
    );
    expect(
      jobWord(
        { ...stopped, stop_reason: "ended", ended_by: { id: guid(901), name: "Örnek Ortak" } },
        Date.now(),
        ME.id,
      ),
    ).toBe("Durdu: Örnek Ortak bitirdi");
    expect(jobWord({ ...stopped, stop_reason: "cap" }, Date.now())).toBe(
      "Durdu: sınır yükseltilmedi",
    );
    expect(jobWord({ ...stopped, stop_reason: "wait_expired" }, Date.now())).toBe(
      "Durdu: cevap gelmedi",
    );
    expect(jobWord({ ...stopped, stop_reason: "brain" }, Date.now())).toBe(
      "Durdu: Beyin durduruldu",
    );
  });

  it("write dollars in the Turkish form", () => {
    expect(dollars(0.21)).toBe("0,21 $");
    expect(dollars(0.0042)).toBe("0,0042 $");
    expect(dollars(0)).toBe("");
  });

  it("give a last day as a day, even when it is today", () => {
    expect(day(new Date(2026, 11, 11, 14, 32).toISOString())).toBe("11.12.2026");
  });

  it("give a date as gün.ay.yıl, and only the hour today", () => {
    const now = new Date(2026, 11, 11, 15, 0);
    expect(when(new Date(2026, 11, 11, 9, 5).toISOString(), now)).toBe("09:05");
    expect(when(new Date(2026, 11, 9, 14, 32).toISOString(), now)).toBe("09.12.2026 14:32");
  });

  it("a step waiting for me names its reason; one not started says so", () => {
    const s = base.steps[0];
    if (!s) throw new Error("no step");
    expect(stepSentence({ ...s, state: "person", wait_reason: "question" })).toBe(
      "Sizi bekliyor: soru",
    );
    expect(stepSentence({ ...s, state: "queued", last: null })).toBe("Henüz başlamadı");
    expect(stepSentence({ ...s, state: "queued", last: null }, false)).toBe("Başlamadı");
  });

  it("put a note after every step that started before it", () => {
    const [a, b] = base.steps;
    if (!a || !b) throw new Error("no steps");
    const note = { id: guid(800), by: ME, body: "Örnek", at: b.started_at };
    expect(lineOf([a, b], [note]).map((r) => r.type)).toEqual(["step", "step", "note"]);
  });
});
