// Every word of the new Bugün (F10, sitting 2 part C). Plain Turkish. A card's sentence is made here from the item's
// own fields wherever the item carries them, so a title the service stored in another language never stands on a card
// whose kind can say itself (a cap, a question, a danger act, a notice, a match, a spot check).

import { ACT_WORD } from "../places/settings/Danger.js";
import { dollars } from "../ui/money.js";
import type { QueueLine } from "../waiting/types.js";
import { parts } from "../waiting/words.js";

const n = (v: number) => v.toLocaleString("tr-TR");

export const T = {
  title: "Bugün",
  sequence: "Sırayla karar ver",
  nothing: "Sizi bekleyen bir şey yok.",
  waiting: (k: number) => `${n(k)} şey sizi bekliyor`,
  more: (k: number) => `${n(k)} daha`,
  all: "Hepsi",
  priority: "Öncelik sırası",
  allBrains: "Bütün beyinler",
  search: "Bekleyenlerde ara",
  pickAll: "Hepsini seç",
  pick: "Seç",
  detail: "Ayrıntı",
  undo: "Geri al",
  decided: (word: string) => `Karar: ${word}`,
  decidedMany: (k: number, word: string) => `${n(k)} karar: ${word}`,
  sending: "Kaydediliyor.",
  picked: (k: number) => `${n(k)} seçili`,
  dropPick: "Seçimi bırak",
  agentPick: (word: string) => `Ajanın önerisi: ${word}`,
  why: "Neden?",
  seen: "Gördüm",
  since: "Dünden beri",
  suggested: "Önerilen",
  sharing: "Paylaşım",
  moreNews: (k: number) => `${n(k)} Beyinden daha haber var`,
  openHistory: "Geçmişi aç",
  openSharing: "Paylaşımı aç",
  toBrain: "Beyne git",
  notNow: "Şimdi değil",
  started: (name: string) => `Başladı · ${name}`,
  draftWaits: "Taslak onay bekliyor. Onaylanmadan bağlantı verilmez.",
  noneIn: (name: string) => `${name}’da sizi bekleyen bir şey yok.`,
  readFailed: "Liste okunamadı.",
  range: (from: number, to: number, of: number) => `${n(from)}–${n(to)} / ${n(of)}`,
  moreRows: "Daha fazla",
  clashes: (k: number) => `${n(k)} çelişki`,
  noneFound: "Aramaya uyan bir şey yok.",
  // Line E4 (sheet 09): one card a file.
  fileRead: (title: string, live: number, asks: number) =>
    `${title} okundu. ${n(live)} bilgi canlı, ${n(asks)} bilgi size soruluyor.`,
  questions: (k: number) => `${n(k)} soru`,
  wouldDo: (live: number, retire: number) =>
    `${n(live)} bilgi canlı olur. ${n(retire)} eski bilgi emekli olur.`,
  uploadRead: (day: string, files: number, live: number, askFiles: number, asks: number) =>
    `${day} yüklemesi: ${n(files)} dosya okundu, ${n(live)} bilgi canlı. ${n(askFiles)} dosyada ${n(asks)} bilgi size soruluyor.`,
  fileCount: (asks: number) => `${n(asks)} bilgi`,
  saveDecisions: (k: number) => `${n(k)} kararı kaydet`,
  decidedFile: (k: number) => `${n(k)} karar`,
  hepsiOnayla: "Hepsini onayla",
} as const;

/** Today's date as the head says it: "14 Aralık Pazartesi". */
export function todayWord(now: Date = new Date()): string {
  const day = now.toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Istanbul",
  });
  const weekday = now.toLocaleDateString("tr-TR", { weekday: "long", timeZone: "Europe/Istanbul" });
  return `${day} ${weekday}`;
}

/** The kind's word on a card, in capitals by the lbl utility. */
export function kindWord(line: QueueLine): string {
  switch (line.kind) {
    case "spend":
      return "Sınır";
    case "question":
      return "Soru";
    case "danger":
      return "Tehlike";
    case "allowance":
      return "İş hakkı";
    case "danger_day":
      return "Silme günü";
    case "clash":
      return "Çelişki";
    case "match":
      return "Eşleşme";
    case "score":
      return "Kontrol örneği";
    case "file":
      return "Dosya";
    case "upload":
      return "Yükleme";
    default:
      return "Onay";
  }
}

/** What the card says, in one or two lines. */
export function sentenceOf(line: QueueLine, opts: { askedByMe?: boolean } = {}): string {
  switch (line.kind) {
    case "file":
      return line.file
        ? T.fileRead(line.title, line.file.live_facts, line.file.questions)
        : line.title;
    case "upload": {
      const u = line.upload;
      if (!u) return line.title;
      const day = new Date(u.at).toLocaleDateString("tr-TR", {
        day: "numeric",
        month: "long",
        timeZone: "Europe/Istanbul",
      });
      const asks = u.rows.reduce((s, r) => s + r.questions, 0);
      return T.uploadRead(day, u.files, u.live_facts, u.rows.length, asks);
    }
    case "spend": {
      // The stored title of a cap is the money wrapper's log line, not a sentence for a person.
      const cap = line.cap;
      const usd = cap?.cap_usd != null ? `${dollars(cap.cap_usd)} ` : "";
      const what = cap?.cap === "round" ? "Araştırma turu" : "Bir iş harcama";
      const waits = cap && cap.waiting > 0 ? ` ${n(cap.waiting)} adım bekliyor.` : "";
      return `${what} ${usd}sınırına geldi.${waits}`;
    }
    case "question":
      return line.question?.question ?? parts(line).headline;
    case "danger": {
      const d = line.danger;
      if (!d) return parts(line).headline;
      const act = ACT_WORD[d.action];
      return opts.askedByMe
        ? `${act} isteğiniz ikinci bir kurucunun onayını bekliyor.`
        : `${d.asked_by.name}, ${act} istedi. Onayınızı bekliyor.`;
    }
    case "allowance":
      return line.allowance?.level === 100
        ? "Bu ayın iş hakkının %100’ü kullanıldı."
        : "Bu ayın iş hakkının %80’i kullanıldı.";
    case "danger_day":
      return `${line.brain?.name ?? "Beyin"} için bekleme bitti. Silme adımı artık çalıştırılabilir.`;
    case "match": {
      const m = parts(line).match;
      return m
        ? `“${m.a.name}” ile “${m.b.name}” aynı ${m.noun || "şey"} mi?`
        : parts(line).headline;
    }
    case "score":
      return `“${parts(line).headline}” Kaynağıyla uyuşuyor mu?`;
    default:
      return line.headline ?? parts(line).headline;
  }
}

/**
 * What stands after the Brain's name, when the item names one (F11.3): the team whose job asked ("· Araştırma"), else
 * the area of the fact ("· Teslim"), else the group packed in the title.
 */
export function areaOf(line: QueueLine): string | null {
  const team = line.team?.name?.trim();
  // F11.6 (451): where the asking step stands in its team, "Toplantı ekibi · adım 3 / 5".
  if (team && line.step) return `${team} · adım ${line.step.n} / ${line.step.m}`;
  const g = team || line.area?.name?.trim() || line.group?.trim();
  return g ? g : null;
}

/** F11.6 (451): the four figures of a draft Brain's approval: 125 Bilgi, 20 Konu, 35 Bilinmeyen, R-0003. */
export function draftFigures(line: QueueLine): { value: string; label: string }[] {
  const d = line.draft;
  if (line.approval !== "draft_brain" || !d) return [];
  return [
    { value: n(d.facts), label: "Bilgi" },
    { value: n(d.topics), label: "Konu" },
    { value: n(d.unknowns), label: "Bilinmeyen" },
    ...(d.number !== null
      ? [{ value: `R-${String(d.number).padStart(4, "0")}`, label: "Rapor" }]
      : []),
  ];
}

/** Up to two values for a full card: a number at 20 with its label under it. Only what the item carries. */
export function valuesOf(line: QueueLine): { value: string; label: string }[] {
  if (line.kind === "spend" && line.cap) {
    const out: { value: string; label: string }[] = [];
    const c = line.cap;
    if (c.cap_usd != null)
      out.push({
        value:
          c.spent_usd != null
            ? `${dollars(c.spent_usd).replace(" $", "")} / ${dollars(c.cap_usd)}`
            : dollars(c.cap_usd),
        label: c.spent_usd != null ? "Harcanan" : "Sınır",
      });
    if (c.waiting > 0) out.push({ value: n(c.waiting), label: "Bekleyen adım" });
    return out.slice(0, 2);
  }
  if (line.kind === "allowance" && line.allowance) {
    const a = line.allowance;
    // F11.3: the month's spend against the allowance, read now ("9,80 / 12 $"), when the role sees money.
    if (a.spent_usd != null && a.allowance_usd != null)
      return [
        {
          value: `${dollars(a.spent_usd).replace(" $", "")} / ${dollars(a.allowance_usd)}`,
          label: "Bu ay",
        },
        { value: `%${a.level}`, label: "Kullanılan" },
      ];
    return [{ value: `%${a.level}`, label: "Kullanılan" }];
  }
  // A draft Brain's card holds two of its four figures; the window shows all four.
  if (line.approval === "draft_brain") return draftFigures(line).slice(0, 2);
  return [];
}
