// The prospect's page, with fetch answered by a table of Örnek replies parsed through the contract.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { type MapReply, mapReply, prospectPage } from "@hq/contracts";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { forView, place } from "../map/place.js";
import { summarise } from "../map/summarise.js";
import { nameOf } from "./ShareMap.js";
import { Read, SharePage } from "./SharePage.js";

const TOKEN = "A".repeat(43);
const CODE = "042917";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const line = (text: string) => ({ text, claims: [] as string[] });

function makeMap(areas = 2, perArea = 3, holesPerArea = 1): MapReply {
  const sections = Array.from({ length: areas }, (_, a) => ({
    code: `A${a}`,
    name: `Örnek Alan ${a + 1}`,
    color: "data",
    pos: a + 1,
    us_only: false,
    claims: perArea * 5,
    holes: holesPerArea,
    things: perArea,
  }));
  const things = sections.flatMap((s, a) =>
    Array.from({ length: perArea }, (_, t) => ({
      id: uuid(a * 100000 + t + 1),
      name: `Örnek Konu ${a + 1}-${t + 1}`,
      section_code: s.code,
      kind: "company",
      claims: 5,
      latest_at: null,
    })),
  );
  const holes = sections.flatMap((s) =>
    Array.from({ length: holesPerArea }, (_, h) => ({
      section_code: s.code,
      question_code: `Q${h}`,
      label: `Örnek soru ${s.code}-${h + 1}`,
    })),
  );
  return mapReply.parse({
    brain: { slug: "ornek-sirket", name: "Örnek Şirket A.Ş.", kind: "company", phase: null },
    sections,
    things,
    ties: [],
    holes,
    total: { claims: things.length * 5, ties: 0, holes: holes.length },
  });
}

type Over = Partial<Parameters<typeof prospectPage.parse>[0]>;
function makePage(over: Over = {}) {
  return prospectPage.parse({
    report: {
      id: uuid(900),
      edition: 2,
      written_at: "2026-12-03T10:00:00.000Z",
      body: {
        lead: line("Örnek Şirket küçük ve hızlı büyüyen bir üreticidir."),
        notable: [line("Örnek öne çıkan bir şey.")],
        people: [],
        changed: [line("Örnek değişiklik.")],
        gaps: [line("Örnek bulunamayan bilgi.")],
        next: [line("Örnek sıradaki adım.")],
      },
    },
    map: makeMap(),
    card: {
      title: "Örnek Şirket",
      tags: ["üretim", "ihracat"],
      groups: [
        { key: "shape", fields: [{ label: "Çalışan", value: "120", state: "found" }] },
        { key: "what", fields: [{ label: "Ürün", value: null, state: null }] },
        { key: "run", fields: [] },
      ],
    },
    ...over,
  });
}

type Reply = { status: number; body?: unknown };
function stub(unlock: Reply[], pageReply: Reply = { status: 200, body: makePage() }) {
  const calls: { url: string; init?: RequestInit }[] = [];
  let u = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      const r = url.endsWith("/unlock")
        ? (unlock[u++] ?? unlock.at(-1) ?? { status: 500 })
        : pageReply;
      return new Response(JSON.stringify(r.body ?? { error: "x" }), { status: r.status });
    }),
  );
  return calls;
}

async function type(code = CODE) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Kod"), code);
  await user.click(screen.getByRole("button", { name: "Aç" }));
  return user;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("the code step", () => {
  it.each([
    [403, "Kod yanlış."],
    [423, "Bu bağlantı kilitlendi. Size gönderen kişiden yeni bir bağlantı isteyin."],
    [404, "Bu bağlantı açık değil. Süresi dolmuş ya da kaldırılmış olabilir."],
    // F11.3: 410 link_closed, the right code on a link that has closed.
    [410, "Bu bağlantı açık değil. Süresi dolmuş ya da kaldırılmış olabilir."],
    [429, "Çok fazla deneme. Biraz sonra yeniden deneyin."],
    [500, "Sayfa şimdi açılamadı. Biraz sonra yeniden deneyin."],
  ])("answer %i says its sentence", async (status, sentence) => {
    stub([{ status }]);
    render(<SharePage token={TOKEN} />);
    await type();
    expect((await screen.findByText(sentence)).getAttribute("role")).toBe("alert");
  });

  it.each(["123", "1234567", "12ab56", "0429 7"])(
    "a code of %s is wrong and no call is sent",
    async (code) => {
      const calls = stub([{ status: 200, body: { ok: true } }]);
      render(<SharePage token={TOKEN} />);
      await type(code);
      expect((await screen.findByText("Kod yanlış.")).getAttribute("role")).toBe("alert");
      expect(calls).toHaveLength(0);
    },
  );

  it("offline says so", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    render(<SharePage token={TOKEN} />);
    await type();
    expect(await screen.findByText("Çevrimdışısınız.")).toBeTruthy();
  });

  it("holds the focus, the one-time-code hint and the words", () => {
    stub([{ status: 200, body: { ok: true } }]);
    render(<SharePage token={TOKEN} />);
    const field = screen.getByLabelText("Kod");
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute("autocomplete")).toBe("one-time-code");
    expect(field.getAttribute("inputmode")).toBe("numeric");
    expect(field.getAttribute("maxlength")).toBe("12");
    expect(screen.getByRole("heading", { name: "Ön çalışma" })).toBeTruthy();
    expect(
      screen.getByText(
        "Bu sayfa kodla açılır. Kodu, size bağlantıyı gönderen kişiden alabilirsiniz.",
      ),
    ).toBeTruthy();
  });

  it("AÇ pressed twice sends one unlock; the page call carries the header and no cookie", async () => {
    const calls = stub([{ status: 200, body: { ok: true } }]);
    render(<SharePage token={TOKEN} />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Kod"), CODE);
    const button = screen.getByRole("button", { name: "Aç" });
    await act(async () => {
      button.click();
      button.click();
    });
    await screen.findByRole("heading", { name: "Örnek Şirket A.Ş." });
    const unlocks = calls.filter((c) => c.url.endsWith("/unlock"));
    expect(unlocks).toHaveLength(1);
    expect(JSON.parse(String(unlocks[0]?.init?.body))).toEqual({ code: CODE });
    expect(unlocks[0]?.init?.credentials).toBe("omit");
    const read = calls.find((c) => c.url.endsWith("/page"));
    expect(read?.init?.credentials).toBe("omit");
    expect(new Headers(read?.init?.headers).get("x-share-code")).toBe(CODE);
  });

  it("T20: no code is kept in the browser after a wrong and a right one", async () => {
    stub([{ status: 403 }, { status: 200, body: { ok: true } }]);
    render(<SharePage token={TOKEN} />);
    const user = await type("111111");
    await screen.findByText("Kod yanlış.");
    await user.clear(screen.getByLabelText("Kod"));
    await user.type(screen.getByLabelText("Kod"), CODE);
    await user.click(screen.getByRole("button", { name: "Aç" }));
    await screen.findByRole("heading", { name: "Örnek Şirket A.Ş." });
    for (const code of ["111111", CODE]) {
      expect(JSON.stringify({ ...localStorage })).not.toContain(code);
      expect(JSON.stringify({ ...sessionStorage })).not.toContain(code);
      expect(location.href).not.toContain(code);
      expect(document.cookie).not.toContain(code);
    }
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });
});

describe("the page", () => {
  it("the card: three groups, labels and values, Bilinmiyor, no state word", () => {
    render(<Read data={makePage()} />);
    expect(screen.getByText("Şirket")).toBeTruthy();
    expect(screen.getByText("üretim · ihracat")).toBeTruthy();
    expect(screen.getByText("Biçim")).toBeTruthy();
    expect(screen.getByText("Ne yapar")).toBeTruthy();
    expect(screen.queryByText("Nasıl çalışır")).toBeNull();
    expect(screen.getByText("Çalışan")).toBeTruthy();
    expect(screen.getByText("120")).toBeTruthy();
    expect(screen.getByText("Bilinmiyor")).toBeTruthy();
    for (const word of ["Bulundu", "Bizden", "Onaylı"]) {
      expect(document.body.textContent).not.toContain(word);
    }
    expect(screen.getByText("2. baskı · 3 Ara")).toBeTruthy();
  });

  it("a link that takes no questions has no Beyne sor button (F11.3)", () => {
    render(
      <Read
        data={makePage({ ask: { on: false, cap: 20, left: 0 } })}
        ask={{ token: TOKEN, code: "042917" }}
      />,
    );
    expect(screen.queryByRole("button", { name: /Beynine sor|Soru hakkı bitti/ })).toBeNull();
  });

  it("a link that takes questions has the button, and the page keeps room under its end", () => {
    render(
      <Read
        data={makePage({ ask: { on: true, cap: 20, left: 17 } })}
        ask={{ token: TOKEN, code: "042917" }}
      />,
    );
    expect(screen.getByRole("button", { name: /Beynine sor$/ })).toBeTruthy();
    expect(document.querySelector("main")?.className).toContain(
      "pb-[calc(var(--spacing-gutter)+3rem)]",
    );
  });

  it("a null card draws no company section", () => {
    render(<Read data={makePage({ card: null })} />);
    expect(screen.queryByText("Şirket")).toBeNull();
  });

  it("the report's sections are drawn only when they have lines", () => {
    const base = makePage();
    const report = base.report;
    if (!report) throw new Error("fixture");
    render(
      <Read
        data={{
          ...base,
          report: { ...report, body: { ...report.body, changed: [], next: [] } },
        }}
      />,
    );
    expect(screen.getByText("Özet")).toBeTruthy();
    expect(screen.getByText("Öne çıkanlar")).toBeTruthy();
    expect(screen.queryByText("Ne değişti")).toBeNull();
    expect(screen.queryByText("Sıradaki adımlar")).toBeNull();
  });

  it("a null report says so and the rest stays", () => {
    render(<Read data={makePage({ report: null })} />);
    expect(screen.getByText("Rapor şu an gösterilemiyor.")).toBeTruthy();
    expect(screen.getByText("Harita")).toBeTruthy();
    expect(screen.getByText("Şirket")).toBeTruthy();
  });

  it("the Map falls back to a list of areas where it cannot be drawn", async () => {
    render(<Read data={makePage()} />);
    const list = await screen.findByRole("list", { name: "Harita" });
    expect(within(list).getByText("Örnek Alan 1: 3 konu, 15 bilgi")).toBeTruthy();
  });

  it("closing questions: gaps first, then holes under their area names", () => {
    render(<Read data={makePage()} />);
    const section = screen.getByRole("heading", {
      name: "Sizinle konuşmak istediklerimiz",
    }).parentElement as HTMLElement;
    const text = section.textContent ?? "";
    expect(text.indexOf("Örnek bulunamayan bilgi.")).toBeLessThan(text.indexOf("Örnek Alan 1"));
    expect(text.indexOf("Örnek Alan 1")).toBeLessThan(text.indexOf("Örnek soru A0-1"));
    expect(text.indexOf("Örnek soru A0-1")).toBeLessThan(text.indexOf("Örnek Alan 2"));
  });

  it("no questions: its sentence", () => {
    const page = makePage({ map: makeMap(2, 3, 0) });
    const report = page.report;
    if (!report) throw new Error("fixture");
    render(<Read data={{ ...page, report: { ...report, body: { ...report.body, gaps: [] } } }} />);
    expect(screen.getByText("Şu an açık bir soru yok.")).toBeTruthy();
  });

  it("T19: markup in a card value, an area name and a report line is drawn as text", async () => {
    const evil = "<img src=x onerror=alert(1)>";
    const map = makeMap();
    const first = map.sections[0];
    if (!first) throw new Error("fixture");
    // jsdom has no WebGL, so the Map shows its areas as a list: that list is drawn here.
    first.name = evil;
    const page = makePage({ map });
    const report = page.report;
    if (!report) throw new Error("fixture");
    report.body.notable = [line(evil)];
    page.card = {
      title: evil,
      tags: [evil],
      groups: [{ key: "what", fields: [{ label: "L", value: evil, state: null }] }],
    };
    const { container } = render(<Read data={page} />);
    await screen.findByRole("list", { name: "Harita" });
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getAllByText(evil).length).toBeGreaterThanOrEqual(3);
    const areaItem = screen
      .getByRole("list", { name: "Harita" })
      .querySelector("li") as HTMLElement;
    expect(areaItem.textContent).toContain(evil);
  });

  it("T19: the Map's tip gets a thing's name and a hole's label as plain strings, which it writes with textContent", async () => {
    const evil = "<img src=x onerror=alert(1)>";
    const map = makeMap();
    const things = map.things;
    if (!things[0] || !map.holes[0]) throw new Error("fixture");
    things[0].name = evil;
    map.holes[0].label = evil;
    const placed = place(summarise(forView(map, "their")));
    const named = placed.dots.thing.findIndex((t) => placed.things[t]?.name === evil);
    const holed = placed.dots.hole.findIndex((h) => h >= 0 && placed.holes[h]?.label === evil);
    expect(named).toBeGreaterThan(0);
    expect(holed).toBeGreaterThan(0);
    expect(nameOf("B", placed, named).name).toBe(evil);
    expect(nameOf("B", placed, holed).name).toBe(evil);
    const source = readFileSync(resolve(import.meta.dirname, "../map/BrainMap.ts"), "utf8");
    expect(source).toContain("tipText.textContent =");
    expect(source).not.toMatch(/innerHTML|insertAdjacentHTML/);
  });
});

describe("at scale", () => {
  it("6 areas of 100 things, 100 lines, 300 holes: first draw is quick; 7 questions, then 50 a page", async () => {
    const map = makeMap(6, 100, 50);
    const page = makePage({ map });
    const report = page.report;
    if (!report) throw new Error("fixture");
    report.body.notable = Array.from({ length: 50 }, (_, i) => line(`Örnek öne çıkan ${i + 1}`));
    report.body.gaps = Array.from({ length: 50 }, (_, i) => line(`Örnek boşluk ${i + 1}`));
    const t0 = performance.now();
    render(<Read data={page} />);
    const ms = performance.now() - t0;
    console.log(`share first draw: ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(200);
    const section = screen.getByRole("heading", { name: "Sizinle konuşmak istediklerimiz" })
      .parentElement as HTMLElement;
    expect(within(section).getAllByRole("listitem")).toHaveLength(7);
    const user = userEvent.setup();
    await user.click(within(section).getByRole("button", { name: "Tümü (350)" }));
    expect(within(section).getAllByRole("listitem")).toHaveLength(50);
    await user.click(within(section).getByRole("button", { name: "Daha fazla (300)" }));
    expect(within(section).getAllByRole("listitem")).toHaveLength(100);
  });
});

describe("T25: nothing of the HQ's own screens is loaded", () => {
  const root = import.meta.dirname;
  const BANNED = /\/(shell|ask|waiting|review|frame)\/|api\/client/;
  it("follows every relative import under src/share/", () => {
    const seen = new Set<string>();
    const todo = readdirSync(root)
      .filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."))
      .map((f) => join(root, f));
    while (todo.length) {
      const file = todo.pop() as string;
      if (seen.has(file)) continue;
      seen.add(file);
      const source = readFileSync(file, "utf8");
      for (const m of source.matchAll(/(?:from|import\()\s*["'](\.[^"']+)["']/g)) {
        const target = resolve(dirname(file), (m[1] as string).replace(/\.js$/, ""));
        expect(m[1], `${file} imports ${m[1]}`).not.toMatch(BANNED);
        for (const ext of [".ts", ".tsx"]) {
          try {
            readFileSync(target + ext);
            todo.push(target + ext);
            break;
          } catch {
            // not this extension
          }
        }
      }
    }
    expect(seen.size).toBeGreaterThan(5);
  });
});
