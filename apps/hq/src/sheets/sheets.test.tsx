// The three sheets in the side panel, the Map's Aç and the fix by hand. jsdom has no WebGL, so
// the drawing part of the Map is a stand-in. The API is answered by a table of invented replies
// ("Örnek" names), each one parsed through the contract's own shape first.

import { claimSheet, recordSheet, replaceBody, replaceReply, thingSheet } from "@hq/contracts";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeQueryClient } from "../api/queries.js";
import type { MapEvents } from "../map/BrainMap.js";
import { place } from "../map/place.js";
import { sampleMap } from "../map/sample.js";
import { NoTalkProvider, PanelProvider } from "../shell/panel.js";
import { brain } from "../test/fixtures.js";
import { answerWith, later, open, type Replies, signedIn } from "../test/open.js";
import { runs } from "./run.js";
import { ThingSheet } from "./ThingSheet.js";

const drawn = vi.hoisted(() => ({ events: null as MapEvents | null, ready: false }));
vi.mock("../map/BrainMap.js", () => ({
  createBrainMap: (_c: unknown, _w: unknown, _o: unknown, on: MapEvents) => {
    drawn.events = on;
    return {
      load: () => {
        drawn.ready = true;
      },
      select: (dot: number) => on.select(dot),
      hover: () => {},
      setFilter: () => {},
      fit: () => {},
      setTurn: () => {},
      setLook: () => {},
      focus: () => {},
      zoom: () => {},
      get turning() {
        return true;
      },
      setPadLeft: () => {},
      destroy: () => {},
    };
  },
}));

const SLUG = "ornek-danismanlik";
const base = `GET /api/brains/${SLUG}`;
const placed = place(sampleMap);
const kimya = placed.things.find((t) => t.name === "Örnek Kimya") as (typeof placed.things)[number];

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const FACT = uuid(9001);
const FACT_NEW = uuid(9002);
const RECORD = uuid(9101);
const TIE = uuid(9201);
const BODY = "Örnek Kimya, sözleşmeyi 31 Mart 2027'de yenileyecek.";

const thing = (claims: ReturnType<typeof ref>[], more: object = {}) =>
  thingSheet.parse({
    thing: {
      id: kimya.id,
      name: "Örnek Kimya",
      type_key: "company",
      type_label: "Şirket",
      section_code: "M",
      kind: "company",
    },
    claims,
    ties: [],
    open_questions: [],
    report: null,
    ...more,
  });
const ref = (n: number, kind = "fact", short = `Örnek bilgi ${n}`, trust = "draft") => ({
  id: uuid(5000 + n),
  kind,
  short,
  trust,
});

const claim = (more: object = {}) =>
  claimSheet.parse({
    claim: {
      id: FACT,
      kind: "fact",
      short: "Sözleşme yenilenecek",
      body: BODY,
      state: "live",
      trust: "checked",
      section_code: "M",
      true_from: "2026-03-05",
      true_to: null,
      quote: "Sözleşme 31 Mart 2027'de yenilenecektir.",
      passage: {
        id: uuid(7001),
        page: 4,
        page_last: 6,
        body: "Madde 9. Sözleşme 31 Mart 2027'de yenilenecektir. Taraflar anlaştı.",
        context: "Madde 9. Taraflar anlaştı.",
      },
      source: { id: RECORD, title: "Örnek sözleşme.pdf", kind: "file" },
      check_verdict: "holds",
      marks: 2,
      ...more,
    },
  });

const record = recordSheet.parse({
  record: {
    id: RECORD,
    title: "Örnek sözleşme.pdf",
    kind: "file",
    state: "read",
    url: null,
    path: "Örnek/sözleşme.pdf",
    doc_date: "2026-03-01",
    claims: [ref(1)],
    pages: [
      { page: 1, text: "Örnek birinci sayfa." },
      { page: 4, page_last: 6, text: "Örnek dördüncü sayfa." },
    ],
  },
});

// The Brain's own areas, with the codes the sample Map uses.
const ownBrain = {
  ...brain,
  sections: sampleMap.sections.map((s, i) => ({
    code: s.code,
    name: s.name,
    color: s.color,
    pos: i + 1,
    us_only: s.us_only,
    claims: s.claims,
  })),
};

async function openThing(replies: Replies, user?: ReturnType<typeof open>) {
  const page =
    user ?? open(`/brains/${SLUG}`, { ...signedIn, [base]: [200, ownBrain], ...replies });
  await screen.findByRole("searchbox", { name: "Haritada ara" });
  await waitFor(() => expect(drawn.ready).toBe(true));
  drawn.events?.select(kimya.dot);
  const card = await screen.findByRole("region", { name: "Örnek Kimya" });
  await page.user.click(within(card).getByRole("button", { name: "Ayrıntı" }));
  return page;
}
const side = () => screen.getByRole("complementary", { name: "Yan panel" });

beforeEach(() => {
  drawn.events = null;
  drawn.ready = false;
});

describe("Aç and the thing sheet", () => {
  it("Aç opens the thing sheet beside the Map, titled with the thing's name", async () => {
    const claims = [ref(1, "fact", "Örnek ilk bilgi"), ref(2, "decision", "Örnek karar")];
    await openThing({ [`${base}/things/${kimya.id}`]: [200, thing(claims)] });
    const panel = side();
    expect(await within(panel).findByText("Örnek ilk bilgi")).toBeTruthy();
    expect(within(panel).getByRole("heading", { level: 2 }).textContent).toBe("Örnek Kimya");
    expect(within(panel).getByRole("heading", { name: "Örnek Kimya", level: 3 })).toBeTruthy();
    expect(within(panel).getByRole("region", { name: "Kararlar" })).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "Şirket" }).parentElement?.textContent).toBe(
      "Şirket · Pazar",
    );
  });

  it("a row opens the bilgi, its source button opens the source, and Geri walks back", async () => {
    const page = await openThing({
      [`${base}/things/${kimya.id}`]: [200, thing([{ ...ref(1), id: FACT }])],
      [`${base}/claims/${FACT}`]: [200, claim()],
      [`${base}/records/${RECORD}`]: [200, record],
    });
    const panel = side();
    await page.user.click(await within(panel).findByRole("button", { name: /Örnek bilgi 1/ }));
    expect(await within(panel).findByText(BODY)).toBeTruthy();
    // Kanıt: the source's exact words marked inside their lines, the page "s. 4 – 6" and the file's day
    const proof = within(panel).getByRole("region", { name: "Kanıt" });
    const quote = within(proof).getByText("Sözleşme 31 Mart 2027'de yenilenecektir.");
    expect(quote.tagName).toBe("MARK");
    expect(quote.parentElement?.textContent).toBe(
      "Madde 9. Sözleşme 31 Mart 2027'de yenilenecektir. Taraflar anlaştı.",
    );
    expect(await within(proof).findByText(/s\. 4 – 6 · 01\.03\.2026/)).toBeTruthy();
    expect(within(panel).getByText("05.03.2026 – bugüne kadar")).toBeTruthy();
    // Güven: Denetlendi is the lit step, and one sentence says why.
    const steps = within(panel).getByRole("list", { name: "Güven adımları" });
    expect(steps.querySelector("[aria-current=step]")?.textContent).toBe("Denetlendi");
    expect(within(panel).getByText(/Denetçi çürütmeye çalıştı, bilgi tuttu/)).toBeTruthy();
    // The source opens as a window in the middle: the read text and the facts taken from it.
    await page.user.click(within(proof).getByRole("button", { name: /Örnek sözleşme\.pdf/ }));
    const win = await screen.findByRole("dialog", { name: "Örnek sözleşme.pdf" });
    expect(await within(win).findByText("Örnek dördüncü sayfa.")).toBeTruthy();
    expect(
      within(within(win).getByRole("region", { name: "Bu kaynaktan alınan bilgiler" })).getByText(
        "Örnek bilgi 1",
      ),
    ).toBeTruthy();
    // Esc closes the window, not the side panel.
    await page.user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(side()).getByText(BODY)).toBeTruthy();
    // Geri: the bilgi, then the thing
    await page.user.click(within(side()).getByRole("button", { name: /^Geri: / }));
    expect(await within(panel).findByText("Örnek bilgi 1")).toBeTruthy();
  });

  it("a tie opens the other thing", async () => {
    const other = uuid(4242);
    const page = await openThing({
      [`${base}/things/${kimya.id}`]: [
        200,
        thing([ref(1)], {
          ties: [
            { claim_id: TIE, relation: "tedarikçisi", other: { id: other, name: "Örnek Gıda" } },
          ],
        }),
      ],
      [`${base}/things/${other}`]: [
        200,
        thingSheet.parse({
          ...thing([]),
          thing: {
            id: other,
            name: "Örnek Gıda",
            type_key: null,
            type_label: null,
            section_code: "M",
            kind: "company",
          },
        }),
      ],
    });
    await page.user.click(await within(side()).findByRole("button", { name: /Örnek Gıda/ }));
    expect(
      await within(side()).findByRole("heading", { name: "Örnek Gıda", level: 3 }),
    ).toBeTruthy();
  });

  it("leaves the marks line out at no marks, and says tutmuyor and emin değil as they are", async () => {
    const page = await openThing({
      [`${base}/things/${kimya.id}`]: [200, thing([{ ...ref(1), id: FACT }])],
      [`${base}/claims/${FACT}`]: [
        200,
        claim({ trust: "draft", check_verdict: "broken", marks: 0 }),
      ],
    });
    const panel = side();
    await page.user.click(await within(panel).findByRole("button", { name: /Örnek bilgi 1/ }));
    expect(await within(panel).findByText(/Denetçi bilginin tutmadığını buldu/)).toBeTruthy();
    expect(within(panel).queryByText(/işaret/)).toBeNull();
  });

  it("says emin değil when the checker is not sure", async () => {
    const page = await openThing({
      [`${base}/things/${kimya.id}`]: [200, thing([{ ...ref(1), id: FACT }])],
      [`${base}/claims/${FACT}`]: [200, claim({ trust: "draft", check_verdict: "not_sure" })],
    });
    const panel = side();
    await page.user.click(await within(panel).findByRole("button", { name: /Örnek bilgi 1/ }));
    expect(await within(panel).findByText(/Denetçi emin olamadı/)).toBeTruthy();
    expect(within(panel).getByText("2 işaret")).toBeTruthy();
  });

  it("a thing with 10.000 bilgi on the Map and 200 in the reply says so, and shows 7 rows a kind", async () => {
    const claims = Array.from({ length: 200 }, (_, i) => ref(i + 1));
    const page = open(`/brains/${SLUG}`, {
      ...signedIn,
      [base]: [200, ownBrain],
      [`${base}/things/${kimya.id}`]: [200, thing(claims)],
    });
    await screen.findByRole("searchbox", { name: "Haritada ara" });
    page.queries.setQueryData(["brains", SLUG, "map"], {
      ...sampleMap,
      brain: { ...sampleMap.brain, slug: SLUG },
      things: sampleMap.things.map((t) => (t.id === kimya.id ? { ...t, claims: 10000 } : t)),
    });
    await openThing({}, page);
    const panel = side();
    expect(await within(panel).findByText("10.000 bilgi")).toBeTruthy();
    expect(within(panel).getByText(/ilk 200 gösteriliyor/)).toBeTruthy();
    const group = within(panel).getByRole("region", { name: "Bilgiler" });
    expect(within(group).getAllByRole("listitem")).toHaveLength(7);
    await page.user.click(within(group).getByRole("button", { name: "Tümü (200)" }));
    expect(within(group).getAllByRole("listitem")).toHaveLength(200);
  });

  it("shows the Map's count once: the Map says 12, five rows are loaded (4b)", async () => {
    const claims = Array.from({ length: 5 }, (_, i) => ref(i + 1));
    const page = open(`/brains/${SLUG}`, {
      ...signedIn,
      [base]: [200, ownBrain],
      [`${base}/things/${kimya.id}`]: [200, thing(claims)],
    });
    await screen.findByRole("searchbox", { name: "Haritada ara" });
    page.queries.setQueryData(["brains", SLUG, "map"], {
      ...sampleMap,
      brain: { ...sampleMap.brain, slug: SLUG },
      things: sampleMap.things.map((t) => (t.id === kimya.id ? { ...t, claims: 12 } : t)),
    });
    await openThing({}, page);
    const panel = side();
    expect(await within(panel).findByText("12 bilgi")).toBeTruthy();
    expect(within(panel).getAllByText(/\b12 bilgi/)).toHaveLength(1);
    expect(within(panel).queryByText(/^5 bilgi/)).toBeNull();
  });

  it("a Map older than the rows (it says 3, five are loaded) shows the five, never the 3", async () => {
    const claims = Array.from({ length: 5 }, (_, i) => ref(i + 1));
    const page = open(`/brains/${SLUG}`, {
      ...signedIn,
      [base]: [200, ownBrain],
      [`${base}/things/${kimya.id}`]: [200, thing(claims)],
    });
    await screen.findByRole("searchbox", { name: "Haritada ara" });
    page.queries.setQueryData(["brains", SLUG, "map"], {
      ...sampleMap,
      brain: { ...sampleMap.brain, slug: SLUG },
      things: sampleMap.things.map((t) => (t.id === kimya.id ? { ...t, claims: 3 } : t)),
    });
    await openThing({}, page);
    const panel = side();
    expect(await within(panel).findByText("5 bilgi")).toBeTruthy();
    expect(within(panel).queryByText(/\b3 bilgi/)).toBeNull();
  });

  it("says plainly when the thing is not found", async () => {
    await openThing({ [`${base}/things/${kimya.id}`]: [404, { error: "not_found" }] });
    expect(await within(side()).findByText(/Bu sayfa bulunamadı/)).toBeTruthy();
  });
});

describe("the bilgi sheet and the fix by hand", () => {
  const factOnly = (more: Replies = {}, c = claim()) => ({
    ...signedIn,
    [`${base}/claims/${FACT}`]: [200, c] as const,
    [`${base}/records/${RECORD}`]: [200, record] as const,
    ...more,
  });
  async function viaThing(replies: Replies, text = BODY) {
    const page = await openThing({
      [`${base}/things/${kimya.id}`]: [200, thing([{ ...ref(1), id: FACT }])],
      ...replies,
    });
    await page.user.click(await within(side()).findByRole("button", { name: /Örnek bilgi 1/ }));
    await within(side()).findByText(text);
    return page;
  }

  it("Düzelt sends the body and only the dates that changed (no short line when the body changed and the short was left alone), then shows the new bilgi marked", async () => {
    const page = await viaThing({
      ...factOnly(),
      [`POST /api/brains/${SLUG}/claims/${FACT}/replace`]: [
        201,
        replaceReply.parse({
          claim: { id: FACT_NEW, kind: "fact", short: "Yeni", trust: "draft", replaces: FACT },
        }),
      ],
      [`${base}/claims/${FACT_NEW}`]: [
        200,
        claim({ id: FACT_NEW, body: "Örnek Kimya, sözleşmeyi uzattı.", trust: "draft" }),
      ],
    });
    const panel = side();
    await page.user.click(within(panel).getByRole("button", { name: "Düzelt" }));
    const form = within(panel).getByRole("form", { name: "Bilgiyi düzelt" });
    const save = within(form).getByRole("button", { name: "Kaydet" });
    expect(save.getAttribute("aria-disabled")).toBe("true");
    const field = within(form).getByRole("textbox", { name: /^Bilgi/ });
    await page.user.clear(field);
    await page.user.type(field, "Örnek Kimya, sözleşmeyi uzattı.");
    await page.user.type(within(form).getByLabelText("Bitiş günü"), "31.03.2027");
    await page.user.click(save);
    await waitFor(() =>
      expect(page.calls.find((c) => c.call.startsWith("POST"))?.body).toEqual({
        body: "Örnek Kimya, sözleşmeyi uzattı.",
        true_to: "2027-03-31",
      }),
    );
    expect(await within(panel).findByText("Elle düzeltildi")).toBeTruthy();
    expect(within(panel).getByText("Örnek Kimya, sözleşmeyi uzattı.")).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "Kaydet" })).toBeNull();
    // the Brain's queries were asked for again (the thing sheet's key sits under ["brains", slug])
    expect(page.count(`${base}/claims/${FACT}`)).toBe(2);
    // "Önceki hâli" goes back to the old bilgi
    await page.user.click(within(panel).getByRole("button", { name: "Önceki hâli" }));
    expect(await within(panel).findByText(BODY)).toBeTruthy();
  });

  it.each([
    [
      400,
      { error: "bad_request" },
      "Kaydedilemedi. Bilgi bu arada değişmiş olabilir; yazdığınız duruyor.",
    ],
    [409, { error: "brain_archived" }, "Bu Beyin arşivde; düzeltilemez."],
  ])("a %i keeps what was typed and says it in one line", async (status, error, line) => {
    const page = await viaThing({
      ...factOnly(),
      [`POST /api/brains/${SLUG}/claims/${FACT}/replace`]: [status, error],
    });
    const panel = side();
    await page.user.click(within(panel).getByRole("button", { name: "Düzelt" }));
    const field = within(panel).getByRole("textbox", { name: /^Bilgi/ });
    await page.user.type(field, " Ek.");
    await page.user.click(within(panel).getByRole("button", { name: "Kaydet" }));
    expect((await within(panel).findByRole("alert")).textContent).toBe(line);
    expect(
      (within(panel).getByRole("textbox", { name: /^Bilgi/ }) as HTMLTextAreaElement).value,
    ).toBe(`${BODY} Ek.`);
  });

  describe("the fix form, second round", () => {
    const replied = (more: Replies = {}) => ({
      ...factOnly(),
      [`POST /api/brains/${SLUG}/claims/${FACT}/replace`]: [
        201,
        replaceReply.parse({
          claim: { id: FACT_NEW, kind: "fact", short: "Yeni", trust: "draft", replaces: FACT },
        }),
      ] as const,
      [`${base}/claims/${FACT_NEW}`]: [
        200,
        claim({ id: FACT_NEW, body: "Örnek yeni söz.", trust: "draft" }),
      ] as const,
      ...more,
    });
    const posts = (page: { calls: { call: string; body: unknown }[] }) =>
      page.calls.filter((c) => c.call.startsWith("POST"));

    it("a changed body with the short line untouched empties the short field, says so, and sends no short", async () => {
      const page = await viaThing(replied());
      await page.user.click(within(side()).getByRole("button", { name: "Düzelt" }));
      const short = within(side()).getByLabelText(/^Kısa hali/) as HTMLInputElement;
      expect(short.value).toBe("Sözleşme yenilenecek");
      await page.user.type(within(side()).getByRole("textbox", { name: /^Bilgi/ }), " Ek.");
      expect(short.value).toBe("");
      expect(
        within(side()).getByText("Kısa hali yeni metinden yazılacak. İsterseniz kendiniz yazın."),
      ).toBeTruthy();
      await page.user.click(within(side()).getByRole("button", { name: "Kaydet" }));
      await waitFor(() => expect(posts(page).length).toBe(1));
      expect(posts(page)[0]?.body).toEqual({ body: `${BODY} Ek.` });
    });

    it("a short line the person typed is sent", async () => {
      const page = await viaThing(replied());
      await page.user.click(within(side()).getByRole("button", { name: "Düzelt" }));
      await page.user.type(within(side()).getByRole("textbox", { name: /^Bilgi/ }), " Ek.");
      await page.user.type(within(side()).getByLabelText(/^Kısa hali/), "Örnek kısa");
      expect(within(side()).queryByText(/yeni metinden yazılacak/)).toBeNull();
      await page.user.click(within(side()).getByRole("button", { name: "Kaydet" }));
      await waitFor(() => expect(posts(page).length).toBe(1));
      expect(posts(page)[0]?.body).toEqual({ body: `${BODY} Ek.`, short: "Örnek kısa" });
    });

    it("an empty body says why, moves the focus to the line and sends nothing", async () => {
      const page = await viaThing(replied());
      await page.user.click(within(side()).getByRole("button", { name: "Düzelt" }));
      await page.user.clear(within(side()).getByRole("textbox", { name: /^Bilgi/ }));
      const alert = await within(side()).findByRole("alert");
      expect(alert.textContent).toBe("Bilgi boş olamaz.");
      await page.user.click(within(side()).getByRole("button", { name: "Kaydet" }));
      expect(document.activeElement).toBe(alert);
      expect(posts(page).length).toBe(0);
    });

    it("a double click on Kaydet with a slow reply sends one call", async () => {
      const slow = later();
      const page = await viaThing(
        replied({ [`POST /api/brains/${SLUG}/claims/${FACT}/replace`]: slow.reply }),
      );
      await page.user.click(within(side()).getByRole("button", { name: "Düzelt" }));
      await page.user.type(within(side()).getByRole("textbox", { name: /^Bilgi/ }), " Ek.");
      const save = within(side()).getByRole("button", { name: "Kaydet" });
      fireEvent.click(save);
      fireEvent.click(save);
      fireEvent.submit(within(side()).getByRole("form", { name: "Bilgiyi düzelt" }));
      await waitFor(() => expect(posts(page).length).toBe(1));
      await new Promise((r) => setTimeout(r, 30));
      expect(posts(page).length).toBe(1);
      slow.answer(
        201,
        replaceReply.parse({
          claim: { id: FACT_NEW, kind: "fact", short: "Yeni", trust: "draft", replaces: FACT },
        }),
      );
      await within(side()).findByText("Elle düzeltildi");
      expect(posts(page).length).toBe(1);
    });

    it("after Kaydet the new bilgi says Elle düzeltildi and not Onaysız", async () => {
      const page = await viaThing(replied());
      await page.user.click(within(side()).getByRole("button", { name: "Düzelt" }));
      await page.user.type(within(side()).getByRole("textbox", { name: /^Bilgi/ }), " Ek.");
      await page.user.click(within(side()).getByRole("button", { name: "Kaydet" }));
      await within(side()).findByText("Elle düzeltildi");
      expect(within(side()).queryByText("Onaysız")).toBeNull();
    });

    it("the new bilgi says Elle düzeltildi whatever trust it comes back with", async () => {
      const page = await viaThing(
        replied({
          [`${base}/claims/${FACT_NEW}`]: [200, claim({ id: FACT_NEW, trust: "checked" })],
        }),
      );
      await page.user.click(within(side()).getByRole("button", { name: "Düzelt" }));
      await page.user.type(within(side()).getByRole("textbox", { name: /^Bilgi/ }), " Ek.");
      await page.user.click(within(side()).getByRole("button", { name: "Kaydet" }));
      await within(side()).findByText("Elle düzeltildi");
    });
  });

  it("Esc cancels the form and leaves the panel open", async () => {
    const page = await viaThing(factOnly());
    const panel = side();
    await page.user.click(within(panel).getByRole("button", { name: "Düzelt" }));
    await page.user.keyboard("{Escape}");
    expect(within(panel).queryByRole("form")).toBeNull();
    expect(within(panel).getByRole("button", { name: "Düzelt" })).toBeTruthy();
    expect(panel.getAttribute("data-open")).toBe("true");
  });

  it("has no Düzelt on a superseded bilgi, and says it is Eskidi", async () => {
    await viaThing(factOnly({}, claim({ state: "superseded" })));
    expect(within(side()).queryByRole("button", { name: "Düzelt" })).toBeNull();
    expect(within(side()).getByText("Eskidi")).toBeTruthy();
  });

  it("has no Düzelt in an archived Brain", async () => {
    await viaThing({
      ...factOnly(),
      [base]: [200, { ...brain, brain: { ...brain.brain, life: "archived" } }],
    });
    expect(within(side()).queryByRole("button", { name: "Düzelt" })).toBeNull();
  });

  describe("the cut of a long text is measured", () => {
    const measure = (scroll: number, client: number) => {
      vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(scroll);
      vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(client);
    };
    afterEach(() => vi.restoreAllMocks());

    it("draws Tümünü oku when the text is taller than its three lines, and opens it", async () => {
      measure(120, 72);
      const page = await viaThing(factOnly());
      const text = within(side()).getByText(BODY);
      expect(text.hasAttribute("data-cut")).toBe(true);
      expect(text.className).toContain("line-clamp-3");
      await page.user.click(
        within(text.parentElement as HTMLElement).getByRole("button", { name: "Tümünü oku" }),
      );
      expect(text.hasAttribute("data-cut")).toBe(false);
      expect(text.className).not.toContain("line-clamp-3");
      expect(within(side()).getAllByRole("button", { name: "Kısalt" }).length).toBeGreaterThan(0);
    });

    it("draws nothing when the text fits, however many letters it has", async () => {
      measure(72, 72);
      const long = `${"Örnek uzun cümle burada. ".repeat(12)}`.trim();
      await viaThing(factOnly({}, claim({ body: long })), long);
      expect(within(side()).getByText(long).hasAttribute("data-cut")).toBe(false);
      expect(within(side()).queryByRole("button", { name: "Tümünü oku" })).toBeNull();
    });
  });

  it("sends the short line even when only a date changed", async () => {
    const page = await viaThing({
      ...factOnly(),
      [`POST /api/brains/${SLUG}/claims/${FACT}/replace`]: [
        201,
        replaceReply.parse({
          claim: { id: FACT_NEW, kind: "fact", short: "Yeni", trust: "draft", replaces: FACT },
        }),
      ],
      [`${base}/claims/${FACT_NEW}`]: [200, claim({ id: FACT_NEW, trust: "draft" })],
    });
    await page.user.click(within(side()).getByRole("button", { name: "Düzelt" }));
    await page.user.type(within(side()).getByLabelText("Bitiş günü"), "31.03.2027");
    await page.user.click(within(side()).getByRole("button", { name: "Kaydet" }));
    await waitFor(() =>
      expect(page.calls.find((c) => c.call.startsWith("POST"))?.body).toEqual({
        body: BODY,
        short: "Sözleşme yenilenecek",
        true_to: "2027-03-31",
      }),
    );
  });

  it("a body over the contract's limit is not sent, says so in its own line and keeps the text", async () => {
    const page = await viaThing(factOnly());
    await page.user.click(within(side()).getByRole("button", { name: "Düzelt" }));
    const field = within(side()).getByRole("textbox", { name: /^Bilgi/ }) as HTMLTextAreaElement;
    const max = replaceBody.shape.body.maxLength as number;
    expect(field.getAttribute("maxlength")).toBe(String(max));
    const long = "ö".repeat(max + 1);
    fireEvent.change(field, { target: { value: long } });
    expect((await within(side()).findByRole("alert")).textContent).toBe(
      `Bilgi en çok ${max.toLocaleString("tr-TR")} karakter olabilir.`,
    );
    await page.user.click(within(side()).getByRole("button", { name: "Kaydet" }));
    expect(page.calls.some((c) => c.call.startsWith("POST"))).toBe(false);
    expect(
      (within(side()).getByRole("textbox", { name: /^Bilgi/ }) as HTMLTextAreaElement).value,
    ).toBe(long);
  });

  it("a short line over 48 or dates the wrong way round block Kaydet", async () => {
    const page = await viaThing(factOnly());
    await page.user.click(within(side()).getByRole("button", { name: "Düzelt" }));
    const save = within(side()).getByRole("button", { name: "Kaydet" });
    fireEvent.change(within(side()).getByLabelText(/^Kısa hali/), {
      target: { value: "k".repeat(49) },
    });
    expect((await within(side()).findByRole("alert")).textContent).toBe(
      "Kısa hali 48 karakteri geçemez.",
    );
    expect(save.getAttribute("aria-disabled")).toBe("true");
    fireEvent.change(within(side()).getByLabelText(/^Kısa hali/), { target: { value: "Kısa" } });
    fireEvent.change(within(side()).getByLabelText("Bitiş günü"), {
      target: { value: "01.01.2026" },
    });
    expect((await within(side()).findByRole("alert")).textContent).toBe(
      "Bitiş günü başlangıçtan önce olamaz.",
    );
    expect(save.getAttribute("aria-disabled")).toBe("true");
  });

  it("after a 400 the sheet is asked for again, so it shows what is true now, and the text stays", async () => {
    let asks = 0;
    const page = await viaThing({
      ...factOnly(),
      [`${base}/claims/${FACT}`]: () =>
        new Response(JSON.stringify(claim({ state: asks++ === 0 ? "live" : "superseded" })), {
          status: 200,
        }),
      [`POST /api/brains/${SLUG}/claims/${FACT}/replace`]: [400, { error: "bad_request" }],
    });
    await page.user.click(within(side()).getByRole("button", { name: "Düzelt" }));
    await page.user.type(within(side()).getByRole("textbox", { name: /^Bilgi/ }), " Ek.");
    await page.user.click(within(side()).getByRole("button", { name: "Kaydet" }));
    expect(await within(side()).findByText("Eskidi")).toBeTruthy();
    expect(
      (within(side()).getByRole("textbox", { name: /^Bilgi/ }) as HTMLTextAreaElement).value,
    ).toBe(`${BODY} Ek.`);
    expect(within(side()).getByRole("alert").textContent).not.toMatch(/güncel değil/);
  });

  it("a 403 cross_site and a 404 each say their own line", async () => {
    const page = await viaThing({
      ...factOnly(),
      [`POST /api/brains/${SLUG}/claims/${FACT}/replace`]: [403, { error: "cross_site" }],
    });
    await page.user.click(within(side()).getByRole("button", { name: "Düzelt" }));
    await page.user.type(within(side()).getByRole("textbox", { name: /^Bilgi/ }), " Ek.");
    await page.user.click(within(side()).getByRole("button", { name: "Kaydet" }));
    expect((await within(side()).findByRole("alert")).textContent).toMatch(/reddedildi/);
  });

  it("focus goes back to Düzelt after Esc and after Vazgeç, so the next Esc is not the panel's", async () => {
    const page = await viaThing(factOnly());
    for (const leave of ["{Escape}", "vazgec"]) {
      await page.user.click(within(side()).getByRole("button", { name: "Düzelt" }));
      expect(document.activeElement?.tagName).toBe("TEXTAREA");
      if (leave === "vazgec")
        await page.user.click(within(side()).getByRole("button", { name: "Vazgeç" }));
      else await page.user.keyboard(leave);
      await waitFor(() =>
        expect(document.activeElement).toBe(within(side()).getByRole("button", { name: "Düzelt" })),
      );
    }
    expect(side().getAttribute("data-open")).toBe("true");
  });

  it("focus rests on the new bilgi's Düzelt after Kaydet", async () => {
    const page = await viaThing({
      ...factOnly(),
      [`POST /api/brains/${SLUG}/claims/${FACT}/replace`]: [
        201,
        replaceReply.parse({
          claim: { id: FACT_NEW, kind: "fact", short: "Yeni", trust: "draft", replaces: FACT },
        }),
      ],
      [`${base}/claims/${FACT_NEW}`]: [
        200,
        claim({ id: FACT_NEW, body: "Örnek yeni söz.", trust: "draft" }),
      ],
    });
    await page.user.click(within(side()).getByRole("button", { name: "Düzelt" }));
    await page.user.type(within(side()).getByRole("textbox", { name: /^Bilgi/ }), " Ek.");
    await page.user.click(within(side()).getByRole("button", { name: "Kaydet" }));
    await within(side()).findByText("Elle düzeltildi");
    await waitFor(() =>
      expect(document.activeElement).toBe(within(side()).getByRole("button", { name: "Düzelt" })),
    );
  });

  it("a bilgi with no source, no quote and no passage draws no Kanıt block, never an empty one", async () => {
    await viaThing(factOnly({}, claim({ quote: null, passage: null, source: null })));
    expect(within(side()).queryByRole("region", { name: "Kanıt" })).toBeNull();
    expect(within(side()).getByRole("region", { name: "Güven" })).toBeTruthy();
  });

  it("a quote stands with no blank line, under its source row (P3)", async () => {
    await viaThing(
      factOnly({}, claim({ quote: "Fatura 1\n\n\n  Sipariş numarası: 1.", passage: null })),
    );
    const quote = within(side()).getByText(/Sipariş numarası: 1\./);
    expect(quote.textContent).toBe("Fatura 1\nSipariş numarası: 1.");
    const source = within(side()).getByRole("region", { name: "Kanıt" });
    const row = within(source).getByRole("button", { name: /Örnek sözleşme\.pdf/ });
    // the source row comes before the quote
    expect(row.compareDocumentPosition(quote) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("the text around is not drawn when it only repeats the record's name (P3)", async () => {
    const passage = {
      id: uuid(7001),
      page: null,
      page_last: null,
      body: "Örnek sözleşme.pdf",
      context: "Örnek sözleşme.pdf",
    };
    await viaThing(factOnly({}, claim({ passage })));
    expect(within(side()).queryByText("Çevresindeki metin")).toBeNull();
    expect(within(side()).getAllByText("Örnek sözleşme.pdf")).toHaveLength(1);
  });
});

describe("the source sheet", () => {
  const withRecord = (r: [number, unknown]) => ({
    ...signedIn,
    [base]: [200, ownBrain] as const,
    [`${base}/things/${kimya.id}`]: [200, thing([{ ...ref(1), id: FACT }])] as const,
    [`${base}/claims/${FACT}`]: [200, claim()] as const,
    [`${base}/records/${RECORD}`]: r,
  });
  async function toSource(r: [number, unknown]) {
    const page = await openThing(withRecord(r));
    await page.user.click(await within(side()).findByRole("button", { name: /Örnek bilgi 1/ }));
    await page.user.click(
      await within(side()).findByRole("button", { name: /Örnek sözleşme\.pdf/ }),
    );
    return page;
  }

  it("says plainly when the source is not found", async () => {
    await toSource([404, { error: "not_found" }]);
    const win = await screen.findByRole("dialog");
    expect(await within(win).findByText(/Bu sayfa bulunamadı/)).toBeTruthy();
  });

  it("never says the text was cut: a reply cannot prove it", async () => {
    const big = "ö".repeat(199_000);
    await toSource([
      200,
      recordSheet.parse({ record: { ...record.record, pages: [{ page: 1, text: big }] } }),
    ]);
    const win = await screen.findByRole("dialog");
    await within(win).findByText(big);
    expect(within(win).queryByText(/kayıt daha uzun/)).toBeNull();
  });
});

describe("who wrote the bilgi, what it replaced, and personal data", () => {
  const PHONE_BODY = "😀 Arayın: 0555 000 00 00 lütfen.";
  const withPii = claim({
    passage: {
      id: uuid(7002),
      page: 2,
      body: PHONE_BODY,
      context: "Başka bir metin.",
      pii: [{ kind: "phone", start: 10, end: 24 }],
    },
  });
  const via = async (c: ReturnType<typeof claim>, more: Replies = {}) => {
    const page = await openThing({
      [`${base}/things/${kimya.id}`]: [200, thing([{ ...ref(1), id: FACT }])],
      [`${base}/claims/${FACT}`]: [200, c],
      [`${base}/records/${RECORD}`]: [200, record],
      ...more,
    });
    await page.user.click(await within(side()).findByRole("button", { name: /Örnek bilgi 1/ }));
    await within(side()).findByText(BODY);
    return page;
  };

  it("marks the spans of a passage and says who may see them", async () => {
    await via(withPii);
    const mark = await within(side()).findByText("0555 000 00 00");
    expect(mark.tagName).toBe("MARK");
    expect(
      within(side()).getByText("Kişisel veri içerir: yalnızca 3. düzey ve üstü görür."),
    ).toBeTruthy();
  });

  it("says nothing of personal data when the passage has no span", async () => {
    await via(claim());
    expect(within(side()).queryByText(/Kişisel veri/)).toBeNull();
  });

  it("says Elle düzeltildi from origin hand on a fresh read", async () => {
    await via(claim({ origin: "hand", trust: "draft", replaces: uuid(9005) }));
    expect(within(side()).getByText("Elle düzeltildi")).toBeTruthy();
    expect(within(side()).queryByText("Onaysız")).toBeNull();
  });

  it("says Elle yazıldı, not düzeltildi, on a hand fact that replaced nothing", async () => {
    await via(claim({ origin: "hand", trust: "draft", replaces: null }));
    expect(within(side()).getByText("Elle yazıldı")).toBeTruthy();
    expect(within(side()).getByText("Bir kişi elle yazdı; henüz kimse onaylamadı.")).toBeTruthy();
    expect(within(side()).queryByText("Elle düzeltildi")).toBeNull();
    expect(within(side()).queryByText(/yerine geçti/)).toBeNull();
  });

  it("opens the older bilgi, the newer one and the thing it is about", async () => {
    const OLD = uuid(9003);
    const NEWER = uuid(9004);
    const page = await via(
      claim({
        origin: "hand",
        replaces: OLD,
        replaced_by: NEWER,
        about: { id: kimya.id, name: "Örnek Kimya" },
      }),
      {
        [`${base}/claims/${OLD}`]: [
          200,
          claim({ id: OLD, short: "Eski hali", body: "Eski metin." }),
        ],
        [`${base}/claims/${NEWER}`]: [
          200,
          claim({ id: NEWER, short: "Daha yeni", body: "Daha yeni metin." }),
        ],
      },
    );
    // Opened from the topic's sheet: the back line names the topic, so the sheet does not name it twice.
    expect(within(side()).getByRole("button", { name: /^Geri.*Örnek Kimya/ })).toBeTruthy();
    expect(within(side()).queryByRole("button", { name: "Konu: Örnek Kimya" })).toBeNull();
    await page.user.click(within(side()).getByRole("button", { name: "Önceki hâli" }));
    await within(side()).findByText("Eski metin.");
    await page.user.click(within(side()).getByRole("button", { name: /^Geri/ }));
    await within(side()).findByText(BODY);
    // The statement is plain text; only "Yeni hâli" is the link, like "Önceki hâli".
    expect(within(side()).getByText(/^Bu bilgi düzeltildi\./)).toBeTruthy();
    expect(within(side()).queryByRole("button", { name: /Bu bilgi düzeltildi/ })).toBeNull();
    await page.user.click(within(side()).getByRole("button", { name: "Yeni hâli" }));
    await within(side()).findByText("Daha yeni metin.");
  });

  it("marks the spans on a source page and says the line once", async () => {
    const withMarks = recordSheet.parse({
      record: {
        ...record.record,
        pages: [
          {
            page: 1,
            text: "Örnek e-posta: ornek@ornek.test.",
            pii: [{ kind: "email", start: 15, end: 31 }],
          },
          { page: 2, text: "Örnek ikinci sayfa." },
        ],
      },
    });
    const page = await openThing({
      [`${base}/things/${kimya.id}`]: [200, thing([{ ...ref(1), id: FACT }])],
      [`${base}/claims/${FACT}`]: [200, claim()],
      [`${base}/records/${RECORD}`]: [200, withMarks],
    });
    await page.user.click(await within(side()).findByRole("button", { name: /Örnek bilgi 1/ }));
    await page.user.click(
      await within(side()).findByRole("button", { name: /Örnek sözleşme\.pdf/ }),
    );
    const win = await screen.findByRole("dialog");
    const mark = await within(win).findByText("ornek@ornek.test");
    expect(mark.tagName).toBe("MARK");
    expect(within(win).getAllByText(/Kişisel veri içerir/)).toHaveLength(1);
  });

  it("never says personal data is hidden or masked", async () => {
    await via(withPii);
    const text = side().textContent ?? "";
    expect(text).not.toMatch(/gizli|maskel/i);
  });
});

describe("the thing sheet under Onlar", () => {
  it("lists and opens only the ties into areas the Onlar view shows", async () => {
    const hidden = sampleMap.things.find((t) => t.section_code === "Y");
    const shown = sampleMap.things.find((t) => t.section_code === "M" && t.id !== kimya.id);
    const area = sampleMap.sections.find((s) => s.code === "Y");
    if (!hidden || !shown || !area) throw new Error("the sample has no such things");
    area.us_only = true;
    try {
      const customer = {
        ...ownBrain,
        brain: { ...ownBrain.brain, phase: "P3" },
        sections: ownBrain.sections.map((a) => (a.code === "Y" ? { ...a, us_only: true } : a)),
      };
      const page = open(`/brains/${SLUG}`, {
        ...signedIn,
        [base]: [200, customer],
        [`${base}/things/${kimya.id}`]: [
          200,
          thing([ref(1)], {
            ties: [
              {
                claim_id: TIE,
                relation: "tedarikçisi",
                other: { id: hidden.id, name: hidden.name },
              },
              {
                claim_id: uuid(9202),
                relation: "müşterisi",
                other: { id: shown.id, name: shown.name },
              },
            ],
          }),
        ],
      });
      await openThing({}, page);
      const panel = side();
      expect(
        await within(panel).findByRole("button", { name: new RegExp(hidden.name) }),
      ).toBeTruthy();
      await page.user.click(screen.getByRole("button", { name: "Onlar" }));
      await waitFor(() =>
        expect(within(panel).queryByRole("button", { name: new RegExp(hidden.name) })).toBeNull(),
      );
      expect(within(panel).getByRole("button", { name: new RegExp(shown.name) })).toBeTruthy();
    } finally {
      area.us_only = false;
    }
  });
});

describe("the sheets read on, a page a press", () => {
  const CUT_1 = "AAAA1";
  const CUT_2 = "AAAA2";
  const answer = (status: number, body: unknown) => () =>
    new Response(JSON.stringify(body), { status });
  const asThing = (more: object) =>
    ({ [`${base}/things/${kimya.id}`]: [200, thing([ref(1), ref(2), ref(3)], more)] }) as Replies;
  const rows = () =>
    within(within(side()).getByRole("region", { name: "Bilgiler" })).getAllByRole("listitem");

  it("the thing sheet has a button while claims_next is set, adds the next facts in order, and leaves at the end", async () => {
    const page = await openThing({
      ...asThing({ claims_next: CUT_1 }),
      [`${base}/things/${kimya.id}/claims?after=${CUT_1}`]: [
        200,
        { claims: [ref(4), ref(5)], next: CUT_2 },
      ],
      [`${base}/things/${kimya.id}/claims?after=${CUT_2}`]: [200, { claims: [ref(6)], next: null }],
    });
    const panel = side();
    expect(rows()).toHaveLength(3);
    await page.user.click(
      await within(panel).findByRole("button", { name: "Daha fazla bilgi göster" }),
    );
    await waitFor(() => expect(rows()).toHaveLength(5));
    expect(rows().map((r) => r.textContent?.replace("Onaysız", ""))).toEqual(
      [1, 2, 3, 4, 5].map((n) => `Örnek bilgi ${n}`),
    );
    // The button stays while there is more, and goes when there is not.
    await page.user.click(within(panel).getByRole("button", { name: "Daha fazla bilgi göster" }));
    await waitFor(() => expect(rows()).toHaveLength(6));
    expect(within(panel).queryByRole("button", { name: "Daha fazla bilgi göster" })).toBeNull();
  });

  it("a thing whose first page held every fact has no button, and nothing reads by itself", async () => {
    const page = await openThing(asThing({ claims_next: null }));
    await within(side()).findByText("Örnek bilgi 1");
    expect(within(side()).queryByRole("button", { name: "Daha fazla bilgi göster" })).toBeNull();
    expect(page.calls.some((c) => c.call.includes("/claims?after="))).toBe(false);
  });

  it("says Yükleniyor. while it reads, and a failed read says its line and keeps the button", async () => {
    const slow = later();
    let tries = 0;
    const page = await openThing({
      ...asThing({ claims_next: CUT_1 }),
      [`${base}/things/${kimya.id}/claims?after=${CUT_1}`]: (init) => {
        tries += 1;
        return tries === 1
          ? (slow.reply as (i?: RequestInit) => unknown)(init)
          : answer(200, { claims: [ref(4)], next: null })();
      },
    });
    const panel = side();
    await page.user.click(
      await within(panel).findByRole("button", { name: "Daha fazla bilgi göster" }),
    );
    const waiting = await within(panel).findByRole("button", { name: "Yükleniyor." });
    expect((waiting as HTMLButtonElement).disabled).toBe(true);
    slow.answer(500, { error: "unavailable" });
    expect(await within(panel).findByText("Okunamadı. Yeniden deneyin.")).toBeTruthy();
    expect(rows()).toHaveLength(3);
    await page.user.click(within(panel).getByRole("button", { name: "Daha fazla bilgi göster" }));
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(within(panel).queryByText("Okunamadı. Yeniden deneyin.")).toBeNull();
  });

  it("a failed read on one thing does not follow the reader to the next thing", async () => {
    const other = uuid(4343);
    const next = thingSheet.parse({
      ...thing([ref(1)], { claims_next: CUT_2 }),
      thing: {
        id: other,
        name: "Örnek Gıda",
        type_key: null,
        type_label: null,
        section_code: "M",
        kind: "company",
      },
    });
    const page = await openThing({
      [`${base}/things/${kimya.id}`]: [
        200,
        thing([ref(1), ref(2), ref(3)], {
          claims_next: CUT_1,
          ties: [
            { claim_id: TIE, relation: "tedarikçisi", other: { id: other, name: "Örnek Gıda" } },
          ],
        }),
      ],
      [`${base}/things/${kimya.id}/claims?after=${CUT_1}`]: answer(500, { error: "unavailable" }),
      [`${base}/things/${other}`]: [200, next],
    });
    const panel = side();
    await page.user.click(
      await within(panel).findByRole("button", { name: "Daha fazla bilgi göster" }),
    );
    expect(await within(panel).findByText("Okunamadı. Yeniden deneyin.")).toBeTruthy();
    await page.user.click(within(panel).getByRole("button", { name: /Örnek Gıda/ }));
    expect(
      await within(panel).findByRole("heading", { name: "Örnek Gıda", level: 3 }),
    ).toBeTruthy();
    expect(within(panel).queryByText("Okunamadı. Yeniden deneyin.")).toBeNull();
    const button = within(panel).getByRole("button", { name: "Daha fazla bilgi göster" });
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  describe("the source sheet", () => {
    const longer = (pages: unknown[], next: string | null) =>
      recordSheet.parse({
        record: { ...record.record, pages, pages_next: next },
      });
    async function toSource(replies: Replies) {
      const page = await openThing({
        ...asThing({}),
        [`${base}/things/${kimya.id}`]: [200, thing([{ ...ref(1), id: FACT }])],
        [`${base}/claims/${FACT}`]: [200, claim()],
        ...replies,
      });
      await page.user.click(await within(side()).findByRole("button", { name: /Örnek bilgi 1/ }));
      await page.user.click(
        await within(side()).findByRole("button", { name: /Örnek sözleşme\.pdf/ }),
      );
      return page;
    }

    it("joins a page cut across two reads, spans shifted in code points, and then the button goes", async () => {
      const page = await toSource({
        [`${base}/records/${RECORD}`]: [
          200,
          longer(
            [
              { page: 1, text: "Örnek birinci." },
              { page: 2, text: "😀 Örnek ikinci başı." },
            ],
            CUT_1,
          ),
        ],
        [`${base}/records/${RECORD}/pages?after=${CUT_1}`]: [
          200,
          {
            pages: [
              {
                page: 2,
                text: "Arayın 0555 000 00 00.",
                pii: [{ kind: "phone", start: 7, end: 21 }],
              },
              { page: 3, text: "Örnek üçüncü." },
            ],
            next: null,
          },
        ],
      });
      const panel = await screen.findByRole("dialog");
      await within(panel).findByText(/Örnek ikinci başı/);
      await page.user.click(within(panel).getByRole("button", { name: "Metnin devamını göster" }));
      await within(panel).findByText("Örnek üçüncü.");
      const two = panel.querySelectorAll('[data-page="2"]');
      expect(two).toHaveLength(1);
      expect(two[0]?.textContent).toContain("😀 Örnek ikinci başı.\n\nArayın 0555 000 00 00.");
      // The span moved by the code points before it: 😀 is one, so the text before is 20 + 2 long.
      const mark = two[0]?.querySelector("mark");
      expect(mark?.textContent).toBe("0555 000 00 00");
      expect(panel.querySelectorAll("[data-page]")).toHaveLength(3);
      expect(within(panel).queryByRole("button", { name: "Metnin devamını göster" })).toBeNull();
    });

    it("a failed read says its line and keeps the button", async () => {
      const page = await toSource({
        [`${base}/records/${RECORD}`]: [200, longer([{ page: 1, text: "Örnek birinci." }], CUT_1)],
        [`${base}/records/${RECORD}/pages?after=${CUT_1}`]: [503, { error: "unavailable" }],
      });
      const panel = await screen.findByRole("dialog");
      await page.user.click(
        await within(panel).findByRole("button", { name: "Metnin devamını göster" }),
      );
      expect(await within(panel).findByText("Okunamadı. Yeniden deneyin.")).toBeTruthy();
      expect(within(panel).getByRole("button", { name: "Metnin devamını göster" })).toBeTruthy();
    });
  });
});

describe("the report links of the thing sheet", () => {
  const view = {
    id: uuid(8001),
    scope: "thing",
    scope_key: kimya.id,
    edition: 1,
    room: false,
    frozen: true,
    written_at: "2026-12-03T10:00:00+03:00",
    written_by: "reporter",
    body: {
      lead: { text: "Örnek Kimya için ilk cümle.", claims: [] },
      notable: [],
      people: [],
      changed: [],
      gaps: [],
      next: [],
    },
  };

  it("with a report: Raporu aç goes to the thing's page, and the group word goes to the group's page", async () => {
    await openThing({ [`${base}/things/${kimya.id}`]: [200, thing([], { report: view })] });
    const link = await within(side()).findByRole("link", { name: "Raporu aç" });
    expect(link.getAttribute("href")).toBe(`/brains/${SLUG}/reports/thing/${kimya.id}`);
    const group = within(side()).getByRole("link", { name: "Şirket" });
    expect(group.getAttribute("href")).toBe(`/brains/${SLUG}/reports/group/company`);
    expect(group.getAttribute("title")).toBe("Grubun raporunu aç");
  });

  it("in our own Brain the group word is plain text, since groups have no report there", async () => {
    await openThing({
      [base]: [200, { ...ownBrain, brain: { ...ownBrain.brain, kind: "own" } }],
      [`${base}/things/${kimya.id}`]: [200, thing([], { report: view })],
    });
    await within(side()).findByRole("link", { name: "Raporu aç" });
    expect(within(side()).queryByRole("link", { name: "Şirket" })).toBeNull();
    expect(within(side()).getByText(/Şirket ·/)).toBeTruthy();
  });

  it("never says less than the topic's card: three numbers, the whole lead and the ties before the facts", async () => {
    const long = `${"Örnek Kimya'nın dört deposu var ve hepsi Marmara'da. ".repeat(6)}Son cümle burada.`;
    await openThing({
      [`${base}/things/${kimya.id}`]: [
        200,
        thing([ref(1), ref(2)], {
          report: { ...view, body: { ...view.body, lead: { text: long, claims: [] } } },
          ties: [
            {
              claim_id: TIE,
              relation: "tedarikçisi",
              other: { id: uuid(4243), name: "Örnek Gıda" },
            },
          ],
          open_questions: [
            { question_code: "M1", label: "Örnek soru bir?" },
            { question_code: "M2", label: "Örnek soru iki?" },
          ],
        }),
      ],
    });
    const panel = side();
    const numbers = (await within(panel).findByText(/\d bilgi$/)).closest("p") as HTMLElement;
    expect(numbers.textContent).toContain("1 bağ");
    expect(numbers.textContent).toContain("2 açık soru");
    // The whole lead, its last words too: nothing is cut behind a "more".
    expect(within(panel).getByText(/Son cümle burada\.$/)).toBeTruthy();
    // The ties come before the facts and the queue.
    const tie = within(panel).getByRole("button", { name: /Örnek Gıda/ });
    const queue = within(panel).getByRole("button", { name: "Taslakları sırayla bak · 2" });
    const firstFact = within(panel).getByRole("button", { name: /Örnek bilgi 1/ });
    expect(tie.compareDocumentPosition(queue) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      queue.compareDocumentPosition(firstFact) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Each fact's square says its trust on hover.
    expect(firstFact.querySelector("[title]")?.getAttribute("title")).toBe("Onaysız");
  });

  it("without a report: Rapor sayfası goes to the same page", async () => {
    await openThing({ [`${base}/things/${kimya.id}`]: [200, thing([])] });
    const link = await within(side()).findByRole("link", { name: "Rapor sayfası" });
    expect(link.getAttribute("href")).toBe(`/brains/${SLUG}/reports/thing/${kimya.id}`);
  });
});

describe("the sheet in its new order (W5.1)", () => {
  const QUEUE = `GET /api/queue?state=open&brain=${SLUG}&kind=clash&limit=50`;
  const OTHER = uuid(9005);
  const OTHER_RECORD = uuid(9102);
  const facts = [1, 2, 3].map((n) => ({ ...ref(n), id: uuid(9010 + n) }));
  const factN = (n: number) =>
    claim({
      id: uuid(9010 + n),
      body: `Örnek Kimya bilgisi ${n}.`,
      about: { id: kimya.id, name: "Örnek Kimya" },
    });
  async function openFact(n: number, replies: Replies = {}) {
    const all: Replies = {
      [`${base}/things/${kimya.id}`]: [200, thing(facts)],
      [`${base}/records/${RECORD}`]: [200, record],
      ...replies,
    };
    for (const k of [1, 2, 3]) all[`${base}/claims/${uuid(9010 + k)}`] ??= [200, factN(k)];
    const page = await openThing(all);
    await page.user.click(
      await within(side()).findByRole("button", { name: new RegExp(`Örnek bilgi ${n}`) }),
    );
    await within(side()).findByText(`Örnek Kimya bilgisi ${n}.`);
    return page;
  }

  it("puts the topic, the sentence and Güven before Kanıt, and the place among the topic's facts", async () => {
    await openFact(2);
    const panel = side();
    expect(
      await within(panel).findByRole("navigation", { name: "Konunun bilgileri: 2 / 3" }),
    ).toBeTruthy();
    const order = ["Güven", "Kanıt", "Ne zaman"].map((name) =>
      within(panel).getByRole("region", { name }),
    );
    expect(order[0]?.compareDocumentPosition(order[1] as Node)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(order[1]?.compareDocumentPosition(order[2] as Node)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    // No personal data, no fix, no clash: no Kim görür, no Geçmişi, no clash block.
    expect(within(panel).queryByRole("region", { name: "Kim görür" })).toBeNull();
    expect(within(panel).queryByRole("region", { name: "Geçmişi" })).toBeNull();
    expect(within(panel).queryByRole("region", { name: "Bununla çelişiyor" })).toBeNull();
  });

  it("walks the topic's facts with the arrows, by keyboard alone", async () => {
    const page = await openFact(2);
    await within(side()).findByRole("navigation", { name: "Konunun bilgileri: 2 / 3" });
    await page.user.keyboard("{ArrowRight}");
    expect(await within(side()).findByText("Örnek Kimya bilgisi 3.")).toBeTruthy();
    expect(within(side()).queryByRole("button", { name: "Sonraki bilgi" })).toBeNull();
    await page.user.keyboard("{ArrowLeft}{ArrowLeft}");
    expect(await within(side()).findByText("Örnek Kimya bilgisi 1.")).toBeTruthy();
    expect(within(side()).queryByRole("button", { name: "Önceki bilgi" })).toBeNull();
  });

  it("the arrows and E act only for the sheet: not with the focus outside the side panel", async () => {
    const page = await openFact(2);
    await within(side()).findByRole("navigation", { name: "Konunun bilgileri: 2 / 3" });
    screen.getByRole("button", { name: "Alanlar" }).focus();
    await page.user.keyboard("{ArrowRight}e");
    expect(within(side()).getByText("Örnek Kimya bilgisi 2.")).toBeTruthy();
    expect(within(side()).queryByRole("textbox", { name: /^Bilgi/ })).toBeNull();
  });

  it("opens Düzelt in place with the app's key for Düzelt, and the arrows rest while it is open", async () => {
    const page = await openFact(2);
    await within(side()).findByRole("navigation", { name: "Konunun bilgileri: 2 / 3" });
    await page.user.keyboard("e");
    const box = await within(side()).findByRole("textbox", { name: /^Bilgi/ });
    expect(within(side()).queryByText("Örnek Kimya bilgisi 2.", { selector: "p" })).toBeNull();
    box.blur();
    await page.user.keyboard("{ArrowRight}");
    expect(within(side()).getByRole("textbox", { name: /^Bilgi/ })).toBeTruthy();
  });

  it("shows a clash as a mark and a block, and opens it in the middle with the clash's decisions", async () => {
    const line = {
      id: uuid(8001),
      kind: "clash",
      title: "Örnek çelişki",
      state: "open",
      created_at: "2026-12-09T10:00:00+03:00",
      brain: { slug: SLUG, name: "Örnek Danışmanlık" },
      points_at: { type: "claim", id: uuid(9012) },
      other_claim_ids: [OTHER],
    };
    const page = await openFact(2, {
      [QUEUE]: [200, { items: [line], next: null }],
      [`${base}/claims/${OTHER}`]: [
        200,
        claim({
          id: OTHER,
          body: "Örnek Kimya bilgisinin eski hâli.",
          source: { id: OTHER_RECORD, title: "Örnek eski sözleşme.pdf", kind: "file" },
        }),
      ],
      [`${base}/records/${OTHER_RECORD}`]: [
        200,
        recordSheet.parse({
          record: { ...record.record, id: OTHER_RECORD, doc_date: "2025-01-12" },
        }),
      ],
    });
    const panel = side();
    const marks = await within(panel).findByRole("list", { name: "İşaretler" });
    expect(await within(marks).findByText("Çelişkili")).toBeTruthy();
    const block = within(panel).getByRole("region", { name: "Bununla çelişiyor" });
    expect(await within(block).findByText("Örnek Kimya bilgisinin eski hâli.")).toBeTruthy();
    expect(await within(block).findByText("Örnek eski sözleşme.pdf · 12.01.2025")).toBeTruthy();
    // One Çelişkiyi çöz on the sheet, in its foot; the block itself opens the window too.
    expect(within(panel).getAllByRole("button", { name: "Çelişkiyi çöz" })).toHaveLength(1);
    await page.user.click(within(block).getByRole("button", { name: /Bununla çelişiyor/ }));
    const win = await screen.findByRole("dialog", { name: "Çelişki" });
    expect(await within(win).findByRole("button", { name: /İkisi de doğru/ })).toBeTruthy();
    expect(within(win).getByText("Örnek Kimya bilgisinin eski hâli.")).toBeTruthy();
    // Esc closes the window and leaves the sheet beside the Map.
    await page.user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(side()).getByText("Örnek Kimya bilgisi 2.")).toBeTruthy();
  });
});

describe("Sırayla bak (W5.2)", () => {
  // Ten drafts and two checked facts of one topic: the queue walks the drafts only, in the sheet's order.
  const rows = [
    ...Array.from({ length: 10 }, (_, i) => ({ ...ref(i + 1), id: uuid(9100 + i + 1) })),
    { ...ref(11, "fact", "Örnek denetlenmiş 11", "checked"), id: uuid(9111) },
    { ...ref(12, "fact", "Örnek denetlenmiş 12", "checked"), id: uuid(9112) },
  ];
  const fact = (n: number) =>
    claim({
      id: uuid(9100 + n),
      trust: n > 10 ? "checked" : "draft",
      body: `Örnek Kimya taslağı ${n}.`,
      about: { id: kimya.id, name: "Örnek Kimya" },
    });
  async function openQueue() {
    const replies: Replies = {
      [`${base}/things/${kimya.id}`]: [200, thing(rows)],
      [`${base}/records/${RECORD}`]: [200, record],
    };
    for (let n = 1; n <= 12; n++) replies[`${base}/claims/${uuid(9100 + n)}`] = [200, fact(n)];
    const page = await openThing(replies);
    const start = await within(side()).findByRole("button", {
      name: "Taslakları sırayla bak · 10",
    });
    start.focus();
    await page.user.keyboard("{Enter}");
    await within(side()).findByText("Örnek Kimya taslağı 1.");
    return page;
  }
  afterEach(() => runs.reset());

  it("walks ten drafts with the keyboard alone, shows the place, and returns to the topic past the last", async () => {
    const page = await openQueue();
    expect(within(side()).getByRole("navigation", { name: "Sırayla bak: 1 / 10" })).toBeTruthy();
    expect(within(side()).getByText("Sıra 1 / 10")).toBeTruthy();
    for (let n = 2; n <= 10; n++) {
      await page.user.keyboard("{ArrowRight}");
      expect(await within(side()).findByText(`Örnek Kimya taslağı ${n}.`)).toBeTruthy();
      expect(within(side()).getByText(`Sıra ${n} / 10`)).toBeTruthy();
    }
    await page.user.keyboard("{ArrowLeft}");
    expect(await within(side()).findByText("Sıra 9 / 10")).toBeTruthy();
    await page.user.keyboard("{ArrowRight}{ArrowRight}");
    // Past the last draft: back on the topic's sheet, and the checked facts were never in the queue.
    expect(
      await within(side()).findByRole("button", { name: "Taslakları sırayla bak · 10" }),
    ).toBeTruthy();
    expect(runs.get()).toBeNull();
  });

  it("Esc leaves the queue for the topic's sheet and keeps the side panel open", async () => {
    const page = await openQueue();
    await page.user.keyboard("{ArrowRight}");
    await within(side()).findByText("Sıra 2 / 10");
    await page.user.keyboard("{Escape}");
    expect(
      await within(side()).findByRole("button", { name: "Taslakları sırayla bak · 10" }),
    ).toBeTruthy();
    expect(runs.get()).toBeNull();
  });

  it("Sıradan çık does the same", async () => {
    const page = await openQueue();
    await page.user.click(within(side()).getByRole("button", { name: "Sıradan çık" }));
    expect(
      await within(side()).findByRole("button", { name: "Taslakları sırayla bak · 10" }),
    ).toBeTruthy();
  });

  it("Kapat ends the queue: Esc and the arrows then leave the closed panel closed", async () => {
    const page = await openQueue();
    await page.user.click(within(side()).getByRole("button", { name: "Paneli kapat" }));
    expect(runs.get()).toBeNull();
    (document.activeElement as HTMLElement | null)?.blur();
    await page.user.keyboard("{Escape}{ArrowRight}");
    const aside = document.querySelector('aside[aria-label="Yan panel"]');
    expect(aside?.getAttribute("aria-hidden")).toBe("true");
  });

  it("back to the topic by the back line ends the queue: a draft opened from the list is a plain visit", async () => {
    const page = await openQueue();
    await page.user.keyboard("{ArrowRight}");
    await within(side()).findByText("Sıra 2 / 10");
    // The back line first holds the first draft (a plain visit now: no place shown), then the topic.
    await page.user.click(within(side()).getByRole("button", { name: /^Geri: / }));
    await within(side()).findByText("Örnek Kimya taslağı 1.");
    expect(within(side()).queryByText(/^Sıra \d/)).toBeNull();
    await page.user.click(within(side()).getByRole("button", { name: /^Geri: / }));
    await page.user.click(await within(side()).findByRole("button", { name: /Örnek bilgi 4/ }));
    await within(side()).findByText("Örnek Kimya taslağı 4.");
    expect(runs.get()).toBeNull();
    expect(within(side()).queryByText(/^Sıra \d/)).toBeNull();
  });

  it("a topic with no draft offers no queue", async () => {
    await openThing({ [`${base}/things/${kimya.id}`]: [200, thing(rows.slice(10))] });
    // A checked fact shows twice: among the key facts and in its kind's list.
    await within(side()).findAllByText("Örnek denetlenmiş 11");
    expect(within(side()).queryByRole("button", { name: /sırayla bak/ })).toBeNull();
  });
});

const respondJson = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });

describe("a fact's acts (W5.3)", () => {
  const ACTS = `${base}/claims/${FACT}/acts`;
  const POST_ACT = `POST /api/brains/${SLUG}/claims/${FACT}/acts`;
  // The unfiltered queue is one card a file (E4) and names no fact: the sheet asks by kind.
  const openOf = (kind: string) => `GET /api/queue?state=open&brain=${SLUG}&kind=${kind}&limit=50`;
  const UNFILTERED = `GET /api/queue?state=open&brain=${SLUG}&limit=50`;
  const ACT_ID = uuid(9401);
  const UNDO = `POST /api/brains/${SLUG}/claims/${FACT}/acts/${ACT_ID}/undo`;
  const me = { id: uuid(9402), name: "Örnek Kişi" };
  const rests = (more: object = {}) => ({
    rests: {
      answers: { used: 3, seen: 5, mine: [] },
      reports: [
        {
          id: uuid(9403),
          scope: "thing",
          scope_key: kimya.id,
          edition: 2,
          room: false,
          written_at: "2026-12-09T10:00:00+03:00",
          used: true,
          frozen: false,
          lines: 2,
        },
      ],
      outputs: [],
      card_fields: [{ group: "who", label: "Kuruluş yılı" }],
      facts: [{ id: uuid(9404), short: "Örnek Kimya'nın yenileme tarihi" }],
      hidden: 0,
      fix: { answers: 3, reports: 1, outputs: 0, card_fields: 1, facts: 1, items: 0 },
      ...more,
    },
  });
  const act = (body: Record<string, unknown>, more: object = {}, who = me) => ({
    id: ACT_ID,
    act: body.act,
    reason: body.reason ?? null,
    true_to: body.true_to ?? null,
    from_thing: null,
    to_thing: null,
    by: who,
    at: "2026-12-10T20:00:00+03:00",
    undone: null,
    undoable: true,
    ...more,
  });

  // A small server: the acts list grows with each act, Geri al marks it undone, the fact changes with them.
  function server(first = claim({ trust: "draft" }), more: Replies = {}, who = me) {
    let acts: ReturnType<typeof act>[] = [];
    let fact = first;
    const replies: Replies = {
      [`${base}/things/${kimya.id}`]: [200, thing([{ ...ref(1), id: FACT }])],
      [`${base}/claims/${FACT}`]: () => respondJson(200, fact),
      [`${base}/records/${RECORD}`]: [200, record],
      [ACTS]: () => respondJson(200, { acts }),
      [`${base}/claims/${FACT}/rests`]: [200, rests()],
      [openOf("clash")]: [200, { items: [], next: null }],
      [openOf("approve")]: [200, { items: [], next: null }],
      [openOf("score")]: [200, { items: [], next: null }],
      [POST_ACT]: (init) => {
        const body = JSON.parse(String(init?.body));
        const made = act(
          body,
          body.act === "move"
            ? {
                from_thing: { id: kimya.id, name: "Örnek Kimya" },
                to_thing: {
                  id: body.thing_id,
                  name: sampleMap.things.find((t) => t.id === body.thing_id)?.name ?? "",
                },
              }
            : {},
          who,
        );
        acts = [made, ...acts.map((a) => ({ ...a, undoable: false }))];
        if (body.act === "confirm") fact = claim({ trust: "confirmed" });
        if (body.act === "wrong" && body.reason !== "no_longer_true")
          fact = claim({ trust: "draft", state: "rejected" });
        if (body.true_to) fact = claim({ trust: "draft", true_to: body.true_to });
        return respondJson(201, { act: made });
      },
      [UNDO]: () => {
        const [head, ...rest] = acts;
        const back = {
          ...head,
          undone: { by: me, at: "2026-12-10T20:01:00+03:00" },
          undoable: false,
        };
        acts = [back as unknown as ReturnType<typeof act>, ...rest];
        fact = first;
        return respondJson(200, { act: back });
      },
      ...more,
    };
    return replies;
  }
  async function openFact(replies: Replies) {
    const page = await openThing(replies);
    await page.user.click(await within(side()).findByRole("button", { name: /Örnek bilgi 1/ }));
    await within(side()).findByText(BODY);
    return page;
  }
  it("Onayla lands, shows in Geçmişi, and Geri al takes it back", async () => {
    const page = await openFact(server());
    const panel = side();
    await page.user.click(within(panel).getByRole("button", { name: "Onayla" }));
    expect((await within(panel).findByRole("status")).textContent).toContain("Onaylandı.");
    expect(page.calls.find((c) => c.call === POST_ACT)?.body).toEqual({ act: "confirm" });
    const history = within(panel).getByRole("region", { name: "Geçmişi" });
    await within(history).findByText("Onaylandı");
    // Confirmed: Onayla is no longer offered, and Güven says who and when.
    await waitFor(() => expect(within(panel).queryByRole("button", { name: "Onayla" })).toBeNull());
    expect(
      await within(within(panel).getByRole("region", { name: "Güven" })).findByText(
        "Onaylayan: Örnek Kişi · 10.12.2026",
      ),
    ).toBeTruthy();
    // One Geri al for one move: beside the line at the top; the Geçmişi row is a record.
    expect(within(history).queryByRole("button", { name: "Geri al" })).toBeNull();
    await page.user.click(
      within(within(panel).getByRole("status")).getByRole("button", { name: "Geri al" }),
    );
    await within(history).findByText("Geri alındı");
    expect(page.calls.some((c) => c.call === UNDO)).toBe(true);
    expect(await within(panel).findByRole("button", { name: "Onayla" })).toBeTruthy();
  });

  it("Y confirms and Z takes it back, by the keys of the app's key map, with the focus in the panel", async () => {
    const page = await openFact(server());
    // With the focus on the page, the page's own keys stay its own.
    (document.activeElement as HTMLElement | null)?.blur();
    await page.user.keyboard("y");
    expect(page.calls.some((c) => c.call === POST_ACT)).toBe(false);
    side().focus();
    await page.user.keyboard("y");
    await within(side()).findByRole("status");
    await waitFor(() => expect(page.calls.some((c) => c.call === POST_ACT)).toBe(true));
    await within(within(side()).getByRole("region", { name: "Geçmişi" })).findByText("Onaylandı");
    side().focus();
    await page.user.keyboard("z");
    await waitFor(() => expect(page.calls.some((c) => c.call === UNDO)).toBe(true));
  });

  it("Yanlış offers three reasons; misread removes the fact, and Geri al is the foot's one act", async () => {
    const page = await openFact(server());
    const panel = side();
    await page.user.click(within(panel).getByRole("button", { name: "Yanlış" }));
    const form = within(panel).getByRole("region", { name: "Yanlış" });
    for (const reason of ["Kaynak yanlış okunmuş", "Kaynağın kendisi yanlış", "Artık doğru değil"])
      expect(within(form).getByRole("button", { name: reason })).toBeTruthy();
    // What the fix would touch, before it lands.
    expect(within(form).getByText(/3 cevap yeniden yazılır/)).toBeTruthy();
    // No Kaldır before a reason is chosen.
    expect(within(form).queryByRole("button", { name: "Kaldır" })).toBeNull();
    await page.user.click(within(form).getByRole("button", { name: "Kaynak yanlış okunmuş" }));
    await page.user.click(within(form).getByRole("button", { name: "Kaldır" }));
    expect(page.calls.find((c) => c.call === POST_ACT)?.body).toEqual({
      act: "wrong",
      reason: "misread",
    });
    await within(panel).findByText("Reddedildi");
    const foot = within(panel).getByText("Kaldırılan bilgi geçmişte durur.")
      .parentElement as HTMLElement;
    expect(within(panel).queryByRole("button", { name: "Düzelt" })).toBeNull();
    await within(within(panel).getByRole("region", { name: "Geçmişi" })).findByText(
      "Yanlış: kaynak yanlış okunmuş",
    );
    await page.user.click(within(foot).getByRole("button", { name: "Geri al" }));
    await waitFor(() => expect(page.calls.some((c) => c.call === UNDO)).toBe(true));
    expect(await within(panel).findByRole("button", { name: "Düzelt" })).toBeTruthy();
  });

  it("Yanlış, no longer true, asks the last day it was true and makes it old", async () => {
    const page = await openFact(server());
    const panel = side();
    await page.user.click(within(panel).getByRole("button", { name: "Yanlış" }));
    const form = within(panel).getByRole("region", { name: "Yanlış" });
    await page.user.click(within(form).getByRole("button", { name: "Artık doğru değil" }));
    await page.user.type(
      within(form).getByRole("textbox", { name: /Hangi güne kadar/ }),
      "31.10.2026",
    );
    await page.user.click(within(form).getByRole("button", { name: "Eski yap" }));
    expect(page.calls.find((c) => c.call === POST_ACT)?.body).toEqual({
      act: "wrong",
      reason: "no_longer_true",
      true_to: "2026-10-31",
    });
    await within(within(panel).getByRole("region", { name: "Geçmişi" })).findByText(
      "Artık doğru değil: 31.10.2026 tarihine kadar doğruydu",
    );
  });

  it("Esc lets go of the Yanlış form first and keeps the panel open, the focus back on Düzelt", async () => {
    const page = await openFact(server());
    const panel = side();
    await page.user.click(within(panel).getByRole("button", { name: "Yanlış" }));
    expect(within(panel).getByRole("region", { name: "Yanlış" })).toBeTruthy();
    await page.user.keyboard("{Escape}");
    expect(within(panel).queryByRole("region", { name: "Yanlış" })).toBeNull();
    expect(panel.getAttribute("aria-hidden")).toBe("false");
    await waitFor(() =>
      expect(document.activeElement).toBe(within(panel).getByRole("button", { name: "Düzelt" })),
    );
  });

  it("Eski from the menu takes a day, and a bad day is said, not sent", async () => {
    const page = await openFact(server());
    const panel = side();
    await page.user.click(within(panel).getByRole("button", { name: "Daha" }));
    await page.user.click(await screen.findByRole("menuitem", { name: /^Eski/ }));
    const form = within(panel).getByRole("region", { name: /^Eski/ });
    const box = within(form).getByRole("textbox", { name: /Hangi güne kadar/ });
    await page.user.type(box, "2026-10-31");
    await page.user.click(within(form).getByRole("button", { name: "Eski yap" }));
    expect(page.calls.some((c) => c.call === POST_ACT)).toBe(false);
    await page.user.clear(box);
    await page.user.type(box, "31.10.2026");
    await page.user.click(within(form).getByRole("button", { name: "Eski yap" }));
    expect(page.calls.find((c) => c.call === POST_ACT)?.body).toEqual({
      act: "close",
      true_to: "2026-10-31",
    });
    const history = within(panel).getByRole("region", { name: "Geçmişi" });
    await within(history).findByText("Eski: 31.10.2026 tarihine kadar doğruydu");
    // One Geri al for one move: beside the line at the top; the Geçmişi row is a record.
    expect(within(history).queryByRole("button", { name: "Geri al" })).toBeNull();
    await page.user.click(
      within(within(panel).getByRole("status")).getByRole("button", { name: "Geri al" }),
    );
    await within(history).findByText("Geri alındı");
  });

  it("Başka konuya taşı lists the Brain's topics and sends the one pressed", async () => {
    const page = await openFact(server());
    const panel = side();
    await page.user.click(within(panel).getByRole("button", { name: "Daha" }));
    await page.user.click(await screen.findByRole("menuitem", { name: "Başka konuya taşı" }));
    const form = within(panel).getByRole("region", { name: "Başka konuya taşı" });
    const other = sampleMap.things.find((t) => t.id !== kimya.id) as { id: string; name: string };
    await page.user.type(within(form).getByRole("textbox", { name: /Hangi konuya/ }), other.name);
    await page.user.click(
      within(form).getAllByRole("button", { name: other.name })[0] as HTMLElement,
    );
    expect(page.calls.find((c) => c.call === POST_ACT)?.body).toEqual({
      act: "move",
      thing_id: other.id,
    });
    const history = within(panel).getByRole("region", { name: "Geçmişi" });
    await within(history).findByText(`Örnek Kimya konusundan ${other.name} konusuna taşındı`);
    // One Geri al for one move: beside the line at the top; the Geçmişi row is a record.
    expect(within(history).queryByRole("button", { name: "Geri al" })).toBeNull();
    await page.user.click(
      within(within(panel).getByRole("status")).getByRole("button", { name: "Geri al" }),
    );
    await within(history).findByText("Geri alındı");
  });

  it("Buna dayananlar shows the answers, report lines, card fields and facts resting on it", async () => {
    await openFact(server());
    const block = await within(side()).findByRole("region", { name: "Buna dayananlar" });
    // Counts are words, not buttons: the read gives no list behind them.
    expect(
      within(block).getByText("3 cevap · 2 rapor satırı · şirket kartında 1 alan"),
    ).toBeTruthy();
    expect(within(block).queryByRole("button", { name: /cevap/ })).toBeNull();
    expect(
      within(block).getByRole("button", { name: "Örnek Kimya'nın yenileme tarihi" }),
    ).toBeTruthy();
  });

  it("draws no Buna dayananlar block when nothing rests on the fact", async () => {
    const none = {
      rests: {
        answers: { used: 0, seen: 0, mine: [] },
        reports: [],
        outputs: [],
        card_fields: [],
        facts: [],
        hidden: 0,
        fix: { answers: 0, reports: 0, outputs: 0, card_fields: 0, facts: 0, items: 0 },
      },
    };
    await openFact(server(undefined, { [`${base}/claims/${FACT}/rests`]: [200, none] }));
    await within(side()).findByRole("region", { name: "Güven" });
    expect(within(side()).queryByRole("region", { name: "Buna dayananlar" })).toBeNull();
  });

  it("a refused Onayla says why and reads the fact again", async () => {
    const page = await openFact(server(undefined, { [POST_ACT]: [409, { error: "own_fact" }] }));
    const panel = side();
    const reads = page.count(`${base}/claims/${FACT}`);
    await page.user.click(within(panel).getByRole("button", { name: "Onayla" }));
    expect((await within(panel).findByRole("alert")).textContent).toContain("Onaylanamadı.");
    await waitFor(() => expect(page.count(`${base}/claims/${FACT}`)).toBeGreaterThan(reads));
  });

  it("with an open Bekleyen item, the foot's one move opens it; Onayla and Yanlış are not drawn", async () => {
    const item = {
      id: uuid(9405),
      kind: "approve",
      title: "Örnek onay",
      state: "open",
      created_at: "2026-12-09T10:00:00+03:00",
      brain: { slug: SLUG, name: "Örnek Danışmanlık" },
      points_at: { type: "claim", id: FACT },
    };
    const page = await openFact(
      server(undefined, { [openOf("approve")]: [200, { items: [item], next: null }] }),
    );
    const panel = side();
    await within(panel).findByText(/Bekleyen'de bir karar bekliyor/);
    const to = `/today?beyin=${SLUG}&is=${item.id}`;
    expect(within(panel).getAllByRole("link", { name: "Bekleyen'de aç" })).toHaveLength(1);
    expect(within(panel).getByRole("link", { name: "Bekleyen'de aç" }).getAttribute("href")).toBe(
      to,
    );
    expect(within(panel).queryByRole("button", { name: "Onayla" })).toBeNull();
    expect(within(panel).queryByRole("button", { name: "Yanlış" })).toBeNull();
    // Their keys do nothing either.
    side().focus();
    await page.user.keyboard("yw");
    expect(within(panel).queryByRole("region", { name: "Yanlış" })).toBeNull();
    expect(page.calls.some((c) => c.call === POST_ACT)).toBe(false);
    // The grouped queue was never asked: it has no per-fact line to find (E4).
    expect(page.calls.some((c) => c.call === UNFILTERED)).toBe(false);
  });

  describe("Onayla on one's own fact (W5.4)", () => {
    // The signed-in person of the test's /api/me: the act comes back as theirs, so Güven says "siz".
    const self = { id: uuid(1), name: "Örnek Kişi" };
    const OLD = uuid(9406);
    const about = { id: kimya.id, name: "Örnek Kimya" };
    const OLD_BODY = "Örnek Kimya, sözleşmeyi 31 Ocak 2027'de yenileyecek.";
    const own = (more: object = {}) => claim({ trust: "draft", mine: true, about, ...more });
    const change = () => within(side()).getByRole("region", { name: "Bu onay ne değiştirir" });
    const posts = (page: { calls: { call: string }[] }) =>
      page.calls.filter((c) => c.call === POST_ACT).length;

    it("shows Onayla; pressing it shows what it adds and sends nothing", async () => {
      const page = await openFact(server(own(), {}, self));
      const panel = side();
      await page.user.click(within(panel).getByRole("button", { name: "Onayla" }));
      const block = within(change());
      expect(block.getByText(BODY)).toBeTruthy();
      expect(block.getByText("Konu: Örnek Kimya")).toBeTruthy();
      expect(block.getByText(/Hiçbir bilginin yerine geçmez/)).toBeTruthy();
      // The step takes the foot's place: no Düzelt or Yanlış beside it.
      expect(within(panel).queryByRole("button", { name: "Düzelt" })).toBeNull();
      expect(within(panel).queryByRole("button", { name: "Yanlış" })).toBeNull();
      expect(posts(page)).toBe(0);
    });

    it("Vazgeç sends nothing and gives the foot back", async () => {
      const page = await openFact(server(own(), {}, self));
      const panel = side();
      await page.user.click(within(panel).getByRole("button", { name: "Onayla" }));
      await page.user.click(within(change()).getByRole("button", { name: "Vazgeç" }));
      expect(within(panel).queryByRole("region", { name: "Bu onay ne değiştirir" })).toBeNull();
      expect(within(panel).getByRole("button", { name: "Onayla" })).toBeTruthy();
      expect(within(panel).getByRole("button", { name: "Düzelt" })).toBeTruthy();
      expect(posts(page)).toBe(0);
    });

    it("Y opens the step too, and still sends nothing", async () => {
      const page = await openFact(server(own(), {}, self));
      side().focus();
      await page.user.keyboard("y");
      expect(change()).toBeTruthy();
      expect(posts(page)).toBe(0);
    });

    it("Onayla in the step sends the act once, then says Onaylayan: siz, with Geri al", async () => {
      const page = await openFact(server(own(), {}, self));
      const panel = side();
      await page.user.click(within(panel).getByRole("button", { name: "Onayla" }));
      await page.user.click(within(change()).getByRole("button", { name: "Onayla" }));
      expect((await within(panel).findByRole("status")).textContent).toContain("Onaylandı.");
      expect(page.calls.filter((c) => c.call === POST_ACT).map((c) => c.body)).toEqual([
        { act: "confirm" },
      ]);
      expect(
        await within(within(panel).getByRole("region", { name: "Güven" })).findByText(
          "Onaylayan: siz · 10.12.2026",
        ),
      ).toBeTruthy();
      expect(within(panel).queryByRole("region", { name: "Bu onay ne değiştirir" })).toBeNull();
      // Geçmişi names the reader as Güven does, and its row is a record with no second Geri al.
      const history = within(panel).getByRole("region", { name: "Geçmişi" });
      expect(await within(history).findByText("Siz · 10.12.2026")).toBeTruthy();
      expect(within(history).queryByRole("button", { name: "Geri al" })).toBeNull();
      // Nothing waits on the reader now: no foot button is filled.
      for (const name of ["Düzelt", "Yanlış", "Daha"]) {
        expect(within(panel).getByRole("button", { name }).className).not.toContain("bg-paper");
      }
      await page.user.click(
        within(within(panel).getByRole("status")).getByRole("button", { name: "Geri al" }),
      );
      await waitFor(() => expect(page.calls.some((c) => c.call === UNDO)).toBe(true));
    });

    it("Geçmişi says Siz elle yazdınız with its day on the reader's own hand fact", async () => {
      await openFact(
        server(own({ origin: "hand", created_at: "2026-03-05T10:00:00+03:00" }), {}, self),
      );
      const history = within(side()).getByRole("region", { name: "Geçmişi" });
      expect(within(history).getByText("Siz elle yazdınız")).toBeTruthy();
      expect(within(history).getByText("05.03.2026")).toBeTruthy();
      expect(within(history).queryByText(/Bir kişi/)).toBeNull();
    });

    it("when it replaces a fact: the old sentence struck above the new one, their dates, and what rests on the old", async () => {
      const old = claim({ id: OLD, body: OLD_BODY, true_from: "2025-01-01", true_to: null });
      const oldRests = rests({
        fix: { answers: 3, reports: 1, outputs: 0, card_fields: 0, facts: 0, items: 0 },
      });
      const page = await openFact(
        server(
          own({ replaces: OLD, origin: "hand" }),
          {
            [`${base}/claims/${OLD}`]: [200, old],
            [`${base}/claims/${OLD}/rests`]: [200, oldRests],
          },
          self,
        ),
      );
      await page.user.click(within(side()).getByRole("button", { name: "Onayla" }));
      const block = within(change());
      const struck = await block.findByText(OLD_BODY);
      expect(struck.className).toContain("line-through");
      expect(block.getByText(BODY).className).not.toContain("line-through");
      // The old one stands above the new one.
      expect(
        struck.compareDocumentPosition(block.getByText(BODY)) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(block.getByText("01.01.2025 – bugüne kadar")).toBeTruthy();
      expect(block.getByText("05.03.2026 – bugüne kadar")).toBeTruthy();
      expect(await block.findByText("Eskisine dayananlar: 3 cevap, 1 rapor.")).toBeTruthy();
      expect(posts(page)).toBe(0);
    });

    it("says so in one line when nothing rests on the old one", async () => {
      const none = rests({
        fix: { answers: 0, reports: 0, outputs: 0, card_fields: 0, facts: 0, items: 0 },
      });
      const page = await openFact(
        server(
          own({ replaces: OLD }),
          {
            [`${base}/claims/${OLD}`]: [200, claim({ id: OLD, body: OLD_BODY })],
            [`${base}/claims/${OLD}/rests`]: [200, none],
          },
          self,
        ),
      );
      await page.user.click(within(side()).getByRole("button", { name: "Onayla" }));
      expect(await within(change()).findByText("Eskisine dayanan bir şey yok.")).toBeTruthy();
    });

    it("Esc and Vazgeç let go of the step with the focus back on Düzelt, the panel still open", async () => {
      const page = await openFact(server(own(), {}, self));
      const panel = side();
      await page.user.click(within(panel).getByRole("button", { name: "Onayla" }));
      await waitFor(() =>
        expect(document.activeElement).toBe(
          within(change()).getByRole("button", { name: "Onayla" }),
        ),
      );
      await page.user.keyboard("{Escape}");
      expect(within(panel).queryByRole("region", { name: "Bu onay ne değiştirir" })).toBeNull();
      expect(panel.getAttribute("aria-hidden")).toBe("false");
      await waitFor(() =>
        expect(document.activeElement).toBe(within(panel).getByRole("button", { name: "Düzelt" })),
      );
      await page.user.click(within(panel).getByRole("button", { name: "Onayla" }));
      await page.user.click(within(change()).getByRole("button", { name: "Vazgeç" }));
      await waitFor(() =>
        expect(document.activeElement).toBe(within(panel).getByRole("button", { name: "Düzelt" })),
      );
      expect(posts(page)).toBe(0);
    });

    it("a clash read later lets go of the step for good", async () => {
      const slow = later();
      const page = await openFact(
        server(
          own(),
          { [`GET /api/queue?state=open&brain=${SLUG}&kind=clash&limit=50`]: slow.reply },
          self,
        ),
      );
      const panel = side();
      await page.user.click(within(panel).getByRole("button", { name: "Onayla" }));
      expect(change()).toBeTruthy();
      slow.answer(200, {
        items: [
          {
            id: uuid(9407),
            kind: "clash",
            title: "Örnek çelişki",
            state: "open",
            created_at: "2026-12-09T10:00:00+03:00",
            brain: { slug: SLUG, name: "Örnek Danışmanlık" },
            points_at: { type: "claim", id: FACT },
          },
        ],
        next: null,
      });
      expect(await within(panel).findByRole("button", { name: "Çelişkiyi çöz" })).toBeTruthy();
      expect(within(panel).queryByRole("region", { name: "Bu onay ne değiştirir" })).toBeNull();
      expect(within(panel).queryByRole("button", { name: "Onayla" })).toBeNull();
      expect(posts(page)).toBe(0);
    });

    it("a quick double press on the step's Onayla sends one act", async () => {
      const page = await openFact(server(own(), {}, self));
      await page.user.click(within(side()).getByRole("button", { name: "Onayla" }));
      await page.user.dblClick(within(change()).getByRole("button", { name: "Onayla" }));
      await within(side()).findByRole("status");
      expect(posts(page)).toBe(1);
    });

    it("says so in one line when the replaced fact cannot be read", async () => {
      const page = await openFact(
        server(
          own({ replaces: OLD }),
          { [`${base}/claims/${OLD}`]: [404, { error: "not_found" }] },
          self,
        ),
      );
      await page.user.click(within(side()).getByRole("button", { name: "Onayla" }));
      expect(await within(change()).findByText("Eski bilgi okunamadı.")).toBeTruthy();
      expect(within(change()).getByText(BODY)).toBeTruthy();
    });

    it("a 409 own_fact says its own words in the step", async () => {
      const page = await openFact(
        server(own(), { [POST_ACT]: [409, { error: "own_fact" }] }, self),
      );
      await page.user.click(within(side()).getByRole("button", { name: "Onayla" }));
      await page.user.click(within(change()).getByRole("button", { name: "Onayla" }));
      expect((await within(change()).findByRole("alert")).textContent).toContain(
        "yalnız kendi girişinizle",
      );
    });
  });
});

describe("the thing sheet, deeper (WM3): summary, key facts with the holes, open work", () => {
  const lead = {
    text: "Örnek Kimya yılda 18.000 ton taşıtıyor. Sözleşmenin yenileme tarihi farklı yazıyor.",
    claims: [uuid(5001), uuid(5002)],
  };
  const sheet = () =>
    thing(
      [
        ref(1, "fact", "Yılda 18.000 ton taşıtıyor", "checked"),
        ref(2, "fact", "Sözleşme 31.12.2026'da yenilenecek"),
        ref(3, "fact", "Merkezi İzmir'de", "confirmed"),
      ],
      {
        report: {
          id: uuid(8001),
          scope: "thing",
          scope_key: kimya.id,
          edition: 1,
          room: false,
          frozen: true,
          written_at: "2026-12-03T10:00:00+03:00",
          written_by: "reporter",
          body: { lead, notable: [], people: [], changed: [], gaps: [], next: [] },
        },
        open_questions: [{ question_code: "B3", label: "Yıllık taşıma bütçesi ne kadar?" }],
      },
    );

  it("each sentence of the summary opens the bilgi it rests on", async () => {
    await openThing({ [`${base}/things/${kimya.id}`]: [200, sheet()] });
    const summary = await within(side()).findByRole("region", { name: "Özet" });
    const first = within(summary).getByRole("button", { name: /18\.000 ton/ });
    expect(first.getAttribute("title")).toBe("Yılda 18.000 ton taşıtıyor");
    const second = within(summary).getByRole("button", { name: /Sözleşmenin/ });
    expect(second.getAttribute("title")).toBe("Sözleşme 31.12.2026'da yenilenecek");
  });

  it("lists the key facts, confirmed first, then each open question as a hollow row with Sor", async () => {
    const page = await openThing({ [`${base}/things/${kimya.id}`]: [200, sheet()] });
    const key = await within(side()).findByRole("region", { name: "Temel bilgiler" });
    const rows = within(key).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain("Merkezi İzmir'de");
    expect(rows[1]?.textContent).toContain("Yılda 18.000 ton taşıtıyor");
    expect(rows[2]?.textContent).toContain("Yıllık taşıma bütçesi ne kadar? · Bilinmiyor");
    expect(rows[2]?.hasAttribute("data-hole")).toBe(true);
    await page.user.click(within(rows[2] as HTMLElement).getByRole("button", { name: "Sor" }));
    // Sor hands the question to the Brain's conversation, as Git does.
    await waitFor(() =>
      expect(
        document.querySelector<HTMLTextAreaElement>("[data-ask-field]")?.value ||
          document.body.textContent,
      ).toContain("Örnek Kimya: Yıllık taşıma bütçesi ne kadar?"),
    );
  });

  it("in the customer's frame (no conversation) a hole has no Sor", async () => {
    answerWith({ ...signedIn, [`${base}/things/${kimya.id}`]: [200, sheet()] });
    const root = createRootRoute({
      component: () => (
        <PanelProvider>
          <NoTalkProvider>
            <ThingSheet slug={SLUG} id={kimya.id} />
          </NoTalkProvider>
        </PanelProvider>
      ),
    });
    const router = createRouter({
      routeTree: root,
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    const key = await screen.findByRole("region", { name: "Temel bilgiler" });
    const hole = within(key)
      .getAllByRole("listitem")
      .find((r) => r.hasAttribute("data-hole")) as HTMLElement;
    expect(hole.textContent).toContain("Yıllık taşıma bütçesi ne kadar?");
    expect(within(hole).queryByRole("button", { name: "Sor" })).toBeNull();
  });

  it("counts the open work, each count a press: drafts start the queue", async () => {
    const page = await openThing({
      [`${base}/things/${kimya.id}`]: [200, sheet()],
      [`${base}/claims/${uuid(5002)}`]: [
        200,
        claim({
          id: uuid(5002),
          body: "Örnek Kimya taslağı 2.",
          about: { id: kimya.id, name: "Örnek Kimya" },
        }),
      ],
    });
    const work = await within(side()).findByRole("region", { name: "Açık işler" });
    expect(work.textContent).toContain("1 taslak");
    expect(work.textContent).toContain("1 cevapsız soru");
    expect(work.textContent).not.toContain("çelişki");
    await page.user.click(within(work).getByRole("button", { name: /taslak/ }));
    expect(await within(side()).findByText("Örnek Kimya taslağı 2.")).toBeTruthy();
  });

  it("the unanswered count puts the focus on the first open question, lit (14 Dec: nothing happened)", async () => {
    const page = await openThing({ [`${base}/things/${kimya.id}`]: [200, sheet()] });
    const work = await within(side()).findByRole("region", { name: "Açık işler" });
    await page.user.click(within(work).getByRole("button", { name: /cevapsız soru/ }));
    const hole = side().querySelector("[data-hole]") as HTMLElement;
    expect(hole.contains(document.activeElement)).toBe(true);
    expect(hole.hasAttribute("data-lit")).toBe(true);
  });

  it("counts the clashes on the topic's facts, and the press opens the first one's fact", async () => {
    const clash = (n: number, on: string) => ({
      id: uuid(8100 + n),
      kind: "clash",
      title: `Örnek çelişki ${n}`,
      state: "open",
      created_at: "2026-12-09T10:00:00+03:00",
      brain: { slug: SLUG, name: "Örnek Danışmanlık" },
      points_at: { type: "claim", id: on },
      other_claim_ids: [],
    });
    const page = await openThing({
      [`${base}/things/${kimya.id}`]: [200, sheet()],
      // Two on this topic's facts, one on a fact of another topic: the count is two.
      [`GET /api/queue?state=open&brain=${SLUG}&kind=clash&limit=50`]: [
        200,
        { items: [clash(1, uuid(5001)), clash(2, uuid(5003)), clash(3, uuid(7777))], next: null },
      ],
      [`${base}/claims/${uuid(5001)}`]: [
        200,
        claim({
          id: uuid(5001),
          body: "Örnek Kimya bilgisi, çelişkili.",
          about: { id: kimya.id, name: "Örnek Kimya" },
        }),
      ],
    });
    const work = await within(side()).findByRole("region", { name: "Açık işler" });
    const press = await within(work).findByRole("button", { name: /2 çelişki/ });
    await page.user.click(press);
    expect(await within(side()).findByText("Örnek Kimya bilgisi, çelişkili.")).toBeTruthy();
  });
});

describe("leadSentences ties a sentence to a bilgi only on two shared words", () => {
  it("the topic's own name and one stray word are not enough", async () => {
    const { leadSentences } = await import("./ThingSheet.js");
    const rows = [
      {
        id: uuid(5001),
        kind: "fact" as const,
        short: "Örnek Kimya İzmir'de",
        trust: "draft" as const,
      },
    ];
    const out = leadSentences(
      "Örnek Kimya büyüyor.\nİzmir'de yeni depo açtı.",
      [uuid(5001)],
      rows,
      "Örnek Kimya",
    );
    expect(out.map((l) => l.claim)).toEqual([null, null]);
  });
});

describe("a word's meaning on the fact's sheet", () => {
  it("the ? beside Güven opens what the word means, and closes it again", async () => {
    const { Block } = await import("./blocks.js");
    const { render } = await import("@testing-library/react");
    const { default: userEvent } = await import("@testing-library/user-event");
    const user = userEvent.setup();
    render(<Block name="Güven">içerik</Block>);
    const ask = screen.getByRole("button", { name: "Güven ne demek?" });
    expect(ask.getAttribute("aria-expanded")).toBe("false");
    await user.click(ask);
    expect(screen.getByText(/ne kadar dayanabileceğiniz/)).toBeTruthy();
    await user.click(ask);
    expect(screen.queryByText(/ne kadar dayanabileceğiniz/)).toBeNull();
  });

  it("only Güven, Kanıt and Ne zaman have one", async () => {
    const { Block } = await import("./blocks.js");
    const { render } = await import("@testing-library/react");
    render(
      <>
        <Block name="Kanıt">a</Block>
        <Block name="Ne zaman">b</Block>
        <Block name="Geçmişi">c</Block>
      </>,
    );
    expect(screen.getByRole("button", { name: "Kanıt ne demek?" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ne zaman ne demek?" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Geçmişi ne demek?" })).toBeNull();
  });
});
