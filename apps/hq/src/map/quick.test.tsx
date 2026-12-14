// The quick card (W4.3): a topic's facts take its small dots, so ten presses on ten dots of one
// topic open ten different facts; a fact's card has one main action (Düzelt, or Çelişkiyi çöz while
// an open clash points at it); Onayla only on one's own fact, and it opens the sheet at "Bu onay ne
// değiştirir" without sending anything; Ayrıntı opens the sheet.

import { claimSheet, replaceReply, thingSheet } from "@hq/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { brain } from "../test/fixtures.js";
import { open, type Replies, signedIn } from "../test/open.js";
import type { MapEvents } from "./BrainMap.js";
import { factDots } from "./bind.js";
import { place } from "./place.js";
import { sampleMap } from "./sample.js";

// `ready`: the page has handed the drawing its dots (load), which also clears any selection.
const drawn = vi.hoisted(() => ({ events: null as MapEvents | null, ready: false }));
vi.mock("./BrainMap.js", () => ({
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
      focus: () => {},
      zoom: () => {},
      setTurn: () => {},
      setLook: () => {},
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
const ki = placed.things.findIndex((t) => t.name === "Örnek Kimya");
const kimya = placed.things[ki] as (typeof placed.things)[number];
const dots = factDots(placed, ki);
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ref = (n: number) => ({
  id: uuid(5000 + n),
  kind: "fact",
  short: `Örnek bilgi ${n}`,
  trust: "draft",
});
// The sheet's first page holds at most 200; the rest is read a page at a time.
const FIRST = Math.min(dots.length, 200);
const CUT = "AAAA1";
const facts = Array.from({ length: FIRST }, (_, n) => ref(n));
const sheet = thingSheet.parse({
  thing: {
    id: kimya.id,
    name: "Örnek Kimya",
    type_key: "company",
    type_label: "Şirket",
    section_code: "M",
    kind: "company",
  },
  claims: facts,
  ties: [],
  open_questions: [{ question_code: "Q1", label: "Örnek soru" }],
  report: null,
  claims_next: dots.length > FIRST ? CUT : null,
});
const claimOf = (n: number, more: object = {}) =>
  claimSheet.parse({
    claim: {
      id: uuid(5000 + n),
      kind: "fact",
      short: `Örnek bilgi ${n}`,
      body: `Örnek Kimya hakkında bilgi ${n}.`,
      state: "live",
      trust: "draft",
      section_code: "M",
      true_from: null,
      true_to: null,
      quote: null,
      passage: null,
      source: { id: uuid(9101), title: "Örnek sözleşme.pdf", kind: "file" },
      check_verdict: null,
      marks: 0,
      ...more,
    },
  });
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
const queue = (items: object[] = []) => [200, { items, next: null }] as const;
const QUEUE = `GET /api/queue?state=open&brain=${SLUG}&kind=clash&limit=50`;

function openMap(more: Replies = {}) {
  const replies: Replies = {
    ...signedIn,
    [base]: [200, ownBrain],
    [`${base}/things/${kimya.id}`]: [200, sheet],
    [QUEUE]: queue(),
    ...more,
  };
  for (const n of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, FIRST])
    replies[`${base}/claims/${uuid(5000 + n)}`] ??= [200, claimOf(n)];
  return open(`/brains/${SLUG}`, replies);
}

beforeEach(() => {
  drawn.events = null;
  drawn.ready = false;
});

describe("the quick card", () => {
  it("opens a topic's card with three numbers and Ayrıntı", async () => {
    openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    drawn.events?.select(kimya.dot);
    const card = await screen.findByRole("region", { name: "Örnek Kimya" });
    await waitFor(() => expect(card.textContent).toContain("1 açık soru"));
    expect(card.textContent).toContain(`${kimya.claims} bilgi`);
    expect(within(card).getByRole("button", { name: "Ayrıntı" })).toBeTruthy();
  });

  it("counts each linked topic once: the head, the list and its rest agree (part 13)", async () => {
    openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    drawn.events?.select(kimya.dot);
    const card = await screen.findByRole("region", { name: "Örnek Kimya" });
    const list = within(card).getByRole("list", { name: "Bağlı olduğu" });
    const rows = within(list).getAllByRole("button").length;
    const more = Number(/ve (\d+) konu daha/.exec(list.textContent ?? "")?.[1] ?? 0);
    expect(card.textContent).toContain(`${kimya.ties} bağ`);
    expect(rows + more).toBe(kimya.ties);
  });

  it("gives ten different small dots of one topic ten different facts", async () => {
    openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    expect(dots.length).toBeGreaterThanOrEqual(10);
    const seen: string[] = [];
    for (let n = 0; n < 10; n++) {
      drawn.events?.select(dots[n] as number);
      const card = await screen.findByRole("region", { name: `Örnek Kimya hakkında bilgi ${n}.` });
      expect(card.textContent).toContain("Bilgi · Örnek Kimya · Onaysız");
      expect(card.textContent).toContain("Kaynak: Örnek sözleşme.pdf");
      seen.push(card.getAttribute("aria-label") ?? "");
    }
    expect(new Set(seen).size).toBe(10);
  });

  it("gives another's fact one action, Düzelt, and no Onayla; Ayrıntı opens its sheet", async () => {
    const page = openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    drawn.events?.select(dots[0] as number);
    const card = await screen.findByRole("region", { name: "Örnek Kimya hakkında bilgi 0." });
    const words = within(card)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim());
    expect(words).toContain("Düzelt");
    expect(words).not.toContain("Onayla");
    expect(words).not.toContain("Çelişkiyi çöz");
    await page.user.click(within(card).getByRole("button", { name: "Ayrıntı" }));
    const side = await screen.findByRole("complementary", { name: "Yan panel" });
    await waitFor(() => expect(side.textContent).toContain("Örnek Kimya hakkında bilgi 0."));
  });

  it("Onayla on one's own fact opens the sheet at Bu onay ne değiştirir and sends nothing (W5.4)", async () => {
    const page = openMap({ [`${base}/claims/${uuid(5000)}`]: [200, claimOf(0, { mine: true })] });
    await waitFor(() => expect(drawn.ready).toBe(true));
    drawn.events?.select(dots[0] as number);
    const card = await screen.findByRole("region", { name: "Örnek Kimya hakkında bilgi 0." });
    await page.user.click(await within(card).findByRole("button", { name: "Onayla" }));
    const side = await screen.findByRole("complementary", { name: "Yan panel" });
    const block = await within(side).findByRole("region", { name: "Bu onay ne değiştirir" });
    expect(within(block).getByText("Örnek Kimya hakkında bilgi 0.")).toBeTruthy();
    expect(within(block).getByRole("button", { name: "Onayla" })).toBeTruthy();
    expect(page.calls.some((c) => c.call.startsWith("POST"))).toBe(false);
  });

  it("Onayla on one's own fact reaches the new sheet, not a sheet of the same fact about to go", async () => {
    // After Düzelt the panel shows fact 1 as the one that replaced fact 0. The card then asks for
    // fact 1 plainly: a new entry, whose sheet must take the wish.
    const page = openMap({
      [`${base}/claims/${uuid(5001)}`]: [200, claimOf(1, { mine: true, replaces: uuid(5000) })],
      [`POST /api/brains/${SLUG}/claims/${uuid(5000)}/replace`]: [
        201,
        replaceReply.parse({
          claim: {
            id: uuid(5001),
            kind: "fact",
            short: "Yeni",
            trust: "draft",
            replaces: uuid(5000),
          },
        }),
      ],
    });
    await waitFor(() => expect(drawn.ready).toBe(true));
    drawn.events?.select(dots[0] as number);
    let card = await screen.findByRole("region", { name: "Örnek Kimya hakkında bilgi 0." });
    await page.user.click(within(card).getByRole("button", { name: "Düzelt" }));
    const side = await screen.findByRole("complementary", { name: "Yan panel" });
    const box = await within(side).findByRole("textbox", { name: /^Bilgi/ });
    await page.user.clear(box);
    await page.user.type(box, "Örnek Kimya hakkında bilgi 1.");
    await page.user.click(within(side).getByRole("button", { name: "Kaydet" }));
    await within(side).findByText("Elle düzeltildi");
    drawn.events?.select(dots[1] as number);
    card = await screen.findByRole("region", { name: "Örnek Kimya hakkında bilgi 1." });
    await page.user.click(await within(card).findByRole("button", { name: "Onayla" }));
    expect(await within(side).findByRole("region", { name: "Bu onay ne değiştirir" })).toBeTruthy();
    expect(page.calls.some((c) => c.call.startsWith("POST") && c.call.includes("/acts"))).toBe(
      false,
    );
  });

  it("Düzelt reaches the new sheet, not a sheet of the same fact about to go", async () => {
    const page = openMap({
      [`${base}/claims/${uuid(5001)}`]: [200, claimOf(1, { mine: true, replaces: uuid(5000) })],
      [`POST /api/brains/${SLUG}/claims/${uuid(5000)}/replace`]: [
        201,
        replaceReply.parse({
          claim: {
            id: uuid(5001),
            kind: "fact",
            short: "Yeni",
            trust: "draft",
            replaces: uuid(5000),
          },
        }),
      ],
    });
    await waitFor(() => expect(drawn.ready).toBe(true));
    drawn.events?.select(dots[0] as number);
    let card = await screen.findByRole("region", { name: "Örnek Kimya hakkında bilgi 0." });
    await page.user.click(within(card).getByRole("button", { name: "Düzelt" }));
    const side = await screen.findByRole("complementary", { name: "Yan panel" });
    const box = await within(side).findByRole("textbox", { name: /^Bilgi/ });
    await page.user.clear(box);
    await page.user.type(box, "Örnek Kimya hakkında bilgi 1.");
    await page.user.click(within(side).getByRole("button", { name: "Kaydet" }));
    await within(side).findByText("Elle düzeltildi");
    drawn.events?.select(dots[1] as number);
    card = await screen.findByRole("region", { name: "Örnek Kimya hakkında bilgi 1." });
    await page.user.click(within(card).getByRole("button", { name: "Düzelt" }));
    expect(await within(side).findByRole("button", { name: "Kaydet" })).toBeTruthy();
    expect(page.calls.some((c) => c.call.startsWith("POST") && c.call.includes("/acts"))).toBe(
      false,
    );
  });

  it("Düzelt opens the fact's sheet with its fix form already open (W5.1)", async () => {
    const page = openMap();
    await waitFor(() => expect(drawn.ready).toBe(true));
    drawn.events?.select(dots[0] as number);
    const card = await screen.findByRole("region", { name: "Örnek Kimya hakkında bilgi 0." });
    await page.user.click(within(card).getByRole("button", { name: "Düzelt" }));
    const side = await screen.findByRole("complementary", { name: "Yan panel" });
    const box = (await within(side).findByRole("textbox", {
      name: /^Bilgi/,
    })) as HTMLTextAreaElement;
    expect(box.value).toBe("Örnek Kimya hakkında bilgi 0.");
    expect(within(side).getByRole("button", { name: "Kaydet" })).toBeTruthy();
  });

  it("says Çelişkiyi çöz while an open clash points at the fact", async () => {
    openMap({
      [QUEUE]: queue([
        {
          id: uuid(8001),
          kind: "clash",
          title: "Örnek çelişki",
          state: "open",
          created_at: "2026-12-09T10:00:00+03:00",
          brain: { slug: SLUG, name: "Örnek Danışmanlık" },
          points_at: { type: "claim", id: uuid(5001) },
          group_id: uuid(8101),
        },
      ]),
    });
    await waitFor(() => expect(drawn.ready).toBe(true));
    drawn.events?.select(dots[1] as number);
    const card = await screen.findByRole("region", { name: "Örnek Kimya hakkında bilgi 1." });
    expect(await within(card).findByRole("button", { name: "Çelişkiyi çöz" })).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Düzelt" })).toBeNull();
    expect(card.textContent).toContain("Çelişkide");
  });

  it("reads the next page only when a pressed dot lies past the first", async () => {
    if (dots.length <= FIRST) return;
    const page = openMap({
      [`${base}/things/${kimya.id}/claims?after=${CUT}`]: [
        200,
        { claims: [ref(FIRST)], next: null },
      ],
    });
    await waitFor(() => expect(drawn.ready).toBe(true));
    drawn.events?.select(dots[0] as number);
    await screen.findByRole("region", { name: "Örnek Kimya hakkında bilgi 0." });
    expect(page.calls.some((c) => c.call.includes("/claims?after="))).toBe(false);
    drawn.events?.select(dots[FIRST] as number);
    expect(
      await screen.findByRole("region", { name: `Örnek Kimya hakkında bilgi ${FIRST}.` }),
    ).toBeTruthy();
  });
});
