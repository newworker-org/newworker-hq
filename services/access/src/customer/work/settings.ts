// A version's file as the settings a person reads (workSettings). The same for the version in use, for a draft laid over it
// and for one start, because all three are one kind of file. Pure.

import type { WorkSettings } from "@hq/contracts";
import { askedOf, isAsked, type Signal, type TeamFile, type VersionFile } from "../forms.js";
import { familiesOf } from "./evidence.js";
import { gatesOf, mayFail, mayPass, saysOf } from "./gates.js";
import { stagesOf } from "./line.js";

export const DEPTH = {
  quick: { name: "Ön bakış", does: "Araştırmaya değip değmediğini gösteren birkaç soru." },
  standard: { name: "Standart", does: "Karar için gereken bütün sorular, her kaynakta bir tur." },
  deep: { name: "Derin", does: "Bütün sorular, daha çok kaynak ve daha uzun geçmiş." },
} as const;

/** How capable a model an agent's job needs. Its name is on no screen of a customer. */
const MODEL: Record<string, string> = {
  case_research: "Uzun okuma ve araştırma",
  case_check: "En dikkatli model, araştırmacıdan farklı",
  case_write: "En iyi yazan model",
  case_counter: "En dikkatli model, tersini savunur",
  case_quick: "Hızlı model",
  case_ideas: "Fikir üreten model",
  case_attack: "En dikkatli model, fikirleri eler",
};

export const DEFAULT_RUN_USD = 6;

export const levelsOf = (s: Signal) => [
  { key: "full" as const, points: s.full.points, when: s.full.when },
  ...(s.half ? [{ key: "half" as const, points: s.half.points, when: s.half.when }] : []),
  { key: "none" as const, points: 0, when: s.none.when },
];

/** The strongest thing a stop rule does in any way of working. */
const effectOf = (modes: Record<string, "ask" | "stop" | "warn">) => {
  const all = Object.values(modes);
  return all.includes("stop") ? "stop" : all.includes("ask") ? "ask" : "warn";
};

export const defaultOutputs: NonNullable<TeamFile["outputs"]> = [
  { key: "rapor", name: "Rapor", does: "Kaynaklı ve numaralı bulgularla karar dosyası." },
];

export function settingsOf(
  { team, profile }: VersionFile,
  about: { version: number; monthUsd: number | null; mostUsd?: number | null },
): WorkSettings {
  const names = new Map([
    ...team.score.flatMap((p) => p.signals.map((s) => [s.key, `${p.name} · ${s.ask}`] as const)),
    ...team.stop_rules.map((r) => [r.key, r.name] as const),
  ]);
  const part = (key: string) => ({
    key,
    name: team.file_parts.find((p) => p.key === key)?.name ?? key,
  });
  const source = (key: string) => team.sources.find((s) => s.key === key)?.name ?? key;
  const stages = stagesOf(team);
  const asked = (depth: "quick" | "standard" | "deep") =>
    askedOf(team).filter((q) => isAsked(q.depth, depth)).length;
  return {
    version: about.version,
    modes: team.modes.map((m) => ({
      ...{ key: m.key, name: m.name },
      does: m.does ?? `“${m.name}” biçiminde çalışır.`,
      takes: m.takes ?? "one",
    })),
    depth: {
      now: team.limits.depth ?? "standard",
      choices: (["quick", "standard", "deep"] as const).map((key) => ({
        ...{ key, ...DEPTH[key], questions: asked(key), lookups: team.limits.lookups[key] },
      })),
    },
    services: (team.services ?? []).map((s) => ({ ...s, on: s.on !== false })),
    questions: team.questions.map((q) => ({
      ...{ key: q.key, part: part(q.part), ask: q.ask, depth: q.depth, must: q.must },
      ...{ on: q.on !== false, own: q.own === true, needs: q.needs ?? null },
      freshDays: q.fresh_days === "always" ? null : q.fresh_days,
      sources: q.sources.map(source),
      feeds: q.feeds.map((f) => names.get(f) ?? f),
    })),
    places: familiesOf(team).flatMap((f) =>
      f.places.map((p) => {
        const isOn = p.on !== false;
        const shut = p.hosts.length > 0 && p.hosts.every((h) => team.closed_hosts.includes(h));
        const state = !isOn || shut ? "off" : p.access === "open" ? "reads" : p.access;
        return {
          ...{ key: p.key, family: f.name, name: p.name, on: isOn && !shut, state },
          ...{ reason: p.reason ?? null, required: p.required },
        } as const;
      }),
    ),
    gates: gatesOf(team).map((g) => ({
      ...{ key: g.key, name: g.name, why: g.why, onPass: g.on_pass, onFail: g.on_fail },
      ...{ says: saysOf(g), mayPass: mayPass(g.key), mayFail: mayFail(g.key) },
      after: stages.find((s) => s.key === g.after)?.name ?? g.after,
      checks: g.checks.map((c) => ({
        ...{ key: c.key, text: c.text, min: c.min ?? null, low: c.low ?? null },
        ...{ high: c.high ?? null, unit: c.unit ?? null },
      })),
      ...{ approver: g.approver ?? null, locked: g.locked },
    })),
    score: {
      line: team.limits.line,
      parts: team.score.map((p) => ({
        ...{ key: p.key, name: p.name, points: p.points },
        why: p.why ?? `${p.signals.length} soruyla ölçülür.`,
        signals: p.signals.map((s) => ({
          ...{ key: s.key, ask: s.ask, points: s.full.points, half: s.half?.points ?? null },
          levels: levelsOf(s),
        })),
      })),
    },
    rules: team.stop_rules.map((r) => ({
      ...{ key: r.key, name: r.name, when: r.stops_when, on: r.active, effect: effectOf(r.modes) },
    })),
    assumptions: profile.lines.map((l) => ({
      ...{ key: l.key, about: aboutOf(l.about, team), says: l.says, from: l.from, on: l.read_on },
      ...{ state: l.status, by: l.confirmed_by ?? null, carries: carriedBy(l.about, team) },
    })),
    never: profile.never_contact.map((n) => ({
      ...{ name: n.name, address: n.address ?? null, why: n.why ?? "Çalışılmayacaklar listenizde" },
    })),
    clients: profile.clients.map((c) => ({ name: c.name, address: c.address ?? null })),
    limits: {
      runUsd: team.limits.run_usd ?? DEFAULT_RUN_USD,
      monthUsd: team.limits.month_usd ?? about.monthUsd,
      files: team.limits.files_month ?? null,
      onLimit: team.limits.on_limit ?? "ask",
      mostUsd: about.mostUsd ?? null,
    },
    outputs: (team.outputs ?? defaultOutputs).map((o) => ({ ...o, on: o.on !== false })),
    agents: team.agents.map((a) => ({
      ...{ key: a.key, name: a.name, does: a.does ?? "Ekibin bir ajanı.", tools: a.tools ?? [] },
      stage: stages.find((s) => s.key === a.stage)?.name ?? "Bütün aşamalar",
      model: MODEL[a.job] ?? "Genel amaçlı model",
    })),
  };
}

/** What an assumption is about, and what rests on it: a part of the score or of the file with the same key. */
const aboutOf = (key: string, team: TeamFile) =>
  team.score.find((p) => p.key === key)?.name ??
  team.file_parts.find((p) => p.key === key)?.name ??
  { hizmet: "Hizmetler", musteri: "Müşteriler", fiyat: "Fiyat", ekip: "Ekip" }[key] ??
  "Şirketiniz";
function carriedBy(key: string, team: TeamFile): string | null {
  const score = team.score.find((p) => p.key === key);
  if (score) return `Puan · ${score.name}`;
  const file = team.file_parts.find((p) => p.key === key);
  return file ? `Rapor · ${file.name}` : null;
}
