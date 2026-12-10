// Planting for the queue's tests, as the owner past the seal: queue.test.ts and queue-scale.test.ts share it.
// Made-up "Örnek" data only.

import { expect } from "vitest";
import { asOwner, unique } from "./support.js";

export async function brain(state = "target") {
  const slug = unique("ornek-bkl");
  const rows = await asOwner<{ id: string }>(
    "insert into brain (kind, slug, name, state) values ('company', $1, 'Örnek Şirket', (case when $2::text = 'archived' then 'target' else $2::text end)) returning id::text",
    [slug, state],
  );
  // 0033: archived is a life, not a state: such a Brain is made as a target, then archived.
  if (state === "archived")
    await asOwner("update brain set life = 'archived' where id = $1", [rows[0]?.id]);
  return { id: rows[0]?.id as string, slug };
}

export async function record(b: string, title = "Örnek belge") {
  const rec = (
    await asOwner<{ id: string }>(
      `insert into record (brain_id, kind, origin, title, sensitivity) values ($1, 'note', 'typed', $2, 2) returning id::text`,
      [b, title],
      true,
    )
  )[0]?.id as string;
  const passage = (
    await asOwner<{ id: string }>(
      "insert into passage (brain_id, record_id, page, start_char, body, sensitivity) values ($1, $2, 1, 0, 'Örnek gövde', 2) returning id::text",
      [b, rec],
      true,
    )
  )[0]?.id as string;
  return { rec, passage };
}

export const row = async <T>(sql: string, values: unknown[]) =>
  (await asOwner<T & Record<string, unknown>>(sql, values, true))[0] as T;

/** The table equals a recount from the rows, for this Brain. */
export async function noDrift(b: string) {
  const r = await row<{ n: number }>(
    `select count(*)::int as n from (
       (select brain_id, batch_id, key, n from tally_sum where brain_id = $1
          except select brain_id, batch_id, key, n from tally_counts($1))
       union all
       (select brain_id, batch_id, key, n from tally_counts($1)
          except select brain_id, batch_id, key, n from tally_sum where brain_id = $1)) z`,
    [b],
  );
  expect(r.n).toBe(0);
}

export async function groupOf(b: string, recA: string, recB: string) {
  return (
    await asOwner<{ id: string }>(
      `insert into clash_group (brain_id, record_a, record_b) values ($1, least($2::uuid, $3::uuid), greatest($2::uuid, $3::uuid)) returning id::text`,
      [b, recA, recB],
      true,
    )
  )[0]?.id as string;
}
