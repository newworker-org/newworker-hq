// What the agents of a run think beside its findings, kept with the case (docs/contracts/data.md, "What a run leaves beside
// its findings"): the case against as a line that rests on claims, with the answer it gives to the team's rule, and every
// idea with what became of it. No point moves here; the team's rule may turn a yes into a question for a person.

import type { ReadingFile } from "../../customer/forms.js";
import type { Against, Judged } from "../../customer/views.js";
import { againstRule } from "../../customer/views.js";
import { addAnswers, held, rescore } from "./case.js";
import { addReading } from "./reading.js";
import type { TakenRun } from "./runs.js";
import type { CustomerTx } from "./tx.js";

export type AgainstFile = {
  format: "against/1";
  by: ReadingFile["by"];
  /** The lines of the page: the case against, and what would settle it. */
  reading: ReadingFile;
  view: Against;
};
export type IdeasFile = {
  format: "attack/1";
  by: ReadingFile["by"];
  ideas: Judged[];
};

export async function addAgainst(
  tx: CustomerTx,
  h: { caseId: string; sha256: string; run: TakenRun; file: AgainstFile },
  today: string,
): Promise<void> {
  const { reading, view } = h.file;
  await addReading(tx, { ...h, file: reading }, today);
  const { version, mode, runId } = await held(tx, h.caseId, h.run);
  const rule = againstRule(version.file);
  if (!rule) return;
  const ours = view.explanations.find((e) => e.ours);
  const isYes = view.verdict === "outweighs";
  const named = isYes ? (ours?.against ?? []) : view.case_against.claims;
  const ids = await tx.query<{ id: string }>(
    "select id::text from case_claim where case_id = $1 and no = any($2::int[]) and mark = 'sourced' and not absent order by no",
    [h.caseId, named],
  );
  // The question a person reads is the one fact that would settle it.
  await addAnswers(tx, h.caseId, [
    {
      ...{ kind: "rule", key: rule.key, said: isYes ? "yes" : "no" },
      ...{ claims: ids.map((x) => x.id), why: view.would_change.ask },
    },
  ]);
  await rescore(tx, { caseId: h.caseId, version, today, runId }, mode, null);
}

/** The sentence behind a yes to the rule fell in its check: the yes goes with it. */
export async function withdrawAgainst(
  tx: CustomerTx,
  caseId: string,
  rule: { key: string },
): Promise<void> {
  const [last] = await tx.query<{ said: string; claims: string[] }>(
    "select said, claims::text[] as claims from case_answer where case_id = $1 and kind = 'rule' and key = $2 order by no desc limit 1",
    [caseId, rule.key],
  );
  if (last?.said !== "yes") return;
  await addAnswers(tx, caseId, [
    {
      ...{ kind: "rule", key: rule.key, said: "no", claims: last.claims },
      why: "Karşı görüşün cümlesi denetimde doğrulanmadı.",
    },
  ]);
}

export async function addIdeas(tx: CustomerTx, run: TakenRun, ideas: readonly Judged[]) {
  for (const i of ideas)
    await tx.query(
      `insert into case_idea (customer_id, case_id, run_id, no, service, text, because, claims, state, place, fell_at, why, could_break)
       values ($1, $2, $3, $4, $5, $6, $7, $8::int[], $9, $10, $11, $12, $13)`,
      [
        ...[tx.customerId, run.caseId, run.id, i.no, i.service ?? null, i.text, i.because],
        ...[i.claims, i.state, i.place, i.fell, i.why, i.couldBreak],
      ],
    );
}
