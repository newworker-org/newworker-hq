// The four numbers on one plain page (spec sections 7 and 8, E6). Every number comes from the
// database (cost, time, facts per 1,000 words, the exam's marks) or from the mark files (facts
// right, same thing matched, the share the Reader caught). None is typed in: the aims come from
// config/aims.yaml. A number whose marks are not all in says "henüz işaretlenmedi".
//
// The page is Turkish and follows design/README.md: the approved colours only, flat, no radius, no
// shadow, no motion. It is one file with its style inside, and it loads nothing from outside.

import type { ExamData } from "../data/exam.js";
import type { MarkFigures, SampleData, Stats } from "../data/exam-samples.js";
import type { Aims } from "./aims.js";
import type { PairResult } from "./sample-pairs.js";
import type { PieceResult } from "./sample-pieces.js";
import { type FactsResult, readFacts, readPairs, readPieces } from "./samples.js";
import { scoreExam } from "./score.js";

export type Results = {
  brain: string;
  aims: Aims;
  facts: FactsResult | null;
  pairs: PairResult | null;
  pieces: PieceResult | null;
  stats: Stats;
  /** The newest marked run of each exam that has one, in the page's order. Empty when none. */
  exams: { exam: string; run: string; marks: MarkFigures[] }[];
};

/** How the page names each exam (call: a person reads "Beyin sınavı", not the table's word). */
export const EXAM_NAMES: Record<string, string> = {
  brain: "Beyin sınavı",
  team: "Takım sınavı",
  system: "Sistem sınavı",
};
const examName = (exam: string) => EXAM_NAMES[exam] ?? exam;

/** Everything the page shows, read: the database through the two data modules, the folder of mark files. */
export async function gather(
  parts: { exam: ExamData; samples: SampleData },
  input: { brainId: string; slug: string; marks: string; aims: Aims },
): Promise<Results> {
  const runs = await parts.samples.markedRunsByExam(input.brainId);
  return {
    brain: input.slug,
    aims: input.aims,
    facts: await readFacts(input.marks),
    pairs: await readPairs(input.marks),
    pieces: await readPieces(input.marks),
    stats: await parts.samples.stats(input.brainId),
    exams: runs.map((r) => ({ exam: r.exam, run: r.id, marks: r.marks })),
  };
}

const NOT_MARKED = "henüz işaretlenmedi";
const NOT_MEASURED = "henüz ölçülmedi";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Turkish number: a comma for the decimals, a dot between thousands. */
export const tr = (n: number, digits = 0) =>
  n.toLocaleString("tr-TR", { minimumFractionDigits: digits, maximumFractionDigits: digits });

const median = (xs: number[]) => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
};
const seconds = (ms: number) => `${tr(ms / 1000, 1)} sn`;
const usd = (x: number, digits = 4) => `${tr(x, digits)} $`;

export type View = {
  factsRight: { value: string; aim: string; met: boolean | null; detail: string[] };
  matched: { value: string; aim: string; met: boolean | null; detail: string[] };
  /** One per marked exam, named. With no marked run: one row called "Sınav", not marked. */
  exams: {
    name: string;
    value: string;
    aim: string;
    met: boolean | null;
    failLine: string | null;
    detail: string[];
  }[];
  cost: { value: string; aim: string; detail: string[] };
  beside: { label: string; value: string }[];
  perDay: { worker: string; day: string; usd: string; steps: string }[];
};

/** The numbers as the page words them. Pure: no database, no file. */
export function view(r: Results): View {
  const f = r.facts;
  const factsDone = f !== null && f.checked.items > 0 && f.checked.marked === f.checked.items;
  const factsRight: View["factsRight"] = {
    value: NOT_MARKED,
    aim: `${tr(r.aims.facts_right.percent)} ve üzeri`,
    met: null,
    detail: [],
  };
  if (f) {
    factsRight.detail.push(`İşaretlenen: ${tr(f.checked.marked)} / ${tr(f.checked.items)}`);
  }
  if (f && factsDone) {
    const pct = (f.checked.right * 100) / f.checked.marked;
    factsRight.value = `${tr(f.checked.right)} / ${tr(f.checked.marked)} (%${tr(pct, 1)})`;
    factsRight.met = pct >= r.aims.facts_right.percent;
    for (const s of ["A", "B", "C"] as const) {
      const b = f.checked.bySet[s];
      if (b.marked > 0) factsRight.detail.push(`Küme ${s}: ${tr(b.right)} / ${tr(b.marked)}`);
    }
  }
  if (f && f.broken.items > 0) {
    factsRight.detail.push(
      f.broken.marked === f.broken.items
        ? `Doğrulayıcının yanlışlıkla elediği: ${tr(f.broken.wrongly)} / ${tr(f.broken.marked)}`
        : `Elenenlerin işaretlenmesi: ${tr(f.broken.marked)} / ${tr(f.broken.items)}`,
    );
  }
  if (f && f.both.items > 0) {
    factsRight.detail.push(
      `İki işaretleyicinin aynı dediği: ${tr(f.both.same)} / ${tr(f.both.items)}`,
    );
  }

  const p = r.pairs;
  const pairsDone = p !== null && p.pairs > 0 && p.marked === p.pairs;
  const matched: View["matched"] = {
    value: NOT_MARKED,
    aim: `en az %${tr(r.aims.same_thing.share * 100)} uyum, yanlış kesin eşleşme ${tr(r.aims.same_thing.wrong_hard_key_merges)}`,
    met: null,
    detail: p ? [`İşaretlenen: ${tr(p.marked)} / ${tr(p.pairs)}`] : [],
  };
  if (p && pairsDone) {
    matched.value = `${tr(p.agree)} / ${tr(p.pairs)} (%${tr((p.agree * 100) / p.pairs, 1)})`;
    matched.met =
      p.agree / p.pairs >= r.aims.same_thing.share &&
      p.wrongMerges <= r.aims.same_thing.wrong_hard_key_merges;
    matched.detail.push(`Yanlış kesin eşleşme: ${tr(p.wrongMerges)}`);
  }

  const missedByExam: string[] = [];
  const exams: View["exams"] = r.exams.map((e) => {
    const name = examName(e.exam);
    const result = scoreExam(
      e.marks.map((m) => ({
        mark: (m.mark ?? null) as "right" | "partly" | "wrong" | "missed" | null,
        madeUp: m.made_up,
        leak: m.leak,
      })),
      r.aims.exam,
    );
    const x: View["exams"][number] = {
      name,
      value: NOT_MARKED,
      aim: `${tr(r.aims.exam.score)} / ${tr(r.aims.exam.of)}, uydurma yok, sızıntı yok`,
      met: null,
      failLine: null,
      detail: [`İşaretlenen: ${tr(result.marked)} / ${tr(result.questions)}`],
    };
    if (result.complete) {
      x.value = `${tr(result.score, 1)} / ${tr(result.questions)}`;
      x.met = result.passed;
      x.detail.push(
        `Doğru ${tr(result.right)}, Kısmen ${tr(result.partly)}, Yanlış ${tr(result.wrong)}, Kaçırılan ${tr(result.missed)}`,
      );
    }
    // One made-up answer or one leak fails the exam, whatever the score.
    if (result.madeUp > 0 || result.leaks > 0) {
      x.met = false;
      x.failLine = `${name} kaldı: bir uydurma cevap veya bir sızıntı var, puan ne olursa olsun.`;
    }
    missedByExam.push(result.marked > 0 ? tr(result.missed) : NOT_MARKED);
    return x;
  });
  if (exams.length === 0) {
    exams.push({
      name: "Sınav",
      value: NOT_MARKED,
      aim: `${tr(r.aims.exam.score)} / ${tr(r.aims.exam.of)}, uydurma yok, sızıntı yok`,
      met: null,
      failLine: null,
      detail: [],
    });
  }

  const s = r.stats;
  const perFact = s.checked > 0 ? Number(s.makingCostUsd) / s.checked : null;
  const answerCosts = s.answers.map((a) => Number(a.costUsd));
  const answerMs = s.answers.map((a) => a.ms);
  const med = median(answerMs);
  const cost: View["cost"] = {
    value: perFact === null ? NOT_MEASURED : `${usd(perFact)} her Kontrol Edilmiş bilgi için`,
    aim: "ilk ölçüm",
    detail: [],
  };
  if (answerCosts.length > 0) {
    cost.detail.push(
      `Cevap başına maliyet: ortalama ${usd(answerCosts.reduce((a, b) => a + b, 0) / answerCosts.length)}, en pahalı ${usd(Math.max(...answerCosts))}`,
    );
  }
  if (med !== null) {
    cost.detail.push(
      `Cevap başına süre: ortanca ${seconds(med)}, en yavaş ${seconds(Math.max(...answerMs))}`,
    );
  }
  if (answerCosts.length === 0) cost.detail.push(`Cevap: ${NOT_MEASURED}`);

  const pc = r.pieces;
  const piecesDone = pc !== null && pc.pieces > 0 && pc.done === pc.pieces && pc.listed > 0;
  const decided = s.verdicts.holds + s.verdicts.broken + s.verdicts.not_sure;
  const beside = [
    {
      label: "1.000 kelimede bilgi",
      value: s.readWords > 0 ? tr((s.readerFacts * 1000) / s.readWords, 1) : NOT_MEASURED,
    },
    {
      label: "Okuyucunun yakaladığı pay",
      value:
        piecesDone && pc
          ? `%${tr((pc.caught * 100) / pc.listed, 1)} (${tr(pc.caught)} / ${tr(pc.listed)})`
          : NOT_MARKED,
    },
    {
      label: "Emin olunamayan olarak kalan pay",
      value:
        decided > 0
          ? `%${tr((s.verdicts.not_sure * 100) / decided, 1)} (${tr(s.verdicts.not_sure)} / ${tr(decided)})`
          : NOT_MEASURED,
    },
    ...(r.exams.length === 0
      ? [{ label: "Kaçırılan sayısı", value: NOT_MARKED }]
      : r.exams.map((e, i) => ({
          label: `Kaçırılan sayısı (${examName(e.exam)})`,
          value: missedByExam[i] ?? NOT_MARKED,
        }))),
  ];
  return {
    factsRight,
    matched,
    exams,
    cost,
    beside,
    perDay: s.perWorkerPerDay.map((d) => ({
      worker: d.worker,
      day: d.day,
      usd: usd(Number(d.usd)),
      steps: tr(d.steps),
    })),
  };
}

// Colours: the approved tokens of design/README.md, and no others.
const STYLE = `
:root{--ground:#080510;--text:#F4F1FB;--line:rgba(244,241,251,.16);--quiet:rgba(244,241,251,.62);--label:rgba(244,241,251,.5);--live:#FFD400}
*{box-sizing:border-box}
body{margin:0;padding:24px;background:var(--ground);color:var(--text);font:15px/1.5 "Chivo",system-ui,sans-serif}
main{max-width:960px;margin:0 auto}
h1{font-size:20px;margin:0 0 4px;font-weight:600}
h2{font:600 12px/1 "Chivo Mono",ui-monospace,monospace;text-transform:uppercase;letter-spacing:.06em;color:var(--label);margin:32px 0 8px}
p{margin:0 0 8px}
.quiet{color:var(--quiet)}
.fail{color:var(--live);font-weight:600;border-top:1px solid var(--live);border-bottom:1px solid var(--live);padding:8px 0;margin:16px 0}
table{width:100%;border-collapse:collapse}
th,td{text-align:left;vertical-align:top;padding:8px 12px 8px 0;border-top:1px solid var(--line)}
th{font:600 12px/1.2 "Chivo Mono",ui-monospace,monospace;text-transform:uppercase;letter-spacing:.06em;color:var(--label);border-top:0}
td.n{font-family:"Chivo Mono",ui-monospace,monospace}
ul{margin:4px 0 0;padding-left:16px;color:var(--quiet)}
`;

const mark = (met: boolean | null) => (met === null ? "" : met ? "Hedefte" : "Hedefin altında");

export function renderPage(r: Results, when: Date): string {
  const v = view(r);
  const row = (
    name: string,
    x: { value: string; aim: string; met: boolean | null; detail: string[] },
  ) =>
    `<tr><td>${esc(name)}</td><td class="n">${esc(x.value)}${x.met === null ? "" : `<br><span class="quiet">${mark(x.met)}</span>`}${
      x.detail.length > 0 ? `<ul>${x.detail.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>` : ""
    }</td><td class="n quiet">${esc(x.aim)}</td></tr>`;
  const perDay = v.perDay.length
    ? `<table><tr><th>Çalışan</th><th>Gün</th><th>Maliyet</th><th>Adım</th></tr>${v.perDay
        .map(
          (d) =>
            `<tr><td>${esc(d.worker)}</td><td class="n">${esc(d.day)}</td><td class="n">${esc(d.usd)}</td><td class="n">${esc(d.steps)}</td></tr>`,
        )
        .join("")}</table>`
    : `<p class="quiet">${NOT_MEASURED}</p>`;
  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sonuçlar</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<h1>Sonuçlar</h1>
<p class="quiet">Beyin: ${esc(r.brain)} · ${esc(when.toISOString().slice(0, 10))}</p>
${v.exams.map((e) => (e.failLine ? `<p class="fail">${esc(e.failLine)}</p>` : "")).join("")}
<h2>Dört sayı</h2>
<table>
<tr><th>Sayı</th><th>Değer</th><th>Hedef</th></tr>
${row("Doğru bilgiler", v.factsRight)}
${row("Aynı şey eşleşti", v.matched)}
${v.exams.map((e) => row(e.name, e)).join("\n")}
${row("Maliyet ve hız", { ...v.cost, met: null })}
</table>
<h2>Yanında</h2>
<table>
${v.beside.map((b) => `<tr><td>${esc(b.label)}</td><td class="n">${esc(b.value)}</td></tr>`).join("\n")}
</table>
<h2>Çalışan başına, gün başına maliyet</h2>
${perDay}
</main>
</body>
</html>
`;
}
