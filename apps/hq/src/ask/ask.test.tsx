// The Ask screen from recorded data (batch 3a). No engine, no model, no network for answers.
// Each test names the acceptance item or the line of ask.md it holds.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  answerReply,
  askStep,
  conversationLine,
  RECORD_KINDS,
  startersReply,
  stepsReply,
} from "@hq/contracts";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as sample from "../test/fixtures.js";
import { headingIs, open, signedIn } from "../test/open.js";
import { PAGE_COLUMN } from "./Field.js";
import { KIND_WORDS } from "./format.js";
import { RECORDING_NAMES, recording } from "./recordings.js";
import { POLL_LIMIT_MS, pace, pollLimit, TAP_LIMIT_MS, tapLimit } from "./store.js";

afterEach(() => {
  pace.stepMs = 900;
});

const side = () => document.querySelector("aside[aria-label='Yan panel']") as HTMLElement;
const field = () => screen.getByRole("textbox", { name: "Beyin'e sor" });
const send = () => screen.getByRole("button", { name: "Gönder" });
const panelAt = (name: string) => `/brains?ask=${name}&open=1`;

/** Opens a page with the panel open on a recording, and waits for the panel's field. */
async function inPanel(name: string) {
  const app = open(panelAt(name));
  await headingIs("Beyinler");
  await waitFor(() => expect(side().getAttribute("aria-hidden")).toBe("false"));
  // The recording loads by import() a moment after the first draw.
  await waitFor(() => expect(side().querySelector(`[data-source="${name}"]`)).toBeTruthy());
  return app;
}

describe("the recordings follow the contract's shapes", () => {
  it("every answer, step list, conversation and starter list parses with the zod shapes", () => {
    expect(RECORDING_NAMES.length).toBeGreaterThanOrEqual(15);
    for (const name of RECORDING_NAMES) {
      const rec = recording(name);
      for (const c of rec.conversations) conversationLine.parse(c);
      startersReply.parse({ starters: rec.starters, empty: rec.starters.length === 0 });
      for (const list of [...Object.values(rec.turns), ...Object.values(rec.older)]) {
        for (const turn of list) {
          answerReply.parse({ answer: turn.answer });
          for (const step of turn.steps) askStep.parse(step);
          stepsReply.parse({ state: "done", steps: turn.steps });
        }
      }
    }
  });

  it("holds a conversation of 3, of 30 and of 300, and a question back before and after a tap", () => {
    expect(Object.values(recording("turns-3").turns)[0]).toHaveLength(3);
    expect(Object.values(recording("turns-30").turns)[0]).toHaveLength(30);
    const long = recording("turns-300");
    expect(Object.values(long.turns)[0]).toHaveLength(50);
    expect(Object.values(long.older)[0]).toHaveLength(250);
    const before = Object.values(recording("ask-back").turns)[0]?.at(-1)?.answer.ask_back;
    const after = Object.values(recording("ask-back-tapped").turns)[0]?.at(-1)?.answer.ask_back;
    expect(before?.picked).toBeNull();
    expect(after?.picked).toBe(2);
  });
});

describe("one answer, top to bottom (ask.md section 3)", () => {
  it("shows the question, the status line, the claims with a dot per source, Yorum, the sources line and the actions", async () => {
    const { user } = await inPanel("turns-3");
    const panel = within(side());
    expect(panel.getByRole("region", { name: "Konuşma" })).toBeTruthy();
    expect(panel.getByRole("heading", { level: 2 }).textContent).toBe(
      "Son sözleşme ne zaman bitiyor?",
    );
    expect(panel.getAllByText("Son sözleşme ne zaman bitiyor?").length).toBe(2);
    expect(panel.getAllByRole("button", { name: /^4 adımda buldu · \d,\d sn$/ })).toHaveLength(3);
    const claim = panel.getByText("Sözleşme 31 Mart 2027'de bitiyor.");
    // The claim is in the answer face; its dot follows it, in its document's colour.
    expect(claim.closest("[data-claims]")?.className).toContain("text-[18px]");
    const dot = panel.getAllByRole("button", { name: "Kaynak 1" })[0] as HTMLElement;
    expect(dot.querySelector("circle")?.getAttribute("class")).toMatch(/^fill-data-[1-4]$/);
    // Yorum is folded under the checked answer: one quiet line, "Yorum · N satır", opens it.
    expect(panel.queryByText("Buna göre bildirim için son gün 30 Ocak 2027.")).toBeNull();
    const yorum = panel.getAllByRole("button", { name: /^Yorum · \d+ satır$/ });
    expect(yorum).toHaveLength(2);
    const last = yorum[0] as HTMLElement;
    expect(last.getAttribute("aria-expanded")).toBe("false");
    await user.click(last);
    expect(last.getAttribute("aria-expanded")).toBe("true");
    const lines = panel.getByText("Buna göre bildirim için son gün 30 Ocak 2027.");
    expect(lines.closest("[class*=text-grey-6]")).toBeTruthy();
    await user.click(last);
    expect(panel.queryByText("Buna göre bildirim için son gün 30 Ocak 2027.")).toBeNull();
    // "N kaynak, M belge" opens the list of all sources.
    const list = panel.getAllByRole("button", { name: /^\d+ kaynak, \d+ belge$/ }).at(-1);
    await user.click(list as HTMLElement);
    expect(list?.getAttribute("aria-expanded")).toBe("true");
    expect(panel.getAllByText("Örnek sözleşme.pdf").length).toBeGreaterThan(0);
    // Kopyala and "…": names on screen, the key on hover. No control that does nothing. Sakla is not
    // one of the approved actions under an answer: it waits in "…" (SW5, M14).
    const tips = Array.from(side().querySelectorAll("[role=tooltip]")).map((t) => t.textContent);
    expect(tips).toEqual(expect.arrayContaining(["Kopyala  c", "Daha fazla"]));
    expect(panel.queryByRole("button", { name: "Sakla" })).toBeNull();
    await user.click(panel.getAllByRole("button", { name: "Daha fazla" }).at(-1) as HTMLElement);
    expect(await screen.findByRole("menuitem", { name: "Sakla" })).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(panel.queryByRole("button", { name: /Düzelt|Daha derin/ })).toBeNull();
  });

  it("one column: the question on its right, the answer on its left, the field on the same edges", async () => {
    open("/ask?ask=turns-3");
    const page = await screen.findByRole("region", { name: "Konuşma" });
    const question = page.querySelector<HTMLElement>("[data-question]");
    expect(question?.className).toContain("self-end");
    expect(page.querySelector("[data-claims]")?.closest("[data-turn]")).toBeTruthy();
    // The column and the field have the same width and sides (720 px of text, 16 px each side).
    const column = page.querySelector<HTMLElement>("[data-turn]")?.parentElement as HTMLElement;
    const field = page.querySelector<HTMLElement>("[data-ask-field]")?.closest(".mx-auto");
    for (const box of [column, field]) {
      expect(box?.className).toMatch(/max-w-\[752px\].*px-4|px-4.*max-w-\[752px\]/);
      expect(box?.className).not.toMatch(/@min-\[1080px\]:max-w/);
    }
    // Both are built from the one COLUMN, so they cannot drift apart.
    expect(column.className.startsWith(PAGE_COLUMN)).toBe(true);
    expect(field?.className.startsWith(PAGE_COLUMN)).toBe(true);
  });

  it("the header has Geçmiş, Yeni konuşma, Büyüt and Kapat, with Kapat showing Esc", async () => {
    await inPanel("turns-3");
    const panel = within(side());
    for (const name of ["Geçmiş", "Yeni konuşma", "Büyüt", "Kapat"]) {
      expect(panel.getByRole("button", { name })).toBeTruthy();
    }
    expect(
      within(panel.getByRole("button", { name: "Kapat" })).getByRole("tooltip", { hidden: true })
        .textContent,
    ).toBe("Kapat  Esc");
  });

  it("a mark opens its proof in the panel with the back line ← Konuşma, and Backspace goes back", async () => {
    const { user } = await inPanel("turns-3");
    await user.click(within(side()).getAllByRole("button", { name: "Kaynak 1" })[0] as HTMLElement);
    expect(within(side()).getByText("Kaynak 1 · kontrol edildi")).toBeTruthy();
    expect(within(side()).getByRole("button", { name: /Geri/ }).textContent).toContain("← Konuşma");
    await user.keyboard("{Backspace}");
    expect(within(side()).getByRole("textbox", { name: "Beyin'e sor" })).toBeTruthy();
  });

  it("Ayrıntılar opens in the panel: time, cost, model, facts looked at and used", async () => {
    const { user } = await inPanel("turns-3");
    await user.click(
      within(side()).getAllByRole("button", { name: "Daha fazla" })[0] as HTMLElement,
    );
    await user.click(await screen.findByRole("menuitem", { name: "Ayrıntılar" }));
    for (const word of [
      "Toplam süre",
      "Maliyet",
      "Model",
      "Bakılan bilgi",
      "En eski bilgi",
      "Kaydedildi",
    ]) {
      expect(within(side()).getByText(word)).toBeTruthy();
    }
    expect(within(side()).getByText("40 görüldü · 2 kullanıldı")).toBeTruthy();
  });
});

describe("the nine states and the two more (ask.md section 5)", () => {
  const shows: [string, RegExp | string][] = [
    ["empty", "Şunu sorabilirsiniz"],
    ["brain-empty", "Beyin henüz boş. Kaynak ekleyin."],
    ["loading", "Yükleniyor"],
    ["working", "Okuyor ve cevabı yazıyor"],
    ["partly", /^Yorum · \d+ satır$/],
    ["failed", "Cevap yazılamadı."],
    ["model-down", /Soru sorma şimdilik bekliyor/],
    ["budget", /bütçesi doldu/],
    ["no-access", "Bu bilgi kapalı bir alanda. Erişim isteyin."],
    ["not-saved", "Kaydedilmedi"],
    ["unknown", "Bu Beyin'de henüz yok"],
  ];
  it.each(shows)("%s shows its words", async (name, text) => {
    await inPanel(name);
    expect(within(side()).getAllByText(text).length).toBeGreaterThan(0);
  });

  it("empty: five starter rows; a click asks it; no model is called", async () => {
    const { user, fetch } = await inPanel("empty");
    const rows = within(side())
      .getAllByRole("button")
      .filter((b) => b.className.includes("border-t"));
    expect(rows).toHaveLength(5);
    await user.click(rows[0] as HTMLElement);
    expect(within(side()).getByRole("status").textContent).toMatch(/^Kaynakları arıyor…/);
    expect(fetch.mock.calls.every(([path]) => !String(path).includes("ask"))).toBe(true);
  });

  it("empty on the Ask page: the history says Henüz konuşma yok", async () => {
    open("/ask?ask=empty");
    await screen.findByText("Henüz konuşma yok");
  });

  it("partly done: a failed line sits under Yorum; no access has no Yorum", async () => {
    const { user } = await inPanel("partly");
    await user.click(within(side()).getByRole("button", { name: /^Yorum · \d+ satır$/ }));
    expect(
      within(side()).getByText("Sözleşmenin bir kez daha uzatıldığı doğrulanamadı."),
    ).toBeTruthy();
    expect(within(side()).getAllByText("kontrol edilmedi").length).toBeGreaterThan(0);
  });

  it("no access: no Yorum, no marks, nothing checked, no Sakla, a locked outline", async () => {
    await inPanel("no-access");
    expect(within(side()).queryByText(/adımda buldu/)).toBeNull();
    expect(within(side()).queryByRole("button", { name: "Sakla" })).toBeNull();
    expect(side().querySelector("[data-locked]")?.className).toContain("border-grey-3");
    expect(within(side()).queryByRole("button", { name: /^Yorum/ })).toBeNull();
    expect(within(side()).queryByRole("button", { name: /^Kaynak/ })).toBeNull();
  });

  it("nothing checked: the answer face says so in one sentence, and Yorum stands open, marked Doğrulanmadı", async () => {
    const { user } = await inPanel("unchecked");
    const panel = within(side());
    expect(panel.getByText("Kaynaklarla doğrulanmış bir cümle yok.")).toBeTruthy();
    const fold = panel.getByRole("button", { name: "Yorum · 3 satır · Doğrulanmadı" });
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    expect(panel.getByText("Buna göre bildirim için son gün 30 Ocak 2027.")).toBeTruthy();
    await user.click(fold);
    expect(panel.queryByText("Buna göre bildirim için son gün 30 Ocak 2027.")).toBeNull();
  });

  it("the paper shows the document's passages the answer has, the cited one ruled in its colour", async () => {
    const { user } = await inPanel("two-passages");
    await user.click(within(side()).getAllByRole("button", { name: "Kaynak 3" })[0] as HTMLElement);
    const passages = Array.from(side().querySelectorAll<HTMLElement>("[data-passage]"));
    // Sources 1 and 3 are one document; source 2 is another and is not on this paper.
    expect(passages.map((p) => p.dataset.passage)).toEqual(["1", "3"]);
    const cited = passages[1] as HTMLElement;
    expect(cited.dataset.cited).toBe("true");
    expect(cited.className).toMatch(/border-data-[1-4]/);
    expect(passages[0]?.className).toContain("border-grey-2");
    expect(passages[0]?.className).toContain("text-grey-6");
  });

  it("failed: Yeniden dene asks it again and the answer comes", async () => {
    pace.stepMs = 5;
    const { user } = await inPanel("failed");
    await user.click(within(side()).getByRole("button", { name: "Yeniden dene" }));
    await within(side()).findByText("Sözleşme 31 Mart 2027'de bitiyor.");
  });

  it.each(["model-down", "budget"])("%s: the typed text stays, and send is off", async (name) => {
    const { user } = await inPanel(name);
    await user.type(field(), "bir soru");
    expect(send().getAttribute("aria-disabled")).toBe("true");
    await user.click(send());
    await user.keyboard("{Enter}");
    expect((field() as HTMLTextAreaElement).value).toContain("bir soru");
    expect(within(side()).queryByText("bir soru", { selector: "div" })).toBeNull();
  });

  it("not saved: a keep that is not stored shows Kaydedilmedi on the answer", async () => {
    const { user } = await inPanel("not-saved");
    await user.click(
      within(side()).getAllByRole("button", { name: "Daha fazla" })[0] as HTMLElement,
    );
    await user.click(await screen.findByRole("menuitem", { name: "Sakla" }));
    expect(within(side()).getAllByText("Kaydedilmedi").length).toBe(2);
    await user.click(
      within(side()).getAllByRole("button", { name: "Daha fazla" })[0] as HTMLElement,
    );
    expect(await screen.findByRole("menuitem", { name: "Sakla" })).toBeTruthy();
  });
});

describe("the field and the send button", () => {
  it("with one Brain to ask, names it as plain text: no button, no menu, no ⌄", async () => {
    open(panelAt("turns-3"), {
      ...signedIn,
      "GET /api/brains": [200, { brains: sample.brains.filter((b) => b.kind === "own") }],
    });
    await screen.findByRole("region", { name: "Konuşma" });
    const label = (await within(side()).findByText("Örnek HQ")).closest(
      "[data-brain]",
    ) as HTMLElement;
    expect(label.querySelector("svg")).toBeTruthy();
    expect(label.closest("button")).toBeNull();
    expect(label.querySelectorAll("button, [aria-haspopup], [aria-expanded]")).toHaveLength(0);
    expect(within(side()).queryByRole("button", { name: /Beyin/ })).toBeNull();
  });

  it("with several Brains, the mark, the name and ⌄ open a menu of the Brains not archived", async () => {
    const { user } = await inPanel("turns-3");
    const pick = await within(side()).findByRole("button", { name: "Beyin: Örnek HQ" });
    expect(pick.querySelector("svg")).toBeTruthy();
    await user.click(pick);
    const items = await screen.findAllByRole("menuitemradio");
    const names = items.map((i) => i.querySelector("b")?.textContent);
    expect(names).toContain("Örnek Şirket");
    expect(names).toContain("Örnek Danışmanlık");
    expect(names).not.toContain("Örnek Arşiv");
    await user.click(
      items.find((i) => i.textContent?.includes("Örnek Danışmanlık")) as HTMLElement,
    );
    const picked = await within(side()).findByRole("button", { name: "Beyin: Örnek Danışmanlık" });
    await user.click(picked);
    const again = await screen.findAllByRole("menuitemradio");
    expect(
      again.find((i) => i.textContent?.includes("Örnek Danışmanlık"))?.getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("the send square turns paper only when the field has text, never yellow; Enter sends, Shift+Enter is a new line", async () => {
    const { user } = await inPanel("turns-3");
    expect(send().className).not.toContain("bg-paper");
    await user.type(field(), "ilk{Shift>}{Enter}{/Shift}ikinci");
    expect((field() as HTMLTextAreaElement).value).toBe("ilk\nikinci");
    expect(send().className).toContain("bg-paper");
    expect(send().className).not.toContain("yellow");
    await user.keyboard("{Enter}");
    expect((field() as HTMLTextAreaElement).value).toBe("");
    expect(send().className).not.toContain("bg-paper");
  });

  it("while an answer runs the send button is quiet and does nothing; there is no Durdur", async () => {
    const { user } = await inPanel("working");
    await user.type(field(), "yeni soru");
    expect(send().className).not.toContain("bg-yellow");
    expect(send().getAttribute("aria-disabled")).toBe("true");
    await user.click(send());
    await user.keyboard("{Enter}");
    expect((field() as HTMLTextAreaElement).value).toBe("yeni soru");
    expect(within(side()).getAllByRole("status")).toHaveLength(1);
    expect(screen.queryByText(/Durdur/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Durdur/ })).toBeNull();
  });

  it("the source holds no stop of any kind", () => {
    const dir = import.meta.dirname;
    for (const file of readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !f.includes("test"))) {
      expect(readFileSync(join(dir, file), "utf8")).not.toMatch(/Durdur|\bstop\b/i);
    }
  });

  it("a new question gets the three steps and then the recorded answer", async () => {
    pace.stepMs = 150;
    const { user } = await inPanel("empty");
    await user.type(field(), "Ne zaman bitiyor?{Enter}");
    expect(within(side()).getByRole("status").textContent).toMatch(/^Kaynakları arıyor…/);
    await within(side()).findByText("Okuyor ve cevabı yazıyor");
    await within(side()).findByText("Her cümleyi kaynağıyla karşılaştırıyor");
    await within(side()).findByText("Sözleşme 31 Mart 2027'de bitiyor.");
    // The title is the first question.
    expect(within(side()).getByRole("heading", { level: 2 }).textContent).toBe("Ne zaman bitiyor?");
  });
});

describe("keys", () => {
  it("are dead while typing: k c w d s z , ? g 1 are characters and do nothing else", async () => {
    const { user } = await inPanel("turns-3");
    await user.click(field());
    await user.keyboard("kcwdsz,?g1");
    expect((field() as HTMLTextAreaElement).value).toBe("kcwdsz,?g1");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(side().getAttribute("aria-hidden")).toBe("false");
    expect(within(side()).queryByText(/^Saklandı/)).toBeNull();
    expect(within(side()).queryByText(/İşaretlendi/)).toBeNull();
    expect(within(side()).queryByText("Toplam süre")).toBeNull();
    expect(within(side()).queryByText(/Kaynak 1 · kontrol/)).toBeNull();
  });

  it("act on the selected answer: k keeps, z takes it back, c copies, 1 opens the mark, d the details", async () => {
    const { user } = await inPanel("turns-3");
    // After the user-event setup, which puts a clipboard of its own in place.
    const write = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: write },
      configurable: true,
    });
    await user.keyboard("{Escape}");
    await user.keyboard("k");
    expect(within(side()).getByText(/^Saklandı/)).toBeTruthy();
    // k leaves the answer kept: its menu now offers to stop keeping it.
    await user.click(
      within(side()).getAllByRole("button", { name: "Daha fazla" }).at(-1) as HTMLElement,
    );
    expect(await screen.findByRole("menuitem", { name: "Saklamayı bırak" })).toBeTruthy();
    await user.keyboard("{Escape}");
    await user.keyboard("z");
    expect(within(side()).queryByText(/^Saklandı/)).toBeNull();
    await user.keyboard("c");
    expect(within(side()).getAllByText("Kopyalandı").length).toBeGreaterThan(0);
    expect(write).toHaveBeenCalledOnce();
    await user.keyboard("1");
    expect(within(side()).getByText("Kaynak 1 · kontrol edildi")).toBeTruthy();
  });

  it("the paper names the checked claim of a source, never a Yorum line that names it too", async () => {
    const { user } = await inPanel("smoke-a2");
    await user.click(within(side()).getByRole("button", { name: "Kaynak 6" }));
    expect(within(side()).getByText("Kaynak 6 · kontrol edildi")).toBeTruthy();
    const paper = within(side()).getByText("Kaynak 6 · kontrol edildi")
      .parentElement as HTMLElement;
    expect(paper.textContent).toContain('Müşteriye "el sıkışmadan 12 hafta sonra canlı" deriz.');
    expect(paper.textContent).not.toContain("Uzun sözleşme uzarsa süre de uzar.");
  });

  it("İşareti kaldır takes back the flag, never the keep, when both stand", async () => {
    const { user } = await inPanel("turns-3");
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn(async () => {}) },
      configurable: true,
    });
    const more = () =>
      within(side()).getAllByRole("button", { name: "Daha fazla" }).at(-1) as HTMLElement;
    await user.click(more());
    await user.click(await screen.findByRole("menuitem", { name: "Sakla" }));
    await user.click(more());
    await user.click(await screen.findByRole("menuitem", { name: "Bilgi eksik" }));
    // A copy after the flag: the last mark is no longer the flag.
    await user.click(
      within(side()).getAllByRole("button", { name: "Kopyala" }).at(-1) as HTMLElement,
    );
    await user.click(more());
    await user.click(await screen.findByRole("menuitem", { name: "İşareti kaldır" }));
    await user.click(more());
    expect(await screen.findByRole("menuitem", { name: "Saklamayı bırak" })).toBeTruthy();
    await user.keyboard("{Escape}");
    await user.click(more());
    expect(await screen.findByRole("menuitem", { name: "Bilgi eksik" })).toBeTruthy();
  });

  it("the proof shows the kind of a source in Turkish, never the stored word", async () => {
    const { user } = await inPanel("turns-3");
    await user.click(within(side()).getAllByRole("button", { name: "Kaynak 1" })[0] as HTMLElement);
    expect(within(side()).getByText("Dosya")).toBeTruthy();
    for (const kind of RECORD_KINDS) {
      expect(within(side()).queryByText(kind)).toBeNull();
    }
    for (const kind of RECORD_KINDS) expect(KIND_WORDS[kind]).toMatch(/\p{Lu}/u);
  });

  it("a flag takes one reason, shows it, and Geri al brings it back", async () => {
    const { user } = await inPanel("turns-3");
    await user.click(
      within(side()).getAllByRole("button", { name: "Daha fazla" }).at(-1) as HTMLElement,
    );
    await user.click(await screen.findByRole("menuitem", { name: "Bilgi eksik" }));
    expect(within(side()).getByText(/İşaretlendi: Bilgi eksik/)).toBeTruthy();
    await user.click(within(side()).getByRole("button", { name: "Geri al" }));
    expect(within(side()).queryByText(/İşaretlendi/)).toBeNull();
  });

  it("arrows move the selected answer", async () => {
    const { user } = await inPanel("turns-3");
    await user.keyboard("{Escape}");
    const turns = () => Array.from(side().querySelectorAll("[data-turn]"));
    expect(turns().map((t) => t.getAttribute("data-selected"))).toEqual(["false", "false", "true"]);
    await user.keyboard("{ArrowUp}");
    expect(turns().map((t) => t.getAttribute("data-selected"))).toEqual(["false", "true", "false"]);
  });
});

describe("the place is kept (acceptance 2 and 3)", () => {
  /** jsdom lays nothing out: give the scroll box a height, as a browser would. */
  function sized() {
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      get: () => 5000,
    });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      get: () => 600,
    });
  }
  const scroller = () => side().querySelector("[data-ask] .overflow-y-auto") as HTMLElement;

  it("scroll up in 30 turns, Esc, `,`: the same place, draft and open folds; focus after Esc is on Sor", async () => {
    sized();
    const { user } = await inPanel("turns-30");
    // The newest 10 are whole, older ones fold to one line.
    expect(side().querySelectorAll("[data-turn]")).toHaveLength(10);
    // Open one fold.
    const folded = within(side()).getByRole("button", { name: /Örnek soru 5:/ });
    await user.click(folded);
    expect(side().querySelectorAll("[data-turn]")).toHaveLength(11);
    // Open the steps of a turn.
    await user.click(
      within(side()).getAllByRole("button", { name: /adımda buldu/ })[0] as HTMLElement,
    );
    expect(within(side()).getByText("Arandı · 40 kaynak tarandı")).toBeTruthy();
    await user.type(field(), "yarım kalan soru");
    // Scroll up.
    scroller().scrollTop = 1234;
    fireEvent.scroll(scroller());
    await user.keyboard("{Escape}{Escape}");
    expect(side().getAttribute("aria-hidden")).toBe("true");
    // Off the Brain pages there is no Sor button (frame round 3): the focus leaves the closed panel.
    expect(side().contains(document.activeElement)).toBe(false);
    // The column's own door on its edge brings it back as it was (`,` opens the Sor window).
    await user.click(screen.getByRole("button", { name: "Yan paneli aç" }));
    expect(side().getAttribute("aria-hidden")).toBe("false");
    expect(scroller().scrollTop).toBe(1234);
    expect((field() as HTMLTextAreaElement).value).toBe("yarım kalan soru");
    expect(within(side()).getByText("Arandı · 40 kaynak tarandı")).toBeTruthy();
    expect(side().querySelectorAll("[data-turn]")).toHaveLength(11);
    expect(document.activeElement).toBe(field());
  });

  it("day dividers show when the turns span days", async () => {
    await inPanel("turns-30");
    expect(within(side()).getAllByText(/^(Bugün|Dün|\d+ (Kasım|Aralık))$/).length).toBeGreaterThan(
      1,
    );
  });

  it("a long conversation loads 50 more with Daha eski 250 soru", async () => {
    const { user } = await inPanel("turns-300");
    await user.click(within(side()).getByRole("button", { name: "Daha eski 250 soru" }));
    expect(within(side()).getByRole("button", { name: "Daha eski 200 soru" })).toBeTruthy();
  });
});

describe("one conversation in two sizes", () => {
  it("Büyüt goes to the Ask page: the same conversation, the rail of questions on the left, no header strip", async () => {
    const { user, router } = await inPanel("turns-3");
    await user.click(within(side()).getByRole("button", { name: "Büyüt" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/sor"));
    expect(side().getAttribute("aria-hidden")).toBe("true");
    const page = screen.getByRole("main");
    expect(within(page).getByRole("region", { name: "Konuşma" })).toBeTruthy();
    const rail = within(page).getByRole("complementary", { name: "Sorular" });
    expect(rail.className).toContain("w-[264px]");
    // "Yeni sohbet" first, the search, the saved ones, then the chats by time, one line each.
    expect(within(rail).getByRole("searchbox", { name: "Geçmişte ara" })).toBeTruthy();
    expect(within(rail).getByRole("button", { name: "Yeni sohbet" })).toBeTruthy();
    const heads = Array.from(rail.querySelectorAll("h2")).map((h) => h.textContent);
    expect(heads).toEqual(["Kaydedilenler", "Bugün", "Dün", "Son 7 gün"]);
    expect(within(rail).getAllByText("Yıllık ciro hedefi", { selector: "button" })).toHaveLength(2);
    // A chat of someone else is not listed, not even as a count line.
    expect(within(rail).queryByText(/soru soruldu/)).toBeNull();
    // The Brain asked, at the rail's foot.
    expect(rail.querySelector("[data-rail-brain]")?.textContent).toContain("Örnek HQ");
    // No header strip: no title bar, no +, no Küçült. The heading is there for the screen reader.
    const region = within(page).getByRole("region", { name: "Konuşma" });
    expect(within(region).queryByRole("button", { name: "Yeni konuşma" })).toBeNull();
    expect(within(region).queryByRole("button", { name: "Küçült" })).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).className).toContain("sr-only");
  });

  it("`g` `s` goes to the Ask page; `,` there moves the cursor into the page's field", async () => {
    const { user, router } = open("/brains?ask=turns-3");
    await headingIs("Beyinler");
    await user.keyboard("gs");
    await waitFor(() => expect(router.state.location.pathname).toBe("/sor"));
    await user.keyboard(",");
    expect(document.activeElement).toBe(field());
    expect(side().getAttribute("aria-hidden")).toBe("true");
  });

  it("the paper opens at the right beside the conversation and the rail stays, for Ayrıntılar too", async () => {
    const { user } = open("/ask?ask=turns-3");
    await screen.findByRole("region", { name: "Konuşma" });
    await user.click(screen.getAllByRole("button", { name: "Kaynak 1" })[0] as HTMLElement);
    expect(side().getAttribute("aria-hidden")).toBe("false");
    expect(within(side()).getByText("Kaynak 1 · kontrol edildi")).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Sorular" })).toBeTruthy();
    // The page has no header strip, so nothing folds the rail away: Ayrıntılar keeps it too.
    await user.click(screen.getAllByRole("button", { name: "Daha fazla" })[0] as HTMLElement);
    await user.click(await screen.findByRole("menuitem", { name: "Ayrıntılar" }));
    expect(screen.getByRole("complementary", { name: "Sorular" })).toBeTruthy();
  });

  it("the rail: the search finds by question text, a click opens a past conversation; Yeni soru starts a new one", async () => {
    const { user } = open("/ask?ask=turns-3");
    const rail = await screen.findByRole("complementary", { name: "Sorular" });
    await user.type(within(rail).getByRole("searchbox"), "iade");
    expect(within(rail).queryByText("Ödeme vadesi kaç gün?")).toBeNull();
    await user.click(within(rail).getByText("Hangi ürünlerde iade var?"));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Hangi ürünlerde iade var?");
    await user.click(within(rail).getByRole("button", { name: "Yeni sohbet" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Konuşma");
  });

  it("on a phone the bar's rail button opens the rail as a drawer and closes it again", async () => {
    const { user } = open("/ask?ask=turns-3");
    const rail = await screen.findByRole("complementary", { name: "Sorular" });
    const button = within(screen.getByRole("banner")).getByRole("button", { name: "Sorular" });
    expect(button.className).toContain("desk:hidden");
    expect(rail.getAttribute("data-open")).toBe("false");
    await user.click(button);
    expect(rail.getAttribute("data-open")).toBe("true");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    // A pick closes it.
    await user.click(within(rail).getByText("Hangi ürünlerde iade var?"));
    expect(rail.getAttribute("data-open")).toBe("false");
    await user.click(button);
    await user.click(button);
    expect(rail.getAttribute("data-open")).toBe("false");
  });

  it("the rail button stands only on the Ask page", async () => {
    open("/brains");
    await headingIs("Beyinler");
    expect(
      within(screen.getByRole("banner")).queryByRole("button", { name: "Sorular" }),
    ).toBeNull();
  });
});

describe("the Brain asks back (acceptance 7)", () => {
  // The tap route (POST .../answers/:id/pick) exists on this base, but recorded ids are not in
  // the database, so in this task a tap changes local state only. This test says so.
  it("renders its text and its choices as taps (one per choice and hepsi); a tap shows as chosen, the others go quiet", async () => {
    const { user, fetch } = await inPanel("ask-back");
    const group = within(side()).getByRole("group", { name: "Hangi şirketin sözleşmesi?" });
    expect(within(group).getAllByRole("button")).toHaveLength(4);
    expect(within(group).getByRole("button", { name: /hepsi/ })).toBeTruthy();
    expect(
      within(group)
        .getAllByRole("button")
        .every((b) => b.getAttribute("aria-pressed") === "false"),
    ).toBe(true);
    await user.click(within(group).getByRole("button", { name: /Örnek Tekstil Pazarlama/ }));
    expect(
      within(group)
        .getByRole("button", { name: /Örnek Tekstil Pazarlama/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    for (const other of [/Örnek Tekstil A.Ş./, /Örnek Tekstil Lojistik/, /hepsi/]) {
      const b = within(group).getByRole("button", { name: other });
      expect(b.getAttribute("aria-pressed")).toBe("false");
      expect(b.className).toContain("text-grey-5");
    }
    // Local state only: nothing was sent to the access service.
    expect(fetch.mock.calls.some(([path]) => String(path).includes("/pick"))).toBe(false);
    // A second tap is not taken.
    await user.click(within(group).getByRole("button", { name: /hepsi/ }));
    expect(within(group).getByRole("button", { name: /hepsi/ }).getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("after a tap (recorded): the chosen one stands, the others are quiet", async () => {
    await inPanel("ask-back-tapped");
    const group = within(side()).getByRole("group", { name: "Hangi şirketin sözleşmesi?" });
    const pressed = within(group)
      .getAllByRole("button")
      .filter((b) => b.getAttribute("aria-pressed") === "true");
    expect(pressed.map((b) => b.textContent)).toEqual(["Örnek Tekstil Pazarlama"]);
  });
});

describe("the look (acceptance 6)", () => {
  const dir = import.meta.dirname;
  // Every file under ask/, in subfolders too.
  const sources = readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !f.includes("test"))
    .map((f) => [f, readFileSync(join(dir, f), "utf8")] as const);

  it("has no radius, no shadow, no gradient, no colour but the tokens, no inline style", () => {
    for (const [file, text] of sources) {
      const code = text
        .split("\n")
        .filter((line) => !line.trim().startsWith("//"))
        .join("\n");
      expect(code, file).not.toMatch(
        /(?<![\w-])rounded|(?<![\w-])shadow|gradient|\bstyle=|#[0-9a-fA-F]{3,8}\b|rgba?\(/,
      );
    }
  });

  it("uses yellow in two places only: the working sign's moving point and Sor's send button while it holds text (a finished answer carries none)", () => {
    const hits = sources.flatMap(([file, text]) =>
      text
        .split("\n")
        .flatMap((line) =>
          /(?<![\w-])(bg|text|border|fill|outline)-yellow/.test(line) ? [file] : [],
        ),
    );
    expect(hits.sort()).toEqual(["Sor.tsx", "Working.tsx"]);
  });
});

describe("a production build asks the access service (batch 3b)", () => {
  const BRAIN = "/api/brains/ornek-hq";
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const QUESTION = "Örnek Yapı teminat tutarı nedir?";
  const SENTENCE = "Örnek Yapı teminat tutarı 2.500.000 TL olarak belirlendi.";
  const answer = (state: "working" | "ready") => ({
    answer: {
      id: id(2),
      task_id: id(1),
      conversation_id: id(3),
      turn: 1,
      question: QUESTION,
      asked_by: { id: id(9), name: "Örnek Kişi" },
      asked_at: "2026-12-03T09:00:00.000Z",
      state,
      known: state === "ready" ? [{ n: 0, sentence: SENTENCE, facts: [id(5)], sources: [1] }] : [],
      thinking: [],
      unchecked: [],
      found: true,
      sources:
        state === "ready"
          ? [
              {
                n: 1,
                record_id: id(6),
                passage_id: id(7),
                title: "Örnek teminat notu",
                kind: "note",
                quote: SENTENCE,
              },
            ]
          : [],
      ms_total: state === "ready" ? 4200 : null,
      oldest_fact: null,
      level: 2,
      seen: 3,
      used: 1,
      searched: null,
      cost_usd: 0.01,
      from_kept: false,
      kept: null,
      changed_at: null,
      flags: [],
      ask_back: null,
    },
  });
  const step = (n: number, verb: string) => ({
    n,
    verb,
    target: "question",
    state: "ok",
    model: null,
    ms: 10,
    cost_usd: 0,
    error: null,
    at: "2026-12-03T09:00:01.000Z",
  });
  /** GET turns?limit=1 for conversation 3: its newest turn, in this state. */
  const newestIs = (state: string) =>
    [
      200,
      {
        conversation: {
          id: id(3),
          day: "2026-12-03",
          started_at: "2026-12-03T09:00:00.000Z",
          last_at: "2026-12-03T09:00:00.000Z",
          turns: 1,
          title: QUESTION,
          mine: true,
        },
        turns: [
          {
            answer_id: id(2),
            conversation_id: id(3),
            turn: 1,
            question: QUESTION,
            asked_at: "2026-12-03T09:00:00.000Z",
            state,
            known: 0,
            thinking: 0,
            kept: false,
            flagged: false,
            changed: false,
            asked_back: false,
          },
        ],
        older: 0,
      },
    ] as const;
  const live = {
    ...signedIn,
    [`GET ${BRAIN}/conversations`]: [200, { conversations: [], next: null, total: 0 }],
    [`GET ${BRAIN}/starters`]: [
      200,
      {
        starters: [
          {
            text: "Örnek Yapı hakkında ne biliyoruz?",
            from: "most_checked",
            ref: { kind: "thing", id: id(8) },
          },
        ],
        empty: false,
      },
    ],
  } as const;

  afterEach(() => {
    vi.unstubAllEnvs();
    pace.pollMs = 1000;
    pollLimit.ms = POLL_LIMIT_MS;
    pace.pauseMs = 30_000;
  });

  it("sends the question to POST ask, follows the answer and its steps, and shows it with its sources", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    let reads = 0;
    const app = open("/ask", {
      ...live,
      [`POST ${BRAIN}/ask`]: [
        202,
        { task_id: id(1), answer_id: id(2), conversation_id: id(3), turn: 1 },
      ],
      [`GET ${BRAIN}/tasks/${id(1)}/steps?after=0`]: [
        200,
        { state: "running", steps: [step(1, "asked")] },
      ],
      [`GET ${BRAIN}/tasks/${id(1)}/steps?after=1`]: [
        200,
        { state: "done", steps: [step(2, "sent")] },
      ],
      [`GET ${BRAIN}/tasks/${id(1)}/steps?after=2`]: [200, { state: "done", steps: [] }],
      [`GET ${BRAIN}/answers/${id(2)}`]: () => {
        reads += 1;
        return new Response(JSON.stringify(answer(reads < 2 ? "working" : "ready")), {
          status: 200,
        });
      },
      [`GET ${BRAIN}/conversations/${id(3)}/turns`]: [
        200,
        {
          conversation: {
            id: id(3),
            day: "2026-12-03",
            started_at: "2026-12-03T09:00:00.000Z",
            last_at: "2026-12-03T09:00:00.000Z",
            turns: 1,
            title: QUESTION,
            mine: true,
          },
          turns: [],
          older: 0,
        },
      ],
    });
    // The starters come from GET starters, not from a recording.
    await screen.findByText("Örnek Yapı hakkında ne biliyoruz?");
    expect(screen.queryByText(/Soru sorma şimdilik bekliyor/)).toBeNull();
    await app.user.type(field(), `${QUESTION}{Enter}`);
    await waitFor(() => expect(app.count(`POST ${BRAIN}/ask`)).toBe(1));
    expect(app.calls.find((c) => c.call === `POST ${BRAIN}/ask`)?.body).toEqual({
      question: QUESTION,
    });
    // The answer and its source row, under it.
    expect((await screen.findAllByText(SENTENCE)).length).toBeGreaterThan(0);
    await app.user.click(
      (await screen.findAllByRole("button", { name: /^\d+ kaynak, \d+ belge$/ })).at(
        -1,
      ) as HTMLElement,
    );
    expect((await screen.findAllByText("Örnek teminat notu")).length).toBeGreaterThan(0);
    expect(reads).toBeGreaterThanOrEqual(2);
    expect(app.count(`GET ${BRAIN}/tasks/${id(1)}/steps?after=0`)).toBe(1);
    expect((field() as HTMLTextAreaElement).value).toBe("");
    // Polling stopped once the answer was ready.
    const after = reads;
    await new Promise((done) => setTimeout(done, 40));
    expect(reads).toBe(after);
    // Nothing recorded.
    expect(screen.queryByText(/Sözleşme 31 Mart/)).toBeNull();
  });

  it("the question goes to the Brain picked in the field; the rail shows its count line", async () => {
    vi.stubEnv("DEV", false);
    const OTHER = "/api/brains/ornek-danismanlik";
    const app = open("/ask", {
      ...live,
      [`GET ${BRAIN}/counts`]: [200, { facts: 3512, checked: 1240, in_clash: 0, latest_at: null }],
      [`GET ${OTHER}/conversations`]: [200, { conversations: [], next: null, total: 0 }],
      [`GET ${OTHER}/starters`]: [200, { starters: [], empty: false }],
      [`GET ${OTHER}/counts`]: [200, { facts: 11, checked: 4, in_clash: 0, latest_at: null }],
      [`POST ${OTHER}/ask`]: [503, { error: "model_down" }],
    });
    const rail = await screen.findByRole("complementary", { name: "Sorular" });
    await within(rail).findByText("3.512 bilgi · 1.240 doğrulanmış");
    await app.user.click(await screen.findByRole("button", { name: "Beyin: Örnek HQ" }));
    await app.user.click(
      (await screen.findAllByRole("menuitemradio")).find((i) =>
        i.textContent?.includes("Örnek Danışmanlık"),
      ) as HTMLElement,
    );
    await within(rail).findByText("11 bilgi · 4 doğrulanmış");
    await app.user.type(field(), "bir soru{Enter}");
    await waitFor(() => expect(app.count(`POST ${OTHER}/ask`)).toBe(1));
    expect(app.count(`POST ${BRAIN}/ask`)).toBe(0);
  });

  it("a 503 model_down pauses asking (state 6), and the typed text stays", async () => {
    vi.stubEnv("DEV", false);
    const app = open("/ask", { ...live, [`POST ${BRAIN}/ask`]: [503, { error: "model_down" }] });
    await screen.findByText("Örnek Yapı hakkında ne biliyoruz?");
    await app.user.type(field(), "bir soru{Enter}");
    await screen.findByText(/Soru sorma şimdilik bekliyor/);
    expect((field() as HTMLTextAreaElement).value).toBe("bir soru");
    expect(send().getAttribute("aria-disabled")).toBe("true");
  });

  it("a 429 budget_reached pauses asking (state 7), and the pause lifts so the next send tries again", async () => {
    vi.stubEnv("DEV", false);
    // The pause's own timer is caught and run by the test, not left to the clock: a pause of a
    // few real milliseconds could lift on a busy machine before the paused screen was read.
    pace.pauseMs = 3_600_000;
    const lifts: (() => void)[] = [];
    const realSetTimeout = globalThis.setTimeout;
    const clock = vi.spyOn(globalThis, "setTimeout").mockImplementation(((
      run: () => void,
      ms?: number,
      ...rest: unknown[]
    ) => {
      if (ms === pace.pauseMs) lifts.push(run);
      return realSetTimeout(run, ms, ...rest);
    }) as typeof setTimeout);
    try {
      const app = open("/ask", {
        ...live,
        [`POST ${BRAIN}/ask`]: [429, { error: "budget_reached" }],
      });
      await screen.findByText("Örnek Yapı hakkında ne biliyoruz?");
      await app.user.type(field(), "bir soru{Enter}");
      await screen.findByText(/Bu ayın bütçesi doldu/);
      expect((field() as HTMLTextAreaElement).value).toBe("bir soru");
      expect(send().getAttribute("aria-disabled")).toBe("true");
      // One pause timer, of pace.pauseMs; until it runs the screen stays paused.
      await waitFor(() => expect(lifts).toHaveLength(1));
      await new Promise((done) => realSetTimeout(done, 40));
      expect(send().getAttribute("aria-disabled")).toBe("true");
      expect(screen.getByText(/Bu ayın bütçesi doldu/)).toBeTruthy();
      act(() => lifts[0]?.());
      await waitFor(() => expect(send().getAttribute("aria-disabled")).toBe("false"));
      expect(screen.queryByText(/Bu ayın bütçesi doldu/)).toBeNull();
      await app.user.click(send());
      await waitFor(() => expect(app.count(`POST ${BRAIN}/ask`)).toBe(2));
    } finally {
      clock.mockRestore();
    }
  });

  it("a paused screen asks again when the window comes back into focus", async () => {
    vi.stubEnv("DEV", false);
    const app = open("/ask", { ...live, [`POST ${BRAIN}/ask`]: [503, { error: "model_down" }] });
    await screen.findByText("Örnek Yapı hakkında ne biliyoruz?");
    await app.user.type(field(), "bir soru{Enter}");
    await screen.findByText(/Soru sorma şimdilik bekliyor/);
    fireEvent.focus(window);
    await waitFor(() => expect(send().getAttribute("aria-disabled")).toBe("false"));
  });

  it("Tekrar dene after a wait runs out follows the same task: no second paid ask while it lives", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    pollLimit.ms = 30;
    const app = open("/ask", {
      ...live,
      [`POST ${BRAIN}/ask`]: [
        202,
        { task_id: id(1), answer_id: id(2), conversation_id: id(3), turn: 1 },
      ],
      [`GET ${BRAIN}/tasks/${id(1)}/steps?after=0`]: [200, { state: "queued", steps: [] }],
      [`GET ${BRAIN}/answers/${id(2)}`]: [200, answer("working")],
    });
    await screen.findByText("Örnek Yapı hakkında ne biliyoruz?");
    await app.user.type(field(), `${QUESTION}{Enter}`);
    const again = await screen.findByRole("button", { name: "Tekrar dene" });
    const asked = app.count(`GET ${BRAIN}/answers/${id(2)}`);
    pollLimit.ms = 60_000;
    await app.user.click(again);
    // It asks for the same answer again, and never posts the question a second time.
    await waitFor(() => expect(app.count(`GET ${BRAIN}/answers/${id(2)}`)).toBeGreaterThan(asked));
    expect(screen.queryByRole("button", { name: "Tekrar dene" })).toBeNull();
    app.replies[`GET ${BRAIN}/answers/${id(2)}`] = [200, answer("ready")];
    await screen.findAllByText(SENTENCE);
    expect(app.count(`POST ${BRAIN}/ask`)).toBe(1);
  });

  it("a new question while the first task still lives after its wait ran out: no second paid ask, a plain sentence, the text stays", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    pollLimit.ms = 30;
    const app = open("/ask", {
      ...live,
      [`POST ${BRAIN}/ask`]: [
        202,
        { task_id: id(1), answer_id: id(2), conversation_id: id(3), turn: 1 },
      ],
      [`GET ${BRAIN}/tasks/${id(1)}/steps?after=0`]: [200, { state: "queued", steps: [] }],
      [`GET ${BRAIN}/answers/${id(2)}`]: [200, answer("working")],
    });
    await screen.findByText("Örnek Yapı hakkında ne biliyoruz?");
    await app.user.type(field(), `${QUESTION}{Enter}`);
    await screen.findByRole("button", { name: "Tekrar dene" });
    pollLimit.ms = 60_000;
    await app.user.type(field(), "ikinci soru{Enter}");
    // The money proof: the second question is not posted while the first task lives.
    await new Promise((done) => setTimeout(done, 50));
    expect(app.count(`POST ${BRAIN}/ask`)).toBe(1);
    await screen.findByText("Önceki soru hâlâ cevaplanıyor. Yazdığınız burada duruyor.");
    expect((field() as HTMLTextAreaElement).value).toBe("ikinci soru");
    expect(app.count(`POST ${BRAIN}/ask`)).toBe(1);
    // The first task ends: the sentence goes, and only now the new question may be asked.
    app.replies[`GET ${BRAIN}/answers/${id(2)}`] = [200, answer("ready")];
    app.replies[`GET ${BRAIN}/conversations/${id(3)}/turns?limit=1`] = newestIs("ready");
    await screen.findAllByText(SENTENCE);
    await waitFor(() => expect(screen.queryByText(/Önceki soru hâlâ cevaplanıyor/)).toBeNull());
    expect(app.count(`POST ${BRAIN}/ask`)).toBe(1);
    await app.user.type(field(), "{Enter}");
    await waitFor(() => expect(app.count(`POST ${BRAIN}/ask`)).toBe(2));
  });

  it.each([
    [401, "not_signed_in", "Oturumun süresi doldu. Yeniden giriş yapın."],
    [403, "not_allowed", "Bu Beyin'de bu cevabı görme izniniz yok."],
    [404, "not_found", "Bu cevap artık yok."],
  ])(
    "a %i while following an answer ends the turn with a plain line and frees the field",
    async (status, error, line) => {
      vi.stubEnv("DEV", false);
      pace.pollMs = 5;
      const app = open("/ask", {
        ...live,
        [`POST ${BRAIN}/ask`]: [
          202,
          { task_id: id(1), answer_id: id(2), conversation_id: id(3), turn: 1 },
        ],
        [`GET ${BRAIN}/tasks/${id(1)}/steps?after=0`]: [200, { state: "running", steps: [] }],
        [`GET ${BRAIN}/answers/${id(2)}`]: [status, { error }],
      });
      await screen.findByText("Örnek Yapı hakkında ne biliyoruz?");
      await app.user.type(field(), `${QUESTION}{Enter}`);
      await screen.findByText(line);
      expect(screen.queryByRole("button", { name: "Tekrar dene" })).toBeNull();
      await app.user.type(field(), "yeni soru");
      await waitFor(() => expect(send().getAttribute("aria-disabled")).toBe("false"));
    },
  );

  it("a conversation opened from the history while its task still runs: a new question is not posted until it ends", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    const past = {
      id: id(3),
      day: "2026-12-03",
      started_at: "2026-12-03T09:00:00.000Z",
      last_at: "2026-12-03T09:00:00.000Z",
      turns: 1,
      title: QUESTION,
      mine: true,
    };
    const turnLine = {
      answer_id: id(2),
      conversation_id: id(3),
      turn: 1,
      question: QUESTION,
      asked_at: "2026-12-03T09:00:00.000Z",
      state: "working",
      known: 0,
      thinking: 0,
      kept: false,
      flagged: false,
      changed: false,
      asked_back: false,
    };
    const turnsReply = { conversation: past, turns: [turnLine], older: 0 };
    const app = open("/ask", {
      ...live,
      [`GET ${BRAIN}/conversations`]: [200, { conversations: [past], next: null, total: 1 }],
      [`GET ${BRAIN}/conversations/${id(3)}/turns`]: [200, turnsReply],
      [`GET ${BRAIN}/conversations/${id(3)}/turns?limit=1`]: [200, turnsReply],
      [`POST ${BRAIN}/ask`]: [
        202,
        { task_id: id(4), answer_id: id(5), conversation_id: id(3), turn: 2 },
      ],
      [`GET ${BRAIN}/tasks/${id(1)}/steps?after=0`]: [200, { state: "running", steps: [] }],
      [`GET ${BRAIN}/answers/${id(2)}`]: [200, answer("working")],
    });
    const history = await screen.findByRole("complementary", { name: "Sorular" });
    await app.user.click(await within(history).findByText(QUESTION));
    await app.user.type(field(), "ikinci soru{Enter}");
    // The money proof: the conversation's task still runs, so nothing is posted.
    await new Promise((done) => setTimeout(done, 50));
    expect(app.count(`POST ${BRAIN}/ask`)).toBe(0);
    await screen.findByText("Önceki soru hâlâ cevaplanıyor. Yazdığınız burada duruyor.");
    expect((field() as HTMLTextAreaElement).value).toBe("ikinci soru");
    // It ends: now the question goes, once.
    app.replies[`GET ${BRAIN}/answers/${id(2)}`] = [200, answer("ready")];
    app.replies[`GET ${BRAIN}/conversations/${id(3)}/turns?limit=1`] = [
      200,
      { ...turnsReply, turns: [{ ...turnLine, state: "ready" }] },
    ];
    await screen.findAllByText(SENTENCE);
    await waitFor(() => expect(send().getAttribute("aria-disabled")).toBe("false"));
    await app.user.type(field(), "{Enter}");
    await waitFor(() => expect(app.count(`POST ${BRAIN}/ask`)).toBe(1));
  });

  it("a task that ended failed may be asked again: Yeniden dene posts a new ask", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    const failed = answer("working");
    const app = open("/ask", {
      ...live,
      [`POST ${BRAIN}/ask`]: [
        202,
        { task_id: id(1), answer_id: id(2), conversation_id: id(3), turn: 1 },
      ],
      [`GET ${BRAIN}/tasks/${id(1)}/steps?after=0`]: [200, { state: "failed", steps: [] }],
      [`GET ${BRAIN}/answers/${id(2)}`]: [200, { answer: { ...failed.answer, state: "failed" } }],
      [`GET ${BRAIN}/conversations/${id(3)}/turns?limit=1`]: newestIs("failed"),
    });
    await screen.findByText("Örnek Yapı hakkında ne biliyoruz?");
    await app.user.type(field(), `${QUESTION}{Enter}`);
    await app.user.click(await screen.findByRole("button", { name: "Yeniden dene" }));
    await waitFor(() => expect(app.count(`POST ${BRAIN}/ask`)).toBe(2));
  });
});

describe("a tap on a question back follows the next turn (A3)", () => {
  const BRAIN = "/api/brains/ornek-hq";
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  // The question back is the recorded one (recordings.ts "ask-back"). Nothing here is a real answer.
  const back = (() => {
    const found = Object.values(recording("ask-back").turns)[0]?.at(-1)?.answer;
    if (found === undefined || found.ask_back === null)
      throw new Error("no recorded question back");
    return found;
  })();
  const CONV = back.conversation_id;
  const SENTENCE = "Örnek Tekstil Pazarlama sözleşmesi 31 Mart 2027 tarihinde bitiyor.";
  const NEXT: typeof back = {
    ...back,
    id: id(21),
    task_id: id(20),
    turn: (back.turn ?? 1) + 1,
    state: "ready",
    ask_back: null,
    found: true,
    used: 1,
    known: [{ n: 0, sentence: SENTENCE, facts: [id(5)], sources: [1] }],
    sources: [
      {
        n: 1,
        record_id: id(6),
        passage_id: id(7),
        title: "Örnek sözleşme notu",
        kind: "note",
        quote: SENTENCE,
      },
    ],
  };
  const picked = (n: number) => ({
    ask_back: {
      ...back.ask_back,
      picked: n,
      picked_at: "2026-12-03T09:33:00.000Z",
      open: false,
    },
  });
  const line = (answer: typeof back) => ({
    answer_id: answer.id,
    conversation_id: CONV,
    turn: answer.turn,
    question: answer.question,
    asked_at: "2026-12-03T09:32:00.000Z",
    state: answer.state,
    known: 0,
    thinking: 0,
    kept: false,
    flagged: false,
    changed: false,
    asked_back: answer.ask_back !== null,
  });
  const conversation = {
    id: CONV,
    day: "2026-12-03",
    started_at: "2026-12-03T09:00:00.000Z",
    last_at: "2026-12-03T09:32:00.000Z",
    turns: 2,
    title: back.question,
    mine: true,
  };
  /** The screen asks once (POST ask) and gets the recorded question back as the answer. */
  const asked = {
    ...signedIn,
    [`GET ${BRAIN}/conversations`]: [200, { conversations: [], next: null, total: 0 }],
    [`GET ${BRAIN}/starters`]: [200, { starters: [], empty: false }],
    [`POST ${BRAIN}/ask`]: [
      202,
      { task_id: back.task_id, answer_id: back.id, conversation_id: CONV, turn: back.turn },
    ],
    [`GET ${BRAIN}/tasks/${back.task_id}/steps?after=0`]: [200, { state: "done", steps: [] }],
    [`GET ${BRAIN}/answers/${back.id}`]: [200, { answer: back }],
    [`GET ${BRAIN}/conversations/${CONV}/turns`]: [200, { conversation, turns: [], older: 0 }],
  } as const;

  afterEach(() => {
    vi.unstubAllEnvs();
    pace.pollMs = 1000;
    tapLimit.ms = TAP_LIMIT_MS;
  });

  const group = () => screen.findByRole("group", { name: "Hangi şirketin sözleşmesi?" });

  it("a tap sends POST pick once (also on a double click), polls the turns until the next turn comes, and shows its answer", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    let looks = 0;
    const app = open("/ask", {
      ...asked,
      [`POST ${BRAIN}/answers/${back.id}/pick`]: [200, picked(2)],
      [`GET ${BRAIN}/conversations/${CONV}/turns?limit=1`]: () => {
        looks += 1;
        const newest = looks < 3 ? back : NEXT;
        return new Response(JSON.stringify({ conversation, turns: [line(newest)], older: 0 }), {
          status: 200,
        });
      },
      [`GET ${BRAIN}/answers/${NEXT.id}`]: [200, { answer: NEXT }],
      [`GET ${BRAIN}/tasks/${NEXT.task_id}/steps?after=0`]: [200, { state: "done", steps: [] }],
    });
    await screen.findByRole("textbox", { name: "Beyin'e sor" });
    await app.user.type(
      screen.getByRole("textbox", { name: "Beyin'e sor" }),
      `${back.question}{Enter}`,
    );
    const choices = await group();
    const tap = within(choices).getByRole("button", { name: /Örnek Tekstil Pazarlama/ });
    await app.user.dblClick(tap);
    expect((await screen.findAllByText(SENTENCE)).length).toBeGreaterThan(0);
    expect(app.count(`POST ${BRAIN}/answers/${back.id}/pick`)).toBe(1);
    expect(app.calls.find((c) => c.call.includes("/pick"))?.body).toEqual({ n: 2 });
    expect(looks).toBeGreaterThanOrEqual(3);
    // The tap stands on the question back.
    expect(
      within(await group())
        .getByRole("button", { name: /Örnek Tekstil Pazarlama/ })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    // Polling for turns stopped once the turn came.
    const after = looks;
    await new Promise((done) => setTimeout(done, 40));
    expect(looks).toBe(after);
  });

  it("hepsi sends n: 0", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    const app = open("/ask", {
      ...asked,
      [`POST ${BRAIN}/answers/${back.id}/pick`]: [200, picked(0)],
      [`GET ${BRAIN}/conversations/${CONV}/turns?limit=1`]: [
        200,
        { conversation, turns: [line(NEXT)], older: 0 },
      ],
      [`GET ${BRAIN}/answers/${NEXT.id}`]: [200, { answer: NEXT }],
    });
    await screen.findByRole("textbox", { name: "Beyin'e sor" });
    await app.user.type(
      screen.getByRole("textbox", { name: "Beyin'e sor" }),
      `${back.question}{Enter}`,
    );
    await app.user.click(within(await group()).getByRole("button", { name: /hepsi/ }));
    expect((await screen.findAllByText(SENTENCE)).length).toBeGreaterThan(0);
    expect(app.calls.find((c) => c.call.includes("/pick"))?.body).toEqual({ n: 0 });
  });

  it("409 already_tapped reads the turn again and follows the next turn", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    const app = open("/ask", {
      ...asked,
      [`POST ${BRAIN}/answers/${back.id}/pick`]: [409, { error: "already_tapped" }],
      [`GET ${BRAIN}/conversations/${CONV}/turns?limit=1`]: [
        200,
        { conversation, turns: [line(NEXT)], older: 0 },
      ],
      [`GET ${BRAIN}/answers/${NEXT.id}`]: [200, { answer: NEXT }],
    });
    await screen.findByRole("textbox", { name: "Beyin'e sor" });
    await app.user.type(
      screen.getByRole("textbox", { name: "Beyin'e sor" }),
      `${back.question}{Enter}`,
    );
    await app.user.click(within(await group()).getByRole("button", { name: /hepsi/ }));
    expect((await screen.findAllByText(SENTENCE)).length).toBeGreaterThan(0);
    expect(app.count(`POST ${BRAIN}/answers/${back.id}/pick`)).toBe(1);
  });

  it("no next turn comes (the switch is off): the wait ends with Tekrar dene, which asks the same question in the same conversation", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    tapLimit.ms = 30;
    const app = open("/ask", {
      ...asked,
      [`POST ${BRAIN}/answers/${back.id}/pick`]: [200, picked(1)],
      [`GET ${BRAIN}/conversations/${CONV}/turns?limit=1`]: [
        200,
        { conversation, turns: [line(back)], older: 0 },
      ],
    });
    await screen.findByRole("textbox", { name: "Beyin'e sor" });
    await app.user.type(
      screen.getByRole("textbox", { name: "Beyin'e sor" }),
      `${back.question}{Enter}`,
    );
    await app.user.click(within(await group()).getByRole("button", { name: /Örnek Tekstil A.Ş./ }));
    await app.user.click(await screen.findByRole("button", { name: "Tekrar dene" }));
    await waitFor(() => expect(app.count(`POST ${BRAIN}/ask`)).toBe(2));
    const second = app.calls.filter((c) => c.call === `POST ${BRAIN}/ask`)[1]?.body;
    expect(second).toEqual({ question: back.question, conversation_id: CONV });
  });

  it("Tekrar dene after a tap looks for the engine's next turn first: when it came, it is followed and nothing is paid twice", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    tapLimit.ms = 30;
    const app = open("/ask", {
      ...asked,
      [`POST ${BRAIN}/answers/${back.id}/pick`]: [200, picked(1)],
      [`GET ${BRAIN}/conversations/${CONV}/turns?limit=1`]: [
        200,
        { conversation, turns: [line(back)], older: 0 },
      ],
    });
    await screen.findByRole("textbox", { name: "Beyin'e sor" });
    await app.user.type(
      screen.getByRole("textbox", { name: "Beyin'e sor" }),
      `${back.question}{Enter}`,
    );
    await app.user.click(within(await group()).getByRole("button", { name: /Örnek Tekstil A.Ş./ }));
    const again = await screen.findByRole("button", { name: "Tekrar dene" });
    // The engine's next turn was queued late (the local loop's round), after the wait ran out.
    app.replies[`GET ${BRAIN}/conversations/${CONV}/turns?limit=1`] = [
      200,
      { conversation, turns: [line(NEXT)], older: 0 },
    ];
    app.replies[`GET ${BRAIN}/answers/${NEXT.id}`] = [200, { answer: NEXT }];
    app.replies[`GET ${BRAIN}/tasks/${NEXT.task_id}/steps?after=0`] = [
      200,
      { state: "done", steps: [] },
    ];
    await app.user.click(again);
    // The money proof: no second ask while the tapped next turn may be queued.
    await new Promise((done) => setTimeout(done, 50));
    expect(app.count(`POST ${BRAIN}/ask`)).toBe(1);
    expect((await screen.findAllByText(SENTENCE)).length).toBeGreaterThan(0);
  });

  it("Tekrar dene after a tap, the next turn still working: it is followed until it ends, and nothing is paid twice", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    tapLimit.ms = 30;
    const app = open("/ask", {
      ...asked,
      [`POST ${BRAIN}/answers/${back.id}/pick`]: [200, picked(1)],
      [`GET ${BRAIN}/conversations/${CONV}/turns?limit=1`]: [
        200,
        { conversation, turns: [line(back)], older: 0 },
      ],
    });
    await screen.findByRole("textbox", { name: "Beyin'e sor" });
    await app.user.type(
      screen.getByRole("textbox", { name: "Beyin'e sor" }),
      `${back.question}{Enter}`,
    );
    await app.user.click(within(await group()).getByRole("button", { name: /Örnek Tekstil A.Ş./ }));
    const again = await screen.findByRole("button", { name: "Tekrar dene" });
    const running = { ...NEXT, state: "working" as const, known: [], sources: [] };
    app.replies[`GET ${BRAIN}/conversations/${CONV}/turns?limit=1`] = [
      200,
      { conversation, turns: [line(running)], older: 0 },
    ];
    app.replies[`GET ${BRAIN}/answers/${NEXT.id}`] = [200, { answer: running }];
    app.replies[`GET ${BRAIN}/tasks/${NEXT.task_id}/steps?after=0`] = [
      200,
      { state: "running", steps: [] },
    ];
    await app.user.click(again);
    await waitFor(() => expect(app.count(`GET ${BRAIN}/answers/${NEXT.id}`)).toBeGreaterThan(2));
    expect(app.count(`POST ${BRAIN}/ask`)).toBe(1);
    expect(screen.queryByRole("button", { name: "Tekrar dene" })).toBeNull();
    app.replies[`GET ${BRAIN}/answers/${NEXT.id}`] = [200, { answer: NEXT }];
    expect((await screen.findAllByText(SENTENCE)).length).toBeGreaterThan(0);
    expect(app.count(`POST ${BRAIN}/ask`)).toBe(1);
  });

  it("Tekrar dene after a tap when the look fails (no network): a plain line, nothing posted, no 'still working'", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    tapLimit.ms = 30;
    const app = open("/ask", {
      ...asked,
      [`POST ${BRAIN}/answers/${back.id}/pick`]: [200, picked(1)],
      [`GET ${BRAIN}/conversations/${CONV}/turns?limit=1`]: [
        200,
        { conversation, turns: [line(back)], older: 0 },
      ],
    });
    await screen.findByRole("textbox", { name: "Beyin'e sor" });
    await app.user.type(
      screen.getByRole("textbox", { name: "Beyin'e sor" }),
      `${back.question}{Enter}`,
    );
    await app.user.click(within(await group()).getByRole("button", { name: /Örnek Tekstil A.Ş./ }));
    const again = await screen.findByRole("button", { name: "Tekrar dene" });
    app.replies[`GET ${BRAIN}/conversations/${CONV}/turns?limit=1`] = () =>
      Promise.reject(new TypeError("Failed to fetch"));
    await app.user.click(again);
    await screen.findByText(
      "Önceki soruya bakılamadı. Yazdığınız burada duruyor, yeniden deneyin.",
    );
    expect(screen.queryByText(/Önceki soru hâlâ cevaplanıyor/)).toBeNull();
    expect(app.count(`POST ${BRAIN}/ask`)).toBe(1);
  });

  it("a poll that is refused (not_signed_in) ends the wait with a plain line, and asking is not blocked", async () => {
    vi.stubEnv("DEV", false);
    pace.pollMs = 5;
    const app = open("/ask", {
      ...asked,
      [`POST ${BRAIN}/answers/${back.id}/pick`]: [200, picked(1)],
      [`GET ${BRAIN}/conversations/${CONV}/turns?limit=1`]: [401, { error: "not_signed_in" }],
    });
    await screen.findByRole("textbox", { name: "Beyin'e sor" });
    await app.user.type(
      screen.getByRole("textbox", { name: "Beyin'e sor" }),
      `${back.question}{Enter}`,
    );
    await app.user.click(within(await group()).getByRole("button", { name: /Örnek Tekstil A.Ş./ }));
    expect(await screen.findByText("Oturumun süresi doldu. Yeniden giriş yapın.")).toBeTruthy();
    expect(
      (screen.getByRole("textbox", { name: "Beyin'e sor" }) as HTMLTextAreaElement).disabled,
    ).toBe(false);
  });
});
