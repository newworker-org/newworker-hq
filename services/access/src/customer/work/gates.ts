// The gates of a team whose file names none of its own. A gate stands behind a stage and lets a case on only when what it
// checks holds. Two are locked: they keep the company safe, so they can be read and not changed. Pure.

import type { GateForm, TeamFile } from "../forms.js";
import { number } from "./words.js";

/** The stages of a team whose file names none. The states and the runs of a case say in which one it stands. */
export const STAGE = {
  new: "aday",
  quick: "on_bakis",
  gather: "arastirma",
  check: "denetim",
  score: "puan",
  decide: "karar",
} as const;

export const GATE_KEYS = [
  ...["scope", "quick", "coverage", "evidence", "score", "release", "spend"],
] as const;

/** "line" is the team's own line, so the gate of the score and the settings never say two numbers. */
export const defaultGates = (team: Pick<TeamFile, "limits">): GateForm[] => [
  {
    key: "scope",
    name: "Kapsam",
    after: STAGE.new,
    why: "Yanlış şirkete ya da çalışmak istemediğiniz bir şirkete para harcanmasını önler.",
    checks: [
      { key: "right_company", text: "Şirketin adı ve sitesi aynı şirketi gösteriyor" },
      { key: "not_listed", text: "Şirket “çalışılmayacaklar” ve “müşteriler” listelerinizde yok" },
      { key: "new_case", text: "Bu şirket için açık başka bir çalışma yok" },
    ],
    on_pass: "continue",
    on_fail: "stop",
    locked: true,
  },
  {
    key: "quick",
    name: "Ön puan",
    after: STAGE.quick,
    why: "Birkaç soruda umut vermeyen bir şirket için uzun araştırma yapılmasını önler.",
    checks: [
      {
        key: "reachable",
        text: "Ulaşılabilecek en yüksek puan, geçme sınırının altında değil",
        min: team.limits.line,
        low: 1,
        high: 100,
        unit: "puan",
      },
      { key: "no_stop", text: "Durduran bir kural çalışmadı" },
    ],
    on_pass: "continue",
    on_fail: "rest",
    locked: false,
  },
  {
    key: "coverage",
    name: "Kapsama",
    after: STAGE.gather,
    why: "Eksik bakılmış bir şirket hakkında karar istenmesini önler.",
    checks: [
      {
        key: "questions",
        text: "Zorunlu soruların yanıtı var ya da neden olmadığı yazıyor",
        ...{ min: 90, low: 50, high: 100, unit: "%" },
      },
      {
        key: "places",
        text: "Gerekli kaynaklara bakıldı",
        ...{ min: 70, low: 30, high: 100, unit: "%" },
      },
    ],
    on_pass: "continue",
    on_fail: "repair",
    locked: false,
  },
  {
    key: "evidence",
    name: "Kanıt",
    after: STAGE.check,
    why: "Kaynağında yazmayan bir cümlenin puana ya da rapora girmesini önler.",
    checks: [
      {
        key: "holds",
        text: "Denetçinin yeniden açtığı bulgulardan doğrulananlar",
        ...{ min: 80, low: 50, high: 100, unit: "%" },
      },
      { key: "all_checked", text: "Puanı taşıyan her bulgu ikinci bir modelle denetlendi" },
    ],
    on_pass: "continue",
    on_fail: "repair",
    locked: false,
  },
  {
    key: "score",
    name: "Puan",
    after: STAGE.score,
    why: "Size yalnız zaman ayırmaya değer şirketlerin gelmesini sağlar.",
    checks: [
      {
        key: "line",
        text: "Kanıtlanmış puan geçme sınırına ulaştı",
        ...{ min: team.limits.line, low: 1, high: 100, unit: "puan" },
      },
      { key: "no_stop", text: "Durduran bir kural çalışmadı" },
    ],
    on_pass: "ask",
    on_fail: "rest",
    approver: "decider",
    locked: false,
  },
  {
    key: "release",
    name: "Rapor",
    after: STAGE.score,
    why: "Kaynağı gösterilemeyen bir cümlenin şirket içinde dolaşmasını önler.",
    checks: [
      { key: "sourced", text: "Rapordaki her olgunun numaralı bir kaynağı var" },
      { key: "against", text: "Karşı görüş ve bilinmeyenler yazıldı" },
    ],
    on_pass: "continue",
    on_fail: "repair",
    locked: false,
  },
  {
    key: "spend",
    name: "Harcama",
    after: STAGE.score,
    why: "Bir çalışmanın ya da bir ayın, verdiğiniz sınırdan pahalıya gelmesini önler.",
    checks: [
      { key: "run_limit", text: "Çalışmanın maliyeti kendi sınırının altında" },
      { key: "month_limit", text: "Ayın toplamı aylık sınırın altında" },
    ],
    on_pass: "continue",
    on_fail: "ask",
    approver: "manager",
    locked: true,
  },
];

/** What a locked gate checks is ours: a file that changes one gets the default back. */
export const gatesOf = (team: Pick<TeamFile, "limits" | "gates">): GateForm[] => {
  const own = defaultGates(team);
  if (!team.gates) return own;
  const locked = own.filter((g) => g.locked);
  const named = team.gates.map((g) => {
    const ours = locked.find((l) => l.key === g.key);
    return ours ? { ...ours, name: g.name, after: g.after, why: g.why } : g;
  });
  return [...named, ...locked.filter((l) => !named.some((g) => g.key === l.key))];
};

type Pass = GateForm["on_pass"];
type Fail = GateForm["on_fail"];
/** What a gate may do, by what the engine can do there. A choice it can't carry out is not offered, and refused. */
export const mayFail = (gate: string): Fail[] =>
  gate === "quick"
    ? ["stop", "ask", "rest"]
    : gate === "score"
      ? ["ask", "rest"]
      : ["stop", "ask", "rest", "repair"];
/** A person always decides at the end. */
export const mayPass = (gate: string): Pass[] => (gate === "score" ? ["ask"] : ["continue", "ask"]);

/** What has to hold, whole and with its numbers, for somebody who sees a gate for the first time. */
export function saysOf(g: GateForm): string {
  const min = (key: string) => g.checks.find((c) => c.key === key)?.min;
  const n = (key: string, otherwise: number) => number(min(key) ?? otherwise);
  const own = g.checks
    .map((c) =>
      c.min === undefined ? c.text : `${c.text}: en az ${number(c.min)} ${c.unit ?? ""}`.trim(),
    )
    .join(". ");
  const says: Record<string, string> = {
    scope:
      "Şirketin adı ve sitesi birbirini tutmalı, şirket listelerinizde olmamalı ve açık başka bir çalışması bulunmamalı.",
    quick: `Ön bakıştan sonra şirketin ${n("reachable", 0)} puana ulaşma ihtimali kalmış olmalı. Kalmadıysa uzun araştırma başlamaz.`,
    coverage: `Zorunlu soruların en az %${n("questions", 90)} kadarına yanıt aranmış ve gerekli yerlerin en az %${n("places", 70)} kadarına bakılmış olmalı.`,
    evidence: `İkinci bir ajan bulguların kaynağını yeniden açar. En az %${n("holds", 80)} kadarı kaynağında aynen durmalı, puanı taşıyanların hepsi denetlenmiş olmalı.`,
    score: `Şirket, doğrulanan bulgularla 100 üzerinden en az ${n("line", 0)} puan almalı ve durduran bir kural çalışmamış olmalı.`,
    release:
      "Rapordaki her olgunun numaralı bir kaynağı olmalı, karşı görüş ve bilinmeyenler de yazılmış olmalı.",
    spend: "Çalışma kendi sınırını, ayın toplamı da aylık sınırı aşmamalı.",
  };
  return says[g.key] ?? `${own}.`;
}
