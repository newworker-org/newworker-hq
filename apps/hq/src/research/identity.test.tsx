// "Bu mu?" (R3.1): a name alone gives candidates to pick from, or "Bulunamadı"; a group asks which unit; a
// site a Brain already has opens that Brain; nothing is made before the person confirms.

import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../api/queries.js";
import * as sample from "../test/fixtures.js";
import { answerWith, type Replies, signedIn } from "../test/open.js";
import { dayOfText, dayText } from "./Identity.js";
import { StartWindow } from "./StartWindow.js";

const IDENTITY = "POST /api/identity";
const NEW = "POST /api/brains";
const TASK = "00000000-0000-4000-8000-0000000000aa";

const candidate = (domain: string, name: string, more: Record<string, unknown> = {}) => ({
  domain,
  address: `https://${domain}/`,
  title: name,
  name,
  sector: null,
  letter: name.slice(0, 1),
  legal: null,
  fresh: null,
  since: null,
  units: false,
  named: true,
  brain: null,
  ...more,
});

function window_(replies: Replies, onOpen = vi.fn()) {
  const server = answerWith({
    ...signedIn,
    [`GET /api/brains/${sample.created.slug}/research`]: [200, { rounds: [] }],
    [`POST /api/brains/${sample.created.slug}/research`]: [202, { task_id: TASK }],
    [NEW]: [201, { brain: sample.created }],
    ...replies,
  });
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <StartWindow open brain={null} onClose={() => {}} onStarted={() => {}} onOpen={onOpen} />
    </QueryClientProvider>,
  );
  return { ...server, onOpen, user: userEvent.setup() };
}
/** The door's first step: Şirket is chosen, Devam goes on to "Bu mu?" (R3.3). */
async function pastKind(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Devam" }));
}
const sent = (calls: { call: string; body: unknown }[], call: string) =>
  calls.filter((c) => c.call === call).map((c) => c.body);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Bu mu?", () => {
  it("shows up to three for a name alone, and the one picked is confirmed with its legal name", async () => {
    const three = [
      candidate("ornek-yapi.com.tr", "Örnek Yapı", {
        legal: {
          name: "Örnek Yapı Anonim Şirketi",
          read_at: "https://ornek-yapi.com.tr/kvkk",
          outside: "ornek-rehber.com",
        },
        sector: "İnşaat",
        since: "2013-04-01",
        fresh: { date: "2025-11-02", how: "date" },
      }),
      candidate("ornekyapi.com", "Örnek Yapı Market"),
      candidate("ornek-yapi-grup.com", "Örnek Yapı Grup"),
    ];
    const { user, calls, count } = window_({
      [IDENTITY]: [200, { found: "some", candidates: three, searched: true, search_usd: 0.001 }],
    });
    await pastKind(user);
    await user.type(await screen.findByLabelText("Şirketin adı"), "Örnek Yapı");
    await user.click(screen.getByRole("button", { name: "Bul" }));
    expect(await screen.findByRole("heading", { name: "Hangisi?" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Bu" })).toHaveLength(3);
    // What the search cost is said before anything is made.
    expect(screen.getByText("1 arama · 0,001 $")).toBeTruthy();
    expect(sent(calls, IDENTITY)).toEqual([{ name: "Örnek Yapı" }]);

    await user.click(screen.getAllByRole("button", { name: "Bu" })[0] as HTMLElement);
    expect(screen.getByText("Örnek Yapı Anonim Şirketi")).toBeTruthy();
    expect(screen.getByText(/ornek-rehber\.com de yazıyor/)).toBeTruthy();
    expect(screen.getByText("Site en son 02.11.2025")).toBeTruthy();
    expect((screen.getByLabelText("Bu şirket şu tarihten beri") as HTMLInputElement).value).toBe(
      "01.04.2013",
    );
    expect(count(NEW)).toBe(0);
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    await user.click(await screen.findByRole("button", { name: "Başlat" }));
    await waitFor(() => expect(count(NEW)).toBe(1));
    expect(sent(calls, NEW)).toEqual([
      {
        name: "Örnek Yapı",
        kind: "company",
        identity: {
          domain: "ornek-yapi.com.tr",
          legal_name: "Örnek Yapı Anonim Şirketi",
          legal_read_at: "https://ornek-yapi.com.tr/kvkk",
          legal_outside: "ornek-rehber.com",
          unit: "company",
          since: "2013-04-01",
        },
      },
    ]);
  });

  it("says Bulunamadı and makes nothing", async () => {
    const { user, count } = window_({
      [IDENTITY]: [200, { found: "none", candidates: [], searched: true, search_usd: 0.001 }],
    });
    await pastKind(user);
    await user.type(await screen.findByLabelText("Şirketin adı"), "Örnek Yok");
    await user.click(screen.getByRole("button", { name: "Bul" }));
    expect(await screen.findByText("Bulunamadı.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Onayla" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Geri" }));
    expect((screen.getByLabelText("Şirketin adı") as HTMLInputElement).value).toBe("Örnek Yok");
    expect(count(NEW)).toBe(0);
  });

  it("asks Hangi birim? for a group, and sends the unit picked", async () => {
    const group = candidate("ornek-holding.com.tr", "Örnek Holding", { units: true });
    const { user, calls, count } = window_({
      [IDENTITY]: [200, { found: "one", candidates: [group], searched: false, search_usd: 0 }],
    });
    await pastKind(user);
    await user.type(await screen.findByLabelText("Sitesi"), "ornek-holding.com.tr");
    await user.click(screen.getByRole("button", { name: "Bul" }));
    expect(await screen.findByRole("group", { name: "Hangi birim?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Şirket", pressed: true })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Grup" }));
    expect(screen.getByRole("button", { name: "Grup", pressed: true })).toBeTruthy();
    expect(sent(calls, IDENTITY)).toEqual([{ site: "https://ornek-holding.com.tr" }]);
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    // The step on the left keeps what was chosen.
    expect(await screen.findByText("ornek-holding.com.tr · Grup")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Başlat" }));
    await waitFor(() => expect(count(NEW)).toBe(1));
    expect(sent(calls, NEW)).toEqual([
      {
        name: "Örnek Holding",
        kind: "company",
        identity: {
          domain: "ornek-holding.com.tr",
          legal_name: null,
          legal_read_at: null,
          legal_outside: null,
          unit: "group",
          since: null,
        },
      },
    ]);
  });

  it("opens the Brain that already has the site, and makes none", async () => {
    const had = candidate("ornek-cam.com.tr", "Örnek Cam", {
      brain: { slug: "ornek-cam", name: "Örnek Cam" },
    });
    const { user, onOpen, count } = window_({
      [IDENTITY]: [200, { found: "one", candidates: [had], searched: false, search_usd: 0 }],
    });
    await pastKind(user);
    await user.type(await screen.findByLabelText("Sitesi"), "ornek-cam.com.tr");
    await user.click(screen.getByRole("button", { name: "Bul" }));
    expect(await screen.findByText("Bu site zaten Örnek Cam Beyninde.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Onayla" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Beyni aç" }));
    expect(onOpen).toHaveBeenCalledWith("ornek-cam");
    expect(count(NEW)).toBe(0);
  });

  it("refuses a since that is not a day, and a site that is not an address", async () => {
    const one = candidate("ornek-sut.com.tr", "Örnek Süt");
    const { user, count } = window_({
      [IDENTITY]: [200, { found: "one", candidates: [one], searched: false, search_usd: 0 }],
    });
    await pastKind(user);
    await user.type(await screen.findByLabelText("Sitesi"), "ftp://ornek");
    await user.click(screen.getByRole("button", { name: "Bul" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Bu bir site adresi değil.");
    expect(count(IDENTITY)).toBe(0);
    await user.clear(screen.getByLabelText("Sitesi"));
    await user.type(screen.getByLabelText("Sitesi"), "ornek-sut.com.tr");
    await user.click(screen.getByRole("button", { name: "Bul" }));
    await user.type(await screen.findByLabelText("Bu şirket şu tarihten beri"), "31.02.2010");
    await user.click(screen.getByRole("button", { name: "Onayla" }));
    expect(screen.getAllByText("gün.ay.yıl olarak yazın.").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Başlat" })).toBeNull();
  });

  it("writes days as gün.ay.yıl and reads them back", () => {
    expect(dayText("2013-04-01")).toBe("01.04.2013");
    expect(dayOfText("1.4.2013")).toBe("2013-04-01");
    expect(dayOfText("")).toBe("");
    expect(dayOfText("31.02.2010")).toBeNull();
    expect(dayOfText("2013")).toBeNull();
    expect(dayOfText("01.01.2999")).toBeNull();
  });
});
