// The bench's sample data. Invented, every name starts with "Örnek" (repo rule 6). Nothing here is
// read from the server and nothing is written.

import type { Command } from "../ui/parts/CommandBar.js";
import type { PickBrain } from "../ui/parts/Picker.js";
import type { Colour } from "../ui/parts/Swatch.js";

export type DataSize = 10 | 1000 | 100000;
export type Seat = "ours" | "customer" | "guest";

const WORDS = [
  "Lojistik",
  "Sigorta",
  "Yapı",
  "Gıda",
  "Enerji",
  "Tekstil",
  "Kargo",
  "Danışmanlık",
  "Turizm",
  "Maden",
];
const PHASES = ["P0", "P1", "P2", "P3", "P4", "P5"];

/** n sample Brains: one of ours, then customers and public ones. */
export function sampleBrains(n: number): PickBrain[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `b${i}`,
    name:
      i === 0
        ? "Örnek HQ"
        : `Örnek ${WORDS[i % WORDS.length]}${i >= WORDS.length ? ` ${Math.floor(i / WORDS.length) + 1}` : ""}`,
    kind: i === 0 ? "ours" : i % 4 === 0 ? "public" : "customer",
    phase: i === 0 ? "İyi" : (PHASES[i % PHASES.length] as string),
    colour: ((i % 6) + 1) as Colour,
  }));
}

export const RECENT = ["b1", "b2", "b3", "b5", "b7"];

export const COMMANDS: Command[] = [
  { group: "Beyinler", label: "Örnek Lojistik" },
  { group: "Beyinler", label: "Örnek Sigorta" },
  { group: "Beyinler", label: "Örnek Yapı" },
  { group: "Sayfalar", label: "Bugün", keys: "G B" },
  { group: "Sayfalar", label: "Harita", keys: "G H" },
  { group: "Sayfalar", label: "Raporlar", keys: "G R" },
  { group: "İşler", label: "Ekle", keys: "E" },
  { group: "İşler", label: "Sor", keys: "," },
  { group: "Şeyler", label: "Örnek Depo Sözleşmesi" },
];

export const TABS_BRAIN = [
  { label: "Bugün", href: "#bugun", count: 3 },
  { label: "Harita", href: "#harita" },
  { label: "Raporlar", href: "#raporlar", count: 12 },
  { label: "Ekipler", href: "#ekipler" },
  { label: "Geçmiş", href: "#gecmis" },
  { label: "Kurallar", href: "#kurallar" },
  { label: "Bakım", href: "#bakim" },
  { label: "Ayarlar", href: "#ayarlar" },
];
export const TABS_HOUSE = [
  { label: "Bugün", href: "#bugun", count: 3 },
  { label: "Beyinler", href: "#beyinler" },
  { label: "Geçmiş", href: "#gecmis" },
  { label: "Ölçüm", href: "#olcum" },
];
export const TABS_PAGE = [
  { label: "İşler", href: "#isler", count: 4 },
  { label: "Akış", href: "#akis" },
  { label: "Sonuç", href: "#sonuc" },
  { label: "Ayarlar", href: "#ayarlar" },
];

/** "1.284" the Turkish way. */
export const tr = (n: number) => n.toLocaleString("tr");
