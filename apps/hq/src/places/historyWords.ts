// The words of Geçmiş (plan 4, task G.2): one sentence a line, in plain Turkish, "siz". No model names, no money
// unless the reply carries it (only a role that sees money gets a cost).

import type { HistoryEntry, HistoryKind } from "@hq/contracts";
import { detailOf, STEP_NOUN_START, STEP_NOUN_WORDS, stepLine } from "../shell/stepLine.js";

/** The kinds, for the "Tür" chip, in the order a person thinks of them. */
export const KIND_WORDS: Record<HistoryKind, string> = {
  step: "Adım",
  decision: "Karar",
  fact: "Bilgi",
  change: "Değişiklik",
  undo: "Geri alma",
  setting: "Ayar",
  switch: "Anahtar",
  danger: "Tehlike",
  lift: "Sınır",
  night: "Gece işi",
  access: "Erişim",
};

const FACT: Record<string, string> = {
  confirm: "Bilgi onaylandı",
  wrong: "Bilgi yanlış sayıldı",
  close: "Bilgi eski sayıldı",
  move: "Bilgi başka konuya taşındı",
};
const CHANGE: Record<string, string> = {
  fix: "Düzeltme uygulandı",
  remove_file: "Dosya kaldırıldı",
  replace_file: "Dosya yenisiyle değiştirildi",
  resort_file: "Dosya yeniden ayrıldı",
  release_rule: "Kuralla serbest bırakıldı",
};
const UNDONE: Record<string, string> = {
  confirm: "Onay geri alındı",
  wrong: "Yanlış işareti geri alındı",
  close: "Eski işareti geri alındı",
  move: "Taşıma geri alındı",
  fix: "Düzeltme geri alındı",
  remove_file: "Dosya geri getirildi",
  replace_file: "Eski dosyaya dönüldü",
  resort_file: "Ayırma geri alındı",
  release_rule: "Kuralla serbest bırakma geri alındı",
  merge: "Birleştirme geri alındı",
};
/** S6.1: a person's act on a subgroup in Ayarlar, Alanlar. The target names it. */
const SUBGROUP: Record<string, string> = {
  subgroup_rename: "Alt grubun adı değişti",
  subgroup_merge: "Alt gruplar birleştirildi",
  subgroup_make: "Alt grup yapıldı",
  subgroup_unmerge: "Alt grup birleştirmesi geri alındı",
};
/** The rule key of the subgroup line (brain_rule, set in Alanlar). */
const LINE_KEY = "things.subgroup_at";

/** A setting line's sentence when it is about subgroups, else null. */
export function subgroupSentence(act: string, target: string | null, to?: unknown): string | null {
  const said = SUBGROUP[act];
  if (said) return withTarget(said, target);
  if (target === LINE_KEY && act === "rule_reset") return "Alt grup çizgisi olağan ayarına döndü";
  if (target === LINE_KEY && act === "rule_set")
    return typeof to === "string" ? `Alt grup çizgisi ${to} oldu` : "Alt grup çizgisi değişti";
  return null;
}
const SWITCH: Record<string, string> = {
  pause: "Beyin duraklatıldı",
  resume: "Beyin sürdürüldü",
  archive: "Beyin arşivlendi",
  unarchive: "Beyin arşivden çıkarıldı",
  team_pause: "ekibi duraklatıldı",
  team_resume: "ekibi sürdürüldü",
};
/** C2.2: the customer's door. An invitation names its address; a join and a sign-in name the person. */
const ACCESS: Record<string, string> = {
  invite: "Davet gönderildi",
  join: "Davet kabul edildi",
  sign_in: "Giriş yapıldı",
};
const DANGER: Record<string, string> = {
  flush: "Beyin boşaltıldı",
  rebuild: "Beyin yeniden kuruldu",
  restore: "Beyin bir kopyadan geri yüklendi",
  erase: "Kalıcı silme onaylandı",
  erased: "Beyin kalıcı olarak silindi",
  to_be_deleted: "Beyin silinmek üzere ayrıldı",
  cancel_delete: "Silme iptal edildi",
  export: "Beyin dışa aktarıldı",
  copy: "Beyin çoğaltıldı",
};

/** What a step could not do, said of its target ("Örnek fatura.xlsx sıralanamadı"). Others say "okuma olmadı". */
const NOT_DONE: Record<string, string> = {
  read: "okunamadı",
  wrote: "yazılamadı",
  sorted: "sıralanamadı",
  fetched: "indirilemedi",
  found: "bulunamadı",
  checked: "kontrol edilemedi",
  merged: "birleştirilemedi",
  answered: "cevaplanamadı",
  sent: "gönderilemedi",
};

/** A section's name as the line kept it ("Satış"), else its letter ("B alanı"). */
function sectionName(e: HistoryEntry): string {
  const side = (k: string) => {
    const v = e.detail[k];
    return v !== null && typeof v === "object" ? (v as Record<string, unknown>).name : undefined;
  };
  const name = side("after") ?? side("before");
  return typeof name === "string" && name !== "" ? name : `${e.target ?? ""}`.trim() || "Bir";
}

const withTarget = (start: string, target: string | null) =>
  target === null || target === "" ? start : `${start}: ${target}`;

/** The line's one sentence. A job says its newest step and how many steps it holds. */
export function historySentence(e: HistoryEntry): string {
  switch (e.kind) {
    case "step": {
      if (e.result === "failed" && e.target) {
        const end = e.job && e.steps > 1 ? ` · ${e.steps} adım` : "";
        // The target is the engine's own text ("record:<id> to:<id>", "round pass 3"): only the name a person reads
        // goes on the line, as stepLine says it ("Dosya", "Araştırma turu 3"); the raw text stays in the line's detail.
        const { name } = detailOf(e.act, e.target);
        const not = NOT_DONE[e.act];
        if (name === null) return `${STEP_NOUN_START[e.act] ?? "Bir adım"} olmadı${end}`;
        if (not) return `${name} ${not}${end}`;
        return `${name}: ${STEP_NOUN_WORDS[e.act] ?? "bir adım"} olmadı${end}`;
      }
      const claims = typeof e.detail.claims === "number" ? e.detail.claims : 0;
      const line = stepLine({ verb: e.act, target: e.target, state: e.result, claims });
      return e.job && e.steps > 1 ? `${line} · ${e.steps} adım` : line;
    }
    case "decision":
      // T8-5c: an "Aynı mı?" card says what the answer did: the two were judged the same (merged, unless the pair was merged
      // already), or stay apart.
      if (e.detail.item_kind === "match" && e.act === "approve")
        return withTarget("Aynı sayıldı", e.target);
      if (e.detail.item_kind === "match" && e.act === "dismiss")
        return withTarget("Farklı sayıldı", e.target);
      return withTarget("Karar verildi", e.target);
    case "fact":
      return withTarget(FACT[e.act] ?? "Bilgiye işlem yapıldı", e.target);
    case "change": {
      const n = e.detail.lines;
      if (e.act === "release_rule" && typeof n === "number")
        return `Kuralla serbest bırakıldı (${n} bilgi)`;
      return CHANGE[e.act] ?? "Değişiklik uygulandı";
    }
    case "undo":
      return withTarget(UNDONE[e.act] ?? "Geri alındı", e.target);
    case "setting": {
      const sub = subgroupSentence(e.act, e.target, e.detail.to);
      if (sub) return sub;
      const name = sectionName(e);
      return e.act === "section_reset"
        ? `${name} alanı türün ayarına döndü`
        : `${name} alanı değişti`;
    }
    case "switch":
      return e.act.startsWith("team_")
        ? `${e.target ?? "Bir"} ${SWITCH[e.act] ?? "ekibi değişti"}`
        : (SWITCH[e.act] ?? "Beyin anahtarı değişti");
    case "danger":
      return DANGER[e.act] ?? "Tehlikeli bir işlem yapıldı";
    case "lift":
      return typeof e.detail.amount_usd === "number"
        ? `Aylık sınır ${e.detail.amount_usd.toLocaleString("tr")} $ yükseltildi`
        : "Aylık sınır yükseltildi";
    case "night":
      return withTarget("Gece işi çalıştı", e.target);
    case "access":
      return withTarget(ACCESS[e.act] ?? "Erişim değişti", e.target);
  }
}

/** "11.12.2026": a day as gün.ay.yıl, in the browser's own time. */
export function dayWord(moment: string): string {
  const at = new Date(moment);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(at.getDate())}.${two(at.getMonth() + 1)}.${at.getFullYear()}`;
}

/** A day's head: "Bugün", "Dün", else gün.ay.yıl. */
export function dayHead(moment: string, now: Date): string {
  const at = new Date(moment);
  if (at.toDateString() === now.toDateString()) return "Bugün";
  const before = new Date(now);
  before.setDate(before.getDate() - 1);
  return at.toDateString() === before.toDateString() ? "Dün" : dayWord(moment);
}
