// Task C3a: a real answer reads clean. The 3b smoke's a2 and a3 answers, rebuilt from their
// screenshots (recordings.ts), are the proof. No engine, no model.

import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { headingIs, open } from "../test/open.js";
import { asSentence, isLifted, looksLikeCode, plain, yorumLines } from "./clean.js";
import { copyText, parts, stepText } from "./format.js";
import { smokeA2, smokeA3 } from "./recordings.js";

describe("one line of Yorum", () => {
  it("loses its markdown and its bullet", () => {
    expect(plain("Örnek Ajans ile kurulum süresi **12 hafta**.")).toBe(
      "Örnek Ajans ile kurulum süresi 12 hafta.",
    );
    expect(plain("- Bir `kod` ve *eğik* söz.")).toBe("Bir kod ve eğik söz.");
    expect(plain("## Başlık")).toBe("Başlık");
  });

  it("is dropped when it is empty, a bare bullet, a heading or a half sentence", () => {
    for (const line of [
      "",
      "-",
      "- ",
      "**Haftalara göre süreç**",
      "Örnek'e verilen belgede de süre",
    ])
      expect(asSentence(line)).toBeNull();
    // The other half of a sentence cut around a citation starts in lower case.
    expect(asSentence("diye geçer.")).toBeNull();
  });

  it("keeps a whole clause that led into a quote, ending it with a period", () => {
    expect(asSentence("- Müşteriye gün değil hafta verilir:")).toBe(
      "Müşteriye gün değil hafta verilir.",
    );
  });

  it("is never code or YAML", () => {
    expect(looksLikeCode("handshake: {A: 1, B: 3} # month of the handshake")).toBe(true);
    expect(looksLikeCode("Doğrulanamadı: Süre 12 hafta.")).toBe(false);
    expect(
      asSentence("handshake: {A: 1, B: 3} # month of the handshake, 0 = December 2026."),
    ).toBeNull();
  });

  it("is not text lifted from a source", () => {
    const quote = "El sıkıştığımız gün 0. gündür. Sonra hukuk adımı gelir.";
    expect(isLifted("El sıkıştığımız gün 0. gündür.", [quote])).toBe(true);
    expect(isLifted("Kurulum el sıkışmadan sonra başlar.", [quote])).toBe(false);
  });

  it("a cited sentence with no fact stays, also when it repeats its quote (a1: the price)", () => {
    expect(
      yorumLines(["Kanıt ücreti 3.000 $."], [], ["Kanıt ücreti 3.000 $. Kurulumdan düşülür."]),
    ).toEqual(["Kanıt ücreti 3.000 $."]);
    // Uncited thinking that repeats a source is still left out.
    expect(
      yorumLines([], ["Kanıt ücreti 3.000 $."], ["Kanıt ücreti 3.000 $. Kurulumdan düşülür."]),
    ).toEqual([]);
  });

  it("may start with a percent or money sign; glued table cells are a table", () => {
    expect(asSentence("%40 el sıkışmada ödenir.")).toBe("%40 el sıkışmada ödenir.");
    expect(asSentence("$500 aylık bakım ücretidir.")).toBe("$500 aylık bakım ücretidir.");
    expect(looksLikeCode("20 haftaİlk toplantıdan canlıya geçişe.")).toBe(true);
  });

  it("a refused sentence keeps its word in front", () => {
    expect(yorumLines([], ["Doğrulanamadı: Süre **14 hafta**."], [])).toEqual([
      "Doğrulanamadı: Süre 14 hafta.",
    ]);
  });
});

// The eight cited sentences with no fact passed the quote check: checked content, so they stay (the
// YAML line and the glued table row are not sentences). Then the Brain's own uncited lines.
const A2_YORUM = [
  "İlk iki müşteride 0. gün iki kısa kâğıt: sipariş formu, veri belgesi.",
  "Uzun sözleşme 4. haftaya kadar. 12. haftada dar Beyin canlı.",
  "El sıkıştığımız gün 0. gündür.",
  "2–4. hafta: hukuk adımı. Dosyalarınız bu adımdan önce taşınmaz.",
  "4–6. hafta: kendi dosyalarınız, 20 sorunuz. 6–12. hafta: kurulum ve canlıya geçiş.",
  '"El sıkışmadan 12 hafta sonra canlıya geçiş. Sonra her ay bir sürüm." Uzun sözleşme uzarsa süre de uzar.',
  "Örnek Müze ile kurulum süresi 12 hafta.",
  "Müşteriye gün değil hafta verilir.",
  "Örnek Müze'nin el sıkışması plan varsayımında 3. aydır.",
  "Belgelerdeki 20 haftalık süre başka müşteriler içindir.",
];

describe("the a2 answer of the 3b smoke", () => {
  it("Bilinen is its one sentence with a fact; Yorum is ten plain lines, no markup or fragment", () => {
    const p = parts(smokeA2().answer);
    expect(p.bilinen.map((k) => k.sentence)).toEqual([
      'Müşteriye "el sıkışmadan 12 hafta sonra canlı" deriz. Gün vermeyiz.',
    ]);
    expect(p.yorum).toEqual(A2_YORUM);
    for (const line of p.yorum) {
      expect(line).not.toMatch(/\*\*|^-|handshake|[{}#]/);
      expect(line).toMatch(/[.!?]$/);
    }
  });

  it("the copy says what the screen says", () => {
    const text = copyText(smokeA2().answer);
    expect(text).toContain(["Yorum:", ...A2_YORUM].join("\n"));
    expect(text).not.toMatch(/\*\*|handshake|\n-\n/);
  });

  it("the screen shows it clean", async () => {
    open("/brains?ask=smoke-a2&open=1");
    await headingIs("Beyinler");
    const side = () => document.querySelector("aside[aria-label='Yan panel']") as HTMLElement;
    await waitFor(() => expect(side().querySelector('[data-source="smoke-a2"]')).toBeTruthy());
    const panel = within(side());
    expect(await panel.findByText("4 adımda buldu · 11,5 sn")).toBeTruthy();
    // Folded: the line counts what it opens, the lines shown after cleaning.
    const fold = panel.getByRole("button", { name: `Yorum · ${A2_YORUM.length} satır` });
    expect(side().textContent).not.toContain(A2_YORUM[0]);
    act(() => fold.click());
    const box = document.getElementById(fold.getAttribute("aria-controls") ?? "") as HTMLElement;
    expect(Array.from(box.querySelectorAll("p"), (p) => p.textContent)).toEqual(A2_YORUM);
    expect(side().textContent).not.toMatch(/\*\*|handshake/);
    // The steps say what they did in Turkish, never an engine name.
    expect(smokeA2().steps.map(stepText)).toEqual([
      "Model soruldu",
      "Anlam arandı",
      "Kaynaklar seçildi",
      "Model soruldu",
      "Okundu",
      "Süre ölçüldü",
    ]);
  });
});

describe("the a3 answer of the 3b smoke: nothing found", () => {
  it("has no check mark and no 'found': it says 4 adımda baktı, and the steps still open", async () => {
    expect(parts(smokeA3().answer)).toEqual({ bilinen: [], yorum: [], notKnown: true });
    const { user } = open("/brains?ask=smoke-a3&open=1");
    await headingIs("Beyinler");
    const side = () => document.querySelector("aside[aria-label='Yan panel']") as HTMLElement;
    await waitFor(() => expect(side().querySelector('[data-source="smoke-a3"]')).toBeTruthy());
    const status = await within(side()).findByRole("button", { name: "4 adımda baktı · 4,5 sn" });
    expect(side().textContent).not.toMatch(/Kontrol edildi|buldu/);
    // One icon only: the chevron of the steps toggle. No check mark.
    expect(status.querySelectorAll("svg")).toHaveLength(1);
    expect(within(side()).getByText("Bu Beyin'de henüz yok")).toBeTruthy();
    await user.click(status);
    expect(status.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByText("Model soruldu").length).toBeGreaterThan(0);
  });
});
