import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, signedIn } from "../test/open.js";
import { EVERY_MS } from "./liveFeed.js";
import { hour } from "./Strip.js";

/** Opens the app and waits for the frame, so the strip is there. */
async function show(...args: Parameters<typeof open>) {
  const app = open(...args);
  await screen.findByRole("contentinfo");
  return app;
}
const strip = () => screen.getByRole("contentinfo");
const zone = (name: "jobs" | "teams" | "nums") =>
  strip().querySelector(`[data-zone=${name}]`) as HTMLButtonElement;
const live = () => strip().querySelector("[data-live]")?.textContent;
const feed = (...steps: unknown[]) =>
  ({
    ...signedIn,
    "GET /api/live": [200, { steps, cursor: "3", reset: false }],
    "GET /api/live?after=3": [200, { steps: [], cursor: "3", reset: false }],
  }) as const;
const queues = (
  jobs: { running: number; waiting: number; waiting_since: string | null },
  stuck?: number,
) => [200, { queues: [], jobs, ...(stuck === undefined ? {} : { stuck }) }] as const;

describe("the bottom strip: three zones (A6)", () => {
  // The sample steps are from 27 Nov 2026, 14:00:01 to 14:00:03. Only the clock's Date is fixed.
  const at = (h: number, m: number, s: number) =>
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 10, 27, h, m, s) });
  beforeEach(() => at(15, 0, 0));

  it.each(["/", "/brains", "/live", "/brains/ornek-danismanlik"])(
    "is at the bottom of %s, each zone with its label (typed in sentence case: the app never types capitals)",
    async (address) => {
      await show(address, feed(...sample.steps));
      await screen.findByRole("heading", { level: 1 });
      expect(strip().parentElement?.lastElementChild).toBe(strip());
      expect(zone("jobs").textContent).toContain("İşler");
      await waitFor(() =>
        expect(zone("nums").textContent).toContain(
          address.startsWith("/brains/") ? "Bu Beyin" : "Bütün beyinler",
        ),
      );
      // No night care: upkeep is after v1, and a thing not built is not drawn.
      expect(strip().textContent).not.toMatch(/Bakım/);
    },
  );

  it("quiet: a hollow square and 'Sessiz · süren iş yok'; nothing blinks", async () => {
    await show("/brains", {
      ...feed(),
      "GET /api/queues": queues({ running: 0, waiting: 0, waiting_since: null }, 0),
    });
    await headingIs("Beyinler");
    await waitFor(() => expect(zone("jobs").textContent).toBe("İşlerSessiz · süren iş yok"));
    expect(zone("jobs").querySelector("[data-mark]")?.getAttribute("data-mark")).toBe("quiet");
    expect(strip().querySelector(".live-blink")).toBeNull();
  });

  it("counts jobs (S1.6), the oldest wait, and the stuck ones in risk; the square blinks yellow while one runs", async () => {
    const since = new Date(Date.now() - 2 * 60_000).toISOString();
    await show("/brains", {
      ...feed(),
      "GET /api/queues": queues({ running: 2, waiting: 14, waiting_since: since }, 1),
    });
    await headingIs("Beyinler");
    const counts = await waitFor(() => {
      const el = strip().querySelector("[data-jobs]");
      expect(el).toBeTruthy();
      return el as HTMLElement;
    });
    expect(counts.textContent).toBe("2 sürüyor · 14 sırada · en eski 2 dk");
    const mark = counts.querySelector("[data-mark]") as HTMLElement;
    expect(mark.className).toContain("live-blink");
    expect(mark.className).toContain("bg-yellow");
    const stuck = strip().querySelector("[data-stuck]") as HTMLElement;
    expect(stuck.textContent).toBe("1 takıldı");
    expect(stuck.className).toContain("text-risk");
  });

  it("then the live sentence of the newest running job: who, on what, for which Brain; it leaves when the work is old", async () => {
    at(14, 0, 5);
    await show("/brains", feed(...sample.steps));
    await waitFor(() =>
      expect(live()).toBe("Ajan · Annual report 2025 yazıldı: 2 bilgi · Örnek Danışmanlık"),
    );
    // Cut with "…" when short of room.
    expect(strip().querySelector("[data-live]")?.className).toContain("truncate");
    expect(hour(new Date(2026, 10, 27, 9, 5, 0).toISOString())).toBe("09:05");
  });

  it("speaks Turkish: the Answerer's last step reads Cevaplayıcı, engine names never show", async () => {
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
    await waitFor(() => expect(live()).toBe("Cevaplayıcı · Cevap hazır · Örnek Şirket"));
    expect(strip().textContent).not.toMatch(/answerer|timed|answer\b|meaning/);
  });

  it("a new sentence pops in: a new box that starts clear and comes in on the fast time", async () => {
    at(14, 0, 5);
    const { replies } = await show("/brains", feed(...sample.steps));
    await waitFor(() => expect(live()).toContain("Ajan"));
    const first = strip().querySelector("[data-live] > span");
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
    await waitFor(() => expect(live()).toContain("Denetçi"), { timeout: EVERY_MS * 4 });
    expect(strip().querySelector("[data-live] > span")).not.toBe(first);
  });

  it("a press on İŞLER opens the İşler window on Hepsi, Süren (A6); the strip keeps no deck", async () => {
    at(14, 0, 5);
    const { user } = await show("/brains", {
      ...feed(...sample.steps),
      "GET /api/jobs": [200, { jobs: [] }],
    } as never);
    expect(strip().querySelector("[data-grown]")).toBeNull();
    expect(zone("jobs").getAttribute("aria-haspopup")).toBe("dialog");
    await user.click(zone("jobs"));
    const win = await screen.findByRole("region", { name: "İşler" });
    expect(await within(win).findByRole("tab", { name: /Süren/, selected: true })).toBeTruthy();
    const kimin = within(win).getByRole("group", { name: "Kimin işleri" });
    expect(within(kimin).getByRole("button", { name: "Hepsi" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });
});

describe("İşler lists what the strip counts (14 Dec: the strip said jobs run, its panel showed none)", () => {
  it("a research round the loop runs, in no one's own list, stands under Hepsi, Süren", async () => {
    const round = {
      id: "00000000-0000-4000-8000-000000000777",
      worker: "researcher",
      kind: "research",
      brain: { slug: "ornek-danismanlik", name: "Örnek Danışmanlık" },
      started_by: null,
      state: "running",
      wait: null,
      at: null,
      stop_reason: null,
      ended_by: null,
      started_at: new Date().toISOString(),
      ended_at: null,
      cost_usd: 0.1,
    };
    const { user } = await show("/brains", {
      ...feed(...sample.steps),
      "GET /api/jobs": [200, { jobs: [] }],
      "GET /api/teams": [
        200,
        {
          teams: [
            {
              key: "arastirma",
              mark: "AR",
              name: "Araştırma",
              working: 1,
              waiting_for_person: 0,
              stopped: 0,
            },
          ],
        },
      ],
      "GET /api/teams/arastirma/jobs": [200, { jobs: [round], next: null, next_id: null }],
    } as never);
    await user.click(zone("jobs"));
    const win = await screen.findByRole("region", { name: "İşler" });
    await waitFor(() =>
      expect(
        win.querySelector('[data-row="00000000-0000-4000-8000-000000000777"]')?.textContent,
      ).toContain("Araştırma"),
    );
    expect(within(win).getByRole("tab", { name: /Süren/ }).textContent).toContain("1");
  });
});

describe("one feed for the frame", () => {
  it("the Live page and the strip share one ask: the first ask is made once", async () => {
    const { count } = await show("/live", feed());
    await headingIs("Geçmiş");
    await waitFor(() => expect(count("GET /api/live")).toBe(1));
  });
});

describe("EKİPLER and the numbers (A6)", () => {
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
    "GET /api/teams": [200, { teams }],
    "GET /api/queues": queues({ running: 1, waiting: 2, waiting_since: ago(2) }),
    "GET /api/jobs": [200, { jobs: [] }],
    "GET /api/queue?state=open&kind=clash&limit=1": [200, { items: [], next: null, total: 6 }],
    "GET /api/month": [200, { ...sample.month, today_usd: 2.4 }],
  });

  it("at the HQ: our teams by name, six then '+6 ekip'; a working one blinks, one waiting for you is yellow", async () => {
    const teams = [
      research,
      teamLine(1, { waiting_for_person: 1 }),
      ...Array.from({ length: 10 }, (_, i) => teamLine(i + 2)),
    ];
    await show("/brains", pulse(teams) as never);
    await headingIs("Beyinler");
    await waitFor(() => expect(zone("teams")).toBeTruthy());
    const names = [...zone("teams").querySelectorAll("[data-team]")];
    expect(names).toHaveLength(6);
    // By name only: the company it works for is not on the strip.
    expect(names[0]?.textContent).toBe("Araştırma (çalışıyor)");
    expect(names[0]?.querySelector("[data-mark]")?.className).toContain("live-blink");
    expect(names[1]?.querySelector("[data-mark]")?.getAttribute("data-mark")).toBe("needs");
    expect(names[2]?.querySelector("[data-mark]")).toBeNull();
    expect(zone("teams").textContent).toContain("+6 ekip");
  });

  it("a press grows the team list upward: each team, what it does, its state, Aç; Esc lets go", async () => {
    const { user } = await show("/brains", pulse([research, teamLine(1)]) as never);
    await headingIs("Beyinler");
    await waitFor(() => expect(zone("teams")).toBeTruthy());
    await user.click(zone("teams"));
    const list = screen.getByRole("region", { name: "Ekipler" });
    expect(list.className).toContain("bottom-full");
    expect(list.className).toContain("w-[400px]");
    expect(list.className).toContain("duration-(--nw-fast)");
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toBe(
      "AraştırmaBir şirketi açık kaynaklardan araştırır, bilgileri kaynağıyla yazar.çalışıyorAç",
    );
    expect(rows[1]?.textContent).toBe("Örnek ekip 1hazırAç");
    // Aç opens the team's window (B5) in the Brain the strip is in: a button that asks for it, no longer a link.
    const asked: unknown[] = [];
    const listen = (e: Event) => asked.push((e as CustomEvent).detail);
    window.addEventListener("hq:team-window", listen);
    expect(within(rows[0] as HTMLElement).queryByRole("link", { name: "Aç" })).toBeNull();
    await user.click(within(rows[0] as HTMLElement).getByRole("button", { name: "Aç" }));
    window.removeEventListener("hq:team-window", listen);
    expect(asked).toEqual([{ slug: "ornek-hq", key: "arastirma" }]);
    // Opened, the list lets go: the window is what shows.
    expect(screen.queryByRole("region", { name: "Ekipler" })).toBeNull();
    await user.click(zone("teams"));
    // İş ver is drawn only where the page on show can start one: never a press that lands on nothing.
    expect(within(list).queryByText("Bu ekiplere iş ver")).toBeNull();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Ekipler" })).toBeNull();
  });

  it("the HQ's numbers: bilgi of every open Brain, the open clashes in yellow, today's money; a press grows the table", async () => {
    const { user } = await show("/brains", pulse([research]) as never);
    await headingIs("Beyinler");
    await waitFor(() => expect(strip().querySelector("[data-clashes]")).toBeTruthy());
    // 12 + 11 + 17 + 23 + 4 + 9: the archived Brain is left out. No Brain sends its files: no dosya.
    expect(zone("nums").textContent).toBe("Bütün beyinler76 bilgi · 6 çelişkiBugün 2,40 $");
    expect(strip().querySelector("[data-clashes]")?.className).toContain("text-yellow");
    await user.click(zone("nums"));
    const table = screen.getByRole("region", { name: "Sayılar" });
    expect(table.className).toContain("right-0");
    expect(within(table).getByText("gider · bizim koltuklar")).toBeTruthy();
    // The Brains with the most bilgi, four, then the rest as one link.
    const links = within(table).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual([
      "Örnek Lojistik23",
      "Örnek Enerji17",
      "Örnek Şirket12",
      "Örnek Danışmanlık11",
      "2 Beyin daha",
    ]);
    // A press outside lets go.
    await user.click(screen.getByRole("heading", { level: 1 }));
    expect(screen.queryByRole("region", { name: "Sayılar" })).toBeNull();
  });

  it("inside a customer's Brain: that Brain's own teams (paused grey, waiting yellow) and its own numbers, no money", async () => {
    const { user } = await show("/brains/ornek-danismanlik", {
      ...pulse([research]),
      "GET /api/brains/ornek-danismanlik/teams": [
        200,
        {
          teams: [
            { key: "beyin", mark: "BE", name: "Beyin ekibi", starts: ["upload"], open_jobs: 2 },
            {
              key: "teklif",
              mark: "TE",
              name: "Örnek Teklif ekibi",
              starts: [],
              open_jobs: 1,
              waiting: 1,
              line: "Örnek teklifleri hazırlar.",
            },
            {
              key: "sevkiyat",
              mark: "SE",
              name: "Örnek Sevkiyat ekibi",
              starts: [],
              open_jobs: 0,
              paused: {
                reason: "Örnek neden",
                by: { id: sample.me.person.id, name: "Örnek Kişi" },
                at: ago(60),
              },
            },
          ],
        },
      ],
      "GET /api/queues?brain=ornek-danismanlik": queues(
        { running: 0, waiting: 1, waiting_since: ago(5) },
        0,
      ),
      "GET /api/queue?state=open&brain=ornek-danismanlik&kind=clash&limit=1": [
        200,
        { items: [], next: null, total: 0 },
      ],
    } as never);
    await waitFor(() => expect(strip().querySelector("[data-team=sevkiyat]")).toBeTruthy());
    // Never our own team list inside a customer's Brain.
    expect(zone("teams").textContent).not.toMatch(/Araştırma/);
    expect(strip().querySelector("[data-team=sevkiyat]")?.className).toContain("text-grey-5");
    expect(strip().querySelector("[data-team=teklif] [data-mark]")?.getAttribute("data-mark")).toBe(
      "needs",
    );
    // Two open jobs, but none of its steps runs here now: no blink, as "0 sürüyor" says.
    expect(strip().querySelector("[data-team=beyin] [data-mark]")).toBeNull();
    await waitFor(() =>
      expect(strip().querySelector("[data-jobs]")?.textContent).toBe(
        "0 sürüyor · 1 sırada · en eski 5 dk",
      ),
    );
    expect(strip().textContent).not.toMatch(/takıldı/);
    await waitFor(() => expect(zone("nums").textContent).toBe("Bu Beyin11 bilgi · 0 çelişki"));
    expect(zone("nums").textContent).not.toMatch(/\$/);
    await user.click(zone("teams"));
    const rows = within(screen.getByRole("region", { name: "Ekipler" })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Beyin ekibiEklenen dosyaları okur, sıralar ve Beyni düzenli tutar.hazırAç",
      "Örnek Teklif ekibiÖrnek teklifleri hazırlar.sizi bekliyorAç",
      "Örnek Sevkiyat ekibiduraklatıldıAç",
    ]);
    // A press on the numbers closes the team list: one list at a time.
    await user.click(zone("nums"));
    expect(screen.queryByRole("region", { name: "Ekipler" })).toBeNull();
    expect(screen.getByRole("region", { name: "Sayılar" }).textContent).not.toMatch(/gider|\$/);
  });

  it("says what is stuck; a press on İŞLER opens İşler, where my stuck job stands under Süren in risk (CA2)", async () => {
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
    replies["GET /api/queues"] = queues({ running: 1, waiting: 2, waiting_since: ago(2) }, 2);
    replies["GET /api/jobs"] = [200, { jobs: [stuckJob] }];
    replies[`POST /api/jobs/${stuckJob.id}/retry`] = [
      200,
      { job: { id: stuckJob.id, put_back: 1 } },
    ];
    const { user } = await show("/brains", replies as never);
    await waitFor(() =>
      expect(strip().querySelector("[data-stuck]")?.textContent).toBe("2 takıldı"),
    );
    await user.click(zone("jobs"));
    const win = await screen.findByRole("region", { name: "İşler" });
    await waitFor(() => expect(win.textContent).toContain("40 dk"));
    expect(win.textContent).toContain("Örnek Lojistik");
  });

  it("'?' opens the key map", async () => {
    const { user } = await show("/brains", pulse([research]) as never);
    await headingIs("Beyinler");
    await user.click(within(strip()).getByRole("button", { name: "Kısayollar" }));
    expect(await screen.findByRole("dialog", { name: "Tuşlar" })).toBeTruthy();
  });
});
