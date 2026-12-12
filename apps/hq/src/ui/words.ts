// The live strip's words. A step is written by a worker with an English verb and an engine target
// ("answerer", "timed", "answer"): the screen says them in plain Turkish (Muhammed's ruling for 3c).
// Worker names follow the page structure (product/specs/structure: "Okuyucu", "Cevaplayıcı").

const WORKERS: Record<string, string> = {
  answerer: "Cevaplayıcı",
  reader: "Okuyucu",
  checker: "Denetçi",
  matcher: "Eşleştirici",
  "meaning-fill": "Anlam doldurucu",
  measurer: "Ölçücü",
  "model-try": "Model denemesi",
  parser: "Dosya açıcı",
  fetcher: "İndirici",
  sorter: "Ayırıcı",
  grader: "Değerlendirici",
  replacer: "Düzeltici",
  reporter: "Raporcu",
  "research-plan": "Araştırma planı",
  "research-close": "Araştırma kapanışı",
  debriefer: "Toplantı özetçisi",
  deck: "Sunum hazırlayıcı",
  critic: "Eleştirmen",
  "change-apply": "Değişiklik uygulayıcı",
  "change-applier": "Değişiklik uygulayıcı",
  resection: "Alan önizleme",
};

/** A worker by its card's name, in Turkish. One the screen does not know is "Ajan" (call). */
export function workerWord(name: string): string {
  return WORKERS[name.trim().toLocaleLowerCase("en").replace(/\s+/g, "-")] ?? "Ajan";
}

/** An engine name ("answer", "meaning:question"): never shown as it is. */
export const isEngineName = (target: string) => /^[a-z_]+(:[a-z_]+)?$/.test(target);
