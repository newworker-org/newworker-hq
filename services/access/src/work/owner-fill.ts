// Finds whose paper each record is (task O1) and writes it to record.meta.owner. Code only: no model, no money.
// Without "again" it takes the records with no answer of this build, or an answer made for another file (sha256).

import { findOwner, HEAD_CHARS, TAIL_CHARS, withoutTitle } from "../load/owner.js";

export type OwnerFillData = {
  recordsForOwner(
    brainId: string,
    o: { after: string | null; limit: number; again: boolean; head: number; tail: number },
  ): Promise<
    {
      id: string;
      title: string;
      sha256: string | null;
      first: string | null;
      last: string | null;
    }[]
  >;
  writeOwners(
    brainId: string,
    rows: { id: string; owner: ReturnType<typeof findOwner> }[],
  ): Promise<number>;
};

export async function fillOwners(o: {
  data: OwnerFillData;
  brainId: string;
  again: boolean;
  /** The honesty run (test copies only): the finder sees neither the title nor the first line of the first passage. */
  hideTitle: boolean;
  say: (line: string) => void;
  batch?: number;
}): Promise<{ records: number; withCompany: number; withBody: number }> {
  let after: string | null = null;
  let records = 0;
  let withCompany = 0;
  let withBody = 0;
  const limit = o.batch ?? 500;
  for (;;) {
    const rows = await o.data.recordsForOwner(o.brainId, {
      after,
      limit,
      again: o.again,
      head: HEAD_CHARS + 200,
      tail: TAIL_CHARS,
    });
    if (rows.length === 0) break;
    const found = rows.map((r) => {
      const owner = findOwner(
        o.hideTitle
          ? {
              title: null,
              first: withoutTitle(r.first, r.title),
              last: withoutTitle(r.last, r.title),
            }
          : { title: r.title, first: r.first, last: r.last },
        r.sha256,
      );
      if (owner.names.length > 0) withCompany++;
      if (owner.bodies.length > 0) withBody++;
      return { id: r.id, owner };
    });
    await o.data.writeOwners(o.brainId, found);
    records += rows.length;
    after = rows[rows.length - 1]?.id ?? null;
    o.say(`  ${records} records done`);
    if (rows.length < limit) break;
  }
  o.say(`owner: ${records} records read, ${withCompany} name a company, ${withBody} name a body.`);
  return { records, withCompany, withBody };
}
