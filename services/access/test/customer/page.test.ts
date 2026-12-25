// What a reader sees on the page of a case (src/customer/page.ts). The words are read out of the HTML as they stand there.

import { describe, expect, it } from "vitest";
import type { ClaimsFile } from "../../src/customer/forms.js";
import { casePage } from "../../src/customer/page.js";
import type { ShutSite } from "../../src/customer/shut-sites.js";
import type { Names } from "../../src/data/customer/look.js";
import { inOrder, words } from "../support/html-words.js";
import { customer, sampleCase, write } from "./sample-case.js";

type Change = Parameters<typeof sampleCase>[0];
const page = (change?: Change, sites?: string[]) =>
  casePage(sampleCase(change), customer(), {
    ...{ tokens: ":root{--nw-night:#131312}", fonts: "" },
    ...(sites && { sites }),
  });

const seen = (change?: Change) => words(page(change));
/** What stands on the page before anything is opened: every <details> is only its summary, the innermost first. */
const closed = (html: string) => {
  const inside = "(?:(?!<details|</details>).)*";
  const one = new RegExp(`<details[^>]*>(<summary>${inside}?</summary>)${inside}</details>`, "gs");
  let out = html;
  for (let last = ""; last !== out; ) {
    last = out;
    out = out.replace(one, "$1");
  }
  return words(out);
};
/** The fold that begins with these words, opened with all that lies in it. The last one, unless "first" is asked for. */
const opened = (html: string, begins: string, which: "first" | "last" = "last") => {
  const at = which === "first" ? html.indexOf(begins) : html.lastIndexOf(begins);
  expect(at, begins).toBeGreaterThan(-1);
  let [end, deep] = [at, 1];
  for (const m of html.slice(at).matchAll(/<(\/?)details/g)) {
    deep += m[1] ? -1 : 1;
    end = at + (m.index ?? 0);
    if (deep === 0) break;
  }
  return words(html.slice(at, end));
};
/** The official address where only a person may look whether a supplier is bankrupt. */
const withLookUp: NonNullable<NonNullable<Change>["version"]> = (v) => {
  for (const r of v.team.stop_rules)
    if (r.key === "bankrupt") r.look_up = "https://ornek-ilan.example/ara";
};
const HISTORY = "Bu dosyaya kim, ne zaman baktı";
const noRule = (f: Parameters<NonNullable<NonNullable<Change>["claims"]>>[0]) => {
  f.stops = [];
};

describe("before anything is opened", () => {
  it("the answer, why now and the next step come first, then the score, then the file", () => {
    inOrder(
      closed(page()),
      "Örnek Tedarikçi Ekibi, Örnek Mutfak",
      "25.12.2026",
      "itibarıyla",
      "Örnek Ambalaj",
      "Değerlendirin",
      "Bu tedarikçi 100 üzerinden 65 puan aldı. 60 ve üstünü aramanızı öneriyoruz. 2 sorunun cevabı kesin değil: puan en çok 100 olabilir.",
      "Neden şimdi",
      "01.12.2026",
      "Kavanoz fiyatlarına yüzde 12 zam yaptı.",
      "Sıradaki adım",
      "01.01.2027’ye kadar müşteri karar verir. Sorumlu: Örnek Yönetici",
      "Puan",
      "Dosya",
      "Kim",
      "Bu dosyaya kim, ne zaman baktı",
    );
  });

  it("no source stands there, and one click shows it: the page, its words, both days and what the checker saw", () => {
    const html = page();
    expect(closed(html)).not.toContain("Kavanoza zam");
    const claim = opened(html, "Kavanoz fiyatlarına yüzde", "first");
    inOrder(
      claim,
      "Kavanoza zam",
      "Sayfanın tarihi 02.12.2026, okunduğu gün 25.12.2026",
      "Örnek Ambalaj, 1 Aralık itibarıyla kavanoz fiyatlarını yüzde 12 artırdı.",
      "Fiyat artışı, 01.12.2026",
      "Denetçi",
      "Doğruladı. Oran ve tarih aynı.",
    );
    expect(html).toContain('href="https://ornek-haber.example/kavanoz-zammi" target="_blank"');
  });

  it("a stop rule nobody could answer is said above the score, with why", () => {
    const change: Change = {
      claims: (f) => {
        f.stops = [{ rule: "bankrupt", answer: "unknown", claims: [], why: "Kayıt açılmadı." }];
      },
      version: (v) => delete v.team.front?.rules,
    };
    const text = closed(page(change));
    inOrder(text, "“İflas etmiş”: cevabını bulamadık. Kayıt açılmadı.", "Puan\n");
    expect(closed(page())).not.toMatch(/cevabını bulamadık/);
  });

  /** The rule only a person may look up, as an agent answered it. */
  const at = "https://ornek-ilan.example/ara";
  const toLookUp = (...stops: ClaimsFile["stops"]): Change => ({
    claims: (f) => {
      f.stops = stops;
    },
    version: withLookUp,
  });
  const OURS = "adresinde arayın, bizim programlarımız oraya giremiyor.";

  it("a rule only a person may look up is one short step with its address, and no warning", () => {
    const why = "Site programlara kapalı.";
    const change = toLookUp({ rule: "bankrupt", answer: "unknown", claims: [], why });
    const html = page(change);
    inOrder(
      closed(html),
      "Aramadan önce siz kontrol edin",
      ...[`İflas etmiş. ${why} Bakılacak yer:`, "ornek-ilan.example/ara"],
      "Puan\n",
    );
    expect(html).toContain(`href="${at}"`);
    expect(words(html)).not.toMatch(/cevabını bulamadık|İflas etmiş: bilinmiyor/);
    // A person looked: it is an answer like any other, and the step is gone.
    const looked = page({ ...change, told: { key: "bankrupt", answer: "no", text: "Kayıt yok." } });
    expect(words(looked)).not.toContain("siz kontrol edin");
  });

  it("that step says the answer's own words, with the name and the place to look for", () => {
    const step = (why: string) =>
      page(toLookUp({ rule: "bankrupt", answer: "unknown", claims: [], why }));
    // The rule's own site is a link where the words name it.
    const own = "“Örnek Ambalaj Sanayi A.Ş.” adını ornek-ilan.example’de arayın.";
    inOrder(
      closed(step(own)),
      "İflas etmiş. “Örnek Ambalaj Sanayi A.Ş.” adını\nornek-ilan.example\n’de arayın.\n",
    );
    expect(step(own)).toContain(`href="${at}"`);
    expect(words(step(own))).not.toContain("Bakılacak yer");
    // Another site stands there as plain words: nobody checks what an "unknown" says.
    const other = "“Örnek Ambalaj” adını ornek-banka.example’de arayın.";
    expect(closed(step(other))).toContain(`İflas etmiş. ${other}\n`);
    expect(step(other)).not.toMatch(/href="[^"]*(ornek-banka|ornek-ilan)/);
    // Nobody answered: then the step has our own sentence.
    inOrder(closed(page(toLookUp())), "İflas etmiş: “Örnek Ambalaj” adını", OURS);
  });

  it("a no that a page proves needs no look, and the look comes back when the check turns it down", () => {
    const why = "Kamu kuruluşu, iflas edemez.";
    const change = toLookUp({ rule: "bankrupt", answer: "no", claims: ["a"], why });
    expect(words(page(change))).not.toContain("siz kontrol edin");
    const fell = page({
      ...change,
      checks: (f) => {
        for (const c of f.checks) if (c.claim === 1) c.verdict = "does_not_hold";
      },
    });
    inOrder(
      closed(fell),
      "Aramadan önce siz kontrol edin",
      "İflas etmiş: “Örnek Ambalaj” adını",
      OURS,
    );
  });

  it("films nobody saw are named with their page, for somebody to watch before the first call", () => {
    const films = [1, 2, 3, 4].map((n) => ({
      page: "https://ornek.example/hakkimizda",
      film: `https://ornek.example/film-${n}.mp4`,
    }));
    const withFilms = (n: number, change?: Change) =>
      casePage(
        sampleCase(change),
        { ...customer(), films: films.slice(0, n) },
        { tokens: "", fonts: "" },
      );
    const html = withFilms(4);
    inOrder(
      closed(html),
      "Aramadan önce siz kontrol edin",
      "ornek.example/hakkimizda",
      "sayfasının kodunda 4 film duruyor, sayfada göremedik. Kimse izlemedi, siz izleyin:",
      "film 1",
      "film 3",
      "ve bir film daha.",
      "Puan\n",
    );
    expect(html).toContain('href="https://ornek.example/film-1.mp4"');
    expect(closed(withFilms(1))).toMatch(/kodunda bir film duruyor/);
    expect(closed(withFilms(1))).not.toContain("daha.");
    expect(words(withFilms(0))).not.toContain("siz kontrol edin");
  });

  it("a file nobody could read is one for a person to look at, never one in which nothing was found", () => {
    const at = (name: string) => `https://ornek.example/${name}.pdf`;
    const withFiles = (files: NonNullable<Names["files"]>, change?: Change) =>
      casePage(sampleCase(change), { ...customer(), files }, { tokens: "", fonts: "" });
    const scan = { address: at("gazete"), opened: "empty", why: "picture" };
    const html = withFiles([
      ...[scan, { ...scan, address: at("ilan") }],
      { address: at("rapor"), opened: "part", why: "picture" },
      { address: at("kilitli"), opened: "empty", why: "not_a_page" },
    ]);
    inOrder(
      closed(html),
      "Aramadan önce siz kontrol edin",
      "Bu dosyalarda yazı göremedik, taranmış resim olabilirler. Ne yazdıklarını bilmiyoruz, siz bakın:",
      "Bu dosyanın bazı sayfalarında yazı göremedik, onlara siz bakın:",
      "Bu dosyayı okuyamadık, siz bakın:",
      "Puan\n",
    );
    for (const name of ["gazete", "ilan", "rapor", "kilitli"])
      expect(html.split(`href="${at(name)}"`)).toHaveLength(2);
    expect(closed(withFiles([scan]))).toContain(
      "Bu dosyada yazı göremedik, taranmış bir resim olabilir. Ne yazdığını bilmiyoruz, siz bakın:",
    );
    // Under the line nobody writes a message, and the file may still change the answer: it stands in the open.
    const low = (f: ClaimsFile) => {
      for (const s of f.signals)
        if (s.signal !== "recent_change") Object.assign(s, { answer: "none", claims: ["c"] });
    };
    const under = withFiles([scan], { claims: low, reading: () => {} });
    inOrder(closed(under), "100 üzerinden 25 puan aldı.", "Dosya\n", "Bu dosyada yazı göremedik");
    expect(under.split(`href="${scan.address}"`)).toHaveLength(2);
    expect(words(withFiles([]))).not.toContain("siz bakın");
  });

  it("the sites we stayed out of are named with the reason, the sentence and its page", () => {
    const shut = (more: object): ShutSite => ({
      ...{ host: "ornek-gazete.example", own: false, why: "ask", address: null, sentence: null },
      ...{ day: null, ...more },
    });
    const withSites = (...sites: ShutSite[]) =>
      casePage(sampleCase(), { ...customer(), sites }, { tokens: "", fonts: "" });
    const copying = shut({
      ...{ why: "copying", sentence: "Yazılar izinsiz alıntılanamaz.", day: "2026-12-24" },
      address: "https://ornek-gazete.example/kosullar",
    });
    const html = withSites(copying, shut({ host: "ornek-pazar.example" }));
    expect(closed(html)).toMatch(/Girmediğimiz siteler\n2 site\n/);
    expect(closed(html)).not.toMatch(/ornek-gazete|kendi sitesine/);
    inOrder(
      opened(html, "2 site"),
      "Orada yazanı okumadık. Kendiniz bakabilirsiniz.",
      "ornek-gazete.example",
      "şartları izinsiz alıntıyı yasaklıyor",
      "Yazılar izinsiz alıntılanamaz.",
      "Sitenin şartları",
      ", 24.12.2026",
      "ornek-pazar.example",
      "önce izin istiyor",
    );
    expect(html).toContain('href="https://ornek-gazete.example/kosullar"');
    // The brand's own site is what a reader has to know before the file, so it takes no click.
    const own = withSites({ ...copying, host: "ornek-ambalaj.example", own: true });
    inOrder(
      closed(own),
      "Dosya\n",
      "Kendi sitesine girmedik (ornek-ambalaj.example): şartları izinsiz alıntıyı yasaklıyor.",
      "Yazılar izinsiz alıntılanamaz.",
      "Bu dosya başka kaynaklara dayanıyor.",
    );
    expect(closed(own)).not.toMatch(/Girmediğimiz siteler/);
    expect(words(withSites())).not.toMatch(/girmedik|Girmediğimiz/);
  });

  it.each([
    ["among the rules the team wants to see first", true],
    ["among those nobody could answer", false],
  ])("a no that does not count is no no, %s", (_, first) => {
    const html = page({
      checks: (f) => Object.assign(f.checks[2] ?? {}, { verdict: "cannot_open" }),
      version: (v) => {
        v.team.limits.line = 20;
        if (!first) delete v.team.front?.rules;
      },
    });
    const text = closed(html);
    inOrder(
      text,
      "İflas etmiş",
      "Cevap “hayır” idi ama sayılmadı: denetçi sayfayı açamadı.",
      "Puan\n",
    );
    expect(text).not.toContain("İflas kaydı yok.");
    expect(opened(html, "Cevap “hayır” idi", "first")).toContain("İflas kaydı yok.");
  });

  it("why now is unknown while its question has no answer, and says why", () => {
    const version: NonNullable<Change>["version"] = (v) => (v.team.limits.line = 40);
    const answer = (said: "none" | "unknown", why: string): Change => ({
      version,
      claims: (f) => {
        for (const s of f.signals)
          if (s.signal === "recent_change") Object.assign(s, { answer: said, why });
      },
    });
    const none = closed(page(answer("none", "x")));
    inOrder(none, "Neden şimdi", "Süresi içinde, günü belli bir olay bulunamadı.", "Ayakta mı");
    const unknown = closed(page(answer("unknown", "Haber sayfası açılmadı.")));
    inOrder(unknown, "Neden şimdi", "Bilinmiyor.", "Haber sayfası açılmadı.", "Ayakta mı");
    const ahead = closed(
      page({
        version,
        claims: (f) => Object.assign(f.claims[1] ?? {}, { happened_on: "2027-11-30" }),
      }),
    );
    inOrder(ahead, "Neden şimdi", "Bilinmiyor.", "olayın günü henüz gelmedi", "Ayakta mı");
    for (const text of [unknown, ahead]) expect(text).not.toContain("bulunamadı.\nAyakta");
  });

  it("a case that was only opened says that nobody has looked yet, and finds nothing missing", () => {
    const text = closed(
      page({
        written: (w) => {
          for (const part of [
            "claims",
            "checks",
            "ties",
            "scores",
            "answers",
            "answer_claims",
          ] as const)
            w[part] = [];
          w.log.splice(1);
          w.states.splice(1);
        },
      }),
    );
    inOrder(text, "Henüz puanlanmadı", "Kimi arayalım", "Henüz bakılmadı.", "Sıradaki adım");
    expect(text).not.toContain("bulunamadı");
  });

  it("the rules the team wants to see first stand under its own words, whatever their answer", () => {
    const html = page();
    inOrder(closed(html), "Neden şimdi", "Ayakta mı", "İflas kaydı yok.", "Sıradaki adım");
    inOrder(opened(html, "İflas kaydı yok."), "Kesinleşmiş bir iflas kararı varsa.");
    const text = closed(page({ claims: noRule }));
    inOrder(text, "Ayakta mı", "İflas etmiş: bilinmiyor.", "Sıradaki adım");
    expect(text).not.toContain("cevabını bulamadık");
  });

  it("a rule nobody could answer is told in a sentence, and marked", () => {
    const why = "Sahibini bulamadık, bu yüzden bilmiyoruz.";
    const text = closed(
      page({
        claims: (f) => (f.stops = [{ rule: "bankrupt", answer: "unknown", claims: ["d"], why }]),
      }),
    );
    expect(text).toMatch(/Ayakta mı\nSahibini bulamadık, bu yüzden bilmiyoruz\.\n\(\nbilinmiyor/);
  });

  it("no team word, no key of ours and no empty value is left standing", () => {
    for (const change of [{}, { claims: noRule }])
      expect(seen(change)).not.toMatch(/undefined|null|NaN|\b(steady|failed_check|under_line)\b/);
  });
});

describe("the score", () => {
  it("the parts on the page add up to the total on the page", () => {
    const rows = [
      ...page().matchAll(/<span class="name">([^<]*)<\/span>.*?<b>(\d+) \/ (\d+)<\/b>/gs),
    ];
    const total = rows.pop();
    const sum = (i: number) => rows.reduce((n, r) => n + Number(r[i]), 0);
    expect(rows.map((r) => r[1])).toEqual(["Güvenli mi", "Şimdi bakmaya değer mi"]);
    expect([total?.[1], Number(total?.[2]), Number(total?.[3])]).toEqual([
      "Toplam",
      sum(2),
      sum(3),
    ]);
    expect(sum(2)).toBe(65);
  });

  it("the question stands before its points and its answer, and one more click says how they were given", () => {
    const part = opened(page(), "Güvenli mi");
    inOrder(
      part,
      "Son iki yılda ödeme sorunu ya da durma haberi var mı?",
      "40 / 40",
      "Kayıtlarda olay yok.",
      "Puan nasıl verildi",
      "40 puan: İki yılda hiç kayıt yok",
      "20 puan: Tek ve kapanmış bir olay var",
      "0 puan: Süren bir sorun var",
    );
    // What the team's file calls full, half or none reads like a form. It waits behind one more click.
    const inside = page().split('<span class="name">Güvenli mi')[1] ?? "";
    expect(closed(inside.slice(0, inside.indexOf("Birden fazla")))).not.toContain("hiç kayıt");
  });

  it("a person's answer has no sentence of an agent, so the team's own words for it stand there", () => {
    const told = { key: "our_share", answer: "full" as const, text: "Evet, yarısı." };
    inOrder(
      opened(page({ told }), "Şimdi bakmaya"),
      "Alımımızın büyük parçası",
      "15 / 15",
      "Dörtte birden fazla",
    );
  });

  it("a part says how many of its answers are missing, and one without any answer is unknown, not zero", () => {
    inOrder(closed(page()), "Güvenli mi", "bir sorunun cevabı yok, 20 puan", "40 / 60");
    const none = closed(
      page({
        claims: (f) => {
          for (const s of f.signals) s.answer = "unknown";
        },
      }),
    );
    inOrder(
      none,
      "Güvenli mi",
      "bilinmiyor",
      "/ 60",
      "Şimdi bakmaya değer mi",
      "bilinmiyor",
      "/ 40",
    );
    expect(none).not.toMatch(/\b0 \/ (60|40)/);
  });

  it("the open points beside the parts add up to those the answer speaks of", () => {
    const html = page(halfOpen(60));
    const text = closed(html);
    // 45 proven, 100 possible: 20 without an answer and 20 that hang on the customer in one part, 15 in the other.
    inOrder(text, "45 puan aldı", "100’e çıkabilir");
    inOrder(text, "Güvenli mi", "bir sorunun cevabı yok, 20 puan", "cevabınızla 20 puan daha");
    const beside = [...html.matchAll(/(?:cevabı yok,|cevabınızla) (\d+) puan/g)];
    const open = beside.reduce((n, m) => n + Number(m[1]), 0);
    expect(open).toBe(100 - 45);
  });

  it("a missing fact is unknown, never zero", () => {
    inOrder(
      seen(),
      "Birden fazla üretim yeri var mı?",
      "bilinmiyor",
      "/ 20",
      "İki denemede bulunamadı.",
    );
  });

  it("an answer that does not count says why", () => {
    const text = seen({
      checks: (f) => Object.assign(f.checks[2] ?? {}, { verdict: "does_not_hold" }),
    });
    expect(text).toContain("Cevap “tam” idi ama sayılmadı: dayandığı bilgi denetimi geçmedi.");
    expect(text).toContain("100 üzerinden 25 puan aldı");
  });

  /** Somebody of theirs was asked, and does not know. */
  const doesNotKnow = (key: string) =>
    ({ key, answer: "unknown", text: "Bunu ben bilmiyorum." }) as const;
  it("a proven stop rule nobody has answered: what was found, who didn't know, and that somebody else has to", () => {
    const broke: Change = {
      mode: "one",
      claims: (f) => {
        f.stops = [{ rule: "bankrupt", answer: "yes", claims: ["c"], why: "Karar yayımlanmış." }];
      },
    };
    const html = page(broke);
    inOrder(
      closed(html),
      ...["Önce tek cevap", "Sizden bir cevap bekliyoruz"],
      ...["İflas etmiş.", "Karar yayımlanmış.", "Konkordato ya da iflas kaydı bulunmadı."],
      "Bu, Örnek Ambalaj ile çalışmanıza engel mi?",
      ...["“Evet, engel”", "dosya kapanır", "“Hayır, değil”", "dosya sürer"],
    );
    expect(closed(html)).not.toContain("bilmediğini");
    const after = closed(page({ ...broke, told: doesNotKnow("bankrupt") }));
    inOrder(
      after,
      ...["Önce tek cevap", "Karar yayımlanmış.", "engel mi?"],
      "Örnek Yönetici bilmediğini söyledi (25.12.2026). Bilen başka biri yanıtlayana kadar dosya burada bekler.",
    );
  });

  /** The rule waits for a person, and so do the questions about the points. */
  const ruleAndMore = (why: string, line: number): Change => ({
    mode: "one",
    claims: (f) => {
      f.stops = [{ rule: "bankrupt", answer: "yes", claims: ["c"], why }];
    },
    version: (v) => (v.team.limits.line = line),
  });

  it("the agent's yes to a rule doesn't stand under a question that a yes answers", () => {
    const text = closed(page(ruleAndMore("Evet: karar yayımlanmış.", 60)));
    inOrder(text, "İflas etmiş.", "Karar yayımlanmış.", "engel mi?");
    expect(text).not.toContain("Evet:");
  });

  it("beside the rule stand the questions that could still carry the points over the line", () => {
    const text = closed(page(ruleAndMore("Karar yayımlanmış.", 75)));
    inOrder(
      text,
      ...["Önce iki soruyu yanıtlayın", "Sizden 2 cevap bekliyoruz"],
      ...["engel mi?", "“Hayır, değil”", "dosya sürer"],
      "Engel değilse",
      ...["Bu tedarikçiden alımınız toplamın dörtte birinden fazla mı?", "tek başına yeter"],
      "Bu tedarikçi 100 üzerinden 65 puan aldı. Şimdilik aramayın.",
      "Kurallarınızda yukarıdaki soru dışında bir engel yok.",
    );
    inOrder(
      opened(page(ruleAndMore("Karar yayımlanmış.", 75)), "Bu tedarikçiden alımınız", "first"),
      ...["“Dörtte birden fazla”", "80 puan", "75’e ulaşır."],
      ...["“Daha az”", "65 puan", "75’e yetmez."],
    );
    // Over the line already, or out of reach: then only the rule decides.
    for (const line of [60, 95])
      expect(closed(page(ruleAndMore("Karar yayımlanmış.", line)))).toContain("Önce tek cevap\n");
  });

  it("where one more answer isn't enough beside the rule, it says how many it takes", () => {
    const two = ruleAndMore("Karar yayımlanmış.", 95);
    const html = page({
      ...two,
      version: (v) => {
        v.team.limits.line = 95;
        for (const s of v.team.score.flatMap((p) => p.signals))
          if (s.key === "backup_plant") s.customer_question = "İkinci tesisini gördünüz mü?";
      },
    });
    inOrder(
      closed(html),
      ...["Önce üç soruyu yanıtlayın", "Sizden 3 cevap bekliyoruz", "engel mi?"],
      "Engel değilse",
      "95’e ulaşmak için bu 2 sorunun da iyi çıkması gerekir.",
      ...["İkinci tesisini gördünüz mü?", "dörtte birinden fazla mı?"],
    );
  });

  it("a name close to one on the list still waits when the person who was asked doesn't know, and says which name", () => {
    const name = "Örnek Teneke Sanayi A.Ş.";
    const text = closed(page({ name, told: doesNotKnow("never_contact") }));
    inOrder(
      text,
      ...["Önce tek cevap", "“Örnek Teneke” buna benziyor."],
      "Örnek Yönetici bilmediğini söyledi",
    );
  });

  it("a rule about the customer's own clients names the one the reason speaks of", () => {
    const why = "Karar yayımlanmış, bugünkü müşteriniz Örnek Süt'ün de alıcısı.";
    const asks = (clients: string[]) =>
      closed(
        page({
          mode: "one",
          claims: (f) => (f.stops = [{ rule: "bankrupt", answer: "yes", claims: ["c"], why }]),
          version: (v) =>
            (v.profile.clients = clients.map((name) => ({
              ...{ name, sells: "Süt ve peynir", address: "https://sut.example/" },
            }))),
        }),
      );
    const text = asks(["Örnek Süt", "Örnek Sütlaç"]);
    expect(text).toContain("İflas etmiş: Örnek Süt.");
    // What we say of the client has a source too: the client's own site.
    inOrder(text, why, "Müşteriniz", "Örnek Süt: Süt ve peynir,", "sut.example", "engel mi?");
    expect(text).not.toContain("Sütlaç:");
    expect(asks(["Örnek Sü"])).toContain("İflas etmiş.");
    expect(asks(["Örnek Sü"])).not.toContain("Müşteriniz");
  });

  it("one answer missing: the question to the customer, and what each answer would make of it", () => {
    const change: Change = {
      claims: (f) => {
        for (const s of f.signals) if (s.signal === "steady") s.answer = "half";
      },
    };
    const text = closed(page(change));
    inOrder(
      text,
      "Önce tek cevap",
      "Sizden bir cevap bekliyoruz",
      "Bu tedarikçiden alımınız toplamın dörtte birinden fazla mı?",
      ...["“Dörtte birden fazla”", "60 puan", "60’a ulaşır."],
      ...["“Daha az”", "45 puan", "60’a yetmez. Şimdi aranmaz, 60 gün sonra yeniden bakılır."],
      "Bu tedarikçi 100 üzerinden 45 puan aldı.",
    );
    // One question needs no word about which one is enough.
    expect(text).not.toContain("tek başına yeter");
  });

  /** The question is about people the reader may know, so it says whom it means. */
  const withNames = (
    more?: NonNullable<Change>["claims"],
    checks?: NonNullable<Change>["checks"],
  ): Change => ({
    claims: (f) => {
      for (const s of f.signals) if (s.signal === "steady") s.answer = "half";
      more?.(f);
    },
    version: (v) => {
      for (const s of v.team.score.flatMap((p) => p.signals))
        if (s.key === "our_share") s.names_from = ["owner"];
    },
    ...(checks && { checks }),
  });
  const ASKED = "Bu tedarikçiden alımınız toplamın dörtte birinden fazla mı?";

  it("under the question stand the names it is about: the brand's and what the claims found", () => {
    expect(closed(page(withNames()))).toContain(`${ASKED}\nÖrnek Ambalaj, Örnek Holding\n`);
    // The same company stands there once, with its form or without.
    const more = withNames((f) => {
      const [owner] = f.claims;
      if (!owner) return;
      for (const [i, value] of ["Örnek Holding A.Ş.", "Örnek Cam", null].entries())
        f.claims.push({ ...owner, key: `n${i}`, value });
    });
    expect(closed(page(more))).toContain(`${ASKED}\nÖrnek Ambalaj, Örnek Holding, Örnek Cam\n`);
  });

  it("only a name with a page that nobody turned down stands there, and the brand's never alone", () => {
    const none = `${ASKED}\n“Dörtte birden fazla”`;
    const guessed = withNames((f) => {
      if (f.claims[0]) f.claims[0].mark = "guess";
    });
    expect(closed(page(guessed))).toContain(none);
    const fell = withNames(undefined, (f) => {
      for (const c of f.checks) if (c.claim === 1) c.verdict = "does_not_hold";
    });
    expect(closed(page(fell))).toContain(none);
  });

  /** An agent proved half of "steady", and only the customer knows the rest. The other 15 open points wait on "our_share". */
  const halfOpen = (line: number): Change => ({
    claims: (f) => {
      for (const s of f.signals) if (s.signal === "steady") s.answer = "half";
    },
    version: (v) => {
      v.team.limits.line = line;
      const steady = v.team.score.flatMap((p) => p.signals).find((s) => s.key === "steady");
      if (steady) steady.customer_question = "Ödemelerinde hiç gecikme gördünüz mü?";
    },
  });

  it("names every answer of the question with its points and what follows, also the one counted already", () => {
    const html = page(halfOpen(60));
    inOrder(
      closed(html),
      "Sizden 2 cevap bekliyoruz",
      ...["Ödemelerinde hiç gecikme gördünüz mü?", "tek başına yeter"],
      ...["“İki yılda hiç kayıt yok”", "65 puan", "60’a ulaşır."],
      ...["“Tek ve kapanmış bir olay var”", "45 puan", "Puan değişmez, bu 20 puan sayıldı."],
      ...["“Süren bir sorun var”", "25 puan", "Şimdi aranmaz, 60 gün sonra yeniden bakılır."],
      ...["dörtte birinden fazla mı?", "tek başına yeter", "Bu tedarikçi 100 üzerinden"],
    );
    // The other question waits as one line, and opens to its own answers.
    expect(closed(html)).not.toContain("Daha az");
    inOrder(
      opened(html, "Bu tedarikçiden alımınız", "first"),
      ...["“Dörtte birden fazla”", "60 puan", "60’a ulaşır."],
      ...["“Daha az”", "45 puan", "60’a ulaşmak için öbür sorunun da iyi çıkması gerekir."],
    );
    inOrder(words(html), "20 / 40", "Cevabınıza bağlı: bu 20 puan 40 olur ya da 0’a düşer.");
  });

  it("points a person can still take back are said, and painted apart from the proven ones", () => {
    const html = page(halfOpen(60));
    const text = closed(html);
    expect(text).toContain(
      "Bu tedarikçi 100 üzerinden 45 puan aldı. Şimdilik aramayın. 60’a ulaşırsa arama için gerekenler aşağıda hazır. 3 sorunun cevabı kesin değil: puan 25’e inebilir, 100’e çıkabilir.",
    );
    // What a call needs stands right below, so nothing above it advises against one.
    expect(text).not.toContain("önermiyoruz");
    inOrder(text, "Toplam", "kanıtlı", "cevabınıza bağlı", "bilinmiyor");
    const total = html.split('<span class="name">Toplam')[1] ?? "";
    expect(total).toMatch(
      /class="half" style="inline-size:45%".*?class="full" style="inline-size:25%"/s,
    );
    // Nothing can fall: neither the word nor the bar.
    expect(page()).not.toMatch(/cevabınıza bağlı|inebilir|class="half"/);
    // Asked, and they didn't know: nobody is asked again, and the points still hang.
    const asked = page({ ...halfOpen(60), told: doesNotKnow("steady") });
    expect(words(asked)).toContain("Kesin değil: bu 20 puan 40 olur ya da 0’a düşer.");
  });

  it("says that no single answer is enough, how many it takes, and what becomes of it after the others", () => {
    const text = closed(page(halfOpen(75)));
    inOrder(
      text,
      ...["Önce iki soruyu yanıtlayın", "Sizden 2 cevap bekliyoruz"],
      ...["“İki yılda hiç kayıt yok”", "65 puan"],
      "75’e ulaşmak için öbür sorunun da iyi çıkması gerekir.",
      ...["“Tek ve kapanmış bir olay var”", "Puan değişmez, bu 20 puan sayıldı. 75’e yetmez."],
      ...["“Süren bir sorun var”", "75’e ulaşamaz. Şimdi aranmaz, 60 gün sonra yeniden bakılır."],
      "Tek cevap yetmiyor: 75’e ulaşmak için 2 sorunun da iyi çıkması gerekir.",
    );
    expect(text).not.toMatch(/tek başına yeter|ulaşır\./);
    // What becomes of it is said once a question, by the last answer that ends there.
    expect(text.match(/Şimdi aranmaz/g)).toHaveLength(1);
  });

  it("the heading counts the answers it takes, and keeps the team's words while one is enough", () => {
    expect(closed(page(halfOpen(60)))).toContain("\nÖnce tek cevap\n");
    // Three questions with 20, 20 and 15 points open, and two of them bring 45 over 80.
    const three = halfOpen(80);
    const text = closed(
      page({
        ...three,
        version: (v) => {
          three?.version?.(v);
          for (const s of v.team.score.flatMap((p) => p.signals))
            if (s.key === "backup_plant") s.customer_question = "İkinci tesisini gördünüz mü?";
        },
      }),
    );
    inOrder(text, "Önce en az iki soruyu yanıtlayın", "Sizden 3 cevap bekliyoruz");
    expect(text).not.toContain("Önce tek cevap");
  });

  it("an answer only an agent can give is not offered, and stays with the points it gave", () => {
    const html = page({
      ...halfOpen(60),
      version: (v) => {
        halfOpen(60)?.version?.(v);
        for (const s of v.team.score.flatMap((p) => p.signals))
          if (s.key === "steady" && s.half) s.half.agent_only = true;
      },
    });
    inOrder(closed(html), "“İki yılda hiç kayıt yok”", "“Süren bir sorun var”");
    expect(closed(html)).not.toContain("Tek ve kapanmış");
    expect(opened(html, "Puan nasıl verildi", "first")).toContain(
      "20 puan: Tek ve kapanmış bir olay var",
    );
  });

  it("under a question stands the event its answer rests on, with its day, open or not", () => {
    const EVENT = "01.12.2026\nKavanoz fiyatlarına yüzde 12 zam yaptı.";
    const rests = (signal: string): Change => ({
      ...halfOpen(60),
      claims: (f) => {
        halfOpen(60)?.claims?.(f);
        for (const s of f.signals) if (s.signal === signal) s.claims.push("b");
      },
    });
    const FIRST = "Ödemelerinde hiç gecikme gördünüz mü?\n(\ntek başına yeter\n)\n";
    expect(closed(page(rests("steady")))).toContain(`${FIRST}${EVENT}\n“İki yılda`);
    expect(closed(page(rests("our_share")))).toContain(
      `${ASKED}\n(\ntek başına yeter\n)\n${EVENT}\n`,
    );
    // One that fell in its check is no event, and a claim without one is none either.
    const two = (verdict: "holds" | "does_not_hold") =>
      closed(
        page({
          ...halfOpen(60),
          claims: (f) => {
            halfOpen(60)?.claims?.(f);
            const [, news] = f.claims;
            if (news) f.claims.push({ ...news, key: "x", text: "Yeni bir hat kurdu." });
            for (const s of f.signals) if (s.signal === "our_share") s.claims.push("x");
          },
          checks: (f) => f.checks.push({ claim: 6, verdict, saw: "Haber bunu söylüyor." }),
        }),
      );
    expect(two("holds")).toContain("01.12.2026\nYeni bir hat kurdu.");
    expect(two("does_not_hold")).not.toContain("Yeni bir hat kurdu.");
    expect(closed(page(halfOpen(60)))).toContain(`${FIRST}“İki yılda`);
  });

  describe("points that fall with another answer", () => {
    /** The price rise counts only while they buy little from this supplier. Both answers speak of the same rise. */
    const falls = (more: Partial<NonNullable<Change>> = {}, about = "b"): Change => ({
      ...halfOpen(75),
      claims: (f) => {
        halfOpen(75)?.claims?.(f);
        const [, rise] = f.claims;
        if (rise) f.claims.push({ ...rise, key: "x", event: "new_owner", text: "Şirket satıldı." });
        for (const s of f.signals) if (s.signal === "our_share") s.claims.push(about);
      },
      checks: (f) => f.checks.push({ claim: 6, verdict: "holds", saw: "Haber bunu söylüyor." }),
      version: (v) => {
        halfOpen(75)?.version?.(v);
        for (const s of v.team.score.flatMap((p) => p.signals))
          if (s.key === "recent_change") s.falls_with = "our_share";
      },
      ...more,
    });
    const SHARE = "Alımımızın büyük parçası bu tedarikçiden mi?";

    it("are counted into the lowest number, and into the answer that takes them", () => {
      const html = page(falls());
      // 45 points. A no to both questions leaves neither the 20 of the one nor the 25 of the rise.
      expect(closed(html)).toContain("puan 0’a inebilir, 100’e çıkabilir.");
      inOrder(
        opened(html, "Bu tedarikçiden alımınız", "first"),
        ...["“Dörtte birden fazla”", "60 puan"],
        ...["“Daha az”", "20 puan"],
        "“Taze ve tarihli bir değişiklik var mı?” sorusunun 25 puanı da düşer. 75’e yetmez.",
      );
      expect(words(html)).toContain(
        `Cevabınıza bağlı: “${SHARE}” sorusuna hayır derseniz bu 25 puan da düşer.`,
      );
    });

    it("stay when the other answer speaks of another event", () => {
      const html = page(falls({}, "x"));
      expect(closed(html)).toContain("puan 25’e inebilir, 100’e çıkabilir.");
      expect(words(html)).not.toContain("da düşer.");
    });

    it("are gone after a no, with the reason, and what stood there still stands", () => {
      const told = { key: "our_share", answer: "none", text: "Çok az alıyoruz." } as const;
      const html = page(falls({ told }));
      expect(closed(html)).toContain("Bu tedarikçi 100 üzerinden 20 puan aldı.");
      inOrder(
        words(html),
        ...["Taze ve tarihli bir değişiklik var mı?", "bilinmiyor"],
        `Cevap “tam” idi ama sayılmadı: “${SHARE}” sorusunun cevabı hayır.`,
        "Kavanoz fiyatlarına yüzde 12 zam yaptı.",
      );
    });
  });

  it("says who is asked and until when, and then no step says the same again", () => {
    const step = "Müşteri bir soruyu yanıtlar";
    const waits = (owner: string, next_step = step): Change => ({
      ...halfOpen(60),
      state: { state: "waiting", kind: "active", next_step, next_on: "2027-01-04", owner },
      version: (v) => {
        halfOpen(60)?.version?.(v);
        const [first] = v.team.states;
        if (first)
          v.team.states.push({
            ...first,
            key: "waiting",
            name: "Bekliyor",
            next: step,
            asks: "answer",
          });
      },
    });
    const ours = closed(page(waits(`ours:${customer().ours[0]?.id}`)));
    expect(ours).toContain("Cevabınızı bekleyen: Örnek Kurucu, newworker. Son gün 04.01.2027.");
    expect(ours).not.toContain("Sıradaki adım");
    const theirs = closed(page(waits(`theirs:${customer().people[0]?.id}`)));
    expect(theirs).toContain("Yanıtlayacak kişi: Örnek Yönetici. Son gün 04.01.2027.");
    // A step a person typed is another one, and stands.
    const typed = waits(`ours:${customer().ours[0]?.id}`, "Örnek Holding aranır");
    expect(closed(page(typed))).toContain("Örnek Holding aranır, son gün 04.01.2027.");
  });

  it("a test answer is marked by the score and by the claim", () => {
    const text = closed(
      page({ told: { key: "our_share", answer: "full", text: "Evet, yarısı.", test: true } }),
    );
    expect(text).toContain("Bu puanda bir deneme cevabı var");
    inOrder(text, "Sizin söyledikleriniz", "Evet, yarısı.", "deneme cevabı");
  });

  it("a team without its own words for the answer: it says how the score stands", () => {
    const text = closed(
      page({
        version: (v) => {
          delete v.team.words.verdict;
        },
      }),
    );
    inOrder(text, "Örnek Ambalaj", "Sınıra ulaştı", "65 puan aldı");
  });
});

describe("a claim", () => {
  it("what the checker wrote for us stays with us", () => {
    const saw = (words: string) =>
      seen({ checks: (f) => f.checks.map((c) => Object.assign(c, { saw: words })) });
    const TAG = "Kişi etiketi eksik.";
    const MORE = "Kişi hakkında fazla bilgi.";
    for (const before of [TAG, MORE, `${TAG} ${MORE}`]) {
      const text = saw(`${before} Oran ve tarih aynı.`);
      expect(text).toContain("Doğruladı. Oran ve tarih aynı.");
      expect(text).not.toMatch(/Kişi (etiketi|hakkında)/);
    }
    expect(saw(TAG)).not.toMatch(/Kişi (etiketi|hakkında)/);
    // The same words inside a sentence belong to it.
    expect(saw("Haberde de Kişi etiketi eksik.")).toContain("Haberde de Kişi etiketi eksik.");
  });

  it("a mark after a sentence stands in brackets for whoever hears or copies the page", () => {
    const guess = page().replace(/<[^>]*>/g, "");
    expect(guess).toMatch(/genel müdür yürütüyor olabilir\.\s\(tahmin\)/);
  });
  const second: Change = {
    checks: (f) => {
      f.checks = f.checks.slice(1);
    },
  };
  it("a guess that holds stays a guess, and the check says what it was held against", () => {
    const html = page();
    expect(closed(html)).toMatch(/genel müdür yürütüyor olabilir\.\n\(\ntahmin\n\)/);
    inOrder(
      opened(html, "Satın alma görüşmelerini", "first"),
      "Neye dayanıyor",
      "Dayandığı bilgiler",
      "cam kavanoz üretiyor",
    );
    expect(opened(html, "Satın alma görüşmelerini", "first")).not.toMatch(/Doğruladı/);
  });

  it("a guess nobody has checked is marked like any other claim", () => {
    const html = page({ checks: (f) => (f.checks = f.checks.filter((c) => c.claim !== 5)) });
    expect(closed(html)).toContain("1 bilgiyi henüz kimse denetlemedi");
    inOrder(closed(html), "genel müdür yürütüyor olabilir.", "tahmin", "denetlenmedi");
    expect(opened(html, "Satın alma görüşmelerini", "first")).toContain(
      "Bunu henüz kimse denetlemedi.",
    );
  });

  it("a guess loses its check when a claim under it falls, and gets it back with that claim", () => {
    const after = (...verdicts: string[]) =>
      page({
        written: (w) => {
          const [first] = w.checks;
          for (const verdict of verdicts)
            w.checks.push({ ...first, claim_id: "a", verdict } as never);
        },
      });
    const html = after("does_not_hold");
    expect(closed(html)).toContain("1 bilgiyi henüz kimse denetlemedi");
    inOrder(closed(html), "genel müdür yürütüyor olabilir.", "tahmin", "denetlenmedi");
    const inside = opened(html, "Satın alma görüşmelerini", "first");
    expect(inside).toContain(
      "Denetçi uygun bulmuştu, ama dayandığı bir bilgi bugün doğrulanmış değil. Yeniden denetlenmedi.",
    );
    expect(inside).not.toContain("destekliyor");
    expect(closed(after("does_not_hold", "holds"))).not.toMatch(/denetlenmedi|denetlemedi/);
  });

  it("from a page that nobody has checked is marked, and counted over the file", () => {
    const text = closed(page(second));
    inOrder(text, "1 bilgiyi henüz kimse denetlemedi", "cam kavanoz üretiyor", "denetlenmedi");
    // Every sourced claim and the guess are checked. What nobody found has nothing to check.
    expect(closed(page())).not.toMatch(/denetlenmedi|denetlemedi/);
  });

  it("that fell in its check does not stand among the facts", () => {
    const fell: Change = {
      checks: (f) => Object.assign(f.checks[0] ?? {}, { verdict: "does_not_hold" }),
    };
    expect(closed(page(fell))).not.toContain("cam kavanoz üretiyor");
    inOrder(opened(page(fell), "Kim</h3>"), "Denetimi geçemeyen bir bilgi", "cam kavanoz üretiyor");
  });

  it("we could not find out, and a guess, say so", () => {
    expect(closed(page())).toMatch(/genel müdür yürütüyor olabilir\.\n(\S*\n)?tahmin/);
    expect(closed(page())).toContain("Bir bilgi daha, bir eksik");
    expect(opened(page(), "Satın alma görüşmelerini", "first")).toContain("Neye dayanıyor");
  });

  it("one click shows what was searched for, and nothing of it stands there before", () => {
    const change: Change = {
      claims: (f) => {
        const d = f.claims[3];
        if (d) d.searched = ["Örnek Ambalaj fabrika", "Örnek Ambalaj <tesis>"];
      },
    };
    expect(opened(page(change), "Tesis sayısı bulunamadı.", "first")).toMatch(
      /Aranan sözler\nÖrnek Ambalaj fabrika\nÖrnek Ambalaj <tesis>\n/,
    );
    expect(closed(page(change))).not.toContain("Aranan");
    expect(opened(page(), "Örnek Ambalaj cam kavanoz")).not.toContain("Aranan");
  });

  it("that contradicts another shows it, and a tie reads right from both ends", () => {
    const html = page({
      written: (w) => {
        w.ties = [
          { from_claim: "e", to_claim: "a", kind: "rests_on" },
          { from_claim: "a", to_claim: "c", kind: "conflicts" },
        ];
      },
    });
    expect(closed(html)).toContain("çelişiyor");
    expect(opened(html, "Satın alma görüşmelerini", "first")).toMatch(
      /Dayandığı bilgiler\nÖrnek Ambalaj cam kavanoz/,
    );
    expect(words(html)).toMatch(/Bunu kullanan satır\nSatın alma görüşmelerini/);
  });

  it("one that another source confirms holds it inside, and no list counts it a second time", () => {
    const html = page({
      written: (w) => {
        const text = "Ticaret sicilinde de Örnek Holding yazıyor.";
        w.claims.push({ ...w.claims[0], id: "x", text } as never);
        w.checks.push({ ...w.checks[0], claim_id: "x" } as never);
        w.ties.push({ from_claim: "x", to_claim: "a", kind: "confirms" });
      },
    });
    expect(closed(html)).toContain("Bir bilgi daha, bir eksik");
    expect(closed(html)).not.toContain("Ticaret sicilinde");
    inOrder(
      opened(html, "<summary><span>Örnek Ambalaj cam kavanoz"),
      ...["İkinci kaynak", "Ticaret sicilinde de Örnek Holding yazıyor.", "Kaynak", "Hakkımızda"],
    );
    expect(html.split("Ticaret sicilinde")).toHaveLength(2);
  });

  it("two that contradict each other stand together, and one sentence says so", () => {
    const html = page({
      written: (w) => {
        const text = "Örnek Ambalaj kimseye ait değil.";
        w.claims.push({ ...w.claims[0], id: "x", text } as never);
        w.checks.push({ ...w.checks[0], claim_id: "x" } as never);
        w.ties.push({ from_claim: "x", to_claim: "a", kind: "conflicts" });
      },
    });
    inOrder(
      closed(html),
      ...["Kaynaklar çelişiyor:", "Örnek Holding'e ait.", "kimseye ait değil.", "Bir bilgi daha"],
    );
    expect(closed(html).match(/çelişiyor/g)).toHaveLength(1);
  });

  it("a link inside the page has a way back to the line somebody came from", () => {
    const html = page();
    const links = [...html.matchAll(/<a id="(m\d+)" href="#(b\d+-\d+)">/g)];
    expect(links.length).toBeGreaterThan(5);
    for (const [, from, to] of links)
      expect(html).toContain(`<a class="back" id="${to}" href="#${from}">Geldiğiniz satıra dönün<`);
  });

  it("a phone number in it can be called from a phone, and a year or a sum stays text", () => {
    const html = page({
      written: (w) => {
        const text = "0212 000 00 01 numarası 2024 yılından beri aynı, ciro 12.500.000 TL.";
        Object.assign(w.claims[0] ?? {}, { text });
      },
    });
    expect(html).toContain('<a href="tel:+902120000001">0212 000 00 01</a>');
    expect(html.match(/href="tel:/g)).toHaveLength(1);
  });

  it("whose words were erased says only that", () => {
    const text = seen({
      written: (w) => Object.assign(w.claims[4] ?? {}, { text: null, erased_at: "2026-12-26" }),
    });
    expect(text).toContain("Bu bilgi silindi.");
    expect(text).not.toContain("genel müdür");
  });

  /** Two claims answer the owner question, and a later file answers it once more. */
  const again = (corrects: string | null): Change => ({
    written: (w) => {
      const first = w.claims[0];
      const later = { ...w.log[1], at: "2026-12-26T08:00:00.000000+00:00" };
      w.claims.push(
        { ...first, id: "x", text: "Üç fabrikası var." } as never,
        { ...first, id: "y", text: "Artık başka birine ait.", at: later.at } as never,
      );
      w.log.push(later as never);
      if (corrects) w.ties.push({ from_claim: "y", to_claim: corrects, kind: "corrects" });
    },
  });
  it("of an earlier look waits behind a click once its question was answered again", () => {
    const html = page(again(null));
    expect(closed(html)).toContain("Artık başka birine ait.");
    expect(closed(html)).not.toMatch(/Örnek Holding'e ait|Üç fabrikası var/);
    inOrder(words(html), "Artık başka birine ait.", "Yerine yenisi gelen 2 eski bilgi");
  });

  it("that a later one corrects gives way to it, and the others beside it stay", () => {
    const html = page(again("a"));
    expect(closed(html)).toContain("Üç fabrikası var.");
    expect(closed(html)).not.toContain("Örnek Holding'e ait");
    inOrder(words(html), "Artık başka birine ait.", "Yerine yenisi gelen bir eski bilgi");
  });

  it("is printed once, and everywhere else a link leads to that place", () => {
    const html = page({
      reading: () => {},
      written: (w) => {
        w.ties.push({ from_claim: "a", to_claim: "c", kind: "conflicts" });
      },
    });
    for (const part of [
      "Örnek Holding çatısı altında",
      "yüzde 12 artırdı",
      "Sitede satış ekibi yok",
    ])
      expect(html.split(part), part).toHaveLength(2);
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    const links = [...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThan(5);
    for (const to of links) expect(ids).toContain(to);
    expect(html).not.toMatch(/<(claim|mention) /);
  });

  /** A second advice took the place of the first, which had fallen in its check. */
  const adviceAgain: Change = {
    written: (w) => {
      const first = w.claims[4];
      const at = "2026-12-25T09:00:00.000000+00:00";
      w.checks.push({ ...w.checks[0], claim_id: "e", verdict: "does_not_hold" } as never);
      w.claims.push({ ...first, id: "e2", at } as never);
      w.checks.push({ ...w.checks[0], claim_id: "e2", verdict: "holds", at } as never);
      w.ties.push(
        { from_claim: "e2", to_claim: "e", kind: "corrects" },
        { from_claim: "e2", to_claim: "a", kind: "rests_on" },
      );
    },
  };
  it("that was replaced does not stand a second time beside the one that counts", () => {
    const html = page(adviceAgain);
    expect(closed(html).split("genel müdür yürütüyor olabilir.")).toHaveLength(2);
    expect(closed(html)).not.toContain("denetimi geçmedi");
    // Under the fact both rest on, only the one that counts.
    const fact = opened(html, "<summary><span>Örnek Ambalaj cam kavanoz");
    expect(fact.split("genel müdür yürütüyor olabilir.")).toHaveLength(2);
    expect(fact).not.toContain("denetimi geçmedi");
    // The new one says what it took the place of.
    inOrder(
      opened(html, "Satın alma görüşmelerini", "first"),
      ...["Yerine geçtiği eski bilgi", "genel müdür yürütüyor olabilir.", "denetimi geçmedi"],
    );
  });
});

describe("a fact that was corrected", () => {
  it("does not stand under why now, also in a file whose score is older than the correction", () => {
    const text = closed(
      page({
        written: (w) => {
          const old = w.claims.find((c) => c.event !== null);
          if (!old) throw new Error("the sample has no event");
          const text = "Zam başka bir üründeydi, 2019'da.";
          const at = "2026-12-25T09:00:00.000000+00:00";
          w.claims.push({ ...old, id: "y", event: null, happened_on: null, text, at });
          w.ties.push({ from_claim: "y", to_claim: old.id, kind: "corrects" });
        },
      }),
    );
    inOrder(
      text,
      "Neden şimdi",
      "Süresi içinde, günü belli bir olay bulunamadı.",
      "Puan\n",
      "Zam başka",
    );
    expect(text).not.toContain("yüzde 12 zam");
  });

  it("says why the answer that stood on it no longer counts", () => {
    const text = seen({
      written: (w) => {
        const a = w.answers.find((x) => x.key === "recent_change");
        Object.assign(a ?? {}, { answer: "unknown", held_back: "replaced", proven: 0 });
      },
    });
    expect(text).toContain("“tam” idi ama sayılmadı: dayandığı bilginin yerini yenisi aldı.");
  });
});

describe("a rule that code answered from the customer's list", () => {
  it("not on it: it waits with the other answered rules, with the list and its day", () => {
    expect(closed(page())).toContain(
      "Kurallarınıza takılan bir şey yok. “Çok küçük” kuralı sizden bir sayı bekliyor. Söylerseniz ona da bakarız.",
    );
    expect(seen()).toContain("Aranmayacaklar listenize bakıldı (25.12.2026): 1 ad var, bu ad yok.");
  });

  it("a similar name: the question to the customer names it, and it stands there once", () => {
    const text = closed(page({ name: "Örnek Teneke Sanayi A.Ş." }));
    inOrder(
      text,
      "Önce tek cevap",
      "Sizden bir cevap bekliyoruz",
      ...["Çalışılmayacaklar listesinde.", "“Örnek Teneke” buna benziyor."],
      "Bu, Örnek Teneke Sanayi A.Ş. ile çalışmanıza engel mi?",
      ...["“Evet, engel”", "dosya kapanır", "“Hayır, değil”", "dosya sürer"],
    );
    expect(text).not.toContain("cevap bulunamadı");
  });

  it("the same name: the case is stopped, and the page says by what, without a claim", () => {
    const state = { state: "closed", kind: "closed", result: "stopped" };
    const none = { next_step: null, next_on: null, owner: null };
    const text = closed(page({ name: "Örnek Teneke", state: { ...state, ...none } }));
    inOrder(text, "Çalışmayın", "Çalışılmayacaklar listesinde.", "“Örnek Teneke” orada.", "Dosya");
  });
});

describe("a closed case", () => {
  const state = { state: "closed", kind: "closed", result: "dropped" };
  const none = { next_step: null, next_on: null, owner: null };
  it("says who closed it, when and why, and offers nothing to press in a copy", () => {
    const html = page({
      state: {
        ...state,
        ...none,
        who: `ours:${customer().ours[0]?.id}`,
        reason: "Bu yıl almıyoruz",
      },
    });
    inOrder(
      closed(html),
      "Bırakıldı",
      "Kapatan",
      "Örnek Kurucu, 25.12.2026",
      "Bu yıl almıyoruz",
      "Puan\n",
    );
    expect(html).not.toMatch(/<form|<button/);
  });
  it("without a reason, it says that too", () => {
    const html = page({
      state: { ...state, ...none, who: `ours:${customer().ours[0]?.id}`, reason: null },
    });
    inOrder(closed(html), "Kapatan", "Nedeni yazılmadı.", "Puan\n");
  });
});

describe("a case that is closed or set aside asks nobody anything", () => {
  const halfOpen: Change = {
    claims: (f) => {
      for (const s of f.signals) if (s.signal === "steady") s.answer = "half";
    },
  };
  const ASKS = /bekliyoruz|dosya kapanır|engel mi|Cevabınıza göre|adresinde arayın|Önce tek cevap/;
  const none = { next_step: null, next_on: null, owner: null };
  const closedNow = { state: "closed", kind: "closed", result: "dropped", ...none } as const;
  const aside = { state: "later", kind: "resting", next_step: "Yeniden bakılır" } as const;
  const broke: Change = {
    mode: "one",
    claims: (f) => {
      f.stops = [{ rule: "bankrupt", answer: "yes", claims: ["c"], why: "Karar yayımlanmış." }];
    },
  };
  const toLookUp: Change = {
    claims: (f) => {
      f.stops = [];
    },
    version: (v) => {
      for (const r of v.team.stop_rules)
        if (r.key === "bankrupt") r.look_up = "https://ornek-ilan.example/ara";
    },
  };

  it.each<[string, Change]>([
    ["one answer was missing", halfOpen],
    ["a stop rule waited for a yes or no", broke],
    ["a rule was still to be looked up", toLookUp],
  ])("%s", (_, change) => {
    expect(words(page(change))).toMatch(ASKS);
    expect(words(page({ ...change, state: closedNow }))).not.toMatch(ASKS);
    expect(words(page({ ...change, state: aside }))).not.toMatch(ASKS);
  });

  it("one that is set aside says so first, and still shows the rule somebody proved", () => {
    const text = closed(page({ ...broke, state: aside }));
    inOrder(text, "Örnek Ambalaj", "Sonra", "65 puan aldı");
    expect(text).toContain("Karar yayımlanmış.");
    // The score set it aside: then the team's word for that stands there.
    const low: Change = {
      claims: (f) => {
        for (const s of f.signals) s.answer = "none";
      },
    };
    inOrder(closed(page({ ...low, state: aside })), "Örnek Ambalaj", "Şimdilik gerek yok");
  });
});

describe("what the writer says", () => {
  const written: Change = { reading: () => {} };

  it("a mark never stands alone on a line: it hangs on the last word, and a second one may go down", () => {
    const html = page(written);
    expect(html).toMatch(/ikinci bir zam gelmeden\.\u00a0<span class="tag [^"]*">/);
    const two = page({ ...written, checks: (f) => f.checks.splice(0) });
    expect(two).toMatch(
      /genel müdür yürütüyor olabilir\.\u00a0<span class="tag[^>]*>.*?<\/span> <span class="tag warn/,
    );
    // A part of the score has its mark below its name.
    expect(html).toMatch(/Güvenli mi<\/span> <span class="tag/);
  });

  it("stands after why now and whom to call, in the team's order", () => {
    inOrder(
      closed(page(written)),
      "Değerlendirin",
      "65 puan aldı",
      "Neden şimdi",
      "Kimi arayalım",
      "Önerimiz",
      "Yıllık fiyatı şimdi bağlayalım",
      "yorumumuz",
      "Telefonda ilk cümle",
      "Yeni kavanoz fiyatınızı bir yıl sabit",
      "yorumumuz",
      "Ayakta mı",
      "Sıradaki adım",
      "Puan\n",
    );
  });

  it("stands on its part, and the part's claims open with one click", () => {
    const text = closed(page(written));
    inOrder(
      text,
      ...["Dosya", "Kim\n", "Karşınızda küçük bir atölye değil", "yorumumuz"],
      "2 bilgi, bir eksik",
    );
    expect(text).not.toContain("cam kavanoz üretiyor");
    expect(seen(written)).toContain("cam kavanoz üretiyor");
    // Without a line its first fact stands there.
    inOrder(text, "Mali durum", "Konkordato ya da iflas kaydı bulunmadı.");
  });

  it("shows on a click why we think so and the claims it rests on, and is no missing answer of the customer", () => {
    const html = page(written);
    inOrder(
      opened(html, "Karşınızda küçük"),
      "Neden böyle düşünüyoruz",
      "Kendi sayfası holdingin çatısı altında olduğunu söylüyor.",
      "Dayandığı bilgiler",
      "Örnek Ambalaj cam kavanoz üretiyor",
    );
    expect(seen(written)).not.toMatch(/Sizin söyledikleriniz|reading_/);
    inOrder(seen(written), "3 yorum yazdı, 4 dakika", "3 yorum denetledi, 1 dakika");
  });

  it("each reason leads to its claim, with the page behind it", () => {
    const html = page(written);
    const to = /href="#(b\d+)-\d+">Örnek Ambalaj cam kavanoz/.exec(html)?.[1];
    inOrder(
      words(html.slice(html.indexOf(`<dl id="${to}">`))),
      "Kaynak",
      "Hakkımızda",
      "Alıntı",
      "Örnek Holding çatısı altında cam kavanoz üretiyoruz.",
      "Doğruladı.",
    );
  });

  it("a page of a file says its number beside the link", () => {
    const address = "https://ornek-ambalaj.example/basin/bulten.pdf#page=2";
    const html = page({
      written: (w) => Object.assign(w.claims[0] ?? {}, { source_address: address }),
    });
    expect(html).toContain(`href="${address}"`);
    expect(words(html)).toMatch(/Hakkımızda\s*, sayfa 2/);
  });

  it("several claims it rests on stand under one word", () => {
    const html = page({
      reading: (f) => {
        for (const l of f.lines) if (l.about === "who") l.claims = [1, 2, 3];
      },
    });
    const inside = opened(html, "Karşınızda küçük");
    expect(inside.match(/Dayandığı bilgiler/g)).toHaveLength(1);
    inOrder(inside, "Dayandığı bilgiler", "cam kavanoz üretiyor", "iflas kaydı bulunmadı");
  });

  it("a fact about the customer's own work opens its address in the profile", () => {
    const html = page({
      reading: (f) => {
        for (const l of f.lines) if (l.about === "who") l.profile = ["main-goods"];
      },
    });
    inOrder(
      opened(html, "Karşınızda küçük"),
      "Sizin hakkınızda",
      "En çok cam kavanoz ve karton kutu alıyor.",
    );
    expect(html).toContain('href="https://ornek-mutfak.example/urunler"');
  });

  it("over a folded part, what we could not find is counted outside the fold", () => {
    const text = closed(
      page({
        reading: (f) => {
          for (const l of f.lines) if (l.about === "who") l.about = "money";
          f.lines = f.lines.map((l) => (l.about === "money" ? { ...l, claims: [3] } : l));
        },
        claims: (f) => Object.assign(f.claims[3] ?? {}, { question: "trouble" }),
      }),
    );
    inOrder(text, "Mali durum", "Karşınızda küçük", "Bir bilgi, bir eksik");
  });

  it("is taken back when a claim it rests on falls, and the part looks as before", () => {
    const html = page({
      ...written,
      written: (w) => {
        const [first] = w.checks;
        for (const claim_id of ["a", "b"])
          w.checks.push({ ...first, claim_id, verdict: "does_not_hold" } as never);
      },
    });
    const text = closed(html);
    expect(text).not.toMatch(/Karşınızda küçük|Yıllık fiyatı şimdi|Yeni kavanoz fiyatınızı/);
    inOrder(
      text,
      "Önerimiz",
      "Geri çekildi: dayandığı bir bilgi bugün doğrulanmış değil.",
      "Puan\n",
    );
    inOrder(text, "Kim\n", "genel müdür yürütüyor olabilir.", "tahmin");
    inOrder(words(html.slice(html.indexOf("Kim</h3>"))), "Önceki yorumumuz", "Karşınızda küçük");
  });

  it.each(["does_not_hold", "cannot_open"])(
    "is taken back too when the ground two steps below it %s, and the guess between says so",
    (verdict) => {
      const onGuess: Change = {
        reading: (f) => {
          for (const l of f.lines) if (l.about === "idea") l.claims = [2, 5];
        },
      };
      expect(closed(page(onGuess))).toContain("Yıllık fiyatı şimdi bağlayalım");
      // The guess about who buys (5) rests on the owner's own page (1). That one falls.
      const html = page({
        ...onGuess,
        written: (w) => {
          w.checks.push({ ...w.checks[0], claim_id: "a", verdict } as never);
        },
      });
      expect(closed(html)).not.toContain("Yıllık fiyatı şimdi bağlayalım");
      inOrder(
        closed(html),
        "Önerimiz",
        "Geri çekildi: dayandığı bir bilgi bugün doğrulanmış değil.",
      );
      expect(closed(html)).toContain("Yeni kavanoz fiyatınızı");
      inOrder(
        opened(html, "Satın alma görüşmelerini", "first"),
        "dayandığı bir bilgi bugün doğrulanmış değil",
      );
    },
  );

  it("a line that fell in its own check is taken back, and says why inside", () => {
    const html = page({
      ...written,
      written: (w) => {
        const [first] = w.checks;
        for (const about of ["idea", "who"]) {
          const line = w.claims.find((c) => c.question === `reading_${about}`);
          const saw = "Dayandığı cümlelerin hiçbirinde ay yok.";
          w.checks.push({ ...first, claim_id: line?.id, verdict: "does_not_hold", saw } as never);
        }
      },
    });
    const text = closed(html);
    expect(text).not.toMatch(/Karşınızda küçük|Yıllık fiyatı şimdi/);
    inOrder(text, "Önerimiz", "Geri çekildi: denetçi doğrulamadı.", "Puan\n");
    inOrder(words(html.slice(html.indexOf("Kim</h3>"))), "Önceki yorumumuz", "Karşınızda küçük");
    expect(opened(html, "Karşınızda küçük")).toContain("Dayandığı cümlelerin hiçbirinde ay yok.");
  });

  it("a line the checker hasn't looked at yet isn't shown as ours, and the page says that it waits", () => {
    const html = page({
      ...written,
      written: (w) => {
        const lines = w.claims.filter((c) => c.question.startsWith("reading_")).map((c) => c.id);
        w.checks = w.checks.filter((k) => !lines.includes(k.claim_id));
      },
    });
    const text = closed(html);
    expect(text).not.toMatch(/Karşınızda küçük|Yıllık fiyatı şimdi|Yeni kavanoz fiyatınızı/);
    inOrder(text, "Önerimiz", "Yazıldı, ama denetçi henüz bakmadı.", "Telefonda ilk cümle");
    expect(text).not.toContain("Geri çekildi");
    // Its part begins with a fact, as if there were no line. The line itself waits inside, with its mark.
    const part = words(html.slice(html.indexOf("Kim</h3>")));
    inOrder(part, "Denetlenmemiş yorumumuz", "Karşınızda küçük", "denetlenmedi");
    expect(part.slice(0, part.indexOf("Karşınızda"))).not.toContain("Önceki");
  });

  it("a later file of the writer takes the place of the earlier one", () => {
    const text = closed(
      page({
        ...written,
        written: (w) => {
          const line = { about: "idea", text: "Beklemek daha iyi.", because: "x", claims: [2] };
          write(w, { lines: [line] } as never, "2026-12-25T09:00:00.000000+00:00");
        },
      }),
    );
    expect(text).toContain("Beklemek daha iyi.");
    expect(text).not.toContain("Yıllık fiyatı şimdi bağlayalım");
    expect(text).toContain("Yeni kavanoz fiyatınızı");
  });

  it("nothing of it opens the page of a case that is stopped or closed", () => {
    const none = { next_step: null, next_on: null, owner: null };
    const stopped = { state: "closed", kind: "closed", result: "stopped", ...none };
    const text = closed(page({ ...written, name: "Örnek Teneke", state: stopped }));
    expect(text).not.toMatch(/Önerimiz|Telefonda ilk cümle|Kimi arayalım/);
  });
});

/** A rule that only warns: a product of theirs was called back. The researcher found it, and the checker saw it. */
const RECALLED = "Bakanlık bir kavanoz modelini toplattı.";
const LIST = "https://ornek-liste.example/ara";
type Said = { answer: "yes" | "no" | "unknown"; why?: string; checked?: boolean; list?: string };
const recalled = ({ answer, why, checked = true, list }: Said, more: Change = {}): Change => ({
  ...more,
  version: (v) => {
    v.team.events.push({ key: "recall", name: "Toplatma", fresh_days: 730 });
    v.team.stop_rules.push({
      ...{ key: "recalled", name: "Ürünü toplatıldı", active: true, events: ["recall"] },
      ...{ stops_when: "Son iki yılda bir ürünü toplatıldıysa", ...(list && { look_up: list }) },
      modes: { one: "warn", list: "warn" },
    });
    more.version?.(v);
  },
  claims: (f) => {
    const [, news] = f.claims;
    if (news && answer === "yes")
      f.claims.push({
        ...news,
        key: "r",
        event: "recall",
        happened_on: "2026-11-05",
        text: RECALLED,
      });
    const claims = answer === "yes" ? ["r"] : [];
    f.stops.push({ rule: "recalled", answer, claims, why: why ?? "Haberde yazıyor." } as never);
    more.claims?.(f);
  },
  checks: (f) => {
    if (answer === "yes" && checked)
      f.checks.push({ claim: 6, verdict: "holds", saw: "Model ve gün aynı." });
    more.checks?.(f);
  },
});

describe("a rule that only warns", () => {
  it("stands under the verdict and above why now, with its day, its source and the official address", () => {
    const html = page(recalled({ answer: "yes", list: LIST }));
    inOrder(
      closed(html),
      "Değerlendirin",
      "Aramadan önce okuyun",
      "Ürünü toplatıldı",
      "05.11.2026",
      RECALLED,
      "ornek-haber.example",
      "ornek-liste.example",
      "Neden şimdi",
    );
    const box = html.slice(html.indexOf('class="alarm"'), html.indexOf("Neden şimdi"));
    expect(box).toContain('href="https://ornek-haber.example/kavanoz-zammi"');
    expect(box).toContain(`href="${LIST}"`);
  });

  it("is the only red on the page", () => {
    const html = page({
      ...recalled({ answer: "yes" }),
      written: (w) =>
        w.checks.push({ ...w.checks[0], claim_id: "a", verdict: "does_not_hold" } as never),
    });
    expect(html).toContain("denetimi geçmedi");
    expect(html.match(/--nw-risk\b/g)).toHaveLength(
      html.match(/\.alarm[^{]*\{[^}]*--nw-risk/g)?.length ?? 0,
    );
  });

  it("changes the sentence about the rules, and is no rule that holds the call back", () => {
    const text = closed(page(recalled({ answer: "yes" })));
    expect(text).toContain(
      "Kurallarınıza takılan bir şey yok. Aramadan önce yukarıdaki uyarıyı okuyun.",
    );
    expect(text).not.toMatch(/engel bir şey bulmadık|engel bir kural var/);
  });

  it("while nobody has checked it, it is no fact at the top: it is said with its mark", () => {
    const text = closed(page(recalled({ answer: "yes", checked: false, list: LIST })));
    expect(text).not.toContain("Aramadan önce okuyun");
    inOrder(
      text,
      "Karar verirken bilin",
      "“Ürünü toplatıldı”: Haberde yazıyor.",
      "denetlenmedi",
      "Puan\n",
    );
  });

  it("nobody could say: the step before the first message has the address and the word of the answer", () => {
    const why = "Haberlerde bulamadık. Bir kişi ornek-gida.example’de “Örnek” diye aramalı.";
    const text = closed(page(recalled({ answer: "unknown", why, list: LIST })));
    inOrder(text, "Aramadan önce siz kontrol edin", `Ürünü toplatıldı. ${why}`, "Sıradaki adım");
    expect(text).not.toContain("ornek-liste.example");
  });

  it("nobody answered it: the step has the rule's own address", () => {
    const text = closed(
      page(recalled({ answer: "unknown", list: LIST }, { claims: (f) => f.stops.splice(1) })),
    );
    inOrder(text, "Aramadan önce siz kontrol edin", "Ürünü toplatıldı:", "ornek-liste.example");
  });

  it("without an official list, not knowing stays quiet: it waits with the other rules", () => {
    const html = page(recalled({ answer: "unknown", why: "Haberlerde bulamadık." }));
    expect(closed(html)).not.toMatch(/Ürünü toplatıldı|Karar verirken bilin/);
    expect(closed(html)).toContain("Kurallarınıza takılan bir şey yok.");
    inOrder(
      opened(html, "Kurallarınıza takılan"),
      "Ürünü toplatıldı",
      "bilinmiyor",
      "Haberlerde bulamadık.",
    );
  });
});

describe("under the line", () => {
  /** Nobody found out how steady they are or how many plants they have, and only the customer knows its share. */
  const tooLittle: Change = {
    claims: (f) => {
      f.stops = [];
      const text = "Kaydı açamadık. Bir kişi ornek-kayit.example’de “Örnek Ambalaj” diye aramalı.";
      Object.assign(f.claims[2] ?? {}, { mark: "unknown", value: null, absent: false, text });
      for (const l of f.claims[2]?.looked_at ?? []) l.opened = "refused";
      for (const s of f.signals)
        if (s.signal === "steady") Object.assign(s, { answer: "unknown", why: "Kayıt kapalı." });
    },
  };
  /** Everything was found, and it is not enough. */
  const low: Change = {
    claims: (f) => {
      for (const s of f.signals)
        if (s.signal !== "recent_change") Object.assign(s, { answer: "none", claims: ["c"] });
    },
  };
  const later = { state: "later", kind: "resting", next_step: "Yeniden bakılır" } as const;
  const CALL = /Kimi arayalım|Önerimiz|Telefonda ilk cümle|Ayakta mı|siz kontrol edin/;

  it("known and not enough: don't call, when it is looked at again, and all about calling in one row", () => {
    const html = page({ ...low, reading: () => {}, state: { ...later, next_on: "2027-02-23" } });
    const text = closed(html);
    inOrder(
      text,
      "Şimdilik gerek yok",
      "25 puan aldı. 60’ın altındakini aramanızı önermiyoruz.",
      "Taze bir olay var mı",
      "Kavanoz fiyatlarına yüzde 12 zam yaptı.",
      "Sıradaki adım",
      "23.02.2027’ye kadar yeniden bakılır.",
      "Yine de aramak isterseniz",
      "Puan\n",
    );
    expect(text).not.toMatch(CALL);
    expect(text).not.toMatch(/Neden şimdi|bakış/);
    inOrder(
      opened(html, "Yine de aramak isterseniz"),
      ...["Kimi arayalım", "Önerimiz", "Telefonda ilk cümle", "Ayakta mı"],
    );
  });

  it("too little is known: it says so, and which looks could change it, the most points first", () => {
    const html = page({ ...tooLittle, reading: () => {} });
    const text = closed(html);
    inOrder(
      text,
      "Karar verecek kadar bilmiyoruz",
      "25 puan aldı. 60’ın altındakini aramanızı önermiyoruz. 3 sorunun cevabı kesin değil: puan en çok 100 olabilir.",
      "Kararı değiştirebilecek 2 bakış",
      ...[
        "Kaydı açamadık. Bir kişi ornek-kayit",
        "40 puan",
        "Bakılacak yer",
        "ornek-kayit.example",
      ],
      ...["dörtte birinden fazla mı?", "15 puan"],
      "Hepsi olumlu çıkarsa puan 80 olur, bu da 60’a yeter.",
      "Sıradaki adım",
      "Yine de aramak isterseniz",
    );
    expect(text).not.toMatch(CALL);
    // The sentence says itself what to look at and why we don't know, so the question it would answer isn't there.
    expect(text).not.toMatch(/Neden bilmiyoruz|ödeme sorunu ya da durma haberi/);
  });

  it("a look the customer can answer shows their question, and why we don't know behind a click", () => {
    const asks = (more: (f: ClaimsFile) => void = () => {}) =>
      page({
        claims: (f) => {
          tooLittle.claims?.(f);
          more(f);
        },
        version: (v) => {
          const steady = v.team.score.flatMap((p) => p.signals).find((s) => s.key === "steady");
          if (steady) steady.customer_question = "Kayda bakar mısınız: adı geçiyor mu?";
          // One answer alone doesn't bring it over.
          v.team.limits.line = 95;
        },
      });
    const html = asks();
    const where = ["Bakılacak yer", "ornek-kayit.example"];
    inOrder(closed(html), "Kayda bakar mısınız", "40 puan", ...where, "Neden bilmiyoruz");
    expect(closed(html).split("Sıradaki adım")[0]).not.toContain("Kaydı açamadık.");
    expect(opened(html, "Neden bilmiyoruz", "first")).toContain("Kaydı açamadık. Bir kişi");
    // Two signals wait on it, and one of them has no question of its own: then the sentence stands there too.
    const both = closed(
      asks((f) => {
        for (const s of f.signals) if (s.signal === "backup_plant") s.claims = ["c"];
      }),
    );
    inOrder(both, "Kayda bakar mısınız", "60 puan", "Kaydı açamadık. Bir kişi", ...where);
    expect(both.split("dörtte birinden")[0]).not.toContain("Neden bilmiyoruz");
  });

  it("a site only the sentence names stands as plain words, until one of us has written it down", () => {
    const names: Change = {
      claims: (f) => {
        tooLittle.claims?.(f);
        const c = f.claims[2];
        if (c) c.text = "Kaydı açamadık. Bir kişi yabanci.example’de aramalı.";
      },
    };
    const place = /Bakılacak yer: <a [^>]*href="https:\/\/yabanci\.example\/?"/;
    const html = page(names);
    inOrder(closed(html), "Kaydı açamadık", "Bakılacak yer: yabanci.example");
    expect(html).not.toContain('href="https://yabanci.example');
    expect(page(names, ["ornek.example", "yabanci.example"])).toMatch(place);
    const inTheFile: NonNullable<NonNullable<Change>["version"]> = (v) => {
      v.team.closed_hosts = ["yabanci.example"];
    };
    expect(page({ ...names, version: inTheFile })).toMatch(place);
  });

  it("a page the checker couldn't open is a look at that page, with the question it answers", () => {
    const html = page({
      claims: tooLittle.claims,
      checks: (f) => {
        for (const k of f.checks) if (k.claim === 2) k.verdict = "cannot_open";
      },
    });
    inOrder(
      closed(html),
      ...["3 bakış", "25 puan"],
      ...["Bakılacak yer", "ornek-haber.example/kavanoz-zammi", "Neden bilmiyoruz"],
    );
  });

  it("the team's own words for that stand there, and set aside it says the same", () => {
    const text = closed(
      page({
        ...tooLittle,
        version: (v) =>
          Object.assign(v.team.words.verdict ?? {}, { too_little_known: "Az biliyoruz" }),
        state: later,
      }),
    );
    inOrder(text, "Az biliyoruz", "2 bakış", "Yine de aramak isterseniz");
  });

  it("looks that are not enough together promise no other decision", () => {
    const text = closed(
      page({
        version: (v) => (v.team.limits.line = 90),
        claims: (f) => {
          tooLittle.claims?.(f);
          for (const s of f.signals) if (s.signal === "recent_change") s.answer = "unknown";
        },
      }),
    );
    inOrder(
      text,
      "En çok puan getirecek 2 bakış",
      "Hepsi olumlu çıkarsa puan 55 olur. 90’a ulaşmak için kalan sorular da açılmalı.",
    );
    expect(text).not.toContain("Kararı değiştirebilecek");
  });

  it("a warning stays above the row, where nobody has to open anything", () => {
    const text = closed(page(recalled({ answer: "yes" }, low)));
    inOrder(text, "Şimdilik gerek yok", "Aramadan önce okuyun", RECALLED, "Yine de aramak");
  });

  it("what a person looks up before a call stands in the row, also when the case is set aside", () => {
    const html = page({
      ...low,
      version: withLookUp,
      state: later,
      claims: (f) => {
        low.claims?.(f);
        f.stops = [];
      },
    });
    expect(closed(html)).not.toMatch(/ornek-ilan|cevabını bulamadık/);
    expect(opened(html, "Yine de aramak isterseniz")).toContain("ornek-ilan.example");
  });

  it("closed by a person, it shows neither looks nor the row", () => {
    const state = {
      state: "closed",
      kind: "closed",
      result: "dropped",
      next_step: null,
      next_on: null,
    };
    expect(words(page({ ...tooLittle, state: { ...state, owner: null } }))).not.toMatch(
      /bakış|Yine de aramak/,
    );
  });
});

describe("a case that a rule stopped", () => {
  const state = {
    ...{ state: "closed", kind: "closed", result: "stopped" },
    ...{ next_step: null, next_on: null, owner: null },
  };
  const why = "Evet: ikisi de aynı kavanozu satıyor, bugünkü müşteriniz Örnek Süt de.";
  const rival: Change = {
    state,
    claims: (f) => (f.stops = [{ rule: "bankrupt", answer: "yes", claims: ["a"], why }]),
    version: (v) => {
      v.profile.clients = [
        { name: "Örnek Süt", sells: "Kavanozda yoğurt", address: "https://ornek-sut.example" },
        { name: "Örnek Un", sells: "Un" },
      ];
    },
  };

  it("names the rule and its reason, the client it is about, and the fact about the brand", () => {
    const html = page(rival);
    const text = closed(html);
    inOrder(
      text,
      ...["Çalışmayın", "İflas etmiş.", why],
      ...["Müşteriniz", "Örnek Süt: Kavanozda yoğurt", "ornek-sut.example"],
      ...["Örnek Ambalaj cam kavanoz üretiyor", "Dosya"],
    );
    expect(text).not.toContain("Örnek Un");
  });

  it("has no points, no open questions and no list of rules nobody looked at", () => {
    const all = words(page({ ...rival, version: (v) => (rival.version?.(v), withLookUp(v)) }));
    expect(all).not.toMatch(/Puan|puan |sınır|Açık sorular|bilinmiyor \/|Neden şimdi|Çok küçük/);
    expect(all).not.toMatch(/Karar verirken bilin|Yine de aramak|bakış\b/);
    inOrder(all, HISTORY, "Bir kural durdurdu");
  });
});

describe("who said it", () => {
  /** The question of the newest version has another name than the one the claim was written for. */
  const renamed: Change = {
    version: (v) => {
      for (const q of v.team.questions) if (q.key === "trouble") q.key = "money_trouble";
    },
  };
  it("an agent's claim is never the customer's word, also when its question is gone", () => {
    const text = closed(page(renamed));
    expect(text).not.toMatch(/Sizin söyledikleriniz|Cevap verdi/);
    inOrder(text, "Dosya", "Artık sorulmayan sorulardan", HISTORY);
    expect(seen(renamed)).toContain("Konkordato ya da iflas kaydı bulunmadı.");
  });

  it("the customer's words and ours stand apart", () => {
    const told = { key: "our_share", answer: "full" as const, text: "Evet, yarısı." };
    expect(closed(page({ told }))).toContain("Sizin söyledikleriniz");
    const ours = closed(
      page({
        told,
        written: (w) =>
          Object.assign(w.claims.at(-1) ?? {}, { who: `ours:${customer().ours[0]?.id}` }),
      }),
    );
    inOrder(ours, "newworker’ın ekledikleri", "Evet, yarısı.");
    expect(ours).not.toContain("Sizin söyledikleriniz");
  });
});

describe("the history", () => {
  it("shows when the work was done, as its file says, and what it led to", () => {
    const text = opened(page({ reading: () => {} }), HISTORY);
    inOrder(
      text,
      "25.12.2026 10:12",
      "Araştırmacı (yazılım)",
      "4 bilgi yazdı, bir şeyi bulamadı, 12 dakika",
    );
    inOrder(text, "Denetçi (yazılım)", "4 bilgi denetledi, 6 dakika. Puan 65 oldu");
    expect(text).not.toMatch(/Sistem|Durum:|satır var|Ekibin ayarı/);
  });

  it("says so when only the moment it came in is known", () => {
    const text = opened(
      page({
        written: (w) => {
          for (const l of w.log) l.ended_at = null;
        },
      }),
      HISTORY,
    );
    inOrder(
      text,
      "25.12.2026 11:10",
      "4 bilgi yazdı, bir şeyi bulamadı, 12 dakika. İşin saati yazılı değil, bu saat buraya konduğu an",
    );
  });

  it("a person who moves the case stands there with their reason", () => {
    const text = opened(
      page({
        state: { reason: "Önce bütçe konuşulacak", who: `theirs:${customer().people[0]?.id}` },
      }),
      HISTORY,
    );
    inOrder(text, "Örnek Yönetici", "“Karar bekliyor” durumuna aldı: Önce bütçe konuşulacak");
  });

  it("the same step several times within a minute is one line", () => {
    const again: Change = {
      written: (w) => {
        const last = w.states.at(-1);
        const who = `ours:${customer().ours[0]?.id}`;
        const move = (at: string) =>
          ({ ...last, who, reason: "Eksikler tamamlanıyor", at }) as never;
        for (const at of ["10:05", "10:21", "10:48", "12:02"])
          w.states.push(move(`2026-12-25T09:${at}.000000+00:00`));
      },
    };
    const text = opened(page(again), HISTORY);
    expect(text.match(/Eksikler tamamlanıyor/g)).toHaveLength(2);
    expect(text.match(/^\d\d\.\d\d\.\d{4} \d\d:\d\d$/gm)).toHaveLength(5);
  });

  it("says which part moved the points, and why", () => {
    /** The check that came last held a claim back, or a new answer came. */
    const twice = (change: object): string =>
      opened(
        page({
          written: (w) => {
            const [one] = w.scores;
            const at = "2026-12-25T08:15:00.000000+00:00";
            w.scores.unshift({ ...one, id: "s0", n: 0, at } as never);
            for (const a of w.answers.filter((x) => x.score_id === "s1"))
              w.answers.push({
                ...a,
                score_id: "s0",
                ...(a.key === "steady" ? { proven: 0 } : {}),
              });
            Object.assign(w.scores[0] ?? {}, { proven: 25 });
            Object.assign(w.answers.find((a) => a.key === "steady") ?? {}, change);
          },
        }),
        HISTORY,
      );
    inOrder(
      twice({}),
      ...["Puan 25 oldu", "Denetçi", "Puan 25 idi, 65 oldu"],
      "Güvenli mi, 0 yerine 40 puan: Kayıtlarda olay yok.",
    );
    expect(twice({ said: "full", held_back: "failed_check" })).toContain(
      "Güvenli mi, 0 yerine 40 puan: Cevap “tam” idi ama sayılmadı: dayandığı bilgi denetimi geçmedi.",
    );
  });

  it("no step is later than the page itself", () => {
    const html = page({
      written: (w) => {
        const last = w.log.at(-1);
        if (last) last.ended_at = "2026-12-25T08:21:30+00:00";
      },
    });
    expect(closed(html)).toContain("25.12.2026 11:21 itibarıyla");
    expect(opened(html, HISTORY)).toContain("25.12.2026 11:21");
  });
});

describe("whom to call", () => {
  it("a guess about what to do is our advice, one about who somebody is stays a guess", () => {
    const text = closed(
      page({
        version: (v) => {
          for (const q of v.team.questions) if (q.key === "buyer") delete q.about;
        },
      }),
    );
    inOrder(text, "Kimi arayalım", "genel müdür yürütüyor olabilir.", "önerimiz");
    expect(closed(page())).not.toContain("önerimiz");
  });

  it("a guess is no name: the page says that none was found, and shows the guess", () => {
    inOrder(
      closed(page()),
      "Kimi arayalım",
      "Bir kişinin adı bulunamadı.",
      "genel müdür yürütüyor olabilir.",
      "tahmin",
    );
  });

  it("a name that was found stands there itself", () => {
    const text = closed(
      page({
        written: (w) =>
          Object.assign(w.claims[4] ?? {}, {
            ...{ mark: "sourced", text: "Satışın başında Örnek Kişi var.", value: "Örnek Kişi" },
          }),
      }),
    );
    inOrder(text, "Kimi arayalım", "Satışın başında Örnek Kişi var.");
    expect(text).not.toContain("adı bulunamadı");
  });

  it("an old page about who sits where has its year beside it, a fresh one doesn't", () => {
    const from = (source_date: string | null, question = "buyer") =>
      closed(
        page({
          written: (w) =>
            Object.assign(w.claims[4] ?? {}, {
              ...{ mark: "sourced", text: "Örnek Kişi satış müdürü oldu.", source_date, question },
            }),
        }),
      );
    inOrder(from("2022-02-14"), "Örnek Kişi satış müdürü oldu.", "2022 tarihli sayfa", "Sıradaki");
    for (const text of [from("2026-01-10"), from(null), from("2022-02-14", "owner")])
      expect(text).not.toContain("tarihli sayfa");
  });

  it("gives a home page no day, whatever its code said", () => {
    const from = (source_address: string) =>
      words(
        page({
          written: (w) =>
            Object.assign(w.claims[0] ?? {}, { source_address, source_date: "2023-06-15" }),
        }),
      );
    expect(from("https://ornek-ambalaj.example/hakkimizda")).toContain(
      "Sayfanın tarihi 15.06.2023",
    );
    expect(from("https://ornek-ambalaj.example/")).not.toContain("Sayfanın tarihi 15.06.2023");
  });

  /** What a real case holds: four ways, two people, and an advice that names one of each. */
  const many: Change = {
    written: (w) => {
      const advice = w.claims[4];
      if (!advice) return;
      advice.text = "Önce 0212 000 00 01 numarasını arayıp genel müdürü isteyin.";
      const add = (id: string, text: string, value: string | null, about_person: string | null) =>
        w.claims.push({ ...advice, id, mark: "sourced", text, value, about_person } as never);
      add("p1", "Haberde Örnek Kişi satış müdürü.", "Örnek Kişi", "p1");
      add("p2", "Örnek Yetkili genel müdür.", "Örnek Yetkili", "p2");
      add("w1", "Site bir e-posta adresi veriyor.", "bilgi@ornek-ambalaj.example", null);
      add("w2", "Santral 0212 000 00 01.", "02120000001", null);
      add("w3", "Basın için ayrı bir adres yok.", null, null);
      w.ties.push({ from_claim: "e", to_claim: "p2", kind: "rests_on" });
    },
  };
  it("three lines: the advice, the person it rests on, the way it names. The rest is one click away", () => {
    const html = page(many);
    const text = closed(html);
    const block = text.slice(text.indexOf("Kimi arayalım"), text.indexOf("Ayakta mı"));
    inOrder(
      block,
      ...["Önce", "0212 000 00 01", "numarasını arayıp", "tahmin", "Örnek Yetkili genel müdür."],
      ...["Santral", "0212 000 00 01"],
      "Diğer yollar ve ayrıntılar",
    );
    expect(block).not.toMatch(/Örnek Kişi|e-posta|Basın için/);
    inOrder(
      opened(html, "Diğer yollar"),
      ...["Örnek Kişi satış müdürü", "e-posta adresi", "Basın için ayrı bir adres yok."],
    );
  });
});

describe("the sentence the page opens with", () => {
  const opens = (front: object, change: Change = {}): Change => ({
    ...change,
    version: (v) => {
      Object.assign(v.team.front ?? {}, front);
      change.version?.(v);
    },
  });
  const above = (change: Change) => closed(page(change)).split("Bu tedarikçi 100")[0] ?? "";
  const OWNER = "Örnek Holding'e ait.";
  const reason = { line: "idea", questions: ["owner"] };

  it("is the writer's line, over the verdict, and that line stands nowhere else", () => {
    const html = page(opens({ reason }, { reading: () => {} }));
    inOrder(
      closed(html),
      "Türkiye",
      "Yıllık fiyatı şimdi bağlayalım",
      "yorumumuz",
      "Değerlendirin",
    );
    expect(closed(html)).not.toContain("Önerimiz");
    expect(closed(html).split("Yıllık fiyatı şimdi")).toHaveLength(2);
    expect(closed(html)).toContain("Telefonda ilk cümle");
  });

  it("without that line, it is what ties the brand to the customer, a drawn conclusion before a bare fact", () => {
    inOrder(above(opens({ reason })), OWNER, "Değerlendirin");
    const both = { ...reason, questions: ["owner", "buyer"] };
    inOrder(above(opens({ reason: both })), "genel müdür yürütüyor olabilir.", "Değerlendirin");
  });

  it("with no tie, it is what happened last", () => {
    const none = { line: "idea", questions: ["plants"] };
    const text = above(opens({ reason: none }));
    inOrder(text, "Kavanoz fiyatlarına yüzde 12 zam yaptı.", "Değerlendirin");
    const no: Change = {
      claims: (f) => Object.assign(f.claims[0] ?? {}, { value: "no" }),
    };
    inOrder(above(opens({ reason }, no)), "Kavanoz fiyatlarına yüzde 12 zam", "Değerlendirin");
  });

  it("under the line only the tie stands there: the idea for a call waits in its row", () => {
    const low: Change = {
      reading: () => {},
      claims: (f) => {
        for (const s of f.signals)
          if (s.signal !== "recent_change") Object.assign(s, { answer: "none", claims: ["c"] });
      },
    };
    const html = page(opens({ reason }, low));
    inOrder(closed(html), OWNER, "Şimdilik gerek yok");
    expect(closed(html)).not.toContain("Yıllık fiyatı şimdi");
    expect(opened(html, "Yine de aramak isterseniz")).toContain("Yıllık fiyatı şimdi bağlayalım");
    const untied = opens({ reason: { line: "idea", questions: ["plants"] } }, low);
    expect(above(untied)).not.toContain("Kavanoz");
  });

  it("a closed case and a team that doesn't ask for it have none", () => {
    const none = { next_step: null, next_on: null, owner: null };
    const state = { state: "closed", kind: "closed", result: "dropped", ...none };
    expect(above(opens({ reason }, { state }))).not.toContain(OWNER);
    expect(above({})).not.toContain(OWNER);
  });
});

describe("one place for each answer", () => {
  const front =
    (more: object): NonNullable<NonNullable<Change>["version"]> =>
    (v) => {
      const { front } = v.team;
      if (more && front) Object.assign(front, more);
      if (front?.contact) front.contact.part = "who";
    };
  const NOW = { about: "now", because: "Zam yeni.", claims: [2], profile: [] };
  const change: Change = {
    version: front({ now: "now" }),
    reading: (f) => f.lines.push({ ...NOW, text: "Zam bu ay geldi, teklif istemenin tam sırası." }),
  };

  it("the part that says why now stands under that heading, its line first, and not in the file again", () => {
    const text = closed(page(change));
    inOrder(text, "Neden şimdi", "Zam bu ay geldi", "yorumumuz", "yüzde 12 zam yaptı.", "Kimi ara");
    expect(text).not.toContain("Son durum");
    expect(text.split("Zam bu ay geldi")).toHaveLength(2);
    // Without that word in the team's file it is a part like any other.
    expect(closed(page({ reading: change.reading ?? (() => {}) }))).toContain("Son durum");
  });

  it("the part about whom to call waits behind the rest of that answer, and not in the file again", () => {
    const html = page(change);
    expect(closed(html)).not.toMatch(/\nKim\n/);
    inOrder(
      opened(html, "Diğer yollar ve ayrıntılar"),
      ...["Karşınızda küçük bir atölye değil", "cam kavanoz üretiyor", "Tesis sayısı bulunamadı."],
    );
  });

  it("under the line both stay in the file: nothing above speaks of them", () => {
    const text = closed(
      page({
        ...change,
        claims: (f) => {
          for (const s of f.signals)
            if (s.signal !== "recent_change") Object.assign(s, { answer: "none", claims: ["c"] });
        },
      }),
    );
    inOrder(text, "Şimdilik gerek yok", "Dosya", "Kim\n", "Son durum");
  });

  it("no claim is lost: each one still has its place on the page", () => {
    const ids = (html: string) => new Set(html.match(/<dl id="b\d+"/g));
    expect(ids(page(change))).toEqual(ids(page({ reading: change.reading ?? (() => {}) })));
  });
});

describe("the next step", () => {
  it.each([
    ["2026-12-31", "31.12.2026’ya kadar"],
    ["2027-01-01", "01.01.2027’ye kadar"],
    ["2029-01-01", "01.01.2029’a kadar"],
    ["2030-01-01", "01.01.2030’a kadar"],
  ])("%s is read aloud right", (next_on, words) =>
    expect(closed(page({ state: { next_on } }))).toContain(`${words} müşteri karar verir.`),
  );

  it("that a person typed stands as they typed it", () => {
    const text = closed(page({ state: { next_step: "Örnek Holding aranır" } }));
    expect(text).toContain("Örnek Holding aranır, son gün 01.01.2027. Sorumlu: Örnek Yönetici");
  });

  it("somebody of ours stands with our name", () => {
    const owner = `ours:${customer().ours[0]?.id}`;
    expect(closed(page({ state: { owner } }))).toContain("Sorumlu: Örnek Kurucu, newworker");
  });
});

describe("the file", () => {
  it("each part is one line, and the facts behind it open with one click and their number", () => {
    const html = page({
      written: (w) => {
        const [first] = w.claims;
        for (const [i, text] of ["Bir ağı var.", "İki ağı var.", "Üç ağı var."].entries())
          w.claims.push({ ...first, id: `n${i}`, question: "trouble", text } as never);
      },
    });
    const text = closed(html);
    const part = text.slice(text.indexOf("Mali durum"), text.indexOf(HISTORY));
    expect(part).toMatch(/^Mali durum\nKonkordato ya da iflas kaydı bulunmadı\.\n3 bilgi daha\n$/);
    inOrder(opened(html, "3 bilgi daha"), "Bir ağı var.", "İki ağı var.", "Üç ağı var.");
  });
});

describe("a closed case", () => {
  it("says how it ended, and a stopped one names its rule and the claim behind it", () => {
    const text = closed(
      page({
        claims: (f) => {
          for (const s of f.stops) s.answer = "yes";
        },
        state: {
          state: "closed",
          kind: "closed",
          result: "stopped",
          next_step: null,
          next_on: null,
          owner: null,
        },
      }),
    );
    inOrder(text, "Çalışmayın", "İflas etmiş", "Dosya");
    expect(text).not.toContain("Sıradaki adım");
  });
});

describe("the team's versions", () => {
  it("the one loaded last speaks, whatever its number is in the database the case was read into", () => {
    const text = seen({
      written: (w) => {
        const [now] = w.versions;
        if (!now) return;
        const file = structuredClone(now.file);
        for (const p of file.team.file_parts) p.name = `Eski ${p.name}`;
        w.versions.push({ ...now, id: "v0", n: 2, at: "2026-12-20T08:00:00+00:00", file });
      },
    });
    expect(text).not.toContain("Eski ");
  });

  /** A newer version in which every key has another name, over a case that was worked on with the one before it. */
  const anew = (w: ReturnType<typeof sampleCase>) => {
    const [first] = w.versions;
    if (!first) return;
    const file = structuredClone(first.file);
    const { team } = file;
    const signals = team.score.flatMap((p) => p.signals);
    for (const x of [team.agents, team.events, team.states, team.results, team.stop_rules].flat())
      Object.assign(x, { key: `${x.key}_two`, name: `${x.name} (yeni)` });
    for (const x of signals) x.key = `${x.key}_two`;
    w.versions.push({ ...first, id: "v2", n: 2, at: "2026-12-26T08:00:00+00:00", file });
  };
  /** The inner keys of a team that are no word of the page. */
  const KEY =
    /[a-z]+_[a-z_]+|\b(?:bankrupt|steady|researcher|checker|writer|kept|dropped|silent|declined|stopped|reading|later|closed)\b/g;

  it("a name the newest one dropped comes from the version that had it, and no inner key is ever shown", () => {
    const told = { key: "our_share", answer: "full", text: "Evet, üçte biri." } as const;
    const text = seen({ told, written: anew });
    expect(text).toContain("Bu tedarikçiden alımınız toplamın dörtte birinden fazla mı?");
    expect(text).toContain("Cevap verdi: Bu tedarikçiden alımınız");
    expect(text).toContain("Fiyat artışı, 01.12.2026");
    expect(text).toMatch(/^Araştırmacı \(yazılım\)$/m);
    expect(text.match(KEY)).toBeNull();
  });

  it("the same for a rule somebody answered, and for the state and the result a person gave", () => {
    const text = seen({
      told: { key: "bankrupt", answer: "no", text: "Hayır." },
      state: {
        state: "closed",
        kind: "closed",
        result: "dropped",
        who: "theirs:x",
        reason: "Pahalı",
      },
      written: (w) => {
        const [, last] = w.states;
        if (last) w.states.splice(1, 0, { ...last, state: "later", kind: "resting", result: null });
        anew(w);
      },
    });
    expect(text).toContain("Cevap verdi: İflas etmiş");
    expect(text).toContain("Dosyayı kapattı: Bırakıldı");
    expect(text).toContain("Dosyayı “Sonra” durumuna aldı");
    expect(text.match(KEY)).toBeNull();
  });

  it("a rule a person closed by, new in a version the last score didn't know, stands with its words", () => {
    const text = seen({
      state: {
        state: "closed",
        kind: "closed",
        result: "stopped",
        stop_rule: "moved_away",
        who: "theirs:x",
      },
      written: (w) => {
        const [first] = w.versions;
        const file = structuredClone(first?.file);
        const [rule] = file?.team.stop_rules ?? [];
        if (!first || !file || !rule) return;
        const more = {
          key: "moved_away",
          name: "Ülkeden çıkmış",
          stops_when: "Üretimi yurt dışındaysa",
        };
        file.team.stop_rules.push({ ...rule, ...more });
        w.versions.push({ ...first, id: "v2", n: 2, at: "2026-12-26T08:00:00+00:00", file });
      },
    });
    expect(text).toMatch(/Ülkeden çıkmış\.\s+Üretimi yurt dışındaysa\./);
    expect(text).not.toContain("undefined");
  });
});

describe("text from outside", () => {
  it("stays text, and only a web address becomes a link", () => {
    const html = page({
      written: (w) => {
        const c = w.claims[0];
        if (!c) return;
        c.text = '<img src=x onerror="alert(1)">';
        c.source_address = "javascript:alert(1)";
        c.source_title = "</style><script>";
        c.quote = "<claim 1> <mention 1>";
      },
    });
    expect(html).not.toMatch(/<img|<script|javascript:|href="(?!https?:|#[bm]\d+(-\d+)?")/);
    expect(words(html)).toContain('<img src=x onerror="alert(1)">');
    // The page's own marks for a claim are filled in only where the page itself put them.
    expect(words(html)).toContain("<claim 1> <mention 1>");
  });
});
