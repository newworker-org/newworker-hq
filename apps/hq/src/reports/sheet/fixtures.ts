// Four sample bodies for the bench and the tests. Invented: every name starts with "Örnek", every claim is a
// made-up uuid, and the numbers are for the sample companies only.

import type { Line, ReportSheet, SheetMeta } from "./types.js";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const line = (text: string, ...claims: number[]): Line => ({ text, claims: claims.map(id) });

/** The people of the sample company: the full edition may name them, a guest edition only counts them. */
export const PEOPLE = ["Örnek Deniz Kaya", "Örnek Selin Aydın"] as const;

const LOJISTIK_BLOCKS: ReportSheet["blocks"] = [
  {
    kind: "timeline",
    title: line("Büyüme 2024'ten beri Kocaeli'deki yeni depolarla geldi", 4),
    data: {
      events: [
        { date: "2009", label: "Kuruluş, Hadımköy", claims: [id(5)] },
        { date: "2015", label: "Tuzla deposu", claims: [id(11)] },
        { date: "2019", label: "Soğuk zincir hizmeti", claims: [id(12)] },
        { date: "2024", label: "Gebze deposu", claims: [id(4)] },
        { date: "2025", label: "Dilovası deposu", claims: [id(4)] },
      ],
    },
  },
  {
    kind: "share",
    title: line("Gelirin yarısı Örnek Market'ten geliyor", 3),
    data: {
      of: "2025 geliri",
      parts: [
        { label: "Örnek Market", pct: 50, area: "Pazar", claims: [id(3)] },
        { label: "Bir e-ticaret firması", pct: 15, area: "Operasyon", claims: [id(13)] },
      ],
    },
  },
  {
    kind: "ranked",
    title: line("En büyük depo Kocaeli'de, Dilovası'nda", 6),
    data: {
      columns: ["Depo", "İl", "Açılış", "m²"],
      rows: [
        { cells: ["Dilovası", "Kocaeli", "2025", "14.000"], bar: 1, claims: [id(6)] },
        { cells: ["Gebze", "Kocaeli", "2024", "11.000"], bar: 11 / 14, claims: [id(6)] },
        { cells: ["Hadımköy", "İstanbul", "2009", "8.000"], bar: 8 / 14, claims: [id(6)] },
        { cells: ["Tuzla", "İstanbul", "2015", "5.000"], bar: 5 / 14, claims: [id(6)] },
      ],
    },
  },
  {
    kind: "links",
    title: line("En sık bağ Örnek Market'e gidiyor", 7),
    data: {
      center: { id: id(100), name: "Örnek Lojistik", area: "Operasyon" },
      around: [
        { id: id(101), name: "Örnek Market", area: "Pazar", rel: "müşteri" },
        { id: id(102), name: "Dilovası deposu", area: "Operasyon", rel: "işletir" },
        { id: id(103), name: "Gebze deposu", area: "Operasyon", rel: "işletir" },
        { id: id(104), name: "Bir e-ticaret firması", area: "Pazar", rel: "müşteri" },
        { id: id(105), name: "Örnek Soğuk Zincir", area: "Ağ", rel: "ortak" },
        { id: id(106), name: "Tuzla deposu", area: "Operasyon", rel: "işletir" },
        { id: id(107), name: "Örnek Lojistik Derneği", area: "Ağ", rel: "üye" },
      ],
      total: 41,
    },
  },
  {
    kind: "areas",
    title: line("Bilginin çoğu Operasyon'da"),
    data: {
      rows: [
        { area: "Operasyon", count: 61 },
        { area: "Pazar", count: 48 },
        { area: "Kimlik", count: 33 },
        { area: "Ağ", count: 29 },
        { area: "Para ve kurallar", count: 25 },
        { area: "İnsanlar", count: 18 },
      ],
      total: 214,
    },
  },
  {
    kind: "quote",
    title: line("Siparişler hâlâ e-posta ve Excel'le alınıyor"),
    data: {
      text: "Müşteri siparişlerini e-posta ve Excel üzerinden takip edip depo sistemine girecek lojistik uzmanı arıyoruz.",
      who: "Örnek Lojistik, iş ilanı",
      date: "11.2026",
      claims: [id(8)],
    },
  },
];

const READINGS: ReportSheet["readings"] = [
  {
    text: "Tek müşteri riski 2027'de büyüyebilir.",
    chain: [
      { kind: "haber", label: "Gelirin yarısı Örnek Market'ten" },
      { kind: "kayıt", label: "Örnek Market'in Kocaeli dağıtım merkezi teşvik belgesi" },
    ],
    claims: [id(3), id(14)],
  },
  {
    text: "Kasım'da kapasite sıkışıyor.",
    chain: [
      { kind: "site", label: "Şikâyetlerin %41'i Kasım ve Aralık'ta" },
      { kind: "ilan", label: "Her Ekim 6 geçici depo ilanı" },
    ],
    claims: [id(15), id(16)],
  },
  {
    text: "Yeni depo yazılımı siparişlere bağlı değil.",
    chain: [
      { kind: "kayıt", label: "2024 sermaye artırımı" },
      { kind: "haber", label: "Depo yazılımı alımı" },
      { kind: "ilan", label: "Siparişi Excel'e giren uzman ilanı" },
    ],
    claims: [id(17), id(18), id(8)],
  },
];

/** a. Örnek Lojistik A.Ş., Şirket özeti: as full as the preview, with "Ne değişti" and our view. */
export const LOJISTIK: ReportSheet = {
  form: "sheet",
  style: "profil",
  topic: "sirket-ozeti",
  headline: line(
    "Örnek Lojistik, 4 depoyla İstanbul–Kocaeli hattında perakendeye depolama ve dağıtım yapıyor.",
    1,
    2,
  ),
  under: [
    line("Gelirin yarısı tek bir perakende müşteriden, Örnek Market'ten geliyor.", 3),
    line("Depo alanının üçte ikisi son iki yılda açıldı.", 4),
  ],
  figures: [
    { key: "kurulus", label: "kuruluş", value: "2009", date: "12.2026", claims: [id(5)] },
    { key: "depo", label: "depo", value: "4", date: "12.2026", claims: [id(1)] },
    {
      key: "alan",
      label: "depo alanı",
      value: "38.000",
      unit: "m²",
      date: "12.2026",
      claims: [id(6)],
    },
    {
      key: "gelir",
      label: "gelir tek müşteriden",
      value: "%50",
      date: "03.2026",
      claims: [id(3)],
    },
    { key: "calisan", label: "çalışan", value: null, claims: [] },
  ],
  readings: READINGS,
  blocks: LOJISTIK_BLOCKS,
  changed: [
    line("Dilovası deposu açıldı; toplam depo alanı 38.000 m² oldu.", 4),
    line("Örnek Market ile sözleşme beş yıl uzatıldı.", 3),
  ],
  view: {
    lines: [
      line(
        `Siparişlerin elle girilmesi ilk ekibin yerini gösteriyor; ${PEOPLE[0]} depo işlerini yönetiyor.`,
        8,
      ),
      line("Tek müşteriye bağlı gelir, ikinci bir müşteri kazanılana kadar riskli.", 3),
    ],
    next: [
      line("Sipariş girişi için bir ekip yerleştirin.", 8),
      line(`${PEOPLE[1]} ile depo yazılımının bağlantısını konuşun.`, 18),
    ],
  },
  sources: [
    { kind: "site", count: 21 },
    { kind: "haber", count: 9 },
    { kind: "kayıt", count: 6 },
    { kind: "dosya", count: 2 },
  ],
};

export const LOJISTIK_META: SheetMeta = {
  number: "R-0001",
  kindName: "İlk araştırma raporu",
  brain: "Örnek Lojistik A.Ş.",
  edition: 2,
  date: "12.12.2026",
  facts: 214,
  newest: "10.12.2026",
};

/** b. Its guest edition: no view, and people only as counts. */
export const LOJISTIK_GUEST: ReportSheet = {
  ...LOJISTIK,
  view: undefined,
  under: [
    line("Gelirin yarısı tek bir perakende müşteriden geliyor.", 3),
    line("Depo alanının üçte ikisi son iki yılda açıldı.", 4),
  ],
  figures: [
    ...LOJISTIK.figures.slice(0, 4),
    { key: "yonetici", label: "yönetici", value: "2", date: "12.2026", claims: [id(21)] },
  ],
  blocks: [
    ...LOJISTIK_BLOCKS.slice(0, 3),
    {
      kind: "links",
      title: line("En sık bağ Örnek Market'e gidiyor", 7),
      data: {
        center: { id: id(100), name: "Örnek Lojistik", area: "Operasyon" },
        around: [
          { id: id(101), name: "Örnek Market", area: "Pazar", rel: "müşteri" },
          { id: id(102), name: "Dilovası deposu", area: "Operasyon", rel: "işletir" },
          { id: id(103), name: "Gebze deposu", area: "Operasyon", rel: "işletir" },
          { id: id(105), name: "Örnek Soğuk Zincir", area: "Ağ", rel: "ortak" },
          { id: id(108), name: "2 yönetici", area: "İnsanlar", rel: "çalışır" },
        ],
        total: 41,
      },
    },
    ...LOJISTIK_BLOCKS.slice(4),
  ],
  sources: LOJISTIK.sources,
};

export const GUEST_META: SheetMeta = {
  ...LOJISTIK_META,
  kindName: "Misafir sürümü",
};

/** c. A thin Brain: two blocks, and dashes where nothing is sourced. */
export const GIDA: ReportSheet = {
  form: "sheet",
  style: "profil",
  topic: "sirket-ozeti",
  headline: line("Örnek Gıda, Bursa'da donmuş sebze üretiyor.", 31),
  under: [line("Beyinde 23 bilgi var; çoğu şirketin sitesinden.", 32)],
  figures: [
    { key: "kurulus", label: "kuruluş", value: "2016", date: "12.2026", claims: [id(33)] },
    { key: "depo", label: "depo", value: null, claims: [] },
    { key: "alan", label: "tesis alanı", value: null, claims: [] },
    { key: "gelir", label: "yıllık gelir", value: null, claims: [] },
    { key: "calisan", label: "çalışan", value: null, claims: [] },
  ],
  readings: [],
  blocks: [
    {
      kind: "areas",
      title: line("Bilginin çoğu Kimlik'te"),
      data: {
        rows: [
          { area: "Kimlik", count: 11 },
          { area: "Operasyon", count: 7 },
          { area: "Pazar", count: 5 },
        ],
        total: 23,
      },
    },
    {
      kind: "quote",
      title: line("Üretim Bursa'da, tek tesiste", 34),
      data: {
        text: "Bursa'daki tesisimizde her gün taze sebze işliyor ve dondurarak paketliyoruz.",
        who: "Örnek Gıda, şirketin sitesi",
        date: "12.2026",
        claims: [id(34)],
      },
    },
  ],
  sources: [
    { kind: "site", count: 5 },
    { kind: "kayıt", count: 1 },
  ],
};

export const GIDA_META: SheetMeta = {
  number: "R-0001",
  kindName: "İlk araştırma raporu",
  brain: "Örnek Gıda",
  edition: 1,
  date: "12.12.2026",
  facts: 23,
  newest: "09.12.2026",
};

/** d. An İş report: the research round R-0003 of Örnek Market. */
export const MARKET_ROUND: ReportSheet = {
  form: "sheet",
  style: "is",
  topic: "sirket-ozeti",
  headline: line("Üçüncü tur 188 bilgi ekledi; 26 sayfa kuralı yüzünden okunmadı.", 41),
  under: [line("En çok bilgi Pazar alanına girdi.", 42)],
  steps: [
    { label: "bulundu", count: 312 },
    { label: "okundu", count: 286 },
    { label: "tutuldu", count: 201 },
    { label: "kontrol edildi", count: 201 },
    { label: "eklendi", count: 188 },
  ],
  figures: [
    { key: "okunan", label: "okunan sayfa", value: "286", date: "14.12.2026", claims: [id(43)] },
    { key: "eklenen", label: "eklenen bilgi", value: "188", date: "14.12.2026", claims: [id(44)] },
    { key: "reddedilen", label: "reddedilen", value: "13", date: "14.12.2026", claims: [id(45)] },
    {
      key: "okunmayan",
      label: "okunmayan sayfa",
      value: "26",
      date: "14.12.2026",
      claims: [id(46)],
    },
  ],
  readings: [],
  blocks: [
    {
      kind: "areas",
      title: line("En çok bilgi Pazar'a girdi", 47),
      data: {
        rows: [
          { area: "Pazar", count: 64 },
          { area: "Operasyon", count: 51 },
          { area: "Kimlik", count: 29 },
          { area: "Ağ", count: 24 },
          { area: "Para ve kurallar", count: 12 },
          { area: "İnsanlar", count: 8 },
        ],
        total: 188,
      },
    },
    {
      kind: "ranked",
      title: line("Reddedilenlerin çoğu kaynağı belirsiz çıktı", 48),
      data: {
        columns: ["Reddedilen", "Neden", "Adet"],
        rows: [
          { cells: ["Fiyat listesi", "Kaynak belirsiz", "5"], bar: 1, claims: [id(48)] },
          { cells: ["Örnek haber sitesi", "Tarih yok", "4"], bar: 0.8, claims: [id(49)] },
          { cells: ["Forum yazısı", "Kaynak ilke dışı", "3"], bar: 0.6, claims: [id(50)] },
          { cells: ["Eski ilan", "Süresi geçmiş", "1"], bar: 0.2, claims: [id(51)] },
        ],
      },
    },
  ],
  sources: [
    { kind: "site", count: 74 },
    { kind: "haber", count: 31 },
    { kind: "kayıt", count: 12 },
  ],
};

export const MARKET_META: SheetMeta = {
  number: "R-0003",
  kindName: "Araştırma turu",
  brain: "Örnek Market",
  edition: 1,
  date: "14.12.2026",
  facts: 188,
  newest: "14.12.2026",
};

export const SHEETS = {
  lojistik: { body: LOJISTIK, meta: LOJISTIK_META },
  guest: { body: LOJISTIK_GUEST, meta: GUEST_META },
  thin: { body: GIDA, meta: GIDA_META },
  is: { body: MARKET_ROUND, meta: MARKET_META },
} as const;
