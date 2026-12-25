// What the terms step finds on a site and in its words, without a network and without a model (src/pages/terms.ts).

import { describe, expect, it } from "vitest";
import {
  type Finding,
  forbidsIn,
  lineOf,
  lineWith,
  mapIn,
  termsLinksIn,
  termsRank,
  textsOf,
} from "../../src/pages/terms.js";
import type { Look, TermsSeen } from "../../src/pages/types.js";

/** How many letters a model is asked about at most. */
const MOST = 100_000;

const HOME = new URL("https://www.ornek-marka.example/");
const found = (body: string) => termsLinksIn(`<body>${body}</body>`, HOME).map((l) => l.address);

describe("a link that speaks of a site's terms", () => {
  it.each([
    ["Kullanım Koşulları", "/a"],
    ["KULLANIM ŞARTLARI", "/a"],
    ["", "/kullanimkosullari"],
    ["", "/tr/Kullan%C4%B1m-Ko%C5%9Fullar%C4%B1"],
    ["Yasal Uyarı", "/a"],
    ["", "/kurumsal/kullanici-sozlesmesi_182"],
    ["Terms of Service", "/policies/terms-of-service"],
    ["", "/legal/document/?name=general-terms-of-use"],
    ["Telif Hakları", "/a"],
    // One page for both.
    ["Gizlilik ve Yasal", "/privacy-and-legal"],
    ["", "/privacy-and-legal"],
    ["Privacy & Terms", "/a"],
    ["Yasal ve Çerezler", "/a"],
  ])("comes first: %s %s", (words, path) => {
    expect(termsRank(words, new URL(path, HOME))).toBe(1);
  });
  it.each([
    ["Üyelik Sözleşmesi", "/a"],
    ["", "/sozlesme-ve-formlar.html"],
    ["", "/sozlesmeler?tab=uyelik-sozlesmesi"],
    ["Yasal", "/a"],
    ["Legal", "/a"],
    ["", "/legal/disclaimer"],
  ])("comes second: %s %s", (words, path) => {
    expect(termsRank(words, new URL(path, HOME))).toBe(2);
  });
  it.each([
    ["Mesafeli Satış Sözleşmesi", "/a"],
    ["Künye", "/a"],
    ["", "/kunye-pg6"],
    ["Güvenli Ödeme", "/satis-sartlari"],
    ["Yasal Metinler", "/a"],
  ])("comes last: %s %s", (words, path) => {
    expect(termsRank(words, new URL(path, HOME))).toBe(3);
  });
  it.each([
    ["Gizlilik Politikası", "/a"],
    ["", "/policies/privacy-policy"],
    ["Gizlilik ve Çerez Politikası", "/a"],
  ])("is the privacy page, which is read beside them: %s %s", (words, path) => {
    expect(termsRank(words, new URL(path, HOME))).toBe(4);
  });
  it.each([
    ["Aydınlatma Metni", "/a"],
    ["KVKK", "/a"],
    ["", "/kisisel-verilerin-korunmasi"],
  ])("stands in for it where a site has none: %s %s", (words, path) => {
    expect(termsRank(words, new URL(path, HOME))).toBe(5);
  });
  it.each([
    ["Çerez Politikası", "/a"],
    ["Telif ödeyecekler", "/finans/2026/07/06/yasal-faiz"],
    ["İade Koşulları", "/iade-kosullari"],
    ["Kampanya Koşulları", "/a"],
    [
      "Yasal düzenleme sonrası sabun fiyatları yeniden yükseldi",
      "/haber/yasal-duzenleme-sonrasi-sabun-fiyatlari-yeniden-yukseldi",
    ],
    ["Yeni sözleşme imzalandı, fabrika büyüyor", "/haber/yeni-sozlesme-imzalandi-fabrika-buyuyor"],
    ["Hakkımızda", "/hakkimizda"],
    ["", "/yukleme/2020/12/copyright-865x541.jpg"],
    ["Telif", "/yukleme/telif.webp"],
  ])("is none of these: %s %s", (words, path) => {
    expect(termsRank(words, new URL(path, HOME))).toBe(0);
  });

  it("is found wherever it stands: at the end of a long menu, in a closed box of the foot, and on another site", () => {
    const menu = Array.from(
      { length: 300 },
      (_, i) => `<li><a href="/urun/${i}">Ürün ${i}</a></li>`,
    );
    expect(
      found(`<nav><ul>${menu.join("")}</ul></nav>
        <footer><a href="/kunye">Künye</a>
          <div style="display:none"><a href="/uyelik-sozlesmesi">Üyelik</a></div>
          <a href="https://ornek-grup.example/yasal-uyari">Yasal uyarı</a>
          <a href="/kullanim-kosullari#madde-3">Kullanım koşulları</a><a href="/kullanim-kosullari">Koşullar</a>
        </footer>`),
    ).toEqual([
      "https://ornek-grup.example/yasal-uyari",
      "https://www.ornek-marka.example/kullanim-kosullari",
      "https://www.ornek-marka.example/uyelik-sozlesmesi",
      "https://www.ornek-marka.example/kunye",
    ]);
  });
  it("has to be an address somebody can open", () => {
    expect(
      found(
        `<a href="javascript:ac()">Kullanım koşulları</a><a href="mailto:a@b.example">Yasal uyarı</a><a>Künye</a>`,
      ),
    ).toEqual([]);
  });
});

describe("a site map", () => {
  const map = (kind: string, ...all: string[]) =>
    `<?xml version="1.0"?><${kind} xmlns="x">${all.map((a) => `<x><loc>${a}</loc></x>`).join("")}</${kind}>`;
  it("names the pages that speak of terms, and nothing else of the site", () => {
    const text = map(
      "urlset",
      "https://www.ornek-marka.example/urun/1",
      "https://www.ornek-marka.example/pages/uyelik-sozlesmesi",
      "<![CDATA[https://www.ornek-marka.example/satis-sozlesmesi/?a=1&amp;b=2]]>",
      "https://www.ornek-marka.example/blog/kunye-nasil-okunur-anlatiyoruz",
    );
    const read = mapIn(text);
    expect(read?.kind === "pages" && read.terms.map((t) => t.address)).toEqual([
      "https://www.ornek-marka.example/pages/uyelik-sozlesmesi",
      "https://www.ornek-marka.example/satis-sozlesmesi/?a=1&b=2",
    ]);
  });
  it("of maps names those that may hold such a page first, and says which hold only goods, news and pictures", () => {
    const at = (name: string) => `https://www.ornek-marka.example/${name}`;
    expect(
      mapIn(
        map(
          "sitemapindex",
          at("sitemap_products_1.xml"),
          at("urunler.xml"),
          at("sitemap-misc.xml"),
          at("sitemap_pages_1.xml"),
          at("haber-2026-01.xml"),
        ),
      ),
    ).toEqual({
      ...{ kind: "maps", first: [at("sitemap_pages_1.xml")], maybe: [at("sitemap-misc.xml")] },
    });
  });
  it("is no map when it is something else", () => {
    expect(mapIn("<html><body>The requested URL was rejected.</body></html>")).toBeNull();
    expect(mapIn("")).toBeNull();
  });
});

describe("words that forbid, as code finds them", () => {
  const kinds = (text: string) => forbidsIn(text).map((f) => f.kind);
  it.each([
    ["Siteye robot, örümcek ya da başka otomatik araçlarla erişilemez.", "programs"],
    ["You may not use any spider, crawler or scraping tool on this site.", "programs"],
    ["Veri madenciliği yapılması yasaktır.", "programs"],
    ["SİTEDEKİ HİÇBİR YAZI İZİNSİZ KOPYALANAMAZ, ÇOĞALTILAMAZ.", "copying"],
    ["Haberler kaynak gösterilerek dahi iktibas edilemez.", "copying"],
    ["İçerik, yazılı izin alınmadan başka yerde yayınlanamaz.", "copying"],
    ["No part may be reproduced without our prior written permission.", "copying"],
    ["Sitede yer alan içerikler yazılı izin olmaksızın kullanılamaz ve işlenemez.", "copying"],
    ["Metinler iznimiz verilmedikçe başka yerde kullanılamaz.", "copying"],
    ["Site içeriği ancak yazılı izin alınarak kullanılabilir.", "copying"],
    ["Yazılar yalnızca yayıncının izniyle alıntılanabilir.", "copying"],
    ["ALICI, site içeriğini kısmen veya tamamen kopyalayamaz ve kaydedemez.", "copying"],
    ["Üye, metinleri çoğaltamaz.", "copying"],
    ["Metinlerin (haber, liste, tablo) izinsiz kullanımı yasaktır.", "copying"],
    ["Sayfaların kopyalanmasına ve çoğaltılmasına izin verilmemektedir.", "copying"],
    ["Sitedeki verilerin toplanması kötüye kullanım sayılır.", "programs"],
    ["Sitedeki bilgiler yalnız kişisel kullanım içindir.", "private"],
    ["Üye, siteyi ticari amaçla kullanamaz.", "private"],
    ["For your personal, non-commercial use only.", "private"],
    ["Bilgiler ticari amaçla kullanılamaz, doğacak zarardan üye sorumludur.", "private"],
    ["robot, örümcek ya da benzeri yazılımlarla siteye erişmek;", "programs"],
    ["Otomatik yollarla içerik toplamak.", "programs"],
  ])("%s", (text, kind) => {
    expect(kinds(`Hoş geldiniz.\n${text} Bizi arayın.`)).toContain(kind);
  });
  it("gives the sentence as it stands there", () => {
    expect(forbidsIn("Hoş geldiniz. Yazılar İZİNSİZ kopyalanamaz. Bizi arayın.")).toEqual([
      { kind: "copying", sentence: "Yazılar İZİNSİZ kopyalanamaz." },
    ]);
  });
  it.each([
    "Üye, diğer kullanıcıların özel bilgilerine izinsiz olarak ulaşamaz veya bunları kullanamaz.",
    "You have the right to object to a result against yourself by analyzing the data processed solely through automated systems,",
    "Üye, sunucuları ya da veritabanlarını otomatik programlar yükleyip zorlayamaz.",
    "Kayıtlara izinsiz girilmesi, değiştirilmesi veya kullanılması hususunda sorumluluk kabul etmez.",
    "Tüm hakları saklıdır.",
    "© 2026 Örnek Marka. All rights reserved.",
    "Kaynak gösterilerek alıntı yapılabilir.",
    "Ürün, kargoya verildikten sonra iade edilebilir. Üyelik ücretsizdir.",
    "Kişisel verileriniz yalnız siparişiniz için kullanılır.",
    "İşlenen verilerin münhasıran otomatik sistemler vasıtasıyla analiz edilmesi suretiyle aleyhinize bir sonucun ortaya çıkmasına itiraz etme,",
    "Üye, izinsiz işlenen verinin silinmesini, otomatik sistemler ile analiz edilmesi sureti ile aleyhine bir sonucun çıkmasına itiraz etmeyi isteyebilir.",
    "Kişisel verileriniz çağrı merkezi kaydı gibi otomatik yöntemlerle toplanmaktadır.",
    "Sitedeki bilgilerin ticari amaçlı işlemlerde kullanılmasından doğabilecek zararlardan sorumlu tutulamayız.",
    "Your data is never used without your consent.",
    // The exchange's own words on its index, on every page of finance news.
    "BIST isim ve logosu koruma marka belgesi altında korunmakta olup izinsiz kullanılamaz, iktibas edilemez, değiştirilemez.",
    "BİST ismi altında açıklanan tüm bilgilerin telif hakları tamamen BİST'e ait olup, tekrar yayınlanamaz.",
    "Mutfak Robotu",
    "Örnek fabrikanın yeni robotu devrede",
  ])("finds nothing in: %s", (text) => {
    expect(forbidsIn(text)).toEqual([]);
  });
  it("takes a line that the home page has too for a headline, unless it speaks of reading the site", () => {
    const home =
      "Yeni robotu kullanmak kolay\nOkullarda robot oyuncak yasaklandı\nBu site robotlarla taranamaz.";
    expect(forbidsIn(`${home}\nRobot kullanmak`, home)).toEqual([
      { kind: "programs", sentence: "Bu site robotlarla taranamaz." },
      { kind: "programs", sentence: "Robot kullanmak" },
    ]);
  });
});

describe("what a site's terms mean for us", () => {
  const AT = "2026-12-25T09:00:00.000Z";
  const home = "https://www.ornek-marka.example/";
  const look = (address: string, more: Partial<Look> | string): Look =>
    ({
      ...{
        address,
        at: AT,
        final: address,
        status: 200,
        title: "Örnek",
        date: null,
        changed: null,
      },
      ...{ menu: [], channels: [], films: [], unseen: [], links: [], own: 500 },
      pictures: { silent: 0, said: [] },
      ...(typeof more === "string" ? { opened: "content", text: more } : more),
    }) as Look;
  /** As long as home pages are. */
  const FRONT = `Örnek Marka\nTüm hakları saklıdır.${"\nMutfak için cam kavanoz".repeat(30)}`;
  const seen = (pages: Record<string, Partial<Look> | string>, more: Partial<TermsSeen> = {}) => ({
    ...{ home: look(home, FRONT), map: "read" as const },
    pages: Object.entries(pages).map(([path, p]) => look(new URL(path, home).href, p)),
    ...more,
  });
  const QUIET = "Siparişler üç günde yola çıkar. Uyuşmazlıkta İstanbul mahkemeleri yetkilidir.";
  const says = (line: ReturnType<typeof lineOf>) =>
    line === null || line === "ask_model" ? line : `${line.verdict} ${line.why}`;

  it("is decided by code alone where code sees a sentence that forbids, with the sentence and its page", () => {
    const line = lineOf(
      seen({ "/a": QUIET, "/b": `${QUIET} Yazılar izinsiz kopyalanamaz.` }),
      MOST,
    );
    expect(line).toEqual({
      ...{ verdict: "ask", why: "copying", address: `${home}b` },
      sentence: "Yazılar izinsiz kopyalanamaz.",
    });
    expect(says(lineOf(seen({ "/a": "Siteye robotla erişilemez." }), MOST))).toBe(
      "closed programs",
    );
    expect(says(lineOf(seen({ "/a": "Site yalnız kişisel kullanım içindir." }), MOST))).toBe(
      "ask private",
    );
    // Programs are the strictest, wherever the sentence stands.
    expect(
      says(
        lineOf(seen({ "/a": "Yazılar kopyalanamaz.", "/b": "Robot kullanmak yasaktır." }), MOST),
      ),
    ).toBe("closed programs");
  });

  it("is never open where we didn't see the terms whole", () => {
    const shut = { opened: "shut", why: "robots" } as Partial<Look>;
    expect(says(lineOf(seen({ "/a": QUIET, "/b": shut }), MOST))).toBe("ask not_seen");
    expect(says(lineOf(seen({ "/a": { opened: "empty", why: "not_a_page" } }), MOST))).toBe(
      "ask not_seen",
    );
    expect(says(lineOf(seen({ "/a": { opened: "part", why: "script", text: QUIET } }), MOST))).toBe(
      "ask not_seen",
    );
    expect(says(lineOf(seen({ "/a": { opened: "refused", status: 404 } }), MOST))).toBe(
      "ask not_seen",
    );
    expect(says(lineOf(seen({}, { map: "part" }), MOST))).toBe("ask not_seen");
    // A home page with a few words, such as one that is closed for work, names no terms and proves nothing by it.
    const few = { home: look(home, "Bakım çalışması. Çok yakında buradayız.") };
    expect(says(lineOf(seen({}, few), MOST))).toBe("ask not_seen");
    expect(lineOf(seen({ "/a": QUIET }, few), MOST)).toBe("ask_model");
    expect(says(lineOf(seen({ "/a": `${QUIET}\n`.repeat(2) + "a".repeat(MOST) }), MOST))).toBe(
      "ask not_seen",
    );
  });

  it("counts what the privacy page says, and never takes it for the terms", () => {
    const privacy = (more: Partial<Look> | string) => ({ privacy: look(`${home}gizlilik`, more) });
    const bans = privacy(`${QUIET} Yazılar ticari amaçla kopyalanamaz.`);
    expect(lineOf(seen({ "/a": QUIET }, bans), MOST)).toMatchObject({
      ...{ verdict: "ask", why: "copying", address: `${home}gizlilik` },
    });
    expect(lineOf(seen({ "/a": QUIET }, privacy(QUIET)), MOST)).toBe("ask_model");
    // It tells what the shop does with the data of its visitors, with programs of its own.
    for (const own of [
      "Verileriniz anket, veri madenciliği ve müşteri yönetimi için kullanılır.",
      "Bilgileriniz izniniz olmadan kullanılmaz ve paylaşılmaz.",
      "Kişisel bilgiler, üyenin izni olmaksızın üçüncü kişilere dağıtılmaz.",
      "Adres ve telefon gibi bilgiler üyenin onayı olmadan başka yerde yayınlanamaz.",
      "Bu bilgiler, söz konusu üyenin haberi olmaksızın ticari amaçla kullanılamaz.",
      "Kullanıcı tarafından aktarılan bilgiler izinsiz yayınlanamaz.",
    ])
      expect(lineOf(seen({ "/a": QUIET }, privacy(own)), MOST)).toBe("ask_model");
    const member = privacy("Üye, sitedeki bilgileri izin almadan kopyalayamaz ve yayınlayamaz.");
    expect(says(lineOf(seen({ "/a": QUIET }, member), MOST))).toBe("ask copying");
    for (const robots of [
      "Siteye robotla erişilemez.",
      "Üyelerin kişisel verileri robot yazılımlarla toplanamaz.",
    ])
      expect(says(lineOf(seen({ "/a": QUIET }, privacy(robots)), MOST))).toBe("closed programs");
    // We know that it is there, and did not see it.
    const unseen = privacy({ opened: "empty", why: "needs_browser" });
    expect(says(lineOf(seen({ "/a": QUIET }, unseen), MOST))).toBe("ask not_seen");
    const gone = privacy({ opened: "refused", status: 404 });
    expect(lineOf(seen({ "/a": QUIET }, gone), MOST)).toBe("ask_model");
    // It is no page of terms: where none was found, the site map has to be read whole.
    expect(says(lineOf(seen({}, { map: "part", ...privacy(QUIET) }), MOST))).toBe("ask not_seen");
    expect(says(lineWith(seen({}, privacy(QUIET)), []))).toBe("open no_terms");
    expect(textsOf(seen({}, privacy(QUIET))).map((x) => x.address)).toEqual([
      ...[home, `${home}gizlilik`],
    ]);
  });

  it("is a question for a model only where code found nothing against us", () => {
    expect(lineOf(seen({ "/a": QUIET }), MOST)).toBe("ask_model");
    expect(lineOf(seen({}), MOST)).toBe("ask_model");
    // A link that leads to nothing is no page of terms, where another one was read.
    const gone: Partial<Look> = { opened: "refused", status: 404 };
    expect(lineOf(seen({ "/a": gone, "/b": QUIET }), MOST)).toBe("ask_model");
    // One page of terms was read whole, so a site map that broke off changes nothing.
    expect(lineOf(seen({ "/a": QUIET }, { map: "part" }), MOST)).toBe("ask_model");
  });

  it("is closed where robots.txt refuses us, and has to be asked for where the site itself does", () => {
    const at = (more: Partial<Look>) => says(lineOf(seen({}, { home: look(home, more) }), MOST));
    expect(at({ opened: "shut", why: "robots" })).toBe("closed robots");
    expect(at({ opened: "refused", status: 403 })).toBe("ask not_seen");
    expect(at({ opened: "empty", why: "needs_browser" })).toBe("ask not_seen");
  });

  it("is not written down where the site had an error of its own, or the line broke", () => {
    const at = (more: Partial<Look>) => lineOf(seen({}, { home: look(home, more) }), MOST);
    expect(at({ opened: "refused", status: 503 })).toBeNull();
    expect(at({ opened: "refused", status: 429 })).toBeNull();
    expect(at({ opened: "failed", why: "time" })).toBeNull();
    expect(at({ opened: "shut", why: "robots_unread" })).toBeNull();
    expect(at({ opened: "shut", why: "ask" })).toBeNull();
    expect(lineOf(seen({ "/a": { opened: "failed", why: "network" } }), MOST)).toBeNull();
    // What another page forbids stands all the same.
    expect(
      says(
        lineOf(
          seen({ "/a": { opened: "failed", why: "network" }, "/b": "Yazılar kopyalanamaz." }),
          MOST,
        ),
      ),
    ).toBe("ask copying");
  });

  describe("with the answer of a model", () => {
    const told = (pages: Record<string, string>, ...found: Finding[]) =>
      says(lineWith(seen(pages), found));
    it("opens only when it found nothing", () => {
      expect(told({ "/a": QUIET })).toBe("open nothing_said");
      expect(told({})).toBe("open no_terms");
    });
    it("shuts on a sentence that stands there, whatever its spaces and quotation marks", () => {
      const text = "Üye, “site”deki yazıları\nbaşka yere taşımayacağını kabul eder.";
      const sentence = 'Üye, "site"deki yazıları  başka yere taşımayacağını kabul eder.';
      expect(told({ "/a": text }, { kind: "copying", sentence })).toBe("ask copying");
      expect(told({ "/a": text }, { kind: "programs", sentence })).toBe("closed programs");
    });
    it("shuts too when a sentence can't be proven: nobody knows what it read", () => {
      expect(told({ "/a": QUIET }, { kind: "programs", sentence: "Robotlar giremez." })).toBe(
        "ask not_proven",
      );
      expect(told({ "/a": QUIET }, { kind: "copying", sentence: " " })).toBe("ask not_proven");
    });
    it("knows the exchange's words on its index, also when a model takes them for the site's", () => {
      const sentence = "BİST ismi altında açıklanan tüm bilgiler tekrar yayınlanamaz.";
      const text = `${QUIET}\n${sentence}`;
      expect(told({ "/a": text }, { kind: "copying", sentence })).toBe("open nothing_said");
      const other = "Yazılar başka yere taşınamaz.";
      const both: Finding[] = [sentence, other].map((s) => ({ kind: "copying", sentence: s }));
      expect(told({ "/a": `${text}\n${other}` }, ...both)).toBe("ask copying");
    });
  });

  it("is asked with each line once, though every page of a site carries its menu", () => {
    const texts = textsOf(seen({ "/a": `Örnek Marka\n${QUIET}`, "/b": `Örnek Marka\n${QUIET}` }));
    expect(texts).toEqual([
      { address: home, text: "Örnek Marka\nTüm hakları saklıdır.\nMutfak için cam kavanoz" },
      { address: `${home}a`, text: QUIET },
    ]);
  });
});
