// Every sentence of the prospect's page.

export const W = {
  title: "Ön çalışma",
  codeHelp: "Bu sayfa kodla açılır. Kodu, size bağlantıyı gönderen kişiden alabilirsiniz.",
  codeLabel: "Kod",
  open: "Aç",
  wrong: "Kod yanlış.",
  locked: "Bu bağlantı kilitlendi. Size gönderen kişiden yeni bir bağlantı isteyin.",
  closed: "Bu bağlantı açık değil. Süresi dolmuş ya da kaldırılmış olabilir.",
  tooMany: "Çok fazla deneme. Biraz sonra yeniden deneyin.",
  offline: "Çevrimdışısınız.",
  failed: "Sayfa şimdi açılamadı. Biraz sonra yeniden deneyin.",
  sub: "newworker'ın açık kaynaklardan derlediği ön çalışma.",
  company: "Şirket",
  unknown: "Bilinmiyor",
  groups: { shape: "Biçim", what: "Ne yapar", run: "Nasıl çalışır" },
  report: {
    lead: "Özet",
    notable: "Öne çıkanlar",
    changed: "Ne değişti",
    next: "Sıradaki adımlar",
    none: "Rapor şu an gösterilemiyor.",
  },
  map: "Harita",
  mapNote: "Her nokta bir konu; büyüklüğü bildiğimiz bilgi sayısı.",
  mapFailed: "Harita bu tarayıcıda çizilemiyor.",
  questions: "Sizinle konuşmak istediklerimiz",
  noQuestions: "Şu an açık bir soru yok.",
  foot: "Bu sayfa yalnızca okunur. Bir yanlış görürseniz size bağlantıyı gönderen kişiye yazın.",
} as const;

export const all = (n: number) => `Tümü (${n})`;
export const more = (n: number) => `Daha fazla (${n})`;
export const edition = (n: number, day: string) => `${n}. baskı · ${day}`;
export const areaLine = (name: string, things: number, claims: number) =>
  `${name}: ${things} konu, ${claims} bilgi`;
export const claimsOf = (n: number) => `${n} bilgi`;

// Beyne sor (screen book sitting 2, part D).
export const B = {
  label: "Beyne sor",
  button: (name: string) => `${name} Beynine sor`,
  spentButton: "Soru hakkı bitti",
  send: "Gönder",
  back: "Sayfaya dön",
  left: "Kalan soru",
  samples: "Örnek sorular",
  starters: [
    "Şirketimiz hakkında neler biliyorsunuz?",
    "En güncel bilginiz hangisi?",
    "Bu bilgileri nereden aldınız?",
  ],
  line: "Yanıtlar yalnızca bu sayfadaki bilgilerden gelir. Sorularınızı newworker da görür.",
  working: "Beyin yanıtı yazıyor.",
  slow: "Biraz daha sürüyor.",
  unknown: "Bilmiyorum. Bunu ancak sizin kayıtlarınız bilir.",
  sources: "Kaynaklar",
  copy: "Kopyala",
  copied: "Kopyalandı",
  goto: "Kaynağa git",
  again: "Yeniden sor",
  // D3. The cap's number when the page read carries it (F11.3), else the sentence without it.
  spent:
    "Bu bağlantının soru hakkı doldu. Daha fazlası için size bağlantıyı gönderen kişiye yazın.",
  spentOf: (cap: number) =>
    `Bu bağlantının ${cap} soru hakkı doldu. Daha fazlası için size bağlantıyı gönderen kişiye yazın.`,
  closed: "Bu bağlantı artık açık değil.",
  busy: "Beyin şu an yanıt veremiyor. Biraz sonra yeniden deneyin.",
  fast: "Biraz bekleyin, sonra yeniden sorun.",
  failed: "Yanıt yazılamadı.",
  offline: "Çevrimdışısınız.",
} as const;

export const example = (name: string) => `${name} hakkında bir soru yazın`;
export const source = (n: number) => `Kaynak ${n}`;
export const countOf = (n: number, max: number) => `${n} / ${max}`;
