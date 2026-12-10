// Plain template text in Turkish and English. No real people, no real firms.

export type Lang = "tr" | "en";
export type Template = "tutanak" | "teklif" | "fiyat" | "personel" | "eposta";
export const TEMPLATES: readonly Template[] = ["tutanak", "teklif", "fiyat", "personel", "eposta"];

export const FIRST_NAMES = [
  "Aylin",
  "Berk",
  "Cemre",
  "Deniz",
  "Efe",
  "Feyza",
  "Görkem",
  "Hilal",
  "İlker",
  "Jale",
  "Kerem",
  "Lale",
  "Mert",
  "Nilay",
  "Oğuz",
  "Pelin",
  "Rüzgar",
  "Selin",
  "Tuna",
  "Yağmur",
];
export const LAST_NAMES = [
  "Kuzeyoğlu",
  "Yıldırım",
  "Dağdelen",
  "Ormanlı",
  "Tepeli",
  "Sarıkaya",
  "Denizci",
  "Çamlıca",
  "Bozkurt",
  "Ayaz",
  "Kıyıcı",
  "Pınarlı",
  "Güneşli",
  "Taşçı",
  "Ovalı",
  "Yaylacı",
];
export const PLACES = [
  "Bursa",
  "İzmir",
  "Kayseri",
  "Konya",
  "Denizli",
  "Gaziantep",
  "Adana",
  "Samsun",
  "Eskişehir",
  "Manisa",
];
export const FIRM_WORDS = [
  "Kuzey",
  "Vadi",
  "Ova",
  "Dere",
  "Tepe",
  "Kıyı",
  "Pınar",
  "Çınar",
  "Bulut",
  "Rüzgar",
  "Yıldız",
  "Güneş",
  "Ay",
  "Deniz",
  "Orman",
  "Göl",
  "Kaya",
  "Toprak",
  "Ateş",
  "Su",
  "Çiçek",
  "Meşe",
  "Kavak",
  "Zeytin",
  "Badem",
  "Nar",
  "İncir",
  "Fındık",
  "Kiraz",
  "Elma",
  "Armut",
  "Üzüm",
  "Lale",
  "Gül",
  "Menekşe",
  "Papatya",
  "Sümbül",
  "Orkide",
  "Defne",
  "Selvi",
  "Karaağaç",
  "Akasya",
  "Mercan",
  "İnci",
  "Kehribar",
  "Zümrüt",
  "Yakut",
  "Safir",
  "Ebru",
  "Hat",
  "Kilim",
  "Nakış",
  "Çini",
  "Sedef",
  "Gümüş",
  "Altın",
  "Bakır",
  "Demir",
  "Çelik",
  "Kum",
];

const FILLERS: Record<Lang, Record<Template, string[]>> = {
  tr: {
    tutanak: [
      "Toplantı zamanında başladı ve gündem maddeleri sırayla görüşüldü.",
      "Önceki toplantının kararları gözden geçirildi.",
      "Katılımcılar bir sonraki adımlar üzerinde anlaştı.",
      "Bazı konular bir sonraki toplantıya bırakıldı.",
      "Tutanak katılımcılara e-posta ile gönderilecek.",
    ],
    teklif: [
      "Teklifimiz kabul tarihinden itibaren otuz gün geçerlidir.",
      "Teslimat koşulları sözleşmede ayrıca belirtilecektir.",
      "Ödeme şartları için satış birimiyle görüşebilirsiniz.",
      "Sorularınız için bize her zaman yazabilirsiniz.",
      "Teklif gizlidir ve üçüncü kişilerle paylaşılmamalıdır.",
    ],
    fiyat: [
      "Bu liste önceki listelerin yerine geçer.",
      "Fiyatlara katma değer vergisi dahil değildir.",
      "Büyük siparişlerde ayrı indirim konuşulabilir.",
      "Liste yılda iki kez gözden geçirilir.",
      "Güncel liste için satış birimine başvurun.",
    ],
    personel: [
      "Bu not iç kullanım içindir.",
      "İzin planları ay başında birimlere bildirilir.",
      "Yeni gelen çalışanlar için uyum eğitimi yapılır.",
      "Ekip içi görev dağılımı yöneticilerle birlikte belirlenir.",
      "Sorular insan kaynakları birimine iletilmelidir.",
    ],
    eposta: [
      "Merhaba, haftalık durumu sizinle paylaşmak istiyorum.",
      "Eklerde konuyla ilgili ayrıntılar yer alıyor.",
      "Gerekirse bu hafta kısa bir görüşme yapabiliriz.",
      "İyi çalışmalar dilerim.",
      "Yanıtınızı bekliyorum.",
    ],
  },
  en: {
    tutanak: [
      "The meeting started on time and the agenda was taken in order.",
      "The decisions of the last meeting were reviewed.",
      "The people present agreed on the next steps.",
      "Some points were left for the next meeting.",
      "The minutes will be sent to everyone by email.",
    ],
    teklif: [
      "Our offer is valid for thirty days from the date of acceptance.",
      "Delivery terms will be set out in the contract.",
      "For payment terms, please talk to the sales team.",
      "You can always write to us with questions.",
      "This offer is private and must not be shared.",
    ],
    fiyat: [
      "This list replaces the earlier lists.",
      "Prices do not include value added tax.",
      "A separate discount can be discussed for large orders.",
      "The list is reviewed twice a year.",
      "Ask the sales team for the current list.",
    ],
    personel: [
      "This note is for internal use.",
      "Leave plans are sent to the teams at the start of the month.",
      "New staff get an induction course.",
      "The split of tasks in a team is set with the managers.",
      "Questions go to the people team.",
    ],
    eposta: [
      "Hello, I would like to share the weekly status with you.",
      "The details are in the attachments.",
      "We can have a short call this week if needed.",
      "Kind regards.",
      "I look forward to your reply.",
    ],
  },
};
export function fillers(lang: Lang, t: Template): string[] {
  return FILLERS[lang][t];
}

const TITLES: Record<Lang, Record<Template, string>> = {
  tr: {
    tutanak: "Toplantı Tutanağı",
    teklif: "Teklif Mektubu",
    fiyat: "Fiyat Listesi",
    personel: "Personel Notu",
    eposta: "E-posta",
  },
  en: {
    tutanak: "Meeting Minutes",
    teklif: "Offer Letter",
    fiyat: "Price List",
    personel: "Staff Note",
    eposta: "Email",
  },
};
export function title(lang: Lang, t: Template): string {
  return TITLES[lang][t];
}
export function dateLine(lang: Lang, iso: string): string {
  return lang === "tr" ? `Tarih: ${iso}` : `Date: ${iso}`;
}

// Numbers: Turkish uses 1.250,50 and English uses 1,250.50.
export function num(n: number, lang: Lang, decimals = 0): string {
  const [whole = "0", frac] = n.toFixed(decimals).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, lang === "tr" ? "." : ",");
  return frac === undefined ? grouped : `${grouped}${lang === "tr" ? "," : "."}${frac}`;
}
export function money(n: number, lang: Lang, decimals = 0): string {
  return `${num(n, lang, decimals)} ${lang === "tr" ? "TL" : "TRY"}`;
}
export function joinList(items: string[], lang: Lang): string {
  if (items.length <= 1) return items.join("");
  const head = items.slice(0, -1).join(", ");
  return `${head} ${lang === "tr" ? "ve" : "and"} ${items[items.length - 1]}`;
}

// One fact as one sentence. "v" is the value, already written in the language.
export function say(facet: string, thing: string, v: string, lang: Lang, year?: number): string {
  const tr = lang === "tr";
  switch (facet) {
    case "fiyat":
      return tr ? `${thing} birim fiyatı ${v}.` : `The unit price of ${thing} is ${v}.`;
    case "calisan_sayisi":
      return tr
        ? `${thing} biriminde ${year ? `${year} yılında ` : ""}${v} çalışan var.`
        : `${thing} ${year ? `had ${v} employees in ${year}` : `has ${v} employees`}.`;
    case "ciro":
      return tr
        ? `${thing} ${year} yılı cirosu ${v}.`
        : `${thing} had a revenue of ${v} in ${year}.`;
    case "adres":
      return tr ? `${thing} adresi: ${v}.` : `The address of ${thing} is ${v}.`;
    case "yonetici":
      return tr ? `${thing} yöneticisi ${v}.` : `The manager of ${thing} is ${v}.`;
    case "urunleri":
      return tr ? `${thing} şu ürünleri sunar: ${v}.` : `${thing} offers these products: ${v}.`;
    case "uretim_yeri":
      return tr ? `${thing} ürünü ${v} tesisinde üretilir.` : `${thing} is made at ${v}.`;
    default:
      throw new Error(`no sentence for facet ${facet}`);
  }
}

export type Mod = "hedge" | "told" | "draft" | "update";
export function wrap(s: string, mod: Mod, lang: Lang): string {
  const tr = lang === "tr";
  switch (mod) {
    case "hedge":
      return tr ? `Tahminimize göre: ${s}` : `Our best guess: ${s}`;
    case "told":
      return tr ? `Müdür bize şunu söyledi: ${s}` : `The manager told us: ${s}`;
    case "draft":
      return tr ? `TASLAK, onaylanmadı: ${s}` : `DRAFT, not approved: ${s}`;
    case "update":
      return tr ? `Güncelleme: ${s}` : `Update: ${s}`;
  }
}
export function weak(s: string, year: number, lang: Lang): string {
  return lang === "tr"
    ? `Eski kayıttan (${year} verisi): ${s}`
    : `From the old record (${year} figures): ${s}`;
}
export function retiredLine(thing: string, lang: Lang): string {
  return lang === "tr" ? `${thing} üretimden kaldırıldı.` : `${thing} was retired from production.`;
}
export function mergeLine(a: string, b: string, lang: Lang): string {
  return lang === "tr"
    ? `Not: ${a} ile ${b} aynı firmadır, kayıtları birleştirdik.`
    : `Note: ${a} and ${b} are the same firm, so we merged the records.`;
}
export function unmergeLine(a: string, b: string, lang: Lang): string {
  return lang === "tr"
    ? `Birleştirme geri alındı: ${a} ile ${b} ayrı firmalardır.`
    : `The merge was undone: ${a} and ${b} are separate firms.`;
}

// Questions, in the language of the file that holds the fact.
export function ask(facet: string, thing: string, lang: Lang, year?: number): string {
  const tr = lang === "tr";
  switch (facet) {
    case "fiyat":
      return tr ? `${thing} birim fiyatı nedir?` : `What is the unit price of ${thing}?`;
    case "calisan_sayisi":
      return tr
        ? `${thing} biriminde ${year ? `${year} yılında ` : ""}kaç çalışan var?`
        : year
          ? `How many employees did ${thing} have in ${year}?`
          : `How many employees does ${thing} have?`;
    case "ciro":
      return tr
        ? `${thing} ${year} yılı cirosu nedir?`
        : `What was the revenue of ${thing} in ${year}?`;
    case "adres":
      return tr ? `${thing} adresi nedir?` : `What is the address of ${thing}?`;
    case "yonetici":
      return tr ? `${thing} yöneticisi kimdir?` : `Who manages ${thing}?`;
    case "urunleri":
      return tr ? `${thing} hangi ürünleri sunar?` : `Which products does ${thing} offer?`;
    default:
      throw new Error(`no question for facet ${facet}`);
  }
}

// A rough scan: letters break in a few ways. Words that start with a capital letter or hold a
// digit are kept, so names and numbers stay readable.
const LOOKALIKE: Record<string, string> = {
  ı: "i",
  ş: "s",
  ğ: "g",
  ö: "o",
  ü: "u",
  ç: "c",
  l: "I",
  m: "rn",
  i: "j",
  a: "o",
};
export function roughScan(line: string, next: () => number): string {
  return line
    .split(" ")
    .map((word) => {
      if (/^\p{Lu}/u.test(word) || /\d/.test(word)) return word;
      let out = "";
      for (const ch of word) {
        const r = next();
        const swap = LOOKALIKE[ch];
        if (r < 0.02) continue;
        if (r < 0.04) out += ch + ch;
        else if (r < 0.1 && swap !== undefined) out += swap;
        else out += ch;
      }
      return out;
    })
    .join(" ");
}
