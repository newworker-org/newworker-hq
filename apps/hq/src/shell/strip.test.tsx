import { act, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, signedIn } from "../test/open.js";
import { EVERY_MS } from "./liveFeed.js";
import { hour, POINT_MS } from "./Strip.js";

/** Opens the app and waits for the frame, so the strip is there. */
async function show(...args: Parameters<typeof open>) {
  const app = open(...args);
  await screen.findByRole("contentinfo");
  return app;
}
const strip = () => screen.getByRole("contentinfo");
const square = () => strip().querySelector("button i") as HTMLElement;
const feed = (...steps: unknown[]) =>
  ({
    ...signedIn,
    "GET /api/live": [200, { steps, cursor: "3", reset: false }],
    "GET /api/live?after=3": [200, { steps: [], cursor: "3", reset: false }],
  }) as const;

describe("the live strip", () => {
  // The sample steps are from 27 Nov 2026, 14:00:01 to 14:00:03. Only the clock's Date is fixed.
  const at = (h: number, m: number, s: number) =>
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 27, h, m, s) });
  beforeEach(() => at(15, 0, 0));

  it.each(["/", "/brains", "/live", "/brains/ornek-danismanlik"])(
    "is at the bottom of %s",
    async (address) => {
      await show(address, feed(...sample.steps));
      await screen.findByRole("heading", { level: 1 });
      expect(strip().parentElement?.lastElementChild).toBe(strip());
      expect(
        await within(strip()).findByText("Ajan", { selector: "[data-newest] span" }),
      ).toBeTruthy();
    },
  );

  it("quiet: a hollow square that does not blink, and a plain line when there is no step", async () => {
    await show("/brains", feed());
    await headingIs("Beyinler");
    expect(await within(strip()).findByText("Henüz bir satır yok.")).toBeTruthy();
    expect(square().className).not.toContain("live-blink");
    expect(square().className).not.toContain("bg-");
    expect(square().className).toContain("border-grey-5");
  });

  it("the middle holds the newest line: hour, who, what, on what", async () => {
    await show("/brains", feed(...sample.steps));
    await headingIs("Beyinler");
    const line = await within(strip()).findByText("Ajan", { selector: "[data-newest] span" });
    expect(line.parentElement?.textContent).toBe(
      "14:00AjanAnnual report 2025 yazıldı: 2 bilgi · Örnek Danışmanlık",
    );
    expect(hour(new Date(2026, 10, 27, 9, 5, 0).toISOString())).toBe("09:05");
  });

  it("speaks Turkish: the Answerer's last step reads Cevaplayıcı · cevap hazır, engine names never show", async () => {
    at(14, 0, 5);
    await show(
      "/brains",
      feed(
        sample.step(1, {
          worker: "answerer",
          verb: "ran",
          target: "meaning:question",
          task_id: "00000000-0000-4000-8000-000000000199",
        }),
        sample.step(2, { worker: "answerer", verb: "timed", target: "answer" }),
      ),
    );
    const line = await within(strip()).findByText("Cevaplayıcı", {
      selector: "[data-newest] span",
    });
    expect(line.parentElement?.textContent).toBe("14:00CevaplayıcıCevap hazır · Örnek Şirket");
    expect(strip().textContent).not.toMatch(/answerer|timed|answer|meaning/);
    expect(strip().textContent).toContain("Soru çalıştı");
  });

  it("the square blinks and is grey while something runs, and never yellow", async () => {
    at(14, 0, 10);
    await show("/brains", feed(...sample.steps));
    await within(strip()).findByText("Ajan", { selector: "[data-newest] span" });
    expect(square().className).toContain("live-blink");
    expect(square().className).toContain("bg-grey-5");
    expect(strip().innerHTML).not.toMatch(/yellow/);
  });

  it("goes quiet by itself once the last step is old", async () => {
    at(14, 0, 12);
    await show("/brains", feed(...sample.steps));
    await within(strip()).findByText("Ajan", { selector: "[data-newest] span" });
    expect(square().className).toContain("live-blink");
    act(() => void vi.setSystemTime(new Date(2026, 10, 27, 14, 1, 0)));
    // The timer is real: it fires about six seconds after the step went stale.
    await waitFor(() => expect(square().className).not.toContain("live-blink"), {
      timeout: 10_000,
    });
  }, 14_000);

  it("a failure that was seen has left the strip: the newest line is the newest one that is not a failure (M8)", async () => {
    sessionStorage.setItem("hq.strip.seen", JSON.stringify([3]));
    await show(
      "/brains",
      feed(
        sample.step(2, { worker: "reader", verb: "read", target: "Fatura 1", claims: 3 }),
        sample.step(3, { worker: "reporter", verb: "failed", state: "failed", target: null }),
      ),
    );
    const line = await within(strip()).findByText("Okuyucu", { selector: "[data-newest] span" });
    expect(line.parentElement?.textContent).toContain("Fatura 1 okundu: 3 bilgi");
    expect(strip().querySelector("[data-newest]")?.textContent).not.toMatch(/Raporcu|olmadı/);
    sessionStorage.clear();
  });

  it("a failure that stands says why, once (M8)", async () => {
    sessionStorage.clear();
    await show(
      "/brains",
      feed(
        sample.step(3, {
          worker: "reporter",
          verb: "briefed",
          state: "failed",
          target: null,
          reason: "timeout",
        }),
      ),
    );
    const line = await within(strip()).findByText("Raporcu", { selector: "[data-newest] span" });
    expect(line.parentElement?.textContent).toContain("Yapılamadı (model zamanında yanıt vermedi)");
    sessionStorage.clear();
  });

  it("has no daily count: it cannot be made from the steps the service sends", async () => {
    await show("/brains", feed(...sample.steps));
    await within(strip()).findByText("Ajan", { selector: "[data-newest] span" });
    expect(strip().textContent).not.toMatch(/bugün|satır\b.*\d|\d+ satır/);
  });

  it("a new line pops in: it is a new box that starts clear and comes in on the fast time", async () => {
    const { replies } = await show("/brains", feed(...sample.steps));
    const first = (await within(strip()).findByText("Ajan", { selector: "[data-newest] span" }))
      .parentElement;
    expect(first?.className).toContain("starting:opacity-0");
    expect(first?.className).toContain("duration-(--nw-fast)");
    replies["GET /api/live?after=3"] = [
      200,
      {
        steps: [sample.step(4, { worker: "checker", verb: "checked" })],
        cursor: "4",
        reset: false,
      },
    ];
    const next = (
      await within(strip()).findByText(
        "Denetçi",
        { selector: "[data-newest] span" },
        { timeout: EVERY_MS * 4 },
      )
    ).parentElement;
    expect(next).not.toBe(first);
    expect(strip().querySelector("[data-newest]")?.textContent).toContain("Denetçi");
  });

  it("pointing grows it upward to 7 lines after a short rest; leaving takes it back", async () => {
    at(14, 0, 10);
    // Nine tasks, each working now: the deck has a row for each, and shows seven.
    const many = Array.from({ length: 9 }, (_, i) =>
      sample.step(i + 1, {
        target: `kayıt ${i + 1}.pdf`,
        task_id: `00000000-0000-4000-8000-00000000020${i}`,
      }),
    );
    const { user } = await show("/brains", {
      ...feed(...many),
      "GET /api/live?after=9": [200, { steps: [], cursor: "9", reset: false }],
    });
    await within(strip()).findByText("Model denemesi", { selector: "[data-newest] span" });
    const grown = () => strip().querySelector("[data-grown]");
    expect(grown()?.getAttribute("data-grown")).toBe("false");
    await user.hover(strip());
    expect(grown()?.getAttribute("data-grown")).toBe("false");
    await waitFor(() => expect(grown()?.getAttribute("data-grown")).toBe("true"), {
      timeout: POINT_MS * 4,
    });
    const lines = within(strip()).getAllByRole("listitem", { hidden: true });
    expect(lines).toHaveLength(7);
    expect(lines[0]?.textContent).toContain("kayıt 9.pdf");
    // It grows over the page: out of the flow, upward.
    expect(grown()?.className).toContain("absolute");
    expect(grown()?.className).toContain("bottom-full");
    expect(grown()?.className).toContain("duration-(--nw-panel)");
    // It stops at the panel's left edge when the panel is open.
    expect(grown()?.className).toContain("group-data-[panel=open]/frame:right-panel");
    // At every width, so under 1024 px it never lies over the open panel.
    expect(grown()?.className).not.toContain("side:group-data");
    await user.unhover(strip());
    expect(grown()?.getAttribute("data-grown")).toBe("false");
  });

  it("a click on the square pins it; Esc never takes a saved Sabit deck back, it goes on to the panel", async () => {
    const { user } = await show("/brains", feed(...sample.steps));
    await within(strip()).findByText("Ajan", { selector: "[data-newest] span" });
    const handle = within(strip()).getByRole("button", { name: /Canlı şerit/ });
    const grown = () => strip().querySelector("[data-grown]")?.getAttribute("data-grown");
    await user.click(handle);
    expect(handle.getAttribute("aria-pressed")).toBe("true");
    expect(grown()).toBe("true");
    // A question opens the panel too. The first Esc leaves its field, the second closes the panel:
    // the deck stays Sabit, because that is a choice kept in this browser.
    await user.keyboard(",");
    await user.keyboard("{Escape}");
    expect(handle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("complementary", { hidden: true }).getAttribute("aria-hidden")).toBe(
      "false",
    );
    await user.keyboard("{Escape}");
    expect(handle.getAttribute("aria-pressed")).toBe("true");
    expect(grown()).toBe("true");
    expect(localStorage.getItem("hq.deck")).toBe("pin");
    expect(screen.getByRole("complementary", { hidden: true }).getAttribute("aria-hidden")).toBe(
      "true",
    );
  });

  it("Esc lets go of a deck the pointer has grown (Gizli), before the panel", async () => {
    const { user } = await show("/brains", feed(...sample.steps));
    await within(strip()).findByText("Ajan", { selector: "[data-newest] span" });
    const grown = () => strip().querySelector("[data-grown]")?.getAttribute("data-grown");
    await user.hover(strip());
    await waitFor(() => expect(grown()).toBe("true"), { timeout: POINT_MS * 4 });
    await user.keyboard("{Escape}");
    expect(grown()).toBe("false");
  });
});

describe("one feed for the frame", () => {
  it("the Live page and the strip share one ask: the first ask is made once", async () => {
    const { count } = await show("/live", feed());
    await headingIs("Geçmiş");
    await waitFor(() => expect(count("GET /api/live")).toBe(1));
  });
});

describe("the bottom strip: the system's pulse, the teams of the view, this place's numbers (W2.1)", () => {
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
  const teamLine = (i: number, rest = {}) => ({
    key: `t${i}`,
    mark: "OR",
    name: `Örnek ekip ${i}`,
    working: 0,
    waiting_for_person: 0,
    stopped: 0,
    ...rest,
  });
  const research = {
    key: "arastirma",
    mark: "AR",
    name: "Araştırma",
    working: 1,
    waiting_for_person: 0,
    stopped: 0,
  };
  const pulse = (teams: unknown[]) => ({
    ...signedIn,
    "GET /api/live": [
      200,
      {
        steps: [
          sample.step(1, {
            worker: "research-plan",
            at: ago(0),
            brain_slug: "ornek-lojistik",
            brain_name: "Örnek Lojistik",
          }),
        ],
        cursor: "3",
        reset: false,
      },
    ],
    "GET /api/live?after=3": [200, { steps: [], cursor: "3", reset: false }],
    "GET /api/teams": [200, { teams }],
    "GET /api/queues": [
      200,
      {
        queues: [
          {
            worker: "reader",
            queued: 14,
            queued_since: ago(2),
            money: 0,
            money_since: null,
            person: 0,
            person_since: null,
          },
        ],
        // S1.6: 14 tasks wait, in 2 jobs; one job runs. The strip counts jobs.
        jobs: { running: 1, waiting: 2, waiting_since: ago(2) },
      },
    ],
    "GET /api/jobs": [200, { jobs: [] }],
  });

  it("at the HQ: what runs, what waits with the oldest wait, our teams with their company; twelve teams fold into +6 ekip", async () => {
    const teams = [research, ...Array.from({ length: 11 }, (_, i) => teamLine(i + 1))];
    const { user } = await show("/brains", pulse(teams) as never);
    await headingIs("Beyinler");
    const running = await within(strip()).findByRole("button", { name: /iş sürüyor/ });
    expect(running.textContent).toBe("1iş sürüyor");
    // Jobs, not tasks (S1.6): 14 tasks of 2 jobs wait.
    const queued = await within(strip()).findByRole("button", { name: /sırada/ });
    expect(queued.textContent).toBe("2sırada · en eski 2 dk");
    // Nothing says "stuck": no read of the system's stuck jobs exists.
    expect(strip().textContent).not.toMatch(/takıldı/i);
    const list = await within(strip()).findByRole("list", { name: "Ekipler" });
    expect(within(list).getByText("Araştırma · Örnek Lojistik")).toBeTruthy();
    expect(within(list).getAllByRole("listitem")).toHaveLength(7);
    await user.click(within(list).getByRole("button", { name: "+6 ekip" }));
    expect(await screen.findByRole("tab", { name: /Ekipler/, selected: true })).toBeTruthy();
    await user.click(queued);
    expect(await screen.findByRole("tab", { name: /Sırada/, selected: true })).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "Sırada" })).getByText("14 sırada"),
    ).toBeTruthy();
  });

  it("inside a customer's Brain: that Brain's own teams and its own wait (CA1, CA2)", async () => {
    await show("/brains/ornek-danismanlik", {
      ...pulse([research]),
      "GET /api/brains/ornek-danismanlik/teams": [
        200,
        {
          teams: [
            { key: "beyin", mark: "BE", name: "Beyin ekibi", starts: ["upload"], open_jobs: 2 },
          ],
        },
      ],
      "GET /api/queues?brain=ornek-danismanlik": [
        200,
        {
          queues: [
            {
              worker: "reader",
              queued: 3,
              queued_since: ago(5),
              money: 0,
              money_since: null,
              person: 0,
              person_since: null,
            },
          ],
          jobs: { running: 0, waiting: 1, waiting_since: ago(5) },
          stuck: 0,
        },
      ],
    } as never);
    const list = await within(strip()).findByRole("list", { name: "Ekipler" });
    expect(within(list).getByText("Beyin ekibi")).toBeTruthy();
    // Two open jobs, but none of its steps runs here now: the sign is grey, as "0 iş sürüyor" says.
    expect(within(list).getByTitle("Boşta")).toBeTruthy();
    // Never our own team list inside a customer's Brain.
    expect(within(list).queryByText(/Araştırma/)).toBeNull();
    const queued = await within(strip()).findByRole("button", { name: /sırada/ });
    expect(queued.textContent).toBe("1sırada · en eski 5 dk");
    expect(strip().textContent).not.toMatch(/takıldı/);
  });

  it("says what is stuck in the risk colour; Sorunlar lists my stuck job with Tekrar dene and its cost (CA2, CA3)", async () => {
    const stuckJob = {
      id: "00000000-0000-4000-8000-000000000777",
      worker: "research-plan",
      kind: "research",
      brain: { slug: "ornek-lojistik", name: "Örnek Lojistik" },
      started_by: { id: sample.me.person.id, name: "Örnek Kişi" },
      state: "running",
      wait: null,
      at: {
        step_id: "00000000-0000-4000-8000-000000000778",
        worker: "fetcher",
        state: "running",
        since: ago(40),
        done: 1,
        total: 3,
      },
      stop_reason: null,
      ended_by: null,
      started_at: ago(60),
      ended_at: null,
      cost_usd: 0,
    };
    const replies = pulse([research]) as Record<string, unknown>;
    replies["GET /api/queues"] = [
      200,
      { ...((replies["GET /api/queues"] as [number, object])[1] as object), stuck: 2 },
    ];
    replies["GET /api/jobs"] = [200, { jobs: [stuckJob] }];
    // The last step came before the job stopped moving: the stuck job is the newest news.
    replies["GET /api/live"] = [
      200,
      {
        steps: [
          sample.step(1, {
            worker: "research-plan",
            at: ago(50),
            brain_slug: "ornek-lojistik",
            brain_name: "Örnek Lojistik",
          }),
        ],
        cursor: "3",
        reset: false,
      },
    ];
    replies[`POST /api/jobs/${stuckJob.id}/retry`] = [
      200,
      { job: { id: stuckJob.id, put_back: 1 } },
    ];
    const { user } = await show("/brains", replies as never);
    const stuck = await within(strip()).findByRole("button", { name: /takıldı/ });
    expect(stuck.textContent).toBe("2takıldı");
    expect(stuck.className).toContain("text-risk");
    // My stuck job is the newest news on the strip's line, never "Henüz bir satır yok.".
    expect(
      await within(strip()).findByText("Araştırma · Örnek Lojistik takıldı · 40 dk"),
    ).toBeTruthy();
    expect(within(strip()).queryByText("Henüz bir satır yok.")).toBeNull();
    await user.click(stuck);
    // Opened by a press, the deck takes its room: the page above moves up, nothing is half hidden.
    expect(document.getElementById("alt-serit-liste")?.className).toContain("relative");
    expect(await screen.findByRole("tab", { name: /Sorunlar/, selected: true })).toBeTruthy();
    const list = await screen.findByRole("list", { name: "Takılan işler" });
    expect(list.textContent).toContain("Araştırma · Örnek Lojistik");
    expect(list.textContent).toContain("Takıldı · 40 dk");
    expect(
      screen.getByText(
        "Tekrar denerseniz adım baştan çalışır. Yarıda kalan kısmın ücreti geri gelmez.",
      ),
    ).toBeTruthy();
    // The strip counts every stuck job here; the one that is not mine is counted, not listed.
    expect(
      screen.getByText(/1 iş daha takıldı; bu liste yalnız sizin işlerinizi gösterir/),
    ).toBeTruthy();
    await user.click(within(list).getByRole("button", { name: "Tekrar dene" }));
    expect(await within(list).findByText("Sıraya kondu")).toBeTruthy();
  });
});
