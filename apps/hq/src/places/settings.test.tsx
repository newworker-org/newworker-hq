// Ayarlar inside a Brain (task S1.1): Kimlik from the Brain's card, Alanlar from GET sections, the changed
// sections first with "Değişti", a change by PATCH and "Geri al" by reset. fetch answers with invented replies.

import { type BrainCard, type BrainSectionLine, brainSectionsReply } from "@hq/contracts";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { countsSample, sectionSample } from "../test/fixtures-subgroups.js";
import { headingIs, open, type Replies, signedIn } from "../test/open.js";
import { colourChoice, inOrder } from "./Settings.js";

const KIND: [string, string, BrainSectionLine["color"], boolean][] = [
  ["I", "Kimlik", "data-2", false],
  ["B", "Pazar", "data-3", false],
  ["D", "Operasyon", "data-1", false],
  ["N", "Ağ", "data-5", false],
  ["P", "İnsanlar", "data-4", false],
  ["Y", "Para ve kurallar", "data-6", false],
  ["H", "Sorunlar", "grey-4", true],
  ["F", "Uygunluk", "grey-5", true],
];

const line = (
  i: number,
  own: Partial<{ name: string; color: BrainSectionLine["color"]; definition: string }> = {},
): BrainSectionLine => {
  const [code, name, color, us_only] = KIND[i] as (typeof KIND)[number];
  const definition = `Örnek tanım ${code}.`;
  return {
    code,
    pos: i + 1,
    us_only,
    name: own.name ?? name,
    color: own.color ?? color,
    definition: own.definition ?? definition,
    default: { name, color, definition },
    own: {
      name: own.name !== undefined,
      color: own.color !== undefined,
      definition: own.definition !== undefined,
    },
  };
};

const plain = brainSectionsReply.parse({
  sections_version: 1,
  sections: KIND.map((_, i) => line(i)),
});
const threeChanged = brainSectionsReply.parse({
  sections_version: 2,
  sections: KIND.map((_, i) =>
    i === 2
      ? line(i, { name: "Örnek Operasyon" })
      : i === 4
        ? line(i, { color: "data-1" })
        : i === 5
          ? line(i, { definition: "Örnek şirketin parası." })
          : line(i),
  ),
});

const SLUG = "ornek-danismanlik";
const customer = {
  ...(sample.brains[2] as BrainCard),
  state: "customer",
  phase: "P4",
} as BrainCard;
const replies = (sections = plain, more: Replies = {}): Replies => ({
  ...signedIn,
  [`GET /api/brains/${SLUG}`]: [200, { ...sample.brain, brain: customer }],
  [`GET /api/brains/${SLUG}/sections`]: [200, sections],
  [`GET /api/brains/${SLUG}/package`]: [
    200,
    { package: null, storage_bytes: 50_000_000_000, month: "2026-12-01", lifts: [] },
  ],
  [`GET /api/brains/${SLUG}/storage`]: [
    200,
    { used_bytes: 0, allowance_bytes: 50_000_000_000, level: "ok" },
  ],
  // S6.1: each section unfolded reads its subgroups.
  [`GET /api/brains/${SLUG}/subgroups`]: [200, countsSample(0)],
  ...Object.fromEntries(
    KIND.map(([code]) => [
      `GET /api/brains/${SLUG}/subgroups/${code}`,
      [200, sectionSample(code, 0, 0)] as const,
    ]),
  ),
  ...more,
});

const rows = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-part='row'] > button")).map(
    (b) => b.textContent ?? "",
  );

describe("Ayarlar", () => {
  it("a public Brain's Ayarlar holds Paylaşım first, with the link's reads; a customer's holds none", async () => {
    const pub = {
      ...(sample.brains[2] as BrainCard),
      state: "prospect",
      phase: "P0",
      share: { state: "open", link_id: null, expires_at: null, opens: 0, last_opened_at: null },
    } as BrainCard;
    open(
      `/brains/${SLUG}/settings`,
      replies(plain, {
        [`GET /api/brains/${SLUG}`]: [200, { ...sample.brain, brain: pub }],
        [`GET /api/brains/${SLUG}/links`]: [200, { links: [] }],
        [`GET /api/brains/${SLUG}/links/seen`]: [200, { seen: [] }],
      }),
    );
    await headingIs("Ayarlar");
    const pay = await screen.findByRole("region", { name: "Paylaşım" });
    expect(pay).toBeTruthy();
    const regions = screen
      .getAllByRole("region")
      .map((r) => r.getAttribute("aria-label"))
      .filter((n) => n === "Paylaşım" || n === "Kimlik");
    expect(regions).toEqual(["Paylaşım", "Kimlik"]);
    expect(await within(pay).findByText(/Bağlantılar/i)).toBeTruthy();
    cleanup();
    open(`/brains/${SLUG}/settings`, replies());
    await headingIs("Ayarlar");
    expect(screen.queryByRole("region", { name: "Paylaşım" })).toBeNull();
  });

  it("is a tab of the Brain, and a Brain with nothing changed shows Kimlik and eight plain sections", async () => {
    open(`/brains/${SLUG}/settings`, replies());
    await headingIs("Ayarlar");
    expect(await screen.findByRole("link", { name: "Ayarlar" })).toBeTruthy();
    const kimlik = screen.getByRole("region", { name: "Kimlik" });
    expect(within(kimlik).getByText("Müşteri")).toBeTruthy();
    expect(within(kimlik).getByText("Sınanıyor")).toBeTruthy();
    await waitFor(() => expect(rows()).toHaveLength(8));
    expect(rows()[0]).toContain("Kimlik");
    expect(rows().some((r) => r.includes("Değişti"))).toBe(false);
    expect(screen.queryByText(/alan değişti/)).toBeNull();
    // Not drawn before their reads: Ekipler, Erişim.
    for (const name of ["Ekipler", "Erişim"])
      expect(screen.queryByRole("region", { name })).toBeNull();
  });

  it("puts the changed sections first, each marked, and counts them", async () => {
    open(`/brains/${SLUG}/settings`, replies(threeChanged));
    await waitFor(() => expect(rows()).toHaveLength(8));
    const first = rows().slice(0, 3);
    expect(first[0]).toMatch(/^DÖrnek Operasyon/);
    expect(first[1]).toMatch(/^Pİnsanlar/);
    expect(first[2]).toMatch(/^YPara ve kurallar/);
    // The definition stands on the row, after the name.
    expect(first[2]).toContain("Örnek şirketin parası.");
    expect(rows().filter((r) => r.endsWith("Değişti"))).toHaveLength(3);
    expect(screen.getByText("3 alan değişti")).toBeTruthy();
  });

  it("a rename is one PATCH with the name only; Geri al takes the section back to its kind's", async () => {
    const renamed = line(0, { name: "Örnek Kimlik" });
    const { user, calls } = open(
      `/brains/${SLUG}/settings`,
      replies(plain, {
        [`PATCH /api/brains/${SLUG}/sections/I`]: [200, { sections_version: 1, section: renamed }],
        [`POST /api/brains/${SLUG}/sections/I/reset`]: [
          200,
          { sections_version: 1, section: line(0) },
        ],
      }),
    );
    await waitFor(() => expect(rows()).toHaveLength(8));
    await user.click(screen.getByRole("button", { name: /^IKimlik/ }));
    const name = screen.getByRole("textbox", { name: "Ad" });
    await user.clear(name);
    await user.type(name, "Örnek Kimlik");
    await user.click(screen.getByRole("button", { name: "Kaydet" }));
    await waitFor(() => expect(rows()[0]).toContain("Örnek Kimlik"));
    const patches = calls.filter((c) => c.call.startsWith("PATCH"));
    expect(patches).toHaveLength(1);
    expect(patches[0]?.body).toEqual({ name: "Örnek Kimlik" });
    expect(rows()[0]).toContain("Değişti");
    await user.click(screen.getByRole("button", { name: "Geri al: Kimlik" }));
    await waitFor(() => expect(rows()[0]).not.toContain("Değişti"));
    expect(rows()[0]).toContain("Kimlik");
  });

  it("the 2 s timer of Kaydedildi is cleared when the page goes, so it never sets state after", async () => {
    const renamed = line(0, { name: "Örnek Kimlik" });
    const { user } = open(
      `/brains/${SLUG}/settings`,
      replies(plain, {
        [`PATCH /api/brains/${SLUG}/sections/I`]: [200, { sections_version: 1, section: renamed }],
      }),
    );
    await waitFor(() => expect(rows()).toHaveLength(8));
    await user.click(screen.getByRole("button", { name: /^IKimlik/ }));
    const name = screen.getByRole("textbox", { name: "Ad" });
    await user.clear(name);
    await user.type(name, "Örnek Kimlik");
    const set = vi.spyOn(globalThis, "setTimeout");
    const clear = vi.spyOn(globalThis, "clearTimeout");
    try {
      await user.click(screen.getByRole("button", { name: "Kaydet" }));
      await waitFor(() => expect(rows()[0]).toContain("Örnek Kimlik"));
      const at = set.mock.calls.findIndex(([, ms]) => ms === 2000);
      expect(at).toBeGreaterThanOrEqual(0);
      const timer = set.mock.results[at]?.value;
      cleanup();
      expect(clear).toHaveBeenCalledWith(timer);
    } finally {
      set.mockRestore();
      clear.mockRestore();
    }
  });

  it("a refused change says what to do, and the typed value stays", async () => {
    const { user } = open(
      `/brains/${SLUG}/settings`,
      replies(plain, {
        [`PATCH /api/brains/${SLUG}/sections/I`]: [409, { error: "brain_archived" }],
      }),
    );
    await waitFor(() => expect(rows()).toHaveLength(8));
    await user.click(screen.getByRole("button", { name: /^IKimlik/ }));
    const name = screen.getByRole("textbox", { name: "Ad" });
    await user.type(name, " 2");
    await user.click(screen.getByRole("button", { name: "Kaydet" }));
    expect((await screen.findByRole("alert")).textContent).toContain("arşivden çıkarın");
    expect((name as HTMLInputElement).value).toBe("Kimlik 2");
  });

  it("an archived Brain says why nothing can be changed, and draws no field", async () => {
    const { user } = open(`/brains/${SLUG}/settings`, {
      ...replies(),
      [`GET /api/brains/${SLUG}`]: [
        200,
        { ...sample.brain, brain: { ...customer, life: "archived" } },
      ],
    });
    await waitFor(() => expect(rows()).toHaveLength(8));
    expect(screen.getByText(/Bu Beyin kapalı/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^BPazar/ }));
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("a saved row stays where it is while the page is open; Geri al gives the focus back to the row", async () => {
    const { user } = open(
      `/brains/${SLUG}/settings`,
      replies(plain, {
        [`PATCH /api/brains/${SLUG}/sections/N`]: [
          200,
          { sections_version: 1, section: line(3, { name: "Örnek Ağ" }) },
        ],
        [`POST /api/brains/${SLUG}/sections/N/reset`]: [
          200,
          { sections_version: 1, section: line(3) },
        ],
      }),
    );
    await waitFor(() => expect(rows()).toHaveLength(8));
    await user.click(screen.getByRole("button", { name: /^NAğ/ }));
    const name = screen.getByRole("textbox", { name: "Ad" });
    await user.clear(name);
    await user.type(name, "Örnek Ağ{Enter}");
    await waitFor(() => expect(rows()[3]).toContain("Örnek Ağ"));
    await user.click(screen.getByRole("button", { name: "Geri al: Ağ" }));
    await waitFor(() => expect(rows()[3]).not.toContain("Değişti"));
    expect(document.activeElement?.textContent).toContain("Ağ");
  });

  it("a section that is ours only keeps its grey: no colour to pick", async () => {
    const { user } = open(`/brains/${SLUG}/settings`, replies());
    await waitFor(() => expect(rows()).toHaveLength(8));
    await user.click(screen.getByRole("button", { name: /^HSorunlar/ }));
    expect(screen.getByText("Yalnız bizde, gri kalır")).toBeTruthy();
  });

  it("a guest reads the definitions and changes nothing", async () => {
    const { user } = open(`/brains/${SLUG}/settings`, {
      ...replies(),
      "GET /api/me": [200, { ...sample.me, person: { ...sample.me.person, role: "guest" } }],
    });
    await waitFor(() => expect(rows()).toHaveLength(8));
    await user.click(screen.getByRole("button", { name: /^BPazar/ }));
    expect(screen.getAllByText("Örnek tanım B.")).toHaveLength(2);
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Kaydet" })).toBeNull();
  });

  it("our own Brain is newworker in Kimlik, as in the bar", async () => {
    open("/brains/ornek-sirket/settings", {
      ...replies(),
      "GET /api/brains/ornek-sirket/sections": [200, plain],
    });
    const kimlik = await screen.findByRole("region", { name: "Kimlik" });
    expect(within(kimlik).getByText("newworker")).toBeTruthy();
    expect(within(kimlik).queryByText("Örnek Şirket")).toBeNull();
  });

  it("the colour picker names the sections that already have a colour", () => {
    const others = plain.sections.filter((s) => s.code !== "I");
    expect(colourChoice("data-1", others)).toBe("Mavi · Operasyon kullanıyor");
    expect(colourChoice("data-2", others)).toBe("Turuncu");
  });

  it("keeps the order on a large set: changed first, then by position", () => {
    const many = Array.from({ length: 1000 }, (_, i) => ({
      ...line(i % 8),
      code: `X${i}`,
      pos: 1000 - i,
      own: { name: i % 100 === 0, color: false, definition: false },
    }));
    const out = inOrder(many);
    expect(out.slice(0, 10).every((s) => s.own.name)).toBe(true);
    expect(out[10]?.pos).toBe(1);
  });
});

describe("Kişiler (C2.3): the founder's invitation", () => {
  const INVITE = `POST /api/brains/${SLUG}/invitations`;
  const made = (mail: "sent" | "not_sent") =>
    [
      201,
      {
        invitation: {
          id: "00000000-0000-4000-8000-000000000063",
          email: "ornek-ayse@ornek.example",
          role: "owner",
          expires_at: "2026-12-18T09:00:00+03:00",
        },
        mail,
      },
    ] as const;

  const LIST = `GET /api/brains/${SLUG}/people`;
  const crew = {
    seats: 5,
    people: [
      {
        name: "Örnek Ayşe",
        email: "ornek-ayse@ornek.example",
        role: "owner",
        state: "joined",
        expires_at: null,
      },
      {
        name: null,
        email: "ornek-ali@ornek.example",
        role: "member",
        state: "invited",
        expires_at: new Date(Date.now() + 7 * 86_400_000 - 60_000).toISOString(),
      },
    ],
  };
  const withList = (more: Replies = {}) => replies(plain, { [LIST]: [200, crew], ...more });

  async function sendTo(user: ReturnType<typeof open>["user"], role?: "Üye") {
    const people = await screen.findByRole("region", { name: "Kişiler" });
    await user.type(within(people).getByLabelText("E-posta"), "ornek-ayse@ornek.example");
    if (role) await user.click(within(people).getByRole("button", { name: role }));
    await user.click(within(people).getByRole("button", { name: "Davet et" }));
    return people;
  }

  it("sends the e-mail and the role, then says the mail went", async () => {
    const { user, calls } = open(`/brains/${SLUG}/settings`, withList({ [INVITE]: made("sent") }));
    const people = await sendTo(user, "Üye");
    expect(await within(people).findByText("Davet gönderildi.")).toBeTruthy();
    expect(calls.filter((c) => c.call === INVITE).map((c) => c.body)).toEqual([
      { email: "ornek-ayse@ornek.example", role: "member" },
    ]);
  });

  it("says plainly when the invitation is made but the mail did not go", async () => {
    const { user } = open(
      `/brains/${SLUG}/settings`,
      withList({
        [INVITE]: made("not_sent"),
        [`POST /api/brains/${SLUG}/invitations/00000000-0000-4000-8000-000000000063/again`]:
          made("sent"),
      }),
    );
    const people = await sendTo(user);
    expect(await within(people).findByText("Davet hazır ama e-posta gitmedi.")).toBeTruthy();
    // "Yeniden gönder" sends it again; then the mail went, and the button goes.
    await user.click(within(people).getByRole("button", { name: "Yeniden gönder" }));
    expect(await within(people).findByText("Davet gönderildi.")).toBeTruthy();
    expect(within(people).queryByRole("button", { name: "Yeniden gönder" })).toBeNull();
  });

  it("lists who is in and who is invited, with the seats left", async () => {
    open(`/brains/${SLUG}/settings`, withList());
    const people = await screen.findByRole("region", { name: "Kişiler" });
    expect(await within(people).findByText("2 / 5 kişi")).toBeTruthy();
    expect(within(people).getByText("Katıldı")).toBeTruthy();
    expect(within(people).getByText("Davet edildi · 7 gün geçerli")).toBeTruthy();
    expect(within(people).getByText("3 kişi daha davet edilebilir.")).toBeTruthy();
  });

  it("when every seat is taken, says so and shows no form", async () => {
    open(`/brains/${SLUG}/settings`, replies(plain, { [LIST]: [200, { ...crew, seats: 2 }] }));
    const people = await screen.findByRole("region", { name: "Kişiler" });
    expect(
      await within(people).findByText(
        "Paketteki 2 kişilik yer dolu. Yeni biri için paketi büyütün.",
      ),
    ).toBeTruthy();
    expect(within(people).queryByLabelText("E-posta")).toBeNull();
  });

  it("is not there for an engineer", async () => {
    open(`/brains/${SLUG}/settings`, {
      ...withList(),
      "GET /api/me": [200, { ...sample.me, person: { ...sample.me.person, role: "engineer" } }],
    });
    await screen.findByRole("region", { name: "Kimlik" });
    expect(screen.queryByRole("region", { name: "Kişiler" })).toBeNull();
  });

  it.each([
    [
      { error: "already_member" },
      "Bu adres zaten bir Beynin kişisi. Bir adres yalnızca bir Beyne girer.",
    ],
    [
      { error: "no_seat", seats: 5 },
      "Paketteki 5 kişilik yer dolu. Yeni biri için paketi büyütün.",
    ],
  ])("a refusal %j is one plain line", async (body, said) => {
    const { user } = open(`/brains/${SLUG}/settings`, withList({ [INVITE]: [409, body] }));
    const people = await sendTo(user);
    expect((await within(people).findByRole("alert")).textContent).toBe(said);
  });

  it("is not on a Brain that is not a company's", async () => {
    open("/brains/ornek-sirket/settings", {
      ...replies(),
      "GET /api/brains/ornek-sirket/sections": [200, plain],
    });
    await screen.findByRole("region", { name: "Kimlik" });
    expect(screen.queryByRole("region", { name: "Kişiler" })).toBeNull();
  });
});
