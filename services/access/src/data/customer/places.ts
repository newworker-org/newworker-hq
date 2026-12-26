// Every place of the team's list ends a run with one state, a day and a reason (docs/contracts/data.md, "What a run leaves
// beside its findings"). What was read, shut or did not open is written from the pages of the run; what an agent says of a
// place nobody opened stands with its words. A row is added when the state of a place changes, and the newest one counts.

import type { ClaimsFile } from "../../customer/forms.js";
import { stagesOf } from "../../customer/work/line.js";
import { casePlaces } from "../work/case.js";
import { caseRow, type Facts, factsOf, placesSeen } from "../work/facts.js";
import type { Team } from "../work/teams.js";
import type { WorkTx } from "../work/tx.js";
import { versionOfRun } from "./customer.js";
import type { RunHeld } from "./runs.js";
import type { CustomerTx } from "./tx.js";

type Told = NonNullable<ClaimsFile["places"]>;

/** The facts of the case a run works on, as the workspace reads them. The run's own version of the team counts. */
export async function factsOfRun(
  tx: CustomerTx,
  run: RunHeld & { caseId: string },
): Promise<Facts> {
  // A hand-in may have ended the run, by a stop rule. What it saw of the places is true all the same.
  const version = await versionOfRun(tx, run.id);
  const theirs = tx as WorkTx;
  const [c] = await tx.query<{ product_id: string; no: number }>(
    "select product_id, no from customer_case where id = $1",
    [run.caseId],
  );
  const { file } = version;
  const team = {
    ...{ key: file.team.team, productId: c?.product_id, file, stages: stagesOf(file.team) },
  } as Team;
  return factsOf(theirs, team, await caseRow(theirs, team, String(c?.no)));
}

export async function keepPlaces(
  tx: CustomerTx,
  run: RunHeld & { caseId: string },
  told: Told = [],
): Promise<void> {
  const facts = await factsOfRun(tx, run);
  const now = new Map(facts.told);
  for (const t of told) now.set(t.place, { state: t.state, reason: t.why });
  const { families } = casePlaces({ ...facts, told: now });
  for (const p of families.flatMap((f) => f.places)) {
    const before = facts.told.get(p.key);
    if (before?.state === p.state && before.reason === p.reason) continue;
    await tx.query(
      "insert into case_place (customer_id, case_id, run_id, place, state, reason) values ($1, $2, $3, $4, $5, $6)",
      [tx.customerId, run.caseId, run.id, p.key, p.state, p.reason?.slice(0, 300) ?? null],
    );
  }
}

export type OpenPlace = { place: string; name: string; hosts: string[]; own: string[] };
/** The needed places nobody looked at yet: what goes back to the researcher, once. */
export async function openPlaces(
  tx: CustomerTx,
  run: RunHeld & { caseId: string },
): Promise<OpenPlace[]> {
  return placesSeen(await factsOfRun(tx, run))
    .flatMap((x) => x.places)
    .filter((p) => p.state === "not_reached")
    .map(({ place: { key, name, hosts, own } }) => ({ place: key, name, hosts, own }));
}
