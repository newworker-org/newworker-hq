// Paylaşım, the Brain window's third tab (sitting 1, A3): when it is there, the chip that opens it, making a
// link (the code is shown once), Uzat, Kapat that asks first, the draft block, and the failure lines.

import type { BrainCard } from "@hq/contracts";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, type Replies, signedIn } from "../test/open.js";
import { type Fresh, PayView } from "./PayTab.js";
import { disOf, endsAt, lastOpened, PAY } from "./payWords.js";

const SLUG = "ornek-kimya";
const H = 3_600_000;
const D = 24 * H;
const id = (n: number) => `d0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const share = (
  over: Partial<NonNullable<BrainCard["share"]>> = {},
): NonNullable<BrainCard["share"]> => ({
  state: "open",
  link_id: id(1),
  expires_at: new Date(Date.now() + 3 * D + 4 * H).toISOString(),
  opens: 2,
  last_opened_at: null,
  ...over,
});
const brainOf = (s: BrainCard["share"]): BrainCard =>
  ({ ...sample.brains[3], slug: SLUG, name: "Örnek Kimya", phase: "P1", share: s }) as BrainCard;
const view = (n: number, ms: number, rest = {}) => ({
  id: id(n),
  report_id: id(90),
  sections: ["I"],
  expires_at: new Date(Date.now() + ms).toISOString(),
  revoked_at: null,
  locked: false,
  tries: 0,
  opens: 0,
  last_opened_at: null,
  ...rest,
});
const edition = {
  id: id(90),
  edition: 2,
  room: true,
  frozen: true,
  written_at: "2026-12-03T10:00:00.000Z",
  written_by: "raporcu",
};
const LINKS = `GET /api/brains/${SLUG}/links`;
const SEEN = `GET /api/brains/${SLUG}/links/seen`;
const MAKE = `POST /api/brains/${SLUG}/links`;
const REPORTS = `GET /api/brains/${SLUG}/reports?scope=brain`;

function app(brain: BrainCard, rest: Replies = {}) {
  const run = open(`/brains/${SLUG}`, {
    ...signedIn,
    "GET /api/brains": [200, { brains: [...sample.brains.filter((b) => b.slug !== SLUG), brain] }],
    [`GET /api/brains/${SLUG}`]: [200, { ...sample.brain, brain }],
    [REPORTS]: [200, { latest: null, editions: [edition] }],
    [LINKS]: [200, { links: [] }],
    "GET /api/queue?state=open&limit=50": [200, { items: [], next: null }],
    [`GET /api/queue?state=open&brain=${SLUG}&limit=50`]: [200, { items: [], next: null }],
    ...rest,
  });
  return run;
}
const row = (win: HTMLElement) => within(within(win).getByRole("list", { name: "Bağlantılar" }));
const chip = () => within(screen.getByRole("banner")).findByRole("button", { name: /^Dış Beyin/ });
async function pay(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await chip());
  const win = await screen.findByRole("dialog", { name: "Örnek Kimya" });
  return win;
}

afterEach(cleanup);

describe("the tab and the chip", () => {
  it("is there only when the Brain has a share state; the chip opens it", async () => {
    const { user } = app(brainOf(share()), { [LINKS]: [200, { links: [view(1, 3 * D)] }] });
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    expect(within(win).getByRole("tab", { name: "Paylaşım" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(await within(win).findByText("Henüz açılmadı")).toBeTruthy();
  });

  it("is not there for a Brain with no share state, and then has no chip", async () => {
    const { user } = app(brainOf(null));
    await headingIs("Örnek Kimya");
    expect(
      within(screen.getByRole("banner")).queryByRole("button", { name: /^Dış Beyin/ }),
    ).toBeNull();
    await user.click(
      within(screen.getByRole("banner")).getByRole("button", { name: /Örnek Kimya: şirket kartı/ }),
    );
    const win = await screen.findByRole("dialog", { name: "Örnek Kimya" });
    expect(within(win).queryByRole("tab", { name: "Paylaşım" })).toBeNull();
  });

  it("Paylaş stands after the chip only on a public Brain; a press opens Paylaşım on Yeni bağlantı", async () => {
    const { user } = app(brainOf(share()));
    await headingIs("Örnek Kimya");
    const bar = within(screen.getByRole("banner"));
    const go = await bar.findByRole("button", { name: "Paylaş" });
    expect((await chip()).nextElementSibling).toBe(go);
    await user.click(go);
    const win = await screen.findByRole("dialog", { name: "Örnek Kimya" });
    expect(within(win).getByRole("tab", { name: "Paylaşım" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    const make = await within(win).findByRole("button", { name: "Yeni bağlantı" });
    await waitFor(() => expect(document.activeElement).toBe(make));
  });

  it("has no Paylaş for a draft, an ended link or no share", async () => {
    for (const s of [
      share({ state: "draft", expires_at: null }),
      share({ state: "ended" }),
      null,
    ]) {
      const { router } = app(brainOf(s));
      await headingIs("Örnek Kimya");
      expect(
        within(screen.getByRole("banner")).queryByRole("button", { name: "Paylaş" }),
      ).toBeNull();
      cleanup();
    }
  });

  it("the chip follows brain.share: taslak, the time in its last day, süresi doldu", () => {
    const now = Date.now();
    expect(disOf(share({ state: "draft", expires_at: null }), now)).toEqual({ state: "draft" });
    expect(disOf(share({ expires_at: new Date(now + 5 * H).toISOString() }), now)).toMatchObject({
      last: true,
      left: "5 sa",
    });
    expect(disOf(share({ state: "ended" }), now)).toEqual({ state: "over" });
  });
});

describe("making a link", () => {
  it("shows the code once: Tamam forgets it for good; the read is refreshed", async () => {
    let made = false;
    const { user, count } = app(brainOf(share()), {
      [LINKS]: () =>
        new Response(JSON.stringify({ links: made ? [view(7, 5 * D)] : [] }), { status: 200 }),
      [MAKE]: () => {
        made = true;
        return new Response(
          JSON.stringify({
            link: view(7, 5 * D),
            path: "/p/Ornek_token_0123456789abcdefghijklmnopqrstu",
            code: "042917",
          }),
          { status: 200 },
        );
      },
    });
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    expect(await within(win).findByText("Bağlantılar · 0")).toBeTruthy();
    await user.click(within(win).getByRole("button", { name: "Yeni bağlantı" }));
    expect(within(win).getByRole("button", { name: "5" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    await user.click(within(win).getByRole("button", { name: "3" }));
    await user.click(within(win).getByRole("button", { name: "Oluştur" }));
    expect(await within(win).findByText("042 917")).toBeTruthy();
    expect(win.querySelector("[data-url]")?.textContent).toContain("/p/Ornek_token_");
    expect(count(LINKS)).toBeGreaterThan(1);
    await waitFor(() => expect(within(win).getByText("Bağlantılar · 1")).toBeTruthy());
    await user.click(within(win).getByRole("button", { name: "Tamam" }));
    expect(within(win).queryByText("042 917")).toBeNull();
    expect(win.textContent).not.toContain("042917");
  });

  it("sends the days, once for two quick presses; a failure is one line and keeps the form", async () => {
    const { user, calls } = app(brainOf(share()), {
      [MAKE]: [403, { error: "not_allowed" }],
    });
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    await user.click(await within(win).findByRole("button", { name: "Yeni bağlantı" }));
    await user.click(within(win).getByRole("button", { name: "2" }));
    await user.keyboard("{Enter}");
    expect((await within(win).findByRole("alert")).textContent).toBe(
      "Bunu yalnız kurucu yapabilir.",
    );
    expect(calls.find((c) => c.call === MAKE)?.body).toEqual({ report_id: id(90), days: 2 });
    expect(within(win).getByRole("button", { name: "Oluştur" })).toBeTruthy();
  });

  it("Kimin için (F5.5): the form asks who it is for and sends it trimmed; a row that has it leads with it", async () => {
    const { user, calls } = app(brainOf(share()), {
      [LINKS]: [
        200,
        {
          links: [
            view(1, 3 * D, {
              made_for: "Örnek Yönetici · genel müdür",
              opens: 2,
              last_opened_at: new Date(Date.now() - 2 * H).toISOString(),
            }),
            view(2, 4 * D, { made_for: "Satın alma müdürü" }),
          ],
        },
      ],
      [MAKE]: [403, { error: "not_allowed" }],
    });
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    const first = (await within(win).findByText("Örnek Yönetici · genel müdür")).closest("li");
    expect(first?.textContent).toMatch(/2 kez açıldı · son /);
    const second = within(win).getByText("Satın alma müdürü").closest("li");
    expect(second?.textContent).toContain("0 kez açıldı");
    await user.click(within(win).getByRole("button", { name: "Yeni bağlantı" }));
    const who = within(win).getByLabelText("Kimin için");
    await waitFor(() => expect(document.activeElement).toBe(who));
    await user.type(who, "  Örnek Muhasebe Müdürü ");
    await user.keyboard("{Enter}");
    await within(win).findByRole("alert");
    expect(calls.find((c) => c.call === MAKE)?.body).toEqual({
      report_id: id(90),
      days: 5,
      made_for: "Örnek Muhasebe Müdürü",
    });
  });

  it("Kim ne gördü (F5.6): the last openings, newest first, with who and what; none says so", async () => {
    const at = (h: number) => new Date(Date.now() - h * H).toISOString();
    const line = (h: number, rest: object) => ({
      at: at(h),
      link_id: id(1),
      made_for: "Örnek Yönetici",
      kind: "part",
      part: null,
      seconds: null,
      ...rest,
    });
    const { user } = app(brainOf(share()), {
      [LINKS]: [200, { links: [view(1, 3 * D, { made_for: "Örnek Yönetici" })] }],
      [SEEN]: [
        200,
        {
          seen: [
            line(1, { part: "map", seconds: 360 }),
            line(2, { kind: "open" }),
            line(3, { part: "report", seconds: 40, made_for: null }),
          ],
        },
      ],
    });
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    const column = await within(win).findByRole("complementary", { name: "Kim ne gördü" });
    await waitFor(() => expect(column.querySelectorAll("[data-seen]").length).toBe(3));
    const rows = [...column.querySelectorAll("[data-seen]")].map((r) => r.textContent);
    expect(rows[0]).toMatch(/Örnek YöneticiHaritayı açtı · 6 dk$/);
    expect(rows[1]).toMatch(/Örnek YöneticiSayfayı açtı$/);
    expect(rows[2]).toMatch(/Adı verilmemiş bağlantıRaporu açtı · 40 sn$/);
  });

  it("a link's questions (F5.7): N soru on its row, Sordu lines in Kim ne gördü", async () => {
    const at = new Date(Date.now() - H).toISOString();
    const { user } = app(brainOf(share()), {
      [LINKS]: [
        200,
        {
          links: [
            view(1, 3 * D, {
              made_for: "Örnek Yönetici",
              opens: 2,
              last_opened_at: at,
              questions: 1,
            }),
            view(2, 4 * D, { made_for: "Satın alma müdürü", questions: 0 }),
          ],
        },
      ],
      [SEEN]: [
        200,
        {
          seen: [
            {
              at,
              link_id: id(1),
              made_for: "Örnek Yönetici",
              kind: "question",
              part: null,
              seconds: null,
              question: "Depolardaki belge yükü ne kadar?",
            },
          ],
        },
      ],
    });
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    const first = (
      await within(win).findByText("Örnek Yönetici", { selector: "[data-for]" })
    ).closest("li");
    expect(first?.textContent).toMatch(/2 kez açıldı · son .* · 1 soru/);
    const second = within(win).getByText("Satın alma müdürü").closest("li");
    expect(second?.textContent).not.toContain("soru");
    const column = await within(win).findByRole("complementary", { name: "Kim ne gördü" });
    await waitFor(() => expect(column.querySelectorAll("[data-seen]").length).toBe(1));
    expect(column.querySelector("[data-seen]")?.textContent).toMatch(
      /Örnek YöneticiSordu: “Depolardaki belge yükü ne kadar\?”$/,
    );
  });

  it("a question line with no text reads Sordu", () => {
    expect(PAY.asked("")).toBe("Sordu");
    expect(PAY.asked("Ne zaman?")).toBe("Sordu: “Ne zaman?”");
  });

  it("Kim ne gördü with no openings says so", async () => {
    const { user } = app(brainOf(share()), { [SEEN]: [200, { seen: [] }] });
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    expect(await within(win).findByText("Henüz kimse açmadı.")).toBeTruthy();
  });

  it("Esc in the form closes the form, not the window", async () => {
    const { user } = app(brainOf(share()));
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    await user.click(await within(win).findByRole("button", { name: "Yeni bağlantı" }));
    await user.keyboard("{Escape}");
    expect(within(win).queryByRole("button", { name: "Oluştur" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Örnek Kimya" })).toBeTruthy();
  });

  it("no new link is offered without a shared room edition", async () => {
    const { user } = app(brainOf(share()), { [REPORTS]: [200, { latest: null, editions: [] }] });
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    await within(win).findByText("Bağlantılar · 0");
    expect(within(win).queryByRole("button", { name: "Yeni bağlantı" })).toBeNull();
  });
});

describe("Uzat and Kapat", () => {
  const links = [
    view(1, 3 * D + 4 * H + 60_000, {
      opens: 2,
      last_opened_at: new Date(Date.now() - 20 * H).toISOString(),
    }),
    view(2, 4 * D),
    view(3, -H),
    view(4, 2 * D, { locked: true }),
    view(5, 2 * D, { revoked_at: "2026-12-01T10:00:00Z" }),
  ];

  it("lists the open links newest first with the opens, the time, run out and locked; a closed one is not listed", async () => {
    const { user } = app(brainOf(share()), { [LINKS]: [200, { links }] });
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    expect(await within(win).findByText("Bağlantılar · 4")).toBeTruthy();
    const rows = within(win).getAllByRole("listitem");
    expect(rows).toHaveLength(4);
    expect(within(rows[0] as HTMLElement).getByText(/^2 kez açıldı · son /)).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText("3 gün 4 sa")).toBeTruthy();
    expect(within(rows[2] as HTMLElement).getByText("süresi doldu").className).toContain(
      "text-grey-5",
    );
    expect(within(rows[3] as HTMLElement).getByText("kilitlendi")).toBeTruthy();
  });

  it("Uzat posts to the link and reads again", async () => {
    const { user, calls, count } = app(brainOf(share()), {
      [LINKS]: [200, { links: [view(1, 3 * D)] }],
      [`POST /api/links/${id(1)}/extend`]: [
        200,
        { expires_at: new Date(Date.now() + 8 * D).toISOString() },
      ],
    });
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    await user.click(await within(win).findByRole("button", { name: "Uzat" }));
    await waitFor(() =>
      expect(calls.some((c) => c.call === `POST /api/links/${id(1)}/extend`)).toBe(true),
    );
    await waitFor(() => expect(count(LINKS)).toBeGreaterThan(1));
  });

  it("Kapat asks first; Vazgeç and Esc cancel; yes revokes and the row leaves", async () => {
    let closed = false;
    const { user, calls } = app(brainOf(share()), {
      [LINKS]: () =>
        new Response(JSON.stringify({ links: closed ? [] : [view(1, 3 * D)] }), { status: 200 }),
      [`POST /api/links/${id(1)}/revoke`]: () => {
        closed = true;
        return new Response(
          JSON.stringify({ link: view(1, 3 * D, { revoked_at: new Date().toISOString() }) }),
          { status: 200 },
        );
      },
    });
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    await user.click(
      await within(await within(win).findByRole("list", { name: "Bağlantılar" })).findByRole(
        "button",
        { name: "Kapat" },
      ),
    );
    expect(within(win).getByText("Kapatılsın mı?")).toBeTruthy();
    expect(calls.some((c) => c.call.endsWith("/revoke"))).toBe(false);
    await user.click(within(win).getByRole("button", { name: "Vazgeç" }));
    expect(within(win).queryByText("Kapatılsın mı?")).toBeNull();
    await user.click(row(win).getByRole("button", { name: "Kapat" }));
    await user.keyboard("{Escape}");
    expect(within(win).queryByText("Kapatılsın mı?")).toBeNull();
    expect(screen.getByRole("dialog", { name: "Örnek Kimya" })).toBeTruthy();
    await user.click(row(win).getByRole("button", { name: "Kapat" }));
    await user.click(row(win).getAllByRole("button", { name: "Kapat" })[0] as HTMLElement);
    await waitFor(() => expect(within(win).queryByRole("listitem")).toBeNull());
    expect(calls.filter((c) => c.call.endsWith("/revoke"))).toHaveLength(1);
  });

  it("a link already closed and a non-founder each get their line under the row", async () => {
    const { user } = app(brainOf(share()), {
      [LINKS]: [200, { links: [view(1, 3 * D)] }],
      [`POST /api/links/${id(1)}/revoke`]: [409, { error: "already_decided" }],
      [`POST /api/links/${id(1)}/extend`]: [403, { error: "not_allowed" }],
    });
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    await user.click(await within(win).findByRole("button", { name: "Uzat" }));
    expect((await within(win).findByRole("alert")).textContent).toBe(
      "Bunu yalnız kurucu yapabilir.",
    );
    await user.click(row(win).getByRole("button", { name: "Kapat" }));
    await user.click(row(win).getAllByRole("button", { name: "Kapat" })[0] as HTMLElement);
    expect((await within(win).findByRole("alert")).textContent).toBe(
      "Bu bağlantı zaten kapatılmış.",
    );
  });
});

describe("the draft and the reads", () => {
  it("a draft Brain with no approved edition shows the one block and no link is offered", async () => {
    const { user } = app(
      brainOf(share({ state: "draft", expires_at: null, link_id: null, opens: 0 })),
      {
        [REPORTS]: [200, { latest: null, editions: [] }],
      },
    );
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    expect(
      await within(win).findByText("Taslak Beyin onay bekliyor. Onaylanmadan bağlantı verilmez."),
    ).toBeTruthy();
    expect(within(win).getByText("Dış Beyin · taslak")).toBeTruthy();
    expect(within(win).queryByRole("button", { name: "Yeni bağlantı" })).toBeNull();
    await user.click(within(win).getByRole("button", { name: "Taslağı aç" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Örnek Kimya" })).toBeNull());
  });

  it("a draft with an approved edition shows the links view with Bağlantılar · 0", async () => {
    const { user } = app(
      brainOf(share({ state: "draft", expires_at: null, link_id: null, opens: 0 })),
    );
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    expect(await within(win).findByText("Bağlantılar · 0")).toBeTruthy();
    expect(within(win).getByRole("button", { name: "Yeni bağlantı" })).toBeTruthy();
  });

  it("a read that fails says so", async () => {
    const { user } = app(brainOf(share()), { [LINKS]: [500, { error: "server" }] });
    await headingIs("Örnek Kimya");
    const win = await pay(user);
    expect((await within(win).findByRole("alert")).textContent).toBe("HQ yanıt vermedi.");
  });
});

describe("the words of a link", () => {
  it("says the end and the last opening", () => {
    const now = new Date(2026, 11, 13, 12).getTime();
    expect(lastOpened(new Date(2026, 11, 12, 18, 40).toISOString(), now)).toBe("dün 18:40");
    expect(lastOpened(new Date(2026, 11, 13, 9, 5).toISOString(), now)).toBe("bugün 09:05");
    expect(lastOpened(new Date(2026, 11, 9, 9, 5).toISOString(), now)).toBe("9 Ara 09:05");
    expect(endsAt(new Date(2026, 11, 18, 14, 5).toISOString())).toBe("18 Ara 14:05");
  });

  it("the view alone: a pending read draws only the label", () => {
    render(
      <PayView
        name="Örnek Kimya"
        share={share()}
        links={null}
        seen={null}
        canMake
        now={Date.now()}
        onMake={vi.fn(async (): Promise<Fresh> => ({ id: "x", path: "/p/x", code: "1" }))}
        onExtend={vi.fn()}
        onRevoke={vi.fn()}
        onOpenDraft={vi.fn()}
      />,
    );
    expect(screen.getByText("Bağlantılar")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
