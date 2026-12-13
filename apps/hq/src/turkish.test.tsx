// The screens speak Turkish. Every screen the test opens, and every name, label and question of
// the config, is checked against one list of English words (test/english.ts).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  claimSheet,
  PHASE_GATES,
  QUEUE_ITEM_KINDS,
  queueLine,
  queueReply,
  thingSheet,
} from "@hq/contracts";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MapEvents } from "./map/BrainMap.js";
import { place } from "./map/place.js";
import { sampleMap } from "./map/sample.js";
import { englishIn } from "./test/english.js";
import * as sample from "./test/fixtures.js";
import { open, type Replies, signedIn } from "./test/open.js";

const drawn = vi.hoisted(() => ({ events: null as MapEvents | null, ready: false }));
vi.mock("./map/BrainMap.js", () => ({
  createBrainMap: (_c: unknown, _w: unknown, _o: unknown, on: MapEvents) => {
    drawn.events = on;
    return {
      load: () => {
        drawn.ready = true;
      },
      select: (dot: number) => on.select(dot),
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

beforeEach(() => {
  drawn.events = null;
  drawn.ready = false;
});

/**
 * Every text a person can read or hear on the page right now. Each text node stands on its own
 * (textContent would glue the cells of a head row into one word), and so does each attribute a
 * person meets.
 */
function texts(): string[] {
  const found = [document.title];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = (node.nodeValue ?? "").trim();
    if (text) found.push(text);
  }
  for (const el of document.body.querySelectorAll("[aria-label],[title],[placeholder],[alt]")) {
    for (const name of ["aria-label", "title", "placeholder", "alt"]) {
      const value = el.getAttribute(name);
      if (value) found.push(value);
    }
  }
  return found;
}

/** Fails with the screen, the word and the text it sat in. */
function noEnglish(screenName: string) {
  const misses = texts().flatMap((text) =>
    englishIn(text).map((word) => `${screenName}: "${word}" in "${text.slice(0, 120)}"`),
  );
  expect(misses).toEqual([]);
}

describe("the checker itself", () => {
  it("finds English words whole, in any case, and leaves Turkish alone", () => {
    expect(englishIn("NEW Brains")).toContain("Brains");
    expect(englishIn("Beyinler")).toEqual([]);
    expect(englishIn("Örnek Yapı")).toEqual([]);
    expect(englishIn("12 Mar")).toEqual([]);
    expect(englishIn("12 May")).toEqual([]);
    expect(englishIn("Mon 30 Nov")).toEqual(expect.arrayContaining(["Mon", "Nov"]));
  });
});

describe("the screens", () => {
  it("/brains, with our own Brain", async () => {
    open("/brains");
    await screen.findByRole("table");
    noEnglish("/brains");
  });

  it("/brains?yeni=1, the dialog and a failed create", async () => {
    const { user } = open("/brains?yeni=1", { ...signedIn, "POST /api/brains": [500, "no"] });
    const dialog = within(await screen.findByRole("dialog"));
    noEnglish("/brains?yeni=1");
    await user.click(dialog.getByText("Sektör Beyni"));
    await user.type(dialog.getByRole("textbox", { name: "Ad" }), "Örnek Sigorta");
    await user.click(dialog.getByRole("button", { name: "Oluştur" }));
    await dialog.findByRole("alert");
    noEnglish("/brains?yeni=1, failed create");
  });

  it("/live, with one step", async () => {
    const step = sample.step(1, {
      worker: "parser",
      verb: "queued",
      target: "reader",
      state: "skipped",
      claims: 2,
    });
    const reply = [200, { steps: [step], cursor: "1", reset: false }] as const;
    open("/live", { ...signedIn, "GET /api/live": reply, "GET /api/live?after=0": reply });
    await screen.findByText("Bugün");
    noEnglish("/live");
  });

  it("a place that is not there", async () => {
    open("/yok-boyle-bir-yer");
    await screen.findByText("Bu adreste bir sayfa yok.");
    noEnglish("/yok-boyle-bir-yer");
  });

  it("/today, with a line of every kind", async () => {
    const guid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const items = QUEUE_ITEM_KINDS.map((kind, n) =>
      queueLine.parse({
        id: guid(1000 + n),
        kind,
        title: `Örnek iş ${n}`,
        state: "open",
        created_at: new Date(Date.UTC(2026, 11, 6, 12, 0, 0) - n * 3_600_000)
          .toISOString()
          .replace(/\.\d+Z$/, "Z"),
        brain: { slug: "ornek-lojistik", name: "Örnek Lojistik" },
        points_at: { type: "claim", id: guid(5000 + n) },
      }),
    );
    open("/today?hepsi=1", {
      ...signedIn,
      "GET /api/queue?state=open&limit=50": [
        200,
        queueReply.parse({ items, next: null, next_id: null }),
      ],
    });
    await screen.findByText("Örnek iş 0");
    noEnglish("/today");
  });

  it("a public Brain at P0, with the HQ menu open", async () => {
    const pub = {
      ...(sample.brains[3] as (typeof sample.brains)[number]),
      slug: "ornek-kimya",
      name: "Örnek Kimya",
      phase: "P0",
      share: { state: "draft", link_id: null, expires_at: null, opens: 0, last_opened_at: null },
    } as (typeof sample.brains)[number];
    const page = open("/brains/ornek-kimya", {
      ...signedIn,
      "GET /api/brains": [200, { brains: [...sample.brains.filter((b) => b.id !== pub.id), pub] }],
      "GET /api/brains/ornek-kimya": [200, { ...sample.brain, brain: pub }],
    });
    await screen.findByRole("button", { name: /Dış Beyin/ });
    noEnglish("a public Brain");
    // The HQ menu open: its labels and the phase words.
    await page.user.click(screen.getByRole("button", { name: "HQ" }));
    await screen.findByRole("listbox", { name: "HQ" });
    noEnglish("a public Brain, HQ menu open");
  });

  it("the Brain window's Yol tab, at P0", async () => {
    const pub = {
      ...(sample.brains[3] as (typeof sample.brains)[number]),
      slug: "ornek-kimya",
      name: "Örnek Kimya",
      phase: "P0",
    } as (typeof sample.brains)[number];
    const page = open("/brains/ornek-kimya", {
      ...signedIn,
      "GET /api/brains": [200, { brains: [...sample.brains.filter((b) => b.id !== pub.id), pub] }],
      "GET /api/brains/ornek-kimya": [200, { ...sample.brain, brain: pub }],
      "GET /api/brains/ornek-kimya/phase": [
        200,
        {
          phase: "P0",
          items: PHASE_GATES.P0.map((i) => ({ ...i, tick: null })),
          moves: [],
        },
      ],
    });
    await page.user.click(await screen.findByRole("button", { name: /şirket kartı/ }));
    const win = await screen.findByRole("dialog");
    await page.user.click(await within(win).findByRole("tab", { name: "Yol" }));
    await within(win).findByRole("list", { name: "Geçiş listesi" });
    noEnglish("Brain window, Yol tab");
  });

  it("a fact sheet", async () => {
    const slug = "ornek-danismanlik";
    const base = `GET /api/brains/${slug}`;
    const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const placed = place(sampleMap);
    const kimya = placed.things.find(
      (t) => t.name === "Örnek Kimya",
    ) as (typeof placed.things)[number];
    const fact = uuid(9001);
    const ownBrain = {
      ...sample.brain,
      sections: sampleMap.sections.map((s, i) => ({
        code: s.code,
        name: s.name,
        color: s.color,
        pos: i + 1,
        us_only: s.us_only,
        claims: s.claims,
      })),
    };
    const replies: Replies = {
      ...signedIn,
      [base]: [200, ownBrain],
      [`${base}/things/${kimya.id}`]: [
        200,
        thingSheet.parse({
          thing: {
            id: kimya.id,
            name: "Örnek Kimya",
            type_key: "company",
            type_label: "Şirket",
            section_code: "M",
            kind: "company",
          },
          claims: [{ id: fact, kind: "fact", short: "Örnek bilgi 1", trust: "draft" }],
          ties: [],
          open_questions: [],
          report: null,
        }),
      ],
      [`${base}/claims/${fact}`]: [
        200,
        claimSheet.parse({
          claim: {
            id: fact,
            kind: "fact",
            short: "Sözleşme yenilenecek",
            body: "Örnek Kimya, sözleşmeyi yenileyecek.",
            state: "live",
            trust: "draft",
            section_code: "M",
            true_from: "2026-03-05",
            true_to: null,
            quote: null,
            passage: null,
            source: null,
            check_verdict: "broken",
            marks: 2,
          },
        }),
      ],
    };
    const page = open(`/brains/${slug}`, replies);
    await screen.findByRole("searchbox", { name: "Haritada ara" });
    await waitFor(() => expect(drawn.ready).toBe(true));
    drawn.events?.select(kimya.dot);
    const card = await screen.findByRole("region", { name: "Örnek Kimya" });
    await page.user.click(within(card).getByRole("button", { name: "Ayrıntı" }));
    const panel = screen.getByRole("complementary", { name: "Yan panel" });
    await page.user.click(await within(panel).findByRole("button", { name: /Örnek bilgi 1/ }));
    await within(panel).findByText("Örnek Kimya, sözleşmeyi yenileyecek.");
    noEnglish("fact sheet");
  });
});

describe("the config", () => {
  const read = (name: string) =>
    readFileSync(join(import.meta.dirname, "../../../config", `${name}.yaml`), "utf8");

  it.each(["sections", "questions"])("%s.yaml has no English name, label or body", (file) => {
    const values = [...read(file).matchAll(/^\s+(?:name|label|body):\s*(.+?)\s*$/gm)].map((m) =>
      (m[1] ?? "").replace(/^"|"$/g, ""),
    );
    expect(values.length).toBeGreaterThan(10);
    const misses = values.flatMap((v) => englishIn(v).map((w) => `"${w}" in "${v}"`));
    expect(misses).toEqual([]);
  });
});
