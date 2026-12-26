// Findings that contradict each other, said where one of them is read. The file marks it at either of the two.

import type { WorkClaim } from "@hq/contracts";

export type Clash = { no: number; other: WorkClaim };

/** For the findings of one line: which other findings say the opposite, each pair once in `told`. */
export function clashesOf(claims: WorkClaim[], nos: number[], told: Set<string>): Clash[] {
  const found: Clash[] = [];
  for (const no of nos)
    for (const other of claims) {
      const both =
        other.against.includes(no) || claims.find((c) => c.no === no)?.against.includes(other.no);
      const pair = [no, other.no].sort((a, b) => a - b).join();
      if (!both || other.no === no || nos.includes(other.no) || told.has(pair)) continue;
      told.add(pair);
      found.push({ no, other });
    }
  return found;
}
