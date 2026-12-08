// Every word of the share dialog ("Paylaş", S4D). Plain Turkish; no money anywhere.

export const WORDS = {
  head: (name: string) => `Paylaş · ${name}`,
  open: "Paylaş",
  none: "Paylaşılacak onaylı bir baskı yok. Araştırma bitince paylaşım baskısı Bekleyen'e gelir; onaylanınca burada paylaşılır.",
  edition: (n: number, day: string) => `${n}. paylaşım baskısı · ${day}`,
  what: "Paylaşılacak: rapor, harita ve şirket kartı (Biçim, Ne yapar, Nasıl çalışır). İnsanlar ve yalnızca bizim gördüğümüz alanlar paylaşılmaz.",
  make: "Bağlantı oluştur",
  makeNew: "Yeni bağlantı oluştur",
  making: "Oluşturuluyor",
  address: "Adres",
  copyLink: "Bağlantıyı kopyala",
  code: "Kod",
  copyCode: "Kodu kopyala",
  copied: "Kopyalandı",
  once: "Kod yalnızca şimdi gösterilir. Bağlantıyı ve kodu ayrı yollardan gönderin.",
  ends: (when: string) => `Bitiş: ${when}`,
  extend: "5 gün uzat",
  extending: "Uzatılıyor",
  openLink: "Bağlantıyı aç",
  close: "Kapat",
  reading: "Baskılar okunuyor.",
  made: {
    brain_archived: "Bu Beyin arşivde.",
    not_found: "Baskı bulunamadı.",
    bad_request: "Bu baskı paylaşılamaz: onaylı bir paylaşım baskısı değil.",
  } as Record<string, string>,
  extendFailed: {
    already_decided: "Bu bağlantı kaldırılmış; uzatılamaz.",
    not_found: "Bağlantı bulunamadı.",
  } as Record<string, string>,
  noAnswer: "HQ yanıt vermedi.",
  left: "Bağlantının kalan süresi",
};

/** "123 456": the six digits in two groups of three, easier to read aloud. */
export function grouped(code: string): string {
  return /^\d{6}$/.test(code) ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}
