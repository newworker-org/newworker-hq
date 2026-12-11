// The live round on the Map (R2.2; design 1, parts 10.2, 10.3, 10.6, 10.7), drawn from the made-up replies in
// samples.ts. Counts and words only; the hosts are invented.

import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api/client.js";
import { Foot, Middle, moneyLook, moneyWords } from "./Foot.js";
import { LiveRound, topicsOf } from "./LiveRound.js";
import { SITES_SHOWN, Sites } from "./Sites.js";
import { type LiveReply, liveSample } from "./samples.js";
import { CHANGE_MS, lineOf, TopLine } from "./TopLine.js";
import { type LiveState, useLiveRound } from "./useLiveRound.js";

afterEach(() => {
  vi.useRealTimers();
});

/** LiveRound with the pressed site held as the Map's view holds it. */
function Pressable({ state, onLight }: { state: LiveState; onLight: (h: string | null) => void }) {
  const [lit, setLit] = useState<string | null>(null);
  return (
    <LiveRound
      state={state}
      left={{ current: null }}
      lit={lit}
      onLight={(h) => {
        setLit(h);
        onLight(h);
      }}
    />
  );
}

describe("the live foot (10.6)", () => {
  it("names the six steps, the pass and the figures, never a silent zero", () => {
    const { container } = render(<Foot round={liveSample("mid").round} />);
    const text = container.textContent ?? "";
    for (const step of ["Liste", "Ara", "Oku", "Yaz", "Birleştir", "Denetle"])
      expect(text).toContain(step);
    expect(text).toContain("tur 2 / 3");
    expect(
      container.querySelector("[data-live-figures]")?.textContent?.replace(/\s+/g, " "),
    ).toMatch(/6\s?site.*23\s?sayfa.*31\s?bilgi.*4\s?bağ/);
    expect(container.querySelector('[data-step="now"]')?.textContent).toContain("Oku");
    expect(text).toContain("1,80 / 12");
  });

  it("turns the money bar yellow from 80%, and risk with Sınıra ulaştı at the cap", () => {
    expect(moneyLook(1.8, 12)).toBe("rest");
    expect(moneyLook(9.6, 12)).toBe("warn");
    expect(moneyLook(12, 12)).toBe("cap");
    expect(moneyWords(1.8, 12)).toMatch(/^1,80 \/ 12/);
    const warn = render(<Foot round={liveSample("cap80").round} />).container;
    expect(warn.querySelector("[data-live-money]")?.getAttribute("data-live-money")).toBe("warn");
    expect(warn.querySelector("progress")?.className).toContain("bg-yellow");
    const cap = render(<Foot round={liveSample("cap").round} />).container;
    expect(cap.querySelector("[data-live-money]")?.getAttribute("data-live-money")).toBe("cap");
    expect(cap.textContent).toContain("Sınıra ulaştı");
    expect(cap.querySelector("progress")?.getAttribute("value")).toBe("100");
  });

  it("while a round waits, says why in the middle: no steps, no zeros, no money; the button takes it off the queue", () => {
    const queued = render(<Foot round={liveSample("queued").round} />).container;
    expect(queued.textContent).toContain("Sırada · önünde 2 iş var");
    expect(queued.textContent).not.toMatch(/\b0\b|\$|Liste/);
    expect(screen.getByRole("button", { name: "Sıradan çıkar" })).toBeTruthy();
    const now = Date.now();
    const stuck = render(<Foot round={liveSample("stuck", now).round} now={now} />).container;
    expect(stuck.textContent).toContain("Takıldı · 12 dk");
    expect(stuck.innerHTML).not.toMatch(/yellow|live-blink/);
  });

  it("at the cap nothing is alive: the step stops in grey and the top line says the round stopped", () => {
    const round = liveSample("cap").round;
    const foot = render(<Foot round={round} />).container;
    expect(foot.querySelector('[data-step="stopped"]')?.textContent).toContain("Denetle");
    expect(foot.querySelector(".live-blink")).toBeNull();
    expect(foot.textContent).not.toContain("Durdur");
    const top = render(<TopLine round={round} note={null} />).container;
    expect(top.textContent).toContain("Sınıra ulaştı · tur durdu");
    expect(top.querySelector(".live-blink")).toBeNull();
  });

  it("stops at a cap a step hit below 100%, and for a role that sees no money, from the round's job", () => {
    for (const round of [liveSample("mid").round, liveSample("nomoney").round]) {
      const foot = render(<Foot round={round} halt="cap" />).container;
      expect(foot.querySelector('[data-step="stopped"]')).not.toBeNull();
      expect(foot.querySelector(".live-blink")).toBeNull();
      expect(foot.textContent).not.toContain("Durdur");
      expect(lineOf(round, null, "cap")?.verb).toBe("Sınıra ulaştı · tur durdu");
    }
  });

  it("waits for a person: steps stop, the top line takes yellow and Cevapla opens the card", () => {
    const round = { ...liveSample("mid").round, state: "person" as const };
    const foot = render(<Foot round={round} />).container;
    expect(foot.querySelector('[data-step="stopped"]')).not.toBeNull();
    expect(foot.querySelector(".live-blink")).toBeNull();
    expect(foot.textContent).toContain("Durdur");
    const href = "/brains/ornek/today?is=i1";
    const top = render(<TopLine round={round} note={null} halt="person" answer={href} />).container;
    expect(top.textContent).toContain("Sizi bekliyor");
    expect(top.textContent).toContain("1 soru");
    expect(top.querySelector(".live-blink")).toBeNull();
    expect(top.querySelector(`a[href="${href}"]`)?.textContent).toContain("Cevapla");
    // With no card to open, it only says it waits.
    const bare = render(<TopLine round={round} note={null} />).container;
    expect(bare.querySelector("a")).toBeNull();
  });

  it("a round stopped at its cap has one move: Sınırı yükselt to its card, or Turu kapat (RCAP1)", async () => {
    const round = liveSample("cap").round;
    const href = "/brains/ornek/today?is=i1";
    const lifted = render(<TopLine round={round} note={null} halt="cap" lift={href} />).container;
    expect(lifted.querySelector(`a[href="${href}"]`)?.textContent).toContain("Sınırı yükselt");
    expect(lifted.textContent).not.toContain("Turu kapat");
    // Never yellow at the cap.
    expect(lifted.innerHTML).not.toMatch(/yellow|bg-yellow/);
    cleanup();
    const end = vi.spyOn(api, "endJob").mockResolvedValue({ stopped: 1 } as never);
    render(<TopLine round={round} note={null} halt="cap" />);
    expect(screen.queryByRole("link", { name: "Sınırı yükselt" })).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "Turu kapat" }));
    expect(end).toHaveBeenCalledWith(round.task_id);
    end.mockRestore();
  });

  it("shows no money to a role that sees none: no bar, no 0,00 $", () => {
    const { container } = render(<Foot round={liveSample("nomoney").round} />);
    expect(container.querySelector("[data-live-money]")).toBeNull();
    expect(container.textContent).not.toMatch(/\$/);
  });
});

describe("a round that waits (10.7)", () => {
  it("says Sırada and why", () => {
    const { container } = render(<Middle round={liveSample("queued").round} now={Date.now()} />);
    expect(container.textContent).toContain("Sırada");
    expect(container.textContent).toContain("Önünde 2 iş var");
    expect(container.textContent).not.toContain("Tekrar dene");
  });

  it("says in the foot why it waits, not a queue of 0 while it waits for the model", () => {
    const r = liveSample("queued").round;
    const w = r.waits as NonNullable<typeof r.waits>;
    const model = { ...r, waits: { ...w, reason: "model" as const, ahead: null } };
    const { container } = render(<Foot round={model} />);
    expect(container.textContent).toContain("Model bekleniyor");
    expect(container.textContent).not.toContain("önünde 0");
  });

  it("does not promise a first fact once a cap stopped the round", () => {
    const round = liveSample("first").round;
    const { container } = render(<Middle round={round} now={Date.now()} halt="cap" />);
    expect(container.textContent).toBe("");
  });

  it("says Takıldı with the minutes and Tekrar dene, in grey and risk, never yellow", () => {
    const now = Date.now();
    const { container } = render(<Middle round={liveSample("stuck", now).round} now={now} />);
    expect(container.textContent).toContain("Takıldı · 12 dk");
    expect(screen.getByRole("button", { name: "Tekrar dene" })).toBeTruthy();
    expect(container.innerHTML).not.toMatch(/yellow|live-blink/);
    expect(container.innerHTML).toContain("text-risk");
  });

  it("says the first fact is coming while nothing is written yet", () => {
    const { container } = render(<Middle round={liveSample("first").round} now={Date.now()} />);
    expect(container.textContent).toContain("İlk bilgi bekleniyor");
  });
});

describe("Okunan siteler (10.3)", () => {
  it("shows at most 12 rows, then N site daha", () => {
    const sites = liveSample("many").sites;
    const light = vi.fn();
    const { container } = render(<Sites sites={sites} lit={null} onLight={light} />);
    // The rows of the sites, then the row that opens the rest.
    expect(container.querySelectorAll("[data-row]").length).toBe(SITES_SHOWN + 1);
    const more = screen.getByRole("button", { name: `${sites.length - SITES_SHOWN} site daha` });
    act(() => more.click());
    // Every site, then the row that folds the list back.
    expect(container.querySelectorAll("[data-row]").length).toBe(sites.length + 1);
    act(() => screen.getByRole("button", { name: "İlk 12'yi göster" }).click());
    expect(container.querySelectorAll("[data-row]").length).toBe(SITES_SHOWN + 1);
  });

  it("lights a pressed site's topics on the Map and lets go on a second press", () => {
    const reply = liveSample("mid");
    const events = [
      { seq: "1", kind: "topic", topic_id: "t1", host: null },
      { seq: "2", kind: "fact", topic_id: "t1", host: "ornek-haber.com.tr" },
      { seq: "3", kind: "fact", topic_id: "t2", host: "ornekhavayolu.com.tr" },
      { seq: "4", kind: "link", topic_id: "t3", host: "ornek-haber.com.tr" },
    ].map((e) => ({
      at: new Date().toISOString(),
      claim_id: null,
      to_topic_id: null,
      area: "B",
      question: null,
      name: null,
      standing: true,
      ...e,
    })) as LiveState["events"];
    expect(topicsOf(events, "ornek-haber.com.tr")).toEqual(["t1", "t3"]);
    const light = vi.fn();
    render(<Pressable state={{ reply, events, caughtUp: true }} onLight={light} />);
    const row = screen.getByRole("button", { name: /ornek-haber\.com\.tr/ });
    act(() => row.click());
    expect(light).toHaveBeenLastCalledWith("ornek-haber.com.tr");
    act(() => row.click());
    expect(light).toHaveBeenLastCalledWith(null);
  });
});

describe("the top line (10.2)", () => {
  it("names the step, the site, the address and the page", () => {
    const line = lineOf(liveSample("mid").round, null);
    expect(line).toMatchObject({
      verb: "Şu an okuyor",
      host: "ornekhavayolu.com.tr",
      address: "/hakkimizda/yonetim",
      tail: "3. sayfa",
    });
    expect(lineOf(liveSample("queued").round, null)).toBeNull();
  });

  it("changes at most once in 600 ms; the newest page wins", () => {
    vi.useFakeTimers();
    const at = (page: number): LiveReply["round"] => {
      const r = liveSample("mid").round;
      return { ...r, now: { host: "ornekhavayolu.com.tr", address: "/a", page } };
    };
    const { container, rerender } = render(<TopLine round={at(1)} note={null} />);
    expect(container.textContent).toContain("1. sayfa");
    rerender(<TopLine round={at(2)} note={null} />);
    rerender(<TopLine round={at(3)} note={null} />);
    expect(container.textContent).toContain("1. sayfa");
    act(() => {
      vi.advanceTimersByTime(CHANGE_MS);
    });
    expect(container.textContent).toContain("3. sayfa");
    expect(container.textContent).not.toContain("2. sayfa");
  });
});

function Screen({ fetch }: { fetch: (after: string | null) => Promise<LiveReply> }) {
  const state = useLiveRound("ornek", "root", fetch);
  return <LiveRound state={state} left={{ current: null }} lit={null} onLight={() => {}} />;
}

describe("when the feed stops", () => {
  it("moves nothing for 10 s but the live blink: no number rolls, no line changes", async () => {
    vi.useFakeTimers();
    let first = true;
    const fetch = vi.fn(async () => {
      if (first) {
        first = false;
        return liveSample("mid");
      }
      // The feed stops: the next answers never come.
      return new Promise<LiveReply>(() => {});
    });
    const { container } = render(<Screen fetch={fetch} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    const before = container.innerHTML;
    expect(before).toContain("Okunan siteler");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(container.innerHTML).toBe(before);
    // What moves is CSS only: the blink on the live squares.
    expect(container.querySelectorAll(".live-blink").length).toBeGreaterThan(0);
  });
});
