// Tehlike bölgesi in Ayarlar (task S1.3), first level: Duraklat, Sürdür, Arşivle, Arşivden çıkar on the Brain's
// life. Every move from every state as the database allows, and no other. fetch answers with invented replies.

import {
  BRAIN_LIFE_MOVES,
  BRAIN_LIVES,
  type BrainCard,
  type BrainLife,
  brainSectionsReply,
  PERSON_ROLES,
} from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as sample from "../../test/fixtures.js";
import { open, type Replies, signedIn } from "../../test/open.js";
import { COPY_FAILED, copyText, LIFE_WORD, type Move, movesFor } from "./Danger.js";

const SLUG = "ornek-danismanlik";
const brainOf = (life: BrainLife) =>
  ({ ...(sample.brains[2] as BrainCard), state: "customer", phase: "P4", life }) as BrainCard;
const replies = (life: BrainLife, role = "founder", more: Replies = {}): Replies => ({
  ...signedIn,
  "GET /api/me": [200, { ...sample.me, person: { ...sample.me.person, role } }],
  [`GET /api/brains/${SLUG}`]: [200, { ...sample.brain, brain: brainOf(life) }],
  [`GET /api/brains/${SLUG}/sections`]: [
    200,
    brainSectionsReply.parse({ sections_version: 1, sections: [] }),
  ],
  [`GET /api/brains/${SLUG}/package`]: [
    200,
    { package: null, storage_bytes: 50_000_000_000, month: "2026-12-01", lifts: [] },
  ],
  [`GET /api/brains/${SLUG}/storage`]: [
    200,
    { used_bytes: 0, allowance_bytes: 50_000_000_000, level: "ok" },
  ],
  [`GET /api/brains/${SLUG}/copies`]: [200, { copies: [], store: true }],
  ...more,
});
const TO: Record<Move, BrainLife> = {
  pause: "paused",
  resume: "active",
  archive: "archived",
  unarchive: "active",
};

describe("Tehlike bölgesi", () => {
  it("offers only moves the database allows, from every state, for every role", () => {
    for (const life of BRAIN_LIVES)
      for (const role of PERSON_ROLES)
        for (const kind of ["company", "own"] as const)
          for (const move of movesFor({ kind, life }, role)) {
            expect(BRAIN_LIFE_MOVES[life]).toContain(TO[move]);
            if (kind === "own") expect(TO[move]).not.toBe("archived");
          }
  });

  it("founders and engineers pause and resume; only a founder archives and unarchives; a guest has none", () => {
    expect(movesFor({ kind: "company", life: "active" }, "founder")).toEqual(["pause", "archive"]);
    expect(movesFor({ kind: "company", life: "paused" }, "founder")).toEqual(["resume", "archive"]);
    expect(movesFor({ kind: "company", life: "archived" }, "founder")).toEqual(["unarchive"]);
    expect(movesFor({ kind: "company", life: "to_be_deleted" }, "founder")).toEqual([]);
    expect(movesFor({ kind: "company", life: "active" }, "engineer")).toEqual(["pause"]);
    expect(movesFor({ kind: "company", life: "archived" }, "engineer")).toEqual([]);
    expect(movesFor({ kind: "own", life: "active" }, "founder")).toEqual(["pause"]);
    expect(movesFor({ kind: "company", life: "active" }, "guest")).toEqual([]);
  });

  it("sits closed at the bottom; Duraklat is one POST and the state line follows", async () => {
    const { user, calls } = open(
      `/brains/${SLUG}/settings`,
      replies("active", "founder", {
        [`POST /api/brains/${SLUG}/pause`]: [200, { brain: brainOf("paused") }],
      }),
    );
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    const regions = screen.getAllByRole("region").filter((r) => r.parentElement?.tagName === "DIV");
    expect(regions.at(-1)).toBe(zone);
    expect(within(zone).queryByRole("button", { name: "Duraklat" })).toBeNull();
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    await user.click(within(zone).getByRole("button", { name: "Duraklat" }));
    await waitFor(() => expect(within(zone).getByText(/Beyin duraklatıldı/)).toBeTruthy());
    expect(calls.filter((c) => c.call.startsWith("POST")).map((c) => c.call)).toEqual([
      `POST /api/brains/${SLUG}/pause`,
    ]);
    expect(within(zone).getByRole("button", { name: "Sürdür" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Sürdür"));
  });

  it("comes open from a danger card on Bugün (#tehlike)", async () => {
    open(`/brains/${SLUG}/settings#tehlike`, replies("active"));
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await waitFor(() =>
      expect(
        within(zone).getByRole("button", { name: "Kapat" }).getAttribute("aria-expanded"),
      ).toBe("true"),
    );
    expect(within(zone).getByRole("button", { name: "Duraklat" })).toBeTruthy();
  });

  it("Arşivle asks first in a dialog; Vazgeç sends nothing, Arşivle sends one POST", async () => {
    const { user, calls } = open(
      `/brains/${SLUG}/settings`,
      replies("active", "founder", {
        [`POST /api/brains/${SLUG}/archive`]: [200, { brain: brainOf("archived") }],
      }),
    );
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    await user.click(within(zone).getByRole("button", { name: "Arşivle" }));
    let dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Vazgeç" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.some((c) => c.call.startsWith("POST"))).toBe(false);
    await user.click(within(zone).getByRole("button", { name: "Arşivle" }));
    dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Arşivle" }));
    await waitFor(() => expect(within(zone).getByText(/Beyin arşivde/)).toBeTruthy());
    expect(calls.filter((c) => c.call.startsWith("POST")).map((c) => c.call)).toEqual([
      `POST /api/brains/${SLUG}/archive`,
    ]);
    expect(within(zone).getByRole("button", { name: "Arşivden çıkar" })).toBeTruthy();
  });

  it("a refused move says so in one line", async () => {
    const { user } = open(
      `/brains/${SLUG}/settings`,
      replies("paused", "engineer", {
        [`POST /api/brains/${SLUG}/resume`]: [409, { error: "not_allowed" }],
      }),
    );
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    expect(within(zone).queryByRole("button", { name: "Arşivle" })).toBeNull();
    await user.click(within(zone).getByRole("button", { name: "Sürdür" }));
    expect((await within(zone).findByRole("alert")).textContent).toContain("bu adıma geçemez");
  });

  it("a refused archive shows its line in the dialog, and an old error never opens with it", async () => {
    const { user } = open(
      `/brains/${SLUG}/settings`,
      replies("active", "founder", {
        [`POST /api/brains/${SLUG}/pause`]: [409, { error: "not_allowed" }],
        [`POST /api/brains/${SLUG}/archive`]: [500, { error: "server_error" }],
      }),
    );
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    await user.click(within(zone).getByRole("button", { name: "Duraklat" }));
    await within(zone).findByRole("alert");
    await user.click(within(zone).getByRole("button", { name: "Arşivle" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("alert")).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Arşivle" }));
    expect((await within(dialog).findByRole("alert")).textContent).toContain("Yeniden deneyin");
  });

  it("a guest sees no zone", async () => {
    open(`/brains/${SLUG}/settings`, replies("active", "guest"));
    await screen.findByRole("region", { name: "Paket ve para" });
    expect(screen.queryByRole("region", { name: "Tehlike bölgesi" })).toBeNull();
  });
});

// Plan 3, task U2.1: the Kopyala level. Founders only; the copies still kept, and "Şimdi yedek al".
const copy = (n: number, why: string, bytes: number) => ({
  id: `00000000-0000-4000-8000-0000000000c${n}`,
  made_at: `2026-12-0${n}T11:0${n}:00.000Z`,
  why,
  made_by: n === 3 ? null : { id: "00000000-0000-4000-8000-000000000091", name: "Örnek Kurucu" },
  bytes,
  rows: 120 * n,
  kept_until: `2027-01-0${n}`,
});

describe("Kopyala", () => {
  it("one copy is one line: when, why and size", () => {
    const at = new Date("2026-12-01T11:05:00.000Z");
    expect(copyText({ made_at: at.toISOString(), why: "flush", bytes: 3_200_000 })).toMatch(
      /^01\.12\.2026 \d\d:05 · Boşalt öncesi · 3,2 MB$/,
    );
  });

  it("a founder with no copy sees so, makes one now, and it is listed first", async () => {
    const made = copy(4, "hand", 840_000);
    const { user, calls } = open(
      `/brains/${SLUG}/settings`,
      replies("active", "founder", {
        [`POST /api/brains/${SLUG}/copies`]: [200, { copy: made }],
      }),
    );
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    const level = await within(zone).findByRole("region", { name: "Kopyala" });
    await within(level).findByText("Henüz yedek yok.");
    await user.click(within(level).getByRole("button", { name: "Şimdi yedek al" }));
    const list = await within(level).findByRole("list", { name: "Yedekler" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    expect(list.textContent).toContain("Elle · 840 KB");
    expect(list.textContent).toContain("Kaydedildi");
    await waitFor(() => expect(list.textContent).not.toContain("Kaydedildi"), { timeout: 3000 });
    expect(calls.filter((c) => c.call.startsWith("POST")).map((c) => c.call)).toEqual([
      `POST /api/brains/${SLUG}/copies`,
    ]);
  });

  it("lists three copies, newest first, with who made each", async () => {
    const three = [
      copy(3, "sunday", 5_100_000_000),
      copy(2, "flush", 3_200_000),
      copy(1, "hand", 900),
    ];
    const { user } = open(
      `/brains/${SLUG}/settings`,
      replies("archived", "founder", {
        [`GET /api/brains/${SLUG}/copies`]: [200, { copies: three, store: true }],
      }),
    );
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    const list = await within(zone).findByRole("list", { name: "Yedekler" });
    const rows = within(list)
      .getAllByRole("listitem")
      .map((r) => r.textContent);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain("Pazar yedeği · 5,1 GB");
    expect(rows[0]).toContain("Gece işi");
    expect(rows[1]).toContain("Boşalt öncesi · 3,2 MB");
    expect(rows[2]).toContain("Elle · 900 B");
    expect(rows[2]).toContain("Örnek Kurucu");
  });

  it("a copy that fails says so in one line, and nothing is listed", async () => {
    const { user } = open(
      `/brains/${SLUG}/settings`,
      replies("active", "founder", {
        [`POST /api/brains/${SLUG}/copies`]: [503, { error: "copy_failed" }],
      }),
    );
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    const level = await within(zone).findByRole("region", { name: "Kopyala" });
    await user.click(within(level).getByRole("button", { name: "Şimdi yedek al" }));
    expect((await within(level).findByRole("alert")).textContent).toBe(COPY_FAILED);
    expect(within(level).queryByRole("list")).toBeNull();
  });

  it("an engineer sees no Kopyala, and nothing asks for the copies", async () => {
    const { user, calls } = open(`/brains/${SLUG}/settings`, replies("active", "engineer"));
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    await within(zone).findByRole("button", { name: "Duraklat" });
    expect(within(zone).queryByRole("region", { name: "Kopyala" })).toBeNull();
    expect(calls.some((c) => c.call.endsWith("/copies"))).toBe(false);
  });
});

// Plan 6, task S4.1, and esad's ruling of 14 Dec 2026: the Yok et level. Founders only, closed until opened; each act
// its numbers and a button that opens a window saying what will happen, with the name box; the act runs once the name
// is typed, on every Brain. No second founder; a request that waited from before keeps its card.
const NUMBERS = { records: 12, facts: 340, things: 41, links: 18, kept_files: 9, bytes: 3_200_000 };
const flushAct = (closed: "own" | "life" | null = null) => ({
  action: "flush",
  numbers: NUMBERS,
  price_usd: null,
  wait_days: null,
  closed,
});
const OTHER = { id: "00000000-0000-4000-8000-000000000092", name: "Örnek Ortak" };
const request = (state: string, asked = OTHER) => ({
  id: "00000000-0000-4000-8000-0000000000d1",
  action: "flush",
  state,
  asked_by: asked,
  asked_at: "2026-12-11T10:00:00.000Z",
  confirmed_by: null,
  cancelled_by: null,
  numbers: NUMBERS,
});
const brainName = () => (sample.brains[2] as BrainCard).name;
const dangerReplies = (danger: unknown, more: Replies = {}, role = "founder"): Replies =>
  replies("active", role, { [`GET /api/brains/${SLUG}/danger`]: [200, danger], ...more });
/** Opens an act's window and types into its name box: the window. */
async function windowOf(
  user: ReturnType<typeof open>["user"],
  level: HTMLElement,
  word: string,
  typed: string,
) {
  await user.click(await within(level).findByRole("button", { name: `${word}…` }));
  const dialog = await screen.findByRole("dialog");
  if (typed !== "") await user.type(within(dialog).getByRole("textbox"), typed);
  return dialog;
}
async function openDestroy(user: ReturnType<typeof open>["user"]) {
  const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
  await user.click(within(zone).getByRole("button", { name: "Aç" }));
  const level = await within(zone).findByRole("region", { name: "Yok et" });
  return level;
}

describe("Yok et", () => {
  it("is closed until opened; the button opens a window that says what will happen, and runs only on the right name", async () => {
    const { user, calls } = open(
      `/brains/${SLUG}/settings`,
      dangerReplies(
        { acts: [flushAct()], second_founder: false, waiting: [] },
        {
          [`POST /api/brains/${SLUG}/danger`]: [
            200,
            {
              request: request("done", { id: sample.me.person.id, name: "Örnek Kişi" }),
              brain: brainOf("active"),
            },
          ],
        },
      ),
    );
    const level = await openDestroy(user);
    expect(within(level).queryByRole("button", { name: "Boşalt…" })).toBeNull();
    await user.click(within(level).getByRole("button", { name: "Aç" }));
    const act = await within(level).findByRole("heading", { name: "Boşalt" });
    const block = act.parentElement as HTMLElement;
    expect(block.textContent).toContain(
      "12 kaynak · 9 dosya · 340 bilgi · 41 konu · 18 bağ · 3,2 MB",
    );
    expect(within(block).queryByRole("textbox")).toBeNull();
    // The window says what goes, what stays and what runs first, in plain words.
    const dialog = await windowOf(user, level, "Boşalt", `${brainName()}x`);
    expect(dialog.textContent).toContain(
      "Silinecek: 12 kaynak · 9 dosya · 340 bilgi · 41 konu · 18 bağ · 3,2 MB.",
    );
    expect(dialog.textContent).toContain(
      "Kalacak: ad, bölümler, şirket kartı, ayarlar, paket ve kişiler.",
    );
    expect(dialog.textContent).toContain("Önce yedek alınır");
    expect(dialog.textContent).not.toMatch(/kurucu/);
    await user.click(within(dialog).getByRole("button", { name: "Boşalt" }));
    expect(calls.filter((c) => c.call.startsWith("POST"))).toEqual([]);
    const box = within(dialog).getByRole("textbox");
    await user.clear(box);
    await user.type(box, brainName());
    await user.click(within(dialog).getByRole("button", { name: "Boşalt" }));
    expect(await within(level).findByText("Boşalt yapıldı. Yedeği Kopyala'da.")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.filter((c) => c.call.startsWith("POST"))).toEqual([
      { call: `POST /api/brains/${SLUG}/danger`, body: { action: "flush", name: brainName() } },
    ]);
  });

  it("Vazgeç closes the window and sends nothing", async () => {
    const { user, calls } = open(
      `/brains/${SLUG}/settings`,
      dangerReplies({ acts: [flushAct()], second_founder: false, waiting: [] }),
    );
    const level = await openDestroy(user);
    await user.click(within(level).getByRole("button", { name: "Aç" }));
    const dialog = await windowOf(user, level, "Boşalt", brainName());
    await user.click(within(dialog).getByRole("button", { name: "Vazgeç" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(calls.some((c) => c.call.startsWith("POST"))).toBe(false);
  });

  it("a copy that fails says the act did not start", async () => {
    const { user } = open(
      `/brains/${SLUG}/settings`,
      dangerReplies(
        { acts: [flushAct()], second_founder: false, waiting: [] },
        { [`POST /api/brains/${SLUG}/danger`]: [503, { error: "copy_failed" }] },
      ),
    );
    const level = await openDestroy(user);
    await user.click(within(level).getByRole("button", { name: "Aç" }));
    const dialog = await windowOf(user, level, "Boşalt", brainName());
    await user.click(within(dialog).getByRole("button", { name: "Boşalt" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "Yedek alınamadı; işlem başlamadı.",
    );
  });

  it("a request that waited from before 14 Dec keeps its card: another founder sees Onayla and Reddet", async () => {
    const { user, calls } = open(
      `/brains/${SLUG}/settings`,
      dangerReplies(
        { acts: [flushAct()], second_founder: true, waiting: [request("waiting")] },
        {
          [`POST /api/brains/${SLUG}/danger/${request("waiting").id}/confirm`]: [
            200,
            {
              request: {
                ...request("done"),
                confirmed_by: { id: sample.me.person.id, name: "Örnek Kişi" },
              },
              brain: brainOf("active"),
            },
          ],
        },
      ),
    );
    const level = await openDestroy(user);
    const card = await within(level).findByText("Örnek Ortak, Boşalt istedi. Onayınızı bekliyor.");
    const box = card.parentElement as HTMLElement;
    expect(within(box).getByRole("button", { name: "Onayla" }).dataset.kind).toBe("main");
    expect(within(box).getByRole("button", { name: "Reddet" }).dataset.kind).toBe("quiet");
    // Onayla stays closed until the second founder has typed the Brain's name too.
    const yes = within(box).getByRole("button", { name: "Onayla" });
    expect(yes.getAttribute("aria-disabled")).toBe("true");
    await user.click(yes);
    expect(calls.some((c) => c.call.startsWith("POST"))).toBe(false);
    await user.type(
      within(box).getByLabelText(/^Onaylamak için Beynin adını yazın/),
      brainOf("active").name,
    );
    expect(yes.getAttribute("aria-disabled")).not.toBe("true");
    await user.click(yes);
    expect(await within(level).findByText("Boşalt yapıldı. Yedeği Kopyala'da.")).toBeTruthy();
    expect(calls.filter((c) => c.call.startsWith("POST")).map((c) => c.call)).toEqual([
      `POST /api/brains/${SLUG}/danger/${request("waiting").id}/confirm`,
    ]);
  });

  it("the asker sees the wait and Vazgeç, never Onayla", async () => {
    const mine = request("waiting", { id: sample.me.person.id, name: "Örnek Kişi" });
    const { user } = open(
      `/brains/${SLUG}/settings`,
      dangerReplies({ acts: [flushAct()], second_founder: true, waiting: [mine] }),
    );
    const level = await openDestroy(user);
    const card = await within(level).findByText(
      "Boşalt isteğiniz eski kurala göre bekliyor. Vazgeçip yeniden isteyin: artık onay beklemeden çalışır.",
    );
    const box = card.parentElement as HTMLElement;
    expect(within(box).getByRole("button", { name: "Vazgeç" })).toBeTruthy();
    expect(within(box).queryByRole("button", { name: "Onayla" })).toBeNull();
  });

  it("our own Brain may be emptied, but Kalıcı sil stays closed there", async () => {
    const { user } = open(
      `/brains/${SLUG}/settings`,
      dangerReplies({
        acts: [
          flushAct(),
          { action: "erase", numbers: NUMBERS, price_usd: null, wait_days: null, closed: "own" },
        ],
        second_founder: false,
        waiting: [],
      }),
    );
    const level = await openDestroy(user);
    await user.click(within(level).getByRole("button", { name: "Aç" }));
    expect(await within(level).findByText("Kendi Beynimiz kalıcı olarak silinmez.")).toBeTruthy();
    expect(within(level).getByRole("button", { name: "Boşalt…" })).toBeTruthy();
    expect(within(level).queryByRole("button", { name: "Kalıcı sil…" })).toBeNull();
  });

  it("an engineer sees no Yok et", async () => {
    const { user } = open(
      `/brains/${SLUG}/settings`,
      dangerReplies({ acts: [flushAct()], second_founder: false, waiting: [] }, {}, "engineer"),
    );
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    await user.click(within(zone).getByRole("button", { name: "Aç" }));
    await within(zone).findByRole("region", { name: "Durdur" });
    expect(within(zone).queryByRole("region", { name: "Yok et" })).toBeNull();
  });
});

// Plan 6, task S4.2: Boşalt is closed on an archived Brain, and says why.
describe("Boşalt", () => {
  it("on an archived Brain says to take it out of the archive first", async () => {
    const { user } = open(
      `/brains/${SLUG}/settings`,
      dangerReplies({
        acts: [{ ...flushAct(), closed: "life" }],
        second_founder: false,
        waiting: [],
      }),
    );
    const level = await openDestroy(user);
    await user.click(within(level).getByRole("button", { name: "Aç" }));
    expect(
      await within(level).findByText(
        "Boşalt yalnız çalışan veya duraklatılmış bir Beyinde açılır. Önce arşivden çıkarın.",
      ),
    ).toBeTruthy();
    expect(within(level).queryByRole("textbox")).toBeNull();
  });
});

// Plan 6, task S4.2: Yeniden kur is priced before the name box, and says the files are read again.
describe("Yeniden kur", () => {
  it("shows the most reading again can cost, in the block and in the window, then the news", async () => {
    const rebuildAct = { ...flushAct(), action: "rebuild", price_usd: 2.75 };
    const { user, calls } = open(
      `/brains/${SLUG}/settings`,
      dangerReplies(
        { acts: [rebuildAct], second_founder: false, waiting: [] },
        {
          [`POST /api/brains/${SLUG}/danger`]: [
            200,
            { request: { ...request("done"), action: "rebuild" }, brain: brainOf("active") },
          ],
        },
      ),
    );
    const level = await openDestroy(user);
    await user.click(within(level).getByRole("button", { name: "Aç" }));
    const head = await within(level).findByRole("heading", { name: "Yeniden kur" });
    const block = head.parentElement as HTMLElement;
    const price = within(block).getByText(/^Okunmuş kaynakları yeniden okumak en çok/);
    expect(price.textContent).toBe(
      "Okunmuş kaynakları yeniden okumak en çok 2,75 $ tutar. Bu tutar ayın para sınırından düşer.",
    );
    const dialog = await windowOf(user, level, "Yeniden kur", brainName());
    expect(dialog.textContent).toContain(
      "Silinecek: 340 bilgi ve 18 bağ. Dosyalar ve konular kalır.",
    );
    expect(dialog.textContent).toContain("en çok 2,75 $ tutar");
    await user.click(within(dialog).getByRole("button", { name: "Yeniden kur" }));
    expect(
      await within(level).findByText(
        "Bilgiler silindi; dosyalar yeniden okunuyor. Yedeği Kopyala'da.",
      ),
    ).toBeTruthy();
    expect(calls.filter((c) => c.call.startsWith("POST")).map((c) => c.body)).toEqual([
      { action: "rebuild", name: brainName() },
    ]);
  });
});

// Plan 6, task S4.3: Kalıcı sil. Its wait is said before the name box; a Brain that waits has "Silmeyi durdur".
describe("Kalıcı sil", () => {
  const eraseAct = {
    action: "erase",
    numbers: NUMBERS,
    price_usd: null,
    wait_days: 14,
    closed: null,
  };

  it("says how long the Brain will wait, before the name box", async () => {
    const { user } = open(
      `/brains/${SLUG}/settings`,
      dangerReplies({ acts: [eraseAct], second_founder: false, waiting: [] }),
    );
    const level = await openDestroy(user);
    await user.click(within(level).getByRole("button", { name: "Aç" }));
    const head = await within(level).findByRole("heading", { name: "Kalıcı sil" });
    expect((head.parentElement as HTMLElement).textContent).toContain(
      "Beyin silinmeden önce 14 gün bekler. Bu sürede her kurucu durdurabilir.",
    );
  });

  it("on an active Brain asks to archive first", async () => {
    const { user } = open(
      `/brains/${SLUG}/settings`,
      dangerReplies({
        acts: [{ ...eraseAct, closed: "life" }],
        second_founder: false,
        waiting: [],
      }),
    );
    const level = await openDestroy(user);
    await user.click(within(level).getByRole("button", { name: "Aç" }));
    expect(
      await within(level).findByText(
        "Kalıcı sil yalnız arşivdeki bir Beyinde açılır. Önce Beyni arşivleyin.",
      ),
    ).toBeTruthy();
    expect(within(level).queryByRole("textbox")).toBeNull();
  });

  it("a founder stops a Brain's wait; it goes back to the archive", async () => {
    const waiting = {
      ...brainOf("to_be_deleted"),
      delete_after: "2026-12-25",
      delete_asked: { by: { id: OTHER.id, name: OTHER.name }, at: "2026-12-11T10:00:00.000Z" },
    };
    const { user, calls } = open(`/brains/${SLUG}/settings`, {
      ...replies("to_be_deleted"),
      [`GET /api/brains/${SLUG}`]: [200, { ...sample.brain, brain: waiting }],
      [`POST /api/brains/${SLUG}/delete-wait/cancel`]: [
        200,
        { request: { ...request("cancelled"), action: "erase" }, brain: brainOf("archived") },
      ],
    });
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    expect(
      within(zone).getByText(
        /^Silinecek: 25\.12\.2026 · (\d+ gün kaldı|bekleme bitti) · isteyen Örnek Ortak$/,
      ),
    ).toBeTruthy();
    await user.click(within(zone).getByRole("button", { name: "Silmeyi durdur" }));
    await waitFor(() =>
      expect(within(zone).queryByRole("button", { name: "Silmeyi durdur" })).toBeNull(),
    );
    expect(within(zone).getByText(LIFE_WORD.archived)).toBeTruthy();
    expect(calls.filter((c) => c.call.startsWith("POST")).map((c) => c.call)).toEqual([
      `POST /api/brains/${SLUG}/delete-wait/cancel`,
    ]);
  });

  it("the news of the wait goes once the wait is stopped", async () => {
    const news = "Beyin silinmeyi bekliyor. Bekleme bitene kadar her kurucu durdurabilir.";
    const { user } = open(
      `/brains/${SLUG}/settings`,
      replies("archived", "founder", {
        [`GET /api/brains/${SLUG}/danger`]: [
          200,
          { acts: [eraseAct], second_founder: false, waiting: [] },
        ],
        [`POST /api/brains/${SLUG}/danger`]: [
          200,
          {
            request: { ...request("done"), action: "erase" },
            brain: { ...brainOf("to_be_deleted"), delete_after: "2026-12-25" },
          },
        ],
        [`POST /api/brains/${SLUG}/delete-wait/cancel`]: [
          200,
          { request: { ...request("cancelled"), action: "erase" }, brain: brainOf("archived") },
        ],
      }),
    );
    const level = await openDestroy(user);
    await user.click(within(level).getByRole("button", { name: "Aç" }));
    const dialog = await windowOf(user, level, "Kalıcı sil", brainName());
    expect(dialog.textContent).toContain(
      "Beyin 14 gün bekler, sonra içindeki her şeyle kalıcı olarak silinir",
    );
    await user.click(within(dialog).getByRole("button", { name: "Kalıcı sil" }));
    const zone = screen.getByRole("region", { name: "Tehlike bölgesi" });
    expect(await within(zone).findByText(news)).toBeTruthy();
    await user.click(within(zone).getByRole("button", { name: "Silmeyi durdur" }));
    await waitFor(() => expect(within(zone).queryByText(news)).toBeNull());
  });

  it("an engineer sees the wait, not the stop", async () => {
    open(`/brains/${SLUG}/settings`, {
      ...replies("to_be_deleted", "engineer"),
      [`GET /api/brains/${SLUG}`]: [
        200,
        { ...sample.brain, brain: { ...brainOf("to_be_deleted"), delete_after: "2026-12-25" } },
      ],
    });
    const zone = await screen.findByRole("region", { name: "Tehlike bölgesi" });
    expect(
      within(zone).getByText(/^Silinecek: 25\.12\.2026 · (\d+ gün kaldı|bekleme bitti)$/),
    ).toBeTruthy();
    expect(within(zone).queryByRole("button", { name: "Silmeyi durdur" })).toBeNull();
  });
});
