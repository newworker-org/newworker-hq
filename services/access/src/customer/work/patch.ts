// One patch over a version's file, and what a patch may not do. The same for a draft and for one start: the result is a
// whole file, so the engine, the score and the pages read one kind of thing. Pure.

import type { WorkPatch } from "@hq/contracts";
import { type TeamFile, type VersionFile, versionFaults } from "../forms.js";
import { familiesOf } from "./evidence.js";
import { gatesOf, mayFail, mayPass, STAGE } from "./gates.js";
import { DEFAULT_RUN_USD, defaultOutputs } from "./settings.js";
import { number, usd } from "./words.js";

/** An "on" that is true is left out, as in the files we write by hand. */
const switched = <T extends { key: string; on?: boolean | undefined }>(
  list: readonly T[],
  on: Record<string, boolean> | undefined,
): T[] =>
  list.map((x) => {
    const to = on?.[x.key];
    if (to === undefined) return x;
    const { on: _, ...rest } = x;
    return (to ? rest : { ...rest, on: false }) as T;
  });

/** Who said "Doğru", and on which day. A look at the settings names nobody: only what is kept has to. */
export type Said = { by: string; on: string };
const NOBODY: Said = { by: "Siz", on: "2000-01-01" };

export function patched(file: VersionFile, patch: WorkPatch, said = NOBODY): VersionFile {
  const { team, profile } = file;
  const line = patch.line ?? team.limits.line;
  const { limits } = patch;
  /** The checks that say the line itself follow it, so two numbers never disagree. */
  const follows = (min: number | undefined) => (min === team.limits.line ? line : min);
  const gates =
    team.gates || patch.gates
      ? (team.gates ?? gatesOf(team)).map((g) => {
          const to = patch.gates?.[g.key];
          return {
            ...{ ...g, on_pass: to?.onPass ?? g.on_pass, on_fail: to?.onFail ?? g.on_fail },
            ...(to?.approver ? { approver: to.approver } : {}),
            checks: g.checks.map((c) => {
              const min = to?.checks?.[c.key] ?? follows(c.min);
              return min === undefined ? c : { ...c, min };
            }),
          };
        })
      : null;
  const score = team.score.map((p) => {
    const signals = p.signals.map((s) => {
      const points = patch.points?.[s.key];
      if (points === undefined || points === s.full.points) return s;
      // Half keeps its share, and stays between nothing and the whole.
      const half = s.half && {
        ...s.half,
        points: Math.max(
          1,
          Math.min(points - 1, Math.round((s.half.points * points) / s.full.points)),
        ),
      };
      return { ...s, full: { ...s.full, points }, ...(half ? { half } : {}) };
    });
    return { ...p, signals, points: signals.reduce((n, s) => n + s.full.points, 0) };
  });
  const own: TeamFile["questions"] = (patch.ownQuestions ?? []).map((q) => ({
    ...{ key: q.key, part: team.file_parts[0]?.key ?? "", depth: "standard", must: false },
    ...{ ask: q.ask, answer: "text", sources: [team.sources[0]?.key ?? ""], fresh_days: 180 },
    ...{ feeds: [], own: true },
  }));
  const kept = team.questions.filter((q) => !own.some((o) => o.key === q.key && q.own));
  const { month_usd: _, ...before } = team.limits;
  const month = limits?.monthUsd === undefined ? team.limits.month_usd : limits.monthUsd;
  return {
    ...file,
    team: {
      ...team,
      ...(team.services ? { services: switched(team.services, patch.services) } : {}),
      questions: [...switched(kept, patch.questions), ...own],
      ...(team.places
        ? {
            places: team.places.map((f) => ({ ...f, places: switched(f.places, patch.places) })),
          }
        : {}),
      ...(gates ? { gates } : {}),
      score,
      stop_rules: team.stop_rules.map((r) => ({ ...r, active: patch.rules?.[r.key] ?? r.active })),
      limits: {
        ...{ ...before, line, ...(patch.depth ? { depth: patch.depth } : {}) },
        ...(limits?.runUsd === undefined ? {} : { run_usd: limits.runUsd }),
        ...(typeof month === "number" ? { month_usd: month } : {}),
        ...(limits?.onLimit ? { on_limit: limits.onLimit } : {}),
      },
      ...(team.outputs || patch.outputs
        ? { outputs: switched(team.outputs ?? defaultOutputs, patch.outputs) }
        : {}),
    },
    profile: {
      ...profile,
      // What a person calls wrong leaves the file: no agent reads it again. The version's own patch keeps that it was said.
      lines: profile.lines.flatMap((l) => {
        const to = patch.assumptions?.[l.key];
        if (!to) return [l];
        if (to.state === "rejected") return [];
        const says = to.says ?? l.says;
        if (to.state === "guess") return [{ ...l, says, status: to.state }];
        // One that was right before, word for word, keeps who said so first.
        if (l.status === "confirmed" && says === l.says) return [l];
        const by = { status: to.state, confirmed_by: said.by, confirmed_on: said.on };
        if (says === l.says) return [{ ...l, ...by }];
        // Put right by a person: from then on it is known from them, and since that day.
        const from = `${said.by}, ${said.on.split("-").reverse().join(".")}`;
        return [{ ...l, ...by, says, from, read_on: said.on }];
      }),
      ...(patch.never
        ? {
            never_contact: patch.never.map(({ name, address, why }) => ({
              ...{ name, ...(address ? { address } : {}), why: why || "Çalışılmayacak" },
            })),
          }
        : {}),
      ...(patch.clients
        ? {
            clients: patch.clients.map(({ name, address }) => ({
              ...{ ...profile.clients.find((c) => c.name === name), name },
              ...(address ? { address } : {}),
            })),
          }
        : {}),
    },
  };
}

/** Why this patch can't be used, in sentences for the person who wrote it. Empty: it can. */
export function wrongIn(
  file: VersionFile,
  patch: WorkPatch,
  {
    monthUsd,
    mostUsd,
    forRun,
  }: { monthUsd: number | null; mostUsd: number | null; forRun: boolean },
): string[] {
  const { team, profile } = file;
  const out: string[] = [];
  const places = familiesOf(team).flatMap((f) => f.places);
  const signals = team.score.flatMap((p) => p.signals);
  const unknown = (what: string, keys: readonly string[], list: readonly { key: string }[]) => {
    if (keys.some((k) => !list.some((x) => x.key === k)))
      out.push(`Bu ekipte olmayan bir ${what} değiştirilemez.`);
  };
  const keys = (r: object | undefined) => Object.keys(r ?? {});
  const kept = team.questions.filter((q) => !q.own);
  const ownKeys = [...(patch.ownQuestions ?? []), ...team.questions.filter((q) => q.own)];
  unknown("hizmet", keys(patch.services), team.services ?? []);
  unknown("soru", keys(patch.questions), [...kept, ...ownKeys]);
  unknown("kaynak", keys(patch.places), places);
  unknown("kapı", keys(patch.gates), gatesOf(team));
  unknown("puan sorusu", keys(patch.points), signals);
  unknown("kural", keys(patch.rules), team.stop_rules);
  unknown("varsayım", keys(patch.assumptions), profile.lines);
  unknown("çıktı", keys(patch.outputs), team.outputs ?? defaultOutputs);

  for (const q of kept)
    if (q.must && patch.questions?.[q.key] === false)
      out.push(`“${q.ask}” zorunlu bir soru, kapatılamaz.`);
  for (const q of patch.ownQuestions ?? [])
    if (kept.some((k) => k.key === q.key) || signals.some((s) => s.key === q.key))
      out.push(`“${q.ask}” için başka bir ad gerekiyor.`);
  for (const p of places) {
    const isShut = p.hosts.length > 0 && p.hosts.every((h) => team.closed_hosts.includes(h));
    if (patch.places?.[p.key] === true && (isShut || p.access !== "open"))
      out.push(`${p.name} açılamaz: ${p.reason ?? "sitenin koşulları izin vermiyor."}`);
  }
  const line = patch.line ?? team.limits.line;
  for (const g of gatesOf(team)) {
    const to = patch.gates?.[g.key];
    if (!to) continue;
    if (g.locked) {
      out.push(`“${g.name}” kapısı sabittir, değiştirilemez.`);
      continue;
    }
    if (to.onFail && !mayFail(g.key).includes(to.onFail))
      out.push(`“${g.name}” kapısında bu seçenek yok.`);
    if (to.onPass && !mayPass(g.key).includes(to.onPass))
      out.push("Son kararı hep bir kişi verir. Puan kapısı geçilince size sorulur.");
    for (const [key, n] of Object.entries(to.checks ?? {})) {
      const c = g.checks.find((x) => x.key === key);
      if (!c || c.min === undefined)
        out.push(`“${g.name}” kapısında değişecek böyle bir sayı yok.`);
      else if (n < (c.low ?? 0) || n > (c.high ?? 100))
        out.push(`“${c.text}” ${number(c.low ?? 0)} ile ${number(c.high ?? 100)} arasında olmalı.`);
      else if (g.after === STAGE.quick && key === "reachable" && n < line)
        out.push(`Ön puan eşiği, geçme sınırının altında olamaz (${number(line)}).`);
      else if (g.key === "score" && key === "line" && n !== line)
        out.push("Puan kapısının sayısı geçme sınırıdır. Onu “Puanlama” bölümünde değiştirin.");
    }
  }
  if (patch.line !== undefined && !Number.isInteger(patch.line))
    out.push("Geçme sınırı tam sayı olmalı.");
  const points = signals.map((s) => patch.points?.[s.key] ?? s.full.points);
  const sum = points.reduce((n, p) => n + p, 0);
  if (sum !== 100) out.push(`Puanların toplamı 100 olmalı. Şimdi ${number(sum)}.`);
  if (points.some((p) => p < 1 || !Number.isInteger(p)))
    out.push("Her puan en az 1 ve tam sayı olmalı.");
  if (signals.some((s, i) => s.half && (points[i] ?? 0) < 2))
    out.push("Kısmen yanıtı olan bir soruya en az 2 puan gerekir.");

  const month = patch.limits?.monthUsd;
  if (monthUsd !== null && typeof month === "number" && month > monthUsd)
    out.push(`Aylık sınır, sözleşmenizdeki ${usd(monthUsd)} üstüne çıkamaz.`);
  if (month === 0) out.push("Aylık sınır sıfırdan büyük olmalı.");
  const top = typeof month === "number" ? month : (team.limits.month_usd ?? monthUsd);
  const run = patch.limits?.runUsd;
  if (run === 0) out.push("Bir çalışmanın sınırı sıfırdan büyük olmalı.");
  if (mostUsd !== null && run !== undefined && run > mostUsd)
    out.push(`Bir çalışmanın sınırı en çok ${usd(mostUsd)} olabilir.`);
  if (top !== null && (run ?? team.limits.run_usd ?? DEFAULT_RUN_USD) > top)
    out.push(`Bir çalışmanın sınırı, aylık ${usd(top)} sınırının üstünde olamaz.`);
  for (const p of [...(patch.never ?? []), ...(patch.clients ?? [])])
    if (p.name.trim() === "" || p.name.length > 200)
      out.push("Listedeki her şirketin bir adı olmalı.");
  if (forRun) {
    if (month !== undefined) out.push("Aylık sınır tek bir çalışma için değiştirilemez.");
    // Only additions: a line taken away, renamed or with another address would let the run past the list.
    type Listed = { name: string; address?: string | null | undefined };
    const lost = (now: Listed[] | undefined, was: Listed[]) =>
      now !== undefined &&
      was.some(
        (w) => !now.some((n) => n.name === w.name && (n.address || null) === (w.address || null)),
      );
    if (lost(patch.never, profile.never_contact) || lost(patch.clients, profile.clients))
      out.push(
        "Listelerinizdeki bir şirket tek bir çalışma için çıkarılamaz ya da değiştirilemez, yalnız yenisi eklenir.",
      );
    if (Object.entries(patch.rules ?? {}).some(([k, on]) => !on && listRule(team, k)))
      out.push("Listelerinize bakan kural tek bir çalışma için kapatılamaz.");
  }
  if (out.length === 0) {
    // The file's own rules say the last word. They speak to us, so a person hears one sentence.
    const faults = versionFaults(patched(file, patch));
    const known = new Set(versionFaults(file));
    if (faults.some((f) => !known.has(f)))
      out.push("Bu değişiklikler birlikte kullanılamıyor. Son değişikliği geri alıp deneyin.");
  }
  return [...new Set(out)];
}
const listRule = (team: TeamFile, key: string) =>
  team.stop_rules.find((r) => r.key === key)?.list !== undefined;
