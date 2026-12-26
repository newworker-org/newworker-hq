// A gate of the team, at the moment a run stands before it: code measures what the case holds, with the same sums the
// workspace shows (../work/gates.ts), and does what the team's file says. The run goes on, does a part once more, is laid
// aside, stops, or waits for a person. A gate costs nothing: no model is asked.

import { gateSays } from "../../case-run/steps.js";
import type { GateForm } from "../../customer/forms.js";
import { STAGE } from "../../customer/work/gates.js";
import { stagesOf } from "../../customer/work/line.js";
import { usd } from "../../customer/work/words.js";
import { caseRow, factsOf } from "../work/facts.js";
import { canReach, measured } from "../work/gates.js";
import { restsOf, runsBy } from "../work/runs.js";
import type { Team } from "../work/teams.js";
import type { WorkTx } from "../work/tx.js";
import { held, layAside } from "./case.js";
import { endRun, type TakenRun, writeCaseStep } from "./runs.js";
import type { CustomerTx } from "./tx.js";

export type DueGate = { gate: GateForm; again: "gather" | "write" | null };

/** False: the run is no longer this runner's. */
export async function atGate(
  tx: CustomerTx,
  run: TakenRun,
  { gate, again }: DueGate,
  today: string,
): Promise<boolean> {
  const { version, runId } = await held(tx, run.caseId, run);
  // The sums of the workspace read rows and the team's file, and nothing of who asks.
  const theirs = tx as WorkTx;
  const [row] = await runsBy(theirs, { ids: [run.id] });
  if (!row) return false;
  const { file } = version;
  const team = {
    ...{ key: file.team.team, productId: row.product_id, file, stages: stagesOf(file.team) },
  } as Team;
  const facts = await factsOf(theirs, team, await caseRow(theirs, team, String(row.case_no)));
  const nobody = () => ({ name: "", kind: "rule" as const });
  const seen = measured(facts, row, [], nobody, gate.key).get(gate.key);
  const checks = seen?.checks ?? [];
  const holds = checks.every((c) => c.ok !== false);
  // Nothing could be measured: once more would bring nothing either, so a gate that repairs asks.
  const isEmpty = gate.after === STAGE.check && facts.claims.every((c) => c.verdict === null);
  // A company a person asked for by name is looked at whole, also from under the line: that is the team's own flow, and
  // this step is only reached when the flow goes on. The page still says the gate did not hold. One set to ask, asks.
  const lets = gate.after === STAGE.quick && gate.on_fail !== "ask" && canReach(facts, gate);
  const says = gateSays(gate, holds || lets, isEmpty ? null : again);
  const note = (gateSaid?: "passed" | "repair") =>
    writeCaseStep(tx, run.id, {
      ...{ part: null, kind: "note" },
      message: {
        ...{ gate: gate.key, text: `${gate.key}: ${says}`, ...(gateSaid ? { gateSaid } : {}) },
        ...(gateSaid === "repair" ? { again } : {}),
      },
    });
  if (says === "passed" || says === "repair") {
    await note(says);
    return true;
  }
  await note();
  if (says === "ask") {
    const line = seen?.line ?? "";
    const rest = (await restsOf(theirs, [row])).get(row.id) ?? null;
    const isThin = !holds && (gate.after === STAGE.gather || gate.after === STAGE.check);
    const because = isEmpty
      ? "unmeasured"
      : gate.on_fail === "repair" && !holds
        ? "repaired"
        : "set";
    const facts = [
      ...checks.flatMap((c) => (c.value === null ? [] : [{ label: c.text, value: c.value }])),
      // Going on with next to nothing is said before, not after it was paid.
      ...(isThin
        ? [{ label: "Sürerse", value: "Çoğu soru yanıtsız kalır, dosya zayıf ya da boş çıkabilir" }]
        : []),
      ...(rest === null ? [] : [{ label: "Kalan iş için tahmin", value: `Yaklaşık ${usd(rest)}` }]),
      { label: "Harcanan", value: `${usd(row.cost)} / ${usd(row.limit)}` },
    ];
    await tx.query(
      `insert into work_gate (customer_id, case_id, run_id, gate, ask, facts, held, because) values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
      [
        ...[tx.customerId, run.caseId, run.id, gate.key],
        holds
          ? `${row.about.name}, “${gate.name}” kapısını geçti: ${line}. Sürsün mü?`
          : `${row.about.name}, “${gate.name}” kapısını geçemedi: ${line}. Yine de sürsün mü?`,
        ...[JSON.stringify(facts.slice(-6)), holds, because],
      ],
    );
  }
  // A quick look that promises too little is no news: it has a word of its own since the first runs.
  const isQuick = says === "rest" && gate.after === STAGE.quick;
  await endRun(tx, run, {
    state: "stopped",
    ...(isQuick ? { reason: "below_line" } : { reason: "gate", detail: gate.key }),
  });
  if (says === "rest") await layAside(tx, { caseId: run.caseId, version, today, runId });
  return true;
}
