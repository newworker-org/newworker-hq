// What a patch changes, as sentences a person can check: "Bütçe: 6,00 $ yerine 9,00 $". A plan, a draft and a run that
// began with its own version all say it with these. Pure.

import type { WorkPatch } from "@hq/contracts";
import type { VersionFile } from "../forms.js";
import { familiesOf } from "./evidence.js";
import { gatesOf } from "./gates.js";
import { DEFAULT_RUN_USD, DEPTH } from "./settings.js";
import { number, ROLE_NAMES, usd } from "./words.js";

const ON_PASS = { continue: "geçerse sürsün", ask: "geçerse size sorsun" };
const ON_FAIL = {
  ...{ stop: "geçmezse dursun", ask: "geçmezse size sorsun" },
  ...{ rest: "geçmezse beklemeye alınsın", repair: "geçmezse eksikler tamamlansın" },
};
const STATE = { guess: "varsayım", confirmed: "onaylandı", rejected: "yanlış" };
/** More of one kind than this are counted, not listed. */
const LISTED = 4;

export function changesOf({ team, profile }: VersionFile, patch: WorkPatch): string[] {
  const out: string[] = [];
  const name = (list: readonly { key: string; name: string }[] | undefined, key: string) =>
    list?.find((x) => x.key === key)?.name ?? key;
  /** "Kapatılan sorular: …" and "Açılan sorular: …", each in one line. */
  const switched = (
    what: string,
    on: Record<string, boolean> | undefined,
    say: (key: string) => string,
  ) => {
    for (const [word, value] of [
      ["Açılan", true],
      ["Kapatılan", false],
    ] as const) {
      const keys = Object.entries(on ?? {})
        .filter(([, v]) => v === value)
        .map(([k]) => k);
      if (keys.length > LISTED) out.push(`${word} ${what}: ${number(keys.length)}`);
      else if (keys.length > 0) out.push(`${word} ${what}: ${keys.map(say).join(", ")}`);
    }
  };
  if (patch.depth) out.push(`Derinlik: ${DEPTH[patch.depth].name}`);
  switched("hizmetler", patch.services, (k) => name(team.services, k));
  switched(
    "sorular",
    patch.questions,
    (k) => `“${team.questions.find((q) => q.key === k)?.ask ?? k}”`,
  );
  for (const q of patch.ownQuestions ?? []) out.push(`Yeni soru: “${q.ask}”`);
  const places = familiesOf(team).flatMap((f) => f.places);
  switched("yerler", patch.places, (k) => name(places, k));
  const gates = gatesOf(team);
  for (const [key, g] of Object.entries(patch.gates ?? {})) {
    const gate = gates.find((x) => x.key === key);
    const parts = [
      ...(g.onPass ? [ON_PASS[g.onPass]] : []),
      ...(g.onFail ? [ON_FAIL[g.onFail]] : []),
      ...(g.approver ? [`onaylayan: ${ROLE_NAMES[g.approver]}`] : []),
      ...Object.entries(g.checks ?? {}).map(([c, n]) => {
        const check = gate?.checks.find((x) => x.key === c);
        return `${check?.text ?? c}: ${check?.min == null ? "" : `${number(check.min)} yerine `}${number(n)}`;
      }),
    ];
    if (parts.length > 0) out.push(`“${gate?.name ?? key}” kapısı: ${parts.join(", ")}`);
  }
  if (patch.line !== undefined)
    out.push(`Puan sınırı: ${number(team.limits.line)} yerine ${number(patch.line)}`);
  const signals = team.score.flatMap((p) => p.signals);
  for (const [key, n] of Object.entries(patch.points ?? {})) {
    const s = signals.find((x) => x.key === key);
    out.push(`“${s?.ask ?? key}”: ${number(s?.full.points ?? 0)} yerine ${number(n)} puan`);
  }
  switched("kurallar", patch.rules, (k) => name(team.stop_rules, k));
  for (const [key, a] of Object.entries(patch.assumptions ?? {})) {
    const was = profile.lines.find((l) => l.key === key)?.says;
    const isCorrected = a.state !== "rejected" && a.says !== undefined && a.says !== was;
    out.push(
      isCorrected && was !== undefined
        ? `“${was}” düzeltildi: “${a.says}”`
        : `“${a.says ?? was ?? key}”: ${STATE[a.state]}`,
    );
  }
  if (patch.never)
    out.push(`Çalışılmayacak şirketler listesi: ${number(patch.never.length)} kayıt`);
  if (patch.clients) out.push(`Bugünkü müşteriler listesi: ${number(patch.clients.length)} kayıt`);
  const { limits } = patch;
  if (limits?.runUsd !== undefined)
    out.push(
      `Bir çalışmanın sınırı: ${usd(team.limits.run_usd ?? DEFAULT_RUN_USD)} yerine ${usd(limits.runUsd)}`,
    );
  if (limits?.monthUsd !== undefined)
    out.push(
      limits.monthUsd === null ? "Aylık sınır kaldırıldı" : `Aylık sınır: ${usd(limits.monthUsd)}`,
    );
  if (limits?.onLimit)
    out.push(limits.onLimit === "ask" ? "Sınıra gelince size sorsun" : "Sınıra gelince dursun");
  switched("çıktılar", patch.outputs, (k) => name(team.outputs, k));
  return out;
}
