// Every sentence the server says on a screen of the workspace. Turkish, plain and short. What a team calls its things comes
// from its own file and stands in here as a value.

const nf = (digits: number) =>
  new Intl.NumberFormat("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const two = nf(2);
const none = nf(0);
export const usd = (n: number) => `${two.format(n)} $`;
export const number = (n: number) => none.format(n);

/** An agent begins its reason with the answer ("Evet: …"). In a list of reasons the reason stands alone. */
export const reasonAlone = (why: string) =>
  why.replace(/^(Evet|Hayır|Kısmen|Bilinmiyor): *(\S)/, (_all, _word, first: string) =>
    first.toLocaleUpperCase("tr"),
  );

export const WORDS = {
  /** A run that ended and left no file. */
  noFile:
    "Çalışma bitti ama dosya çıkmadı: bu şirket hakkında kaynağıyla doğrulanan yeterli bulgu yok. Adını ve sitesini denetleyip yeniden başlatın ya da daha derin bir çalışma seçin.",
  gone: "Silinen kişi",
  us: "newworker",
  rule: "Kural",
  ahead: "Sırası gelmedi",
  teams: "Ekipler",
  noOutcome: "Henüz puanlanmadı",
  goal: { card: "Ön bakış", file: "Tam dosya" },
  outcome: {
    passed: "Sınırı geçti",
    one_answer: "Tek yanıta bağlı",
    under_line: "Sınırın altında",
    stopped: "Bir kural durdurdu",
  },
  advice: {
    passed: "Ekip ilerlemenizi öneriyor.",
    one_answer: "Ekip önce sorunun yanıtlanmasını öneriyor.",
    under_line: "Ekip şimdilik beklemenizi öneriyor.",
    stopped: "Ekip ilerlememenizi öneriyor.",
  },
} as const;

/** Why a run stands or stopped, by the word the database holds. */
export function whyRun(r: {
  state: string;
  reason: string | null;
  detail: string | null;
  limitUsd: number;
  /** What it cost so far. */
  cost?: number;
  rule: string | null;
  gate: string | null;
}): string | null {
  if (r.state === "waiting") {
    if (r.reason === "model_down" || r.reason === "search_down")
      return "Bir hizmet yanıt vermiyor. Açılınca kendiliğinden sürer.";
    if (r.reason === "cut_off") return "Yarıda kaldı, kaldığı yerden sürecek.";
    return "Sırasını bekliyor.";
  }
  switch (r.reason) {
    case "gate":
      return r.gate ? `“${r.gate}” kapısında durdu ve size soruyor.` : "Bir kapıda durduruldu.";
    case "money":
      return r.cost !== undefined && r.cost < r.limitUsd
        ? `${usd(r.cost)} harcandı, sıradaki adım ${usd(r.limitUsd)} sınırını aşabilirdi. Sürmesi için sınırı yükseltmeniz gerekir.`
        : `${usd(r.limitUsd)} sınırına geldi. Sürmesi için sınırı yükseltmeniz gerekir.`;
    case "rule":
      return r.rule ? `“${r.rule}” kuralı durdurdu.` : "Bir durdurma kuralı durdurdu.";
    case "below_line":
      return "Ön puan sınırın altında kaldı, uzun araştırma başlatılmadı.";
    case "person":
      return "Bir kişi durdurdu.";
    case "case_closed":
      return "Dosya kapandığı için durdu.";
    case "words_gone":
      return "Yanıt süresinde gelmediği için çalışma kayıtları silindi ve sürdürülemiyor. Bulunanlar dosyada duruyor, yeniden başlatabilirsiniz.";
    case "waited":
      return "Bir hizmet uzun süre yanıt vermedi.";
    case "declined":
      return "Model bu işi yapmayı reddetti.";
    case "refused_twice":
      return "Teslim edilen dosya iki kez kurallara uymadı.";
    case "not_recorded":
      return "Bir adım kaydedilemediği için güvenle durduruldu.";
    case "broken":
      return "Beklenmeyen bir hata oldu. Kayıt bize ulaştı, bakıyoruz.";
    default:
      return null;
  }
}

export const LOG = {
  opened: (name: string) => `${name} için dosya açtı`,
  started: (name: string, goal: string) => `${name} için ${goal.toLocaleLowerCase("tr")} başlattı`,
  finished: (name: string, goal: string) => `${name}: ${goal.toLocaleLowerCase("tr")} bitti`,
  noFile: (name: string) => `${name} çalışması bitti, ama dosya çıkmadı`,
  refuted: (name: string, no: number) =>
    `${name} dosyasında ${no} numaralı bulgunun yanlış olduğunu bildirdi`,
  finishedFile: (name: string) => `${name} dosyasını tamamladı`,
  stoppedRun: (name: string, why: string | null) =>
    `${name} çalışması durdu${why ? `: ${lower(why)}` : ""}`,
  failedRun: (name: string, why: string | null) =>
    `${name} çalışması yarıda kaldı${why ? `: ${lower(why)}` : ""}`,
  gateAsks: (name: string, gate: string) => `${name} için “${gate}” kapısında durdu ve size sordu`,
  gatePassed: (name: string, gate: string) => `${name} için “${gate}” kapısından geçişe izin verdi`,
  gateRefused: (name: string, gate: string) => `${name} çalışmasını “${gate}” kapısında durdurdu`,
  gateWithdrawn: (name: string, gate: string) => `${name} için “${gate}” sorusunu geri çekti`,
  moved: (name: string, state: string) => `${name} dosyasını “${state}” durumuna aldı`,
  closed: (name: string, state: string, result: string) =>
    `${name} dosyasını “${state}” durumuna aldı: ${lower(result)}`,
  version: (n: number, note: string | null) =>
    `Yeni sürüm yayımladı: Sürüm ${n}${note ? `: ${lower(note)}` : ""}`,
  dropped: "Yayımlanmamış taslağı sildi",
  memory: {
    proposed: "Yeni bir bilgi önerdi",
    active: "Bir bilgiyi yürürlüğe aldı",
    retired: "Bir bilgiyi yürürlükten kaldırdı",
  },
  invited: (name: string) => `${name} için davet gönderdi`,
  joined: (name: string) => `${name} daveti kabul etti`,
  uninvited: (name: string) => `${name} için gönderilen daveti geri aldı`,
  access: (name: string, role: string) => `${name} için yetki verdi: ${role}`,
  accessEnded: (name: string) => `${name} için girişi kapattı`,
  setup: (step: string) => `Kurulumun “${step}” adımını tamamladı`,
} as const;

export const ROLE_NAMES = { manager: "Yönetici", decider: "Karar veren", viewer: "İzleyen" };
export const SETUP_STEPS = [
  { key: "company", name: "Şirketiniz" },
  { key: "assumptions", name: "Bildiklerimiz" },
  { key: "never", name: "Çalışmayacaklarınız" },
  { key: "gates", name: "Kapılar ve sınırlar" },
  { key: "people", name: "Kişiler" },
  { key: "first_run", name: "İlk çalışma" },
] as const;

/** The first letter small, for a sentence inside another. A sum or a quote keeps itself. The end point goes. */
function lower(text: string): string {
  const cut = text.replace(/\.$/, "");
  const [first = "", second = ""] = cut;
  return second === second.toLocaleUpperCase("tr") && second !== " "
    ? cut
    : first.toLocaleLowerCase("tr") + cut.slice(1);
}
