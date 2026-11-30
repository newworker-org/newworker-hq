// Made-up names for the look-alikes (task B1b). Every name starts with "Örnek" (CLAUDE.md rule 6).
// A word is picked by a number from two lists, so there are thousands and none is a real company or
// person. The word of an entity differs in every look-alike of a file (the caller keeps what was taken).

export const KINDS = ["company", "person", "product", "project", "place", "deal"] as const;
export type Kind = (typeof KINDS)[number];

const STEMS = [
  "Lale",
  "Çınar",
  "Kayın",
  "Ceylan",
  "Yıldız",
  "Meşe",
  "Bulut",
  "Rüzgâr",
  "Menekşe",
  "Akasya",
  "Defne",
  "Nehir",
  "Pınar",
  "Sedir",
  "Zeytin",
  "Kekik",
  "Fındık",
  "İhlamur",
  "Papatya",
  "Süsen",
  "Karaca",
  "Güvercin",
  "Serçe",
  "Kırlangıç",
  "Turna",
  "Sığla",
  "Mercan",
  "Kumsal",
  "Yaprak",
  "Çiçek",
  "Dolunay",
  "Şafak",
  "Gökyüzü",
  "Ova",
  "Vadi",
  "Dere",
  "Tepe",
  "Kaya",
  "Bahar",
  "Güneş",
  "Aydın",
  "Berrak",
  "Umut",
  "Derya",
  "Esen",
  "Filiz",
  "Gülistan",
  "Hazan",
  "İpek",
  "Kıvılcım",
  "Limon",
  "Mavi",
  "Nergis",
  "Orkide",
  "Peri",
  "Reçel",
  "Sümbül",
  "Tomurcuk",
  "Uçurtma",
  "Vişne",
  "Yonca",
  "Zambak",
  "Alıç",
  "Badem",
  "Ceviz",
  "Dut",
  "Elma",
  "Fesleğen",
  "Gül",
  "Hurma",
  "İncir",
  "Kiraz",
  "Lavanta",
  "Muz",
  "Nar",
  "Portakal",
  "Reyhan",
  "Safran",
  "Tarçın",
  "Üzüm",
  "Yasemin",
  "Zerdeçal",
  "Atmaca",
  "Balıkçıl",
  "Doğan",
  "Kartal",
  "Leylek",
  "Martı",
  "Pelikan",
  "Saka",
  "Toros",
  "Ege",
  "Marmara",
  "Karadeniz",
  "Fırat",
  "Dicle",
  "Sakarya",
  "Kızılırmak",
  "Munzur",
  "İhlara",
  "Cömert",
  "Dürüst",
  "Erdem",
  "Gönül",
  "Hoşgörü",
  "Işık",
  "Kervan",
  "Mozaik",
  "Nakış",
  "Oba",
];

const SECOND = [
  "Teknoloji",
  "Yapı",
  "Enerji",
  "Gıda",
  "Tarım",
  "Lojistik",
  "Medya",
  "Danışmanlık",
  "Tasarım",
  "Yazılım",
  "Sağlık",
  "Eğitim",
  "Turizm",
  "Mimarlık",
  "Denizcilik",
  "Kimya",
  "Tekstil",
  "Otomotiv",
  "Finans",
  "Madencilik",
  "Ambalaj",
  "Elektronik",
  "Savunma",
  "Havacılık",
  "Yayıncılık",
];

const SURNAME_END = [
  "oğlu",
  "er",
  "soy",
  "can",
  "tekin",
  "gil",
  "yurt",
  "kent",
  "başı",
  "doğan",
  "çelik",
  "demir",
];

const PLACE_END = [
  "Vadisi",
  "Mahallesi",
  "Sahili",
  "Köyü",
  "Bulvarı",
  "Yaylası",
  "Limanı",
  "Ovası",
  "Çarşısı",
  "Meydanı",
];

const PRODUCT_END = [
  "Pro",
  "Plus",
  "Net",
  "Box",
  "Hub",
  "Link",
  "Asist",
  "Kasa",
  "Defter",
  "Panel",
];

export const STEM_COUNT = STEMS.length;

/** How many different words one kind has. */
export function poolSize(kind: Kind): number {
  if (kind === "person") return STEMS.length * SURNAME_END.length;
  if (kind === "product") return STEMS.length * PRODUCT_END.length;
  if (kind === "place") return STEMS.length * PLACE_END.length;
  return STEMS.length * SECOND.length;
}

/** The word number `i` (0 up to poolSize) of a kind. The same number always gives the same word. */
export function wordOf(kind: Kind, i: number): string {
  const stem = STEMS[i % STEMS.length] as string;
  const j = Math.floor(i / STEMS.length);
  if (kind === "person") {
    const end = SURNAME_END[j % SURNAME_END.length] as string;
    const base = stem.toLocaleLowerCase("tr").replace(/[ıi]$/u, "");
    return base.charAt(0).toLocaleUpperCase("tr") + base.slice(1) + end;
  }
  if (kind === "product") return `${stem} ${PRODUCT_END[j % PRODUCT_END.length]}`;
  if (kind === "place") return `${stem} ${PLACE_END[j % PLACE_END.length]}`;
  return `${stem} ${SECOND[j % SECOND.length]}`;
}

const SUFFIX_WORD: Partial<Record<Kind, string>> = { project: " Projesi", deal: " Anlaşması" };

/** The new name for the whole name of an entity and for a short form of it. */
export function nameFrom(kind: Kind, word: string): { full: string; short: string } {
  const base = `Örnek ${word}`;
  if (kind === "company") return { full: `${base} A.Ş.`, short: base };
  const tail = SUFFIX_WORD[kind] ?? "";
  return { full: `${base}${tail}`, short: base };
}
