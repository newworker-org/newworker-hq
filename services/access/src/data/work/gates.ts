// What each gate of a team measured in one case: the number beside its line, and who let the case through. Counted from the
// rows of the case, by the gates of the version it was worked with.

import type { workGateResult } from "@hq/contracts";
import type { z } from "zod";
import { isPerson } from "../../customer/current.js";
import { askedOf, type GateForm, isAsked } from "../../customer/forms.js";
import { gatesOf } from "../../customer/work/gates.js";
import { number, usd, WORDS } from "../../customer/work/words.js";
import { coverageIn, type Facts, findingsOf, holds, writersOwn } from "./facts.js";
import type { NameOf } from "./names.js";
import type { GateAnswer, RunRow } from "./runs.js";

type Check = { text: string; value: string | null; ok: boolean | null };
export type Measured = z.infer<typeof workGateResult> & { checks: Check[] };

const percent = (part: number, whole: number) =>
  whole === 0 ? 100 : Math.round((100 * part) / whole);

/** Whether the quick look leaves the line of its gate within reach, whatever it proved so far. No rule stopped it. */
export function canReach(f: Facts, gate: GateForm): boolean {
  const card = f.scores.findLast((s) => s.stage === "card");
  const { min } = gate.checks.find((c) => c.key === "reachable") ?? {};
  return card !== undefined && card.outcome !== "stopped" && card.possible >= (min ?? card.line);
}

/** The gates of a case, by key, in the order of the file. "run" is the run they are read for: its cost, how far it came. */
export function measured(
  f: Facts,
  run: RunRow | null,
  answers: readonly GateAnswer[],
  names: NameOf,
  /** The gate that is being measured now: what stands behind it has not begun. */
  now?: string,
): Map<string, Measured> {
  const { team } = f.team.file;
  const gates = gatesOf(team);
  const scores = run ? f.scores.filter((s) => s.run_id === run.id) : f.scores;
  const card = scores.findLast((s) => s.stage === "card") ?? null;
  const file = scores.findLast((s) => s.stage === "file") ?? null;
  const rule = f.answers.find((a) => a.kind === "rule" && a.answer === "yes");
  const ruleName = team.stop_rules.find((r) => r.key === rule?.key)?.name;
  const must = askedOf(team).filter((q) => q.must && isAsked(q.depth, "standard"));
  const has = new Set(f.every.map((c) => c.question));
  const answered = must.filter((q) => has.has(q.key)).length;
  const coverage = coverageIn(f);
  // What a repair replaced fell, and nothing rests on it any more.
  const sourced = f.claims.filter((c) => c.mark === "sourced" && !isPerson(c.who));
  const checked = sourced.filter((c) => c.verdict !== null);
  const held = checked.filter(holds).length;
  // The page of the case counts what fell too, so the line of the gate says where the rest went.
  const all = findingsOf(f.every.filter((c) => !isPerson(c.who)));
  const fell = all.checked - checked.length;
  const carried = new Set(f.answers.flatMap((a) => (a.proven > 0 ? a.claims : [])));
  const open = sourced.filter((c) => carried.has(c.id) && c.verdict === null).length;
  const wrote = writersOwn(f);
  const against = f.reading.has(team.front?.brief?.against ?? "");
  const reached = (parts: readonly string[]) => parts.includes(run?.part ?? "file");
  const gathered = f.every.length > 0 && (run === null || !reached(["door", "terms", "quick"]));
  const wasChecked = checked.length > 0;

  const values: Record<string, Record<string, Omit<Check, "text"> & { n?: number }>> = {
    scope: {
      right_company: { value: f.row.address, ok: f.row.address !== null },
      not_listed: {
        value: run?.reason === "rule" && !card && !file ? "Listenizde var" : "Listelerinizde yok",
        ok: !(run?.reason === "rule" && !card && !file),
      },
      new_case: { value: null, ok: true },
    },
    quick: {
      reachable: {
        value: card ? `${card.possible} puan` : null,
        // Under the line even with its one missing answer: what could be reached in theory is no pass.
        ok: card
          ? card.outcome !== "under_line" &&
            card.possible >= minOf(gates, "quick", "reachable", card.line)
          : null,
      },
      no_stop: { value: ruleName ?? null, ok: card ? card.outcome !== "stopped" : null },
    },
    coverage: {
      questions: ratio(answered, must.length, minOf(gates, "coverage", "questions", 90)),
      // A place that is shut, or that a person has to look at, has its reason: only one nobody came to is missing.
      places: ratio(coverage.looked, coverage.required, minOf(gates, "coverage", "places", 70)),
    },
    evidence: {
      // Nothing to check is not "all of it held".
      holds:
        checked.length === 0
          ? { value: "Denetlenecek bulgu yok", ok: false }
          : ratio(held, checked.length, minOf(gates, "evidence", "holds", 80)),
      all_checked: {
        value: open === 0 ? "Tümü denetlendi" : `${open} bulgu denetlenmedi`,
        ok: open === 0,
      },
    },
    score: {
      line: {
        value: file ? `${file.proven} puan` : null,
        ok: file ? file.proven >= minOf(gates, "score", "line", file.line) : null,
      },
      no_stop: { value: ruleName ?? null, ok: file ? file.outcome !== "stopped" : null },
    },
    release: {
      sourced: { value: `${number(held)} kaynaklı bulgu`, ok: wrote.length > 0 },
      against: { value: against ? "Yazıldı" : "Yazılmadı", ok: against },
    },
    spend: {
      run_limit: {
        value: run ? `${usd(run.cost)} / ${usd(run.limit)}` : null,
        ok: run ? run.cost <= run.limit && run.reason !== "money" : null,
      },
      month_limit: { value: null, ok: null },
    },
  };
  // The team's flow looks at a company a person named whole, also from under the line. The page says that it did.
  const isNamed = card?.outcome === "under_line" && f.row.mode === "one" && gathered;
  const named = isNamed ? ". Adıyla istendiği için sürdü" : "";
  const line: Record<string, string> = {
    scope: f.row.address ? "Sitesi bulundu, listelerinizde yok" : "Sitesi bulunamadı",
    quick: card
      ? `Ön puan ${card.proven}, en çok ${card.possible} olabilir, sınır ${card.line}${named}`
      : "Ön bakış yapılmadı",
    coverage:
      values.coverage?.places?.ok === false
        ? `Gerekli ${coverage.required} yerin ${coverage.looked} tanesine bakıldı`
        : `Gerekli ${must.length} sorunun ${answered} tanesine bakıldı`,
    evidence:
      checked.length === 0
        ? "Ölçülemedi: kaynağı olan bir bulgu çıkmadı, denetlenecek bir şey yok"
        : fell > 0
          ? `Son halinde ${held} / ${checked.length} bulgu doğrulandı, ${fell} bulgu elendi`
          : `${held} / ${checked.length} bulgu doğrulandı`,
    score: file
      ? file.outcome === "stopped"
        ? `“${ruleName ?? "Durdurma"}” kuralı durdurdu`
        : `${file.proven} puan, sınır ${file.line}`
      : WORDS.noOutcome,
    release: wrote.length > 0 ? "Rapor yazıldı, her olgunun kaynağı var" : "Rapor yazılmadı",
    spend: run ? `${usd(run.cost)} / ${usd(run.limit)}` : "Çalışma yok",
  };
  const came: Record<string, boolean> = {
    scope: run !== null || f.every.length > 0,
    quick: card !== null,
    coverage: gathered && (wasChecked || file !== null),
    // Nothing to check in a run that is over: the gate was there, and could not be measured.
    evidence: (wasChecked && file !== null) || (gathered && run?.state === "done"),
    // A score of findings nobody has checked yet is not the one a person decides by.
    score: file !== null && (wasChecked || sourced.length === 0),
    release: wrote.length > 0,
    spend: run !== null,
  };
  const when: Record<string, string | null> = {
    scope: run?.started ?? null,
    quick: card?.at ?? null,
    coverage: f.every.at(-1)?.at ?? null,
    evidence: file?.at ?? null,
    score: file?.at ?? null,
    release: wrote.at(-1)?.at ?? null,
    spend: run?.ended ?? null,
  };

  return new Map(
    gates.map((g) => {
      const asked = answers.findLast((a) => a.gate === g.key && a.state !== "withdrawn");
      const checks = g.checks.map((c) => ({
        text: c.text,
        value: values[g.key]?.[c.key]?.value ?? null,
        ok: values[g.key]?.[c.key]?.ok ?? null,
      }));
      const isMet = checks.every((c) => c.ok !== false);
      const passed = asked?.state === "passed";
      // A person let it through although it had not held. It is told as that, and never as a pass.
      const waved = passed && (asked.held === null ? !isMet : !asked.held);
      const wentOn = isPast(g, run, f);
      const state = !(came[g.key] || g.key === now)
        ? "ahead"
        : asked?.state === "open"
          ? "asks"
          : waved
            ? "skipped"
            : isMet || passed
              ? "passed"
              : // It didn't hold and the case went on all the same: the gate held nobody back.
                wentOn && asked?.state !== "refused"
                ? "skipped"
                : "stopped";
      return [
        g.key,
        {
          ...{ key: g.key, name: g.name, state },
          waved: state !== "ahead" && waved,
          line:
            state === "ahead"
              ? WORDS.ahead
              : waved
                ? `Sizin onayınızla geçti. ${line[g.key] ?? ""}`
                : (line[g.key] ?? ""),
          by:
            state === "ahead" || state === "asks"
              ? null
              : asked?.answered_by
                ? names(asked.answered_by).name
                : WORDS.rule,
          at: state === "ahead" ? null : (asked?.answered_at ?? when[g.key] ?? null),
          checks: state === "ahead" ? checks.map((c) => ({ ...c, value: null, ok: null })) : checks,
        } satisfies Measured,
      ];
    }),
  );
}

const ORDER = ["scope", "quick", "coverage", "evidence", "score", "release"];
/** Work was done behind the gate. */
function isPast(g: GateForm, run: RunRow | null, f: Facts): boolean {
  const at = ORDER.indexOf(g.key);
  if (at === -1 || g.key === "score" || g.key === "release") return false;
  const hasFile = f.scores.some((s) => s.stage === "file" && (!run || s.run_id === run.id));
  if (hasFile) return true;
  const parts = ["quick", "gather", "check", "write"];
  return parts.indexOf(run?.part ?? "") >= at;
}

const ratio = (part: number, whole: number, min: number) => ({
  value: `${part} / ${whole}`,
  ok: percent(part, whole) >= min,
});
const minOf = (gates: readonly GateForm[], gate: string, check: string, otherwise: number) =>
  gates.find((g) => g.key === gate)?.checks.find((c) => c.key === check)?.min ?? otherwise;
