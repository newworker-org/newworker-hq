// The logo of the company a case is about, as a run took it from the company's own site (src/pages/icon.ts). One that is
// there already stays: a person may have chosen it.

import { type RunStep, type TakenRun, writeCaseStep } from "./runs.js";
import type { CustomerTx } from "./tx.js";

/** What was found (pages/icon.ts). Said here again: these tables are read on a Worker too, where nothing opens a page. */
export type Logo = { type: string; bytes: Uint8Array; sha256: string; from: string };

export const hasLogo = async (tx: CustomerTx, caseId: string): Promise<boolean> =>
  (await tx.query("select 1 from company_logo where case_id = $1 limit 1", [caseId])).length > 0;

export async function keepLogo(
  tx: CustomerTx,
  run: TakenRun,
  logo: Logo | null,
  step: RunStep,
): Promise<boolean> {
  if (logo && !(await hasLogo(tx, run.caseId)))
    await tx.query(
      "insert into company_logo (customer_id, case_id, type, bytes, sha256, source_address) values ($1, $2, $3, $4, $5, $6)",
      [tx.customerId, run.caseId, logo.type, logo.bytes, logo.sha256, logo.from.slice(0, 2000)],
    );
  await writeCaseStep(tx, run.id, step);
  return true;
}
