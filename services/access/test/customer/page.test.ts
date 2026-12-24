// What a reader sees on the page of a case (src/customer/page.ts). The words are read out of the HTML as they stand there.

import { describe, expect, it } from "vitest";
import { casePage } from "../../src/customer/page.js";
import { customer, sampleCase, write } from "./sample-case.js";

type Change = Parameters<typeof sampleCase>[0];
const page = (change?: Change) =>
  casePage(sampleCase(change), customer(), { tokens: ":root{--nw-night:#131312}", fonts: "" });

/** The words between the tags, one line for each piece. */
const words = (html: string) =>
  html
    .replace(/<head>.*?<\/head>/s, "")
    .replace(/<[^>]*>/g, "\n")
    .replace(
      /&(amp|lt|gt|quot|#39);/g,
      (_, c) => ({ amp: "&", lt: "<", gt: ">", quot: '"' })[c as string] ?? "'",
    )
    .replace(/\s*\n\s*/g, "\n")
    .trim();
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
/** Each of these stands after the one before it. */
const inOrder = (text: string, ...parts: string[]) => {
  let at = 0;
  for (const p of parts) {
    const found = text.indexOf(p, at);
    expect(found, `"${p}" after:\n${text.slice(0, at)}`).toBeGreaterThan(-1);
    at = found + p.length;
  }
};
const noRule = (f: Parameters<NonNullable<NonNullable<Change>["claims"]>>[0]) => {
  f.stops = [];
};

describe("before anything is opened", () => {
  it("the answer, why now and the next step come first, then the score, then the file", () => {
    inOrder(
      closed(page()),
      "Örnek Tedarikçi Ekibi, Örnek Mutfak",
      "Bu sayfa 25.12.2026",
      "tarihli bir kopya, kendini yenilemez",
      "Örnek Ambalaj",
      "Değerlendirin",
      "Kanıtlayabildiğimiz puan 65, sınır 60. Açık kalan sorular en çok 35 puan ekler.",
      "Neden şimdi",
      "01.12.2026",
      "Kavanoz fiyatlarına yüzde 12 zam yaptı.",
      "Sıradaki adım",
      "01.01.2027’ye kadar müşteri karar verir. Sorumlu: Örnek Yönetici",
      "Puan",
      "Dosya",
      "Kim",
      "Geçmiş",
    );
  });

  it("no source stands there, and one click shows it: the page, its words, both days and what the checker saw", () => {
    const html = page();
    expect(closed(html)).not.toContain("Kavanoza zam");
    const claim = opened(html, "Kavanoz fiyatlarına yüzde");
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
    inOrder(
      text,
      "“İflas etmiş”: bu durdurma kuralına cevap bulunamadı",
      "Kayıt açılmadı.",
      "Puan\n",
    );
    expect(closed(page())).not.toMatch(/cevap bulunamadı/);
  });

  it("a rule only a person may look up is one short step with its address, and no warning", () => {
    const at = "https://ornek-ilan.example/ara";
    const change: Change = {
      claims: (f) => {
        f.stops = [
          { rule: "bankrupt", answer: "unknown", claims: [], why: "Site programlara kapalı." },
        ];
      },
      version: (v) => {
        for (const r of v.team.stop_rules) if (r.key === "bankrupt") r.look_up = at;
      },
    };
    const html = page(change);
    inOrder(
      closed(html),
      "İlk mesajdan önce siz bakın",
      "İflas etmiş:",
      "adını",
      "ornek-ilan.example",
      "adresinde arayın, bir dakika sürer.",
      "Puan\n",
    );
    expect(html).toContain(`href="${at}"`);
    expect(words(html)).not.toMatch(/cevap bulunamadı|İflas etmiş: bilinmiyor/);
    // A person looked: it is an answer like any other, and the step is gone.
    const looked = page({ ...change, told: { key: "bankrupt", answer: "no", text: "Kayıt yok." } });
    expect(words(looked)).not.toContain("siz bakın");
  });

  it.each([
    ["among the rules the team wants to see first", true],
    ["among those nobody could answer", false],
  ])("a no that does not count is no no, %s", (_, first) => {
    const html = page({
      checks: (f) => Object.assign(f.checks[2] ?? {}, { verdict: "cannot_open" }),
      version: (v) => {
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
    const answer = (said: "none" | "unknown", why: string): Change => ({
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
      page({ claims: (f) => Object.assign(f.claims[1] ?? {}, { happened_on: "2027-11-30" }) }),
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
    expect(text).not.toContain("cevap bulunamadı");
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

  it("beside the points stands the answer, and the question under it", () => {
    inOrder(
      opened(page(), "Güvenli mi"),
      "İki yılda hiç kayıt yok",
      "40 / 40",
      "Son iki yılda ödeme sorunu ya da durma haberi var mı?",
      "Kayıtlarda olay yok.",
    );
  });

  it("a part says how many of its answers are missing, and one without any answer is unknown, not zero", () => {
    inOrder(closed(page()), "Güvenli mi", "1’i bilinmiyor", "40 / 60");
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
    expect(text).toContain("Kanıtlayabildiğimiz puan 25,");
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
      ...["Önce tek cevap", "Sizden bir cevap bekliyoruz", "İflas etmiş: bu doğru mu?"],
      ...["Karar yayımlanmış.", "Konkordato ya da iflas kaydı bulunmadı."],
      "Evet derseniz durur, hayır derseniz sürer.",
    );
    expect(closed(html)).not.toContain("bilmediğini");
    const after = closed(page({ ...broke, told: doesNotKnow("bankrupt") }));
    inOrder(
      after,
      ...["Önce tek cevap", "İflas etmiş: bu doğru mu?", "Karar yayımlanmış."],
      "Örnek Yönetici bilmediğini söyledi (25.12.2026). Bilen başka biri evet ya da hayır diyene kadar dosya burada bekler.",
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

  it("one answer missing: the question to the customer, and what it would bring", () => {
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
      "“Dörtte birden fazla” derseniz puan 60 olur ve sınırı geçer.",
    );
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

  it("asks about the rest of a half, and says what the points become", () => {
    const html = page(halfOpen(60));
    inOrder(
      closed(html),
      "Sizden bir cevap bekliyoruz",
      "Ödemelerinde hiç gecikme gördünüz mü?",
      "“İki yılda hiç kayıt yok” derseniz puan 65 olur ve sınırı geçer.",
    );
    inOrder(
      words(html),
      "Tek ve kapanmış bir olay var",
      "20 / 40",
      "Kalan 20 puan sizin cevabınıza bağlı: “Ödemelerinde hiç gecikme gördünüz mü?”",
    );
  });

  it("never says that one answer is enough when it is not: it names what is needed after it", () => {
    const text = closed(page(halfOpen(75)));
    expect(text).toContain(
      "“İki yılda hiç kayıt yok” derseniz puan 65 olur. Sınır 75, geçmesi için bir cevap daha gerekir: “Bu tedarikçiden alımınız toplamın dörtte birinden fazla mı?”",
    );
    expect(text).not.toContain("sınırı geçer");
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
    inOrder(text, "Örnek Ambalaj", "Sınırı geçti", "puan 65");
  });
});

describe("a claim", () => {
  it("a mark after a sentence stands in brackets for whoever hears or copies the page", () => {
    const guess = page().replace(/<[^>]*>/g, "");
    expect(guess).toMatch(/genel müdür yürütüyor olabilir\. \(tahmin\)/);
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
      opened(html, "Satın alma görüşmelerini"),
      "Dayandığı bilgilerden çıkıyor.",
      "Sayfada adı geçen tek yönetici o.",
      "Dayanağı",
      "cam kavanoz üretiyor",
    );
    expect(opened(html, "Satın alma görüşmelerini").split("Dayanağı")[0]).not.toMatch(/Doğruladı/);
  });

  it("a guess nobody has checked is marked like any other claim", () => {
    const html = page({ checks: (f) => (f.checks = f.checks.filter((c) => c.claim !== 5)) });
    inOrder(closed(html), "1 bilgiyi henüz kimse denetlemedi", "tahmin", "denetlenmedi");
    expect(opened(html, "Satın alma görüşmelerini")).toContain("Bunu henüz kimse denetlemedi.");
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
    inOrder(closed(html), "1 bilgiyi henüz kimse denetlemedi", "tahmin", "denetlenmedi");
    const inside = opened(html, "Satın alma görüşmelerini");
    expect(inside).toContain(
      "Denetçi uygun bulmuştu, ama dayandığı bir bilgi artık geçerli değil. Yeniden denetlenmedi.",
    );
    expect(inside).not.toContain("Dayandığı bilgilerden çıkıyor");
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
    expect(closed(page(fell))).toContain("Denetimde düşen bir bilgi");
    expect(closed(page(fell))).not.toContain("cam kavanoz üretiyor");
    expect(seen(fell)).toContain("cam kavanoz üretiyor");
  });

  it("we could not find out, and a guess, say so", () => {
    expect(closed(page())).toMatch(/genel müdür yürütüyor olabilir\.\n(\S*\n)?tahmin/);
    expect(closed(page())).toContain("Bulamadığımız bir bilgi");
    expect(opened(page(), "Satın alma görüşmelerini")).toContain("Neye dayanıyor");
  });

  it("one click shows what was searched for, and nothing of it stands there before", () => {
    const change: Change = {
      claims: (f) => {
        const d = f.claims[3];
        if (d) d.searched = ["Örnek Ambalaj fabrika", "Örnek Ambalaj <tesis>"];
      },
    };
    expect(opened(page(change), "Tesis sayısı bulunamadı.")).toMatch(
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
    expect(closed(html)).toContain("çelişki");
    expect(opened(html, "Satın alma görüşmelerini genel müdür yürütüyor olabilir. ")).toMatch(
      /Dayanağı\nÖrnek Ambalaj cam kavanoz/,
    );
    expect(words(html)).toMatch(/Bundan çıkardığımız\nSatın alma görüşmelerini/);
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
    const text = closed(page(again(null)));
    inOrder(text, "Artık başka birine ait.", "Önceki bakıştan 2 bilgi");
    expect(text).not.toMatch(/Örnek Holding'e ait|Üç fabrikası var/);
  });

  it("that a later one corrects gives way to it, and the others beside it stay", () => {
    const text = closed(page(again("a")));
    inOrder(text, "Üç fabrikası var.", "Artık başka birine ait.", "Önceki bakıştan bir bilgi");
    expect(text).not.toContain("Örnek Holding'e ait");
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
    expect(closed(page())).toContain("Durduran başka bir kural yok. Bir kurala bakılmıyor.");
    expect(seen()).toContain("Aranmayacaklar listenize bakıldı (25.12.2026): 1 ad var, bu ad yok.");
  });

  it("a similar name: the question to the customer names it, and it stands there once", () => {
    const text = closed(page({ name: "Örnek Teneke Sanayi A.Ş." }));
    inOrder(
      text,
      "Önce tek cevap",
      "Sizden bir cevap bekliyoruz",
      "Çalışılmayacaklar listesinde: bu doğru mu?",
      "“Örnek Teneke” buna benziyor.",
      "Evet derseniz durur, hayır derseniz sürer.",
    );
    expect(text).not.toContain("cevap bulunamadı");
  });

  it("the same name: the case is stopped, and the page says by what, without a claim", () => {
    const state = { state: "closed", kind: "closed", result: "stopped" };
    const none = { next_step: null, next_on: null, owner: null };
    const text = closed(page({ name: "Örnek Teneke", state: { ...state, ...none } }));
    inOrder(text, "Durduruldu", "Çalışılmayacaklar listesinde.", "“Örnek Teneke” orada.", "Puan\n");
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

describe("what the writer says", () => {
  const written: Change = { reading: () => {} };

  it("opens the page, in the team's order, then why now and whom to call", () => {
    inOrder(
      closed(page(written)),
      "Değerlendirin",
      "puan 65",
      "Önerimiz",
      "Yıllık fiyatı şimdi bağlayalım",
      "yorumumuz",
      "Telefonda ilk cümle",
      "Yeni kavanoz fiyatınızı bir yıl sabit",
      "yorumumuz",
      "Neden şimdi",
      "Kimi arayalım",
      "Sıradaki adım",
      "Puan\n",
    );
  });

  it("stands on its part, and the part's claims open with one click", () => {
    const text = closed(page(written));
    inOrder(text, "Dosya", "Kim\n", "Karşınızda küçük bir atölye değil", "yorumumuz", "3 kayıt");
    expect(text).not.toContain("cam kavanoz üretiyor");
    expect(seen(written)).toContain("cam kavanoz üretiyor");
    // A part without a line looks as it did.
    inOrder(text, "Mali durum", "Konkordato ya da iflas kaydı bulunmadı.");
  });

  it("shows on a click why we think so and the claims it rests on, and is no missing answer of the customer", () => {
    const html = page(written);
    inOrder(
      opened(html, "Karşınızda küçük"),
      "Neden böyle düşünüyoruz",
      "Kendi sayfası holdingin çatısı altında olduğunu söylüyor.",
      "Dayanağı",
      "Örnek Ambalaj cam kavanoz üretiyor",
    );
    expect(seen(written)).not.toMatch(/Sizin söyledikleriniz|reading_/);
    expect(seen(written)).toContain("3 yorum yazdı, 4 dakika");
  });

  it("each reason opens its claim, with the page behind it", () => {
    inOrder(
      opened(page(written), "Karşınızda küçük"),
      "Dayanağı",
      "Örnek Ambalaj cam kavanoz üretiyor",
      "Kaynak",
      "Hakkımızda",
      "Alıntı",
      "Örnek Holding çatısı altında cam kavanoz üretiyoruz.",
      "Doğruladı.",
    );
  });

  it("several claims it rests on stand under one word", () => {
    const html = page({
      reading: (f) => {
        for (const l of f.lines) if (l.about === "who") l.claims = [1, 2, 3];
      },
    });
    const inside = opened(html, "Karşınızda küçük");
    expect(inside.match(/Dayanağı/g)).toHaveLength(1);
    inOrder(inside, "Dayanağı", "cam kavanoz üretiyor", "Doğruladı.", "iflas kaydı bulunmadı");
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
    inOrder(text, "Mali durum", "Karşınızda küçük", "2 kayıt, 1’i bulunamadı");
  });

  it("is taken back when a claim it rests on falls, and the part looks as before", () => {
    const text = closed(
      page({
        ...written,
        written: (w) => {
          const [first] = w.checks;
          for (const claim_id of ["a", "b"])
            w.checks.push({ ...first, claim_id, verdict: "does_not_hold" } as never);
        },
      }),
    );
    expect(text).not.toMatch(/Karşınızda küçük|Yıllık fiyatı şimdi|Yeni kavanoz fiyatınızı/);
    inOrder(text, "Önerimiz", "Geri çekildi: dayandığı bir bilgi artık geçerli değil.", "Puan\n");
    inOrder(text, "Kim\n", "tahmin", "Önceki yorumumuz");
  });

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
    inOrder(text, "Kim\n", "Önceki yorumumuz");
    expect(opened(html, "Karşınızda küçük")).toContain("Dayandığı cümlelerin hiçbirinde ay yok.");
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
    inOrder(text, "Dosya", "Artık sorulmayan sorulardan", "Geçmiş");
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
    const text = opened(page({ reading: () => {} }), "Geçmiş");
    inOrder(text, "25.12.2026 10:12", "Araştırmacı", "5 bilgi yazdı, 12 dakika");
    inOrder(text, "Denetçi", "4 bilgi denetledi, 6 dakika. Puan 65 oldu");
    expect(text).not.toMatch(/Sistem|Durum:|satır var|Ekibin ayarı/);
  });

  it("says so when only the moment it came in is known", () => {
    const text = opened(
      page({
        written: (w) => {
          for (const l of w.log) l.ended_at = null;
        },
      }),
      "Geçmiş",
    );
    inOrder(
      text,
      "25.12.2026 11:10",
      "5 bilgi yazdı, 12 dakika. İşin saati yazılı değil, bu saat buraya konduğu an",
    );
  });

  it("a person who moves the case stands there with their reason", () => {
    const text = opened(
      page({
        state: { reason: "Önce bütçe konuşulacak", who: `theirs:${customer().people[0]?.id}` },
      }),
      "Geçmiş",
    );
    inOrder(text, "Örnek Yönetici", "“Karar bekliyor” durumuna aldı: Önce bütçe konuşulacak");
  });
});

describe("whom to call", () => {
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
    inOrder(text, "Durduruldu", "İflas etmiş", "Puan\n");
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
      },
    });
    expect(html).not.toMatch(/<img|<script|javascript:|href="(?!https?:)/);
    expect(words(html)).toContain('<img src=x onerror="alert(1)">');
  });
});
