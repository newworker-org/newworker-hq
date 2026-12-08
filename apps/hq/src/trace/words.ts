// The words of the task trace (T3). Every sentence the page says is here.

import type { REASON_CODES } from "@hq/contracts";
import { workerWord } from "../ui/words.js";

type Reason = (typeof REASON_CODES)[number];

/** A station is the step id of a worker in its team's flow (config/teams.yaml). */
export const STATION_WORD: Readonly<Record<string, string>> = {
  plan: "Plan",
  fetch: "İndirme",
  read: "Okuma",
  check: "Denetim",
  match: "Eşleştirme",
  close: "Kapanış",
  report: "Rapor",
  grade: "Değerlendirme",
  parse: "Dosya açma",
  sort: "Ayırma",
  debrief: "Toplantı özeti",
  deck: "Sunum",
  critic: "Eleştiri",
};

/** Any other station is a worker's own name. */
export function stationWord(station: string): string {
  return STATION_WORD[station] ?? workerWord(station);
}

/** Why a step stopped, for every code of REASON_CODES. */
export const REASON_WORD: Readonly<Record<Reason, string>> = {
  cap: "harcama sınırı doldu",
  no_room: "aylık sınırda yer yok",
  paused: "çalışan durduruldu",
  brain_archived: "Beyin arşivlendi",
  held_back: "kişisel veri tutuldu",
  model_down: "model yanıt vermedi",
  provider_refused: "model isteği geri çevirdi",
  maybe_billed: "ücret yazılmış olabilir",
  timeout: "zamanında yanıt gelmedi",
  bad_reply: "yanıt okunamadı",
  tool_errors: "üst üste üç hata",
  robots: "site izin vermedi",
  never_listed: "okunmayan siteler listesinde",
  never_load: "yüklenmeyecekler listesinde",
  refused_address: "adres geri çevrildi",
  credentials_in_address: "adreste parola var",
  network_error: "bağlantı kurulamadı",
  http_error: "sayfa hata verdi",
  too_many_redirects: "çok fazla yönlendirme",
  not_text_or_pdf: "metin ya da PDF değil",
  encoded: "okunamayan kodlama",
  too_large: "çok büyük",
  duplicate: "zaten okundu",
  seen: "zaten Beyinde",
  no_text: "metin yok",
  needs_ocr: "taranmış sayfa",
  password: "parolalı dosya",
  damaged: "bozuk dosya",
  unsupported: "desteklenmeyen dosya",
  hash_mismatch: "dosya yolda değişti",
  moved: "dosya taşındı",
  other: "beklenmeyen bir hata",
};

/** A task's state, as the head says it. */
export const TASK_STATE_WORD: Readonly<Record<string, string>> = {
  queued: "Sırada",
  running: "Çalışıyor",
  waiting: "Bekliyor",
  done: "Bitti",
  failed: "Olmadı",
  stopped: "Durdu",
};

/** The head's state word. A task stopped because its Brain was archived says so. */
export function stateWord(state: string, handover: string | null): string {
  const word = TASK_STATE_WORD[state] ?? "Bilinmiyor";
  return state === "stopped" && handover === "brain archived" ? `${word} · Beyin arşivlendi` : word;
}

/** A step's stop that names no reason. */
export const STEP_STOP_WORD: Readonly<Record<string, string>> = {
  failed: "olmadı",
  skipped: "atlandı",
  blocked: "engellendi",
};

const tr = (n: number, digits = 0) =>
  n.toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Numbers in Turkish form: "2.000". */
export const count = (n: number) => tr(n);

/** "0,4 sn", "1,2 sn", "45 sn", "5 dk 45 sn", "1 sa 4 dk". */
export function howLong(ms: number): string {
  if (ms < 10_000) return `${tr(Math.round(ms / 100) / 10, 1)} sn`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} sn`;
  if (s < 3600) return `${Math.floor(s / 60)} dk ${s % 60} sn`;
  return `${Math.floor(s / 3600)} sa ${Math.floor((s % 3600) / 60)} dk`;
}

/** "14:02:31": the hour of a step with its seconds, in the browser's own time. */
export function clock(moment: string): string {
  const at = new Date(moment);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`;
}

export const WORDS = {
  title: "İş adımları",
  flow: "Akış",
  all: "Hepsi",
  stops: (k: number) => `Sorunlar (${count(k)})`,
  steps: (n: number) => `${count(n)} adım`,
  problems: (k: number) => `${count(k)} sorun`,
  claims: (c: number) => `${count(c)} bilgi`,
  grade: (total: number, passed: boolean) =>
    `Değerlendirme: %${Math.round(total * 100)} · ${passed ? "geçti" : "geçmedi"}`,
  page: (from: number, to: number, of: number) => `${count(from)}–${count(to)} / ${count(of)}`,
  before: "Önceki",
  next: "Sonraki",
  money: "Harcama",
  total: "Toplam",
  noSteps: "Bu iş henüz bir adım atmadı.",
  cut: "İlk 2.000 adım gösteriliyor.",
  notFound: "Bu iş bulunamadı.",
} as const;

