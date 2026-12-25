// The sentences of our side only. What the customer reads too stands in ../words.ts.

const COUNT = ["Sıfır", "Bir", "İki", "Üç", "Dört", "Beş", "Altı", "Yedi", "Sekiz", "Dokuz", "On"];
const inWords = (n: number) => COUNT[n] ?? String(n);

export const O = {
  side: "Bizim taraf",
  all: "Müşteriler",
  toAll: "Bütün müşteriler",
  theirEyes: "Müşterinin gözünden",
  noCustomers: "Henüz müşteri yok.",
  noCustomer: "Bu adreste bir müşteri yok.",

  // What waits
  waitUs: (n: number) => `${inWords(n)} konu bizi bekliyor`,
  nothingWaits: "Bizi bekleyen konu yok",
  waitsUs: "Bizi bekleyenler",
  waitsThem: "Müşteriyi bekleyenler",
  late: (n: number) => `${n} gün gecikti`,
  answerUntil: (when: string) => `Yanıt için son zaman ${when}`,
  answerLate: (when: string) => `Yanıt gecikti, son zaman ${when}`,
  sentBack: (day: string) => `Düzeltme istendi, ${day}`,
  noMeeting: "Sonraki görüşme planlanmadı",
  lastMeeting: (day: string) => `Son görüşme ${day}`,
  neverMet: "Henüz görüşme yapılmadı",
  away: "İki haftadır giriş yapılmadı",
  lastVisit: (day: string) => `Son ziyaret ${day}`,
  neverHere: "Henüz giriş yapılmadı",
  theirKind: {
    date: "Yeni tarih",
    approval: "Onay",
    task: "Görev",
    answer: "Yanıt",
  },
  until: (day: string) => `son gün ${day}`,

  // What only we see
  unseen: "Müşterinin görmedikleri",
  draft: {
    stage: "Aşama",
    stage_date: "Tarih",
    approval: "Onay isteği",
    delivery: "Teslim",
    test: "Test",
    measure: "Ölçüm",
    measure_value: "Ölçüm değeri",
    letter: "İlk gün notu",
    system_access: "Sistem erişimi",
  } as Partial<Record<string, string>>,
  change: "Değişiklik",
  notPublished: (by: string) => `yayınlanmadı, ${by}`,
  hidden: { meeting: "Notu paylaşılmadı", file: "Paylaşılmadı" } as Partial<Record<string, string>>,
  notes: "Notlarımız",
  letter: "İlk gün notu",
} as const;
