// The writer's file: what a case means for the customer, saved as guesses that rest on its claims (docs/contracts/
// customer-files.md, "The reading"). Nothing is scored again and no case moves: a line gives no point.

import { lostGround } from "../../customer/current.js";
import type { ReadingFile } from "../../customer/forms.js";
import { type Carrier, isReading, READING, readingFaults } from "../../customer/reading.js";
import {
  addClaim,
  addTie,
  claimPlaces,
  type HandIn,
  handedIn,
  held,
  isOfThisCase,
  type Stands,
  stands,
} from "./case.js";
import { type CustomerTx, refuse } from "./tx.js";

type Row = Omit<Carrier, "current" | "grounded"> & { id: string };

export async function addReading(
  tx: CustomerTx,
  h: HandIn<ReadingFile>,
  today: string,
): Promise<Stands & { numbers: Record<string, number>; without: string[] }> {
  const { file, caseId } = h;
  const { version, runId } = await held(tx, caseId, h.run);
  await isOfThisCase(tx, version.file, h);
  const now = await stands(tx, caseId);
  if (now.kind === "closed") refuse("This case is closed. Open it again first: pnpm case:move");

  const claims = await carriers(tx, caseId);
  const faults = readingFaults(file, version.file, claims);
  if (faults.length > 0) refuse(...faults);

  await handedIn(tx, version, h, "reading", today);
  const numbers: Record<string, number> = {};
  let no = claims.at(-1)?.no ?? 0;
  for (const l of file.lines) {
    no += 1;
    numbers[l.about] = no;
    const { text, because: basis } = l;
    const claim = {
      ...{ question: READING + l.about, mark: "guess" as const, text, basis },
      profile_lines: l.profile.length > 0 ? [...new Set(l.profile)] : null,
    };
    const from = await addClaim(tx, { caseId, version, runId }, no, claim, file.by.model);
    for (const on of new Set(l.claims))
      await addTie(tx, caseId, { from, to: claims.find((c) => c.no === on)?.id, kind: "rests_on" });
  }
  const { team } = version.file;
  const looked = new Set(claims.filter((c) => !isReading(c.question)).map((c) => c.question));
  const without = team.file_parts
    .map((p) => p.key)
    .filter(
      (p) => !(p in numbers) && team.questions.some((q) => q.part === p && looked.has(q.key)),
    );
  return { ...now, numbers, without };
}

/** Every claim of the case, with what decides whether a line may rest on it. */
export async function carriers(
  tx: CustomerTx,
  caseId: string,
): Promise<(Carrier & { id: string })[]> {
  const claims = await tx.query<Row>(
    `select c.id::text, c.no, c.question, c.mark, c.who, c.value, c.about_person as "aboutPerson", c.erased_at is not null as erased,
            (select k.verdict from case_claim_check k where k.claim_id = c.id order by k.at desc, k.id limit 1) as verdict,
            concat_ws(' ', c.text, c.value, c.quote, c.basis, c.happened_on, c.source_date) as words
       from case_claim c where c.case_id = $1 order by c.no`,
    [caseId],
  );
  const ties = await tx.query<{ from_claim: string; to_claim: string; kind: string }>(
    "select from_claim::text, to_claim::text, kind from case_claim_tie where case_id = $1",
    [caseId],
  );
  const places = await claimPlaces(tx, caseId);
  const lost = lostGround(claims, ties, places);
  return claims.map((c) => ({
    ...c,
    ...{ current: places.get(c.id) === "stands", grounded: !lost.has(c.id) },
  }));
}
